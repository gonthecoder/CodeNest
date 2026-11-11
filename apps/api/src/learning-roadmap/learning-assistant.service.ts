import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { z } from 'zod';
import { AuthUser } from '../common';
import { Course } from '../courses/schemas/course.schema';
import { CourseCatalogService } from './course-catalog.service';
import {
  boundedHistory,
  LearningAssistantAi,
  LearningIntent,
} from './learning-assistant.ai';
import {
  LearningMessagesQueryDto,
  SendLearningMessageDto,
} from './learning-assistant.dto';
import {
  AssistantReply,
  GoalProposal,
  LEARNING_LIMITATIONS,
  LearnerContext,
  LearningSource,
  SourceRef,
  StoredRoadmap,
} from './learning-assistant.types';
import {
  AssistantState,
  LearningAssistantStore,
  learningConflict,
  StoredMessage,
} from './learning-assistant.store';
import { LearningContextService } from './learning-context.service';
import { CatalogSources, learningFingerprint } from './learning-roadmap.logic';
import { LearningSourcesService } from './learning-sources.service';
import { RagProviderError } from './rag-provider';

type Resources = {
  context: LearnerContext;
  catalog: CatalogSources;
  prices: Map<string, { priceVnd: number; currency: string }>;
};
const sourceRef = (source: LearningSource): SourceRef => ({
  courseId: source.courseId,
  sourceId: source.sourceId,
  metadataHash: source.metadataHash,
});
const systemReply = (
  intent: AssistantReply['intent'],
  content: string,
  fallbackReason: string | null = null,
): AssistantReply => ({
  mode: 'SYSTEM',
  intent,
  content,
  fallbackReason,
  sources: [],
});

@Injectable()
export class LearningAssistantService {
  private readonly logger = new Logger(LearningAssistantService.name);
  constructor(
    private readonly store: LearningAssistantStore,
    private readonly context: LearningContextService,
    private readonly catalog: CourseCatalogService,
    private readonly retrieval: LearningSourcesService,
    private readonly ai: LearningAssistantAi,
    @InjectModel(Course.name) private readonly courses: Model<Course>,
  ) {}

  private async resources(user: AuthUser): Promise<Resources> {
    const [context, catalog] = await Promise.all([
      this.context.forUser(user),
      this.catalog.approvedSources(),
    ]);
    const prices = catalog.length
      ? await this.courses
          .find({
            _id: { $in: catalog.map((s) => s.metadata.courseId) },
            status: 'published',
          })
          .select('priceVnd currency')
          .lean()
      : [];
    return {
      context,
      catalog,
      prices: new Map(
        prices.map((c) => [
          String(c._id),
          { priceVnd: c.priceVnd, currency: c.currency },
        ]),
      ),
    };
  }

  private card(ref: SourceRef & { reason?: string }, resources: Resources) {
    const source = resources.catalog.find(
      (s) =>
        s.metadata.courseId === ref.courseId &&
        s.metadataHash === ref.metadataHash,
    );
    const progress = resources.context.courses.find(
      (c) => c.courseId === ref.courseId,
    );
    const available = Boolean(source && resources.prices.has(ref.courseId));
    return {
      ...ref,
      available,
      unavailableReason: available ? null : 'SOURCE_UNAVAILABLE_OR_CHANGED',
      title: source?.metadata.title ?? null,
      summary: source?.metadata.summary ?? null,
      url: available ? `/courses/${ref.courseId}` : null,
      price: available ? resources.prices.get(ref.courseId) : null,
      access: available
        ? progress
          ? 'ENROLLED'
          : 'ENROLMENT_REQUIRED'
        : 'UNAVAILABLE',
      progress: progress
        ? {
            status: progress.status,
            progressPercentage: progress.progressPercentage,
          }
        : null,
    };
  }

  private plan(
    plan: StoredRoadmap | null | undefined,
    resources: Resources,
    fingerprint: string,
  ) {
    if (!plan) return null;
    return {
      id: plan.id,
      version: plan.version,
      goal: plan.goal,
      createdAt: plan.createdAt,
      evidenceAsOf: plan.createdAt,
      evidence: plan.evidence,
      retrievalMode: plan.retrievalMode,
      stale: plan.fingerprint !== fingerprint,
      limitations: LEARNING_LIMITATIONS,
      evidenceStatus: plan.evidence.assessment.attemptCount
        ? 'ASSESSMENT_AVAILABLE'
        : 'NO_ASSESSMENT',
      stages: plan.stages.map((stage) => {
        const card = this.card(stage, resources);
        return {
          ...stage,
          course: card,
          status: card.available
            ? (card.progress?.status ?? 'NOT_STARTED')
            : 'UNAVAILABLE',
          completionSatisfied: card.available
            ? card.progress?.status === 'COMPLETED'
            : null,
        };
      }),
    };
  }

  private present(state: AssistantState | null, resources: Resources) {
    const fingerprint = learningFingerprint(
      resources.context,
      resources.catalog,
    );
    const active = this.plan(state?.active, resources, fingerprint);
    return {
      revision: state?.revision ?? 0,
      conversationId: state ? String(state.conversationId) : null,
      processing: Boolean(
        state?.operationId &&
        state.operationExpiresAt &&
        state.operationExpiresAt.getTime() > Date.now(),
      ),
      goal: resources.context.goal,
      pendingGoal: state?.pendingGoal
        ? {
            ...state.pendingGoal,
            stale: state.pendingGoal.baseGoal !== resources.context.goal,
          }
        : null,
      active,
      pending: this.plan(state?.pending, resources, fingerprint),
      updateAvailable: Boolean(active?.stale),
      learnerContext: resources.context,
      limitations: LEARNING_LIMITATIONS,
    };
  }

  private message(
    message: StoredMessage,
    resources: Resources,
    state: AssistantState | null,
  ) {
    const reply = message.reply;
    return {
      id: String(message._id),
      role: message.role,
      content: message.content,
      createdAt: message.createdAt,
      reply: reply
        ? {
            mode: reply.mode,
            intent: reply.intent,
            fallbackReason: reply.fallbackReason,
            courses: reply.sources.map((source) =>
              this.card(source, resources),
            ),
            limitations: LEARNING_LIMITATIONS,
            goalProposalId: reply.goalProposalId ?? null,
            proposalId: reply.proposalId ?? null,
            proposalStatus: reply.proposalId
              ? state?.active?.id === reply.proposalId
                ? 'ACTIVE'
                : state?.pending?.id === reply.proposalId
                  ? 'PENDING'
                  : 'RESOLVED'
              : null,
          }
        : null,
    };
  }

  async get(user: AuthUser) {
    const [state, resources] = await Promise.all([
      this.store.read(user.id),
      this.resources(user),
    ]);
    return this.present(state, resources);
  }

  private recommendationCandidates(plan: StoredRoadmap, resources: Resources) {
    return plan.stages.flatMap((stage) => {
      const source = resources.catalog.find(
        (item) =>
          item.metadata.courseId === stage.courseId &&
          item.metadataHash === stage.metadataHash,
      );
      const card = this.card(stage, resources);
      if (!source || !card.available || card.progress?.status === 'COMPLETED')
        return [];
      const { title, description, summary, tags } = source.metadata;
      return [
        {
          card: {
            ...card,
            reason:
              description.length <= 220 ? description : summary.slice(0, 220),
          },
          source: {
            courseId: stage.courseId,
            sourceId: stage.sourceId,
            title,
            description,
            tagIds: tags.map((tag) => tag.id),
          },
        },
      ];
    });
  }

  async recommend(user: AuthUser) {
    const fallback = (reason: string) => ({
      mode: 'RULE_BASED' as const,
      reason,
      courses: [],
    });
    const active = (await this.store.read(user.id))?.active;
    if (!active) return fallback('NO_ACTIVE_ROADMAP');
    const resources = await this.resources(user);
    const candidates = this.recommendationCandidates(active, resources);
    if (!candidates.length) return fallback('NO_ELIGIBLE_COURSES');
    let selected: Awaited<
      ReturnType<LearningAssistantAi['selectRecommendations']>
    >;
    try {
      selected = await this.ai.selectRecommendations(
        active.goal,
        resources.context,
        candidates.map((candidate) => candidate.source),
      );
    } catch (error) {
      if (error instanceof RagProviderError)
        return fallback(`PROVIDER_${error.code}`);
      if (
        error instanceof z.ZodError ||
        (error instanceof Error &&
          ['INVALID_AI_RESPONSE', 'CONTEXT_TOO_LARGE'].includes(error.message))
      )
        return fallback('INVALID_AI_RESPONSE');
      throw error;
    }
    const currentResources = await this.resources(user);
    const current = (await this.store.read(user.id))?.active;
    if (current?.id !== active.id || current.version !== active.version)
      return fallback('ROADMAP_CHANGED');
    const eligible = this.recommendationCandidates(current, currentResources);
    const courses = selected.flatMap((choice) => {
      const candidate = eligible.find(
        ({ source }) =>
          source.courseId === choice.courseId &&
          source.sourceId === choice.sourceId,
      );
      return candidate ? [candidate.card] : [];
    });
    if (courses.length !== selected.length) return fallback('COURSE_CHANGED');
    return {
      mode: 'AI' as const,
      roadmapId: active.id,
      roadmapVersion: active.version,
      courses,
    };
  }

  async history(user: AuthUser, query: LearningMessagesQueryDto) {
    const [page, resources] = await Promise.all([
      this.store.history(user.id, query),
      this.resources(user),
    ]);
    return {
      revision: page.state?.revision ?? 0,
      conversationId: page.state ? String(page.state.conversationId) : null,
      items: page.items.map((item) =>
        this.message(item, resources, page.state),
      ),
      nextCursor: page.nextCursor,
    };
  }

  async clearChat(user: AuthUser, revision: number) {
    await this.store.clearChat(user.id, revision);
    return this.get(user);
  }

  async confirmGoal(user: AuthUser, revision: number, proposalId: string) {
    await this.store.confirmGoal(user.id, revision, proposalId);
    return this.get(user);
  }

  async discard(
    user: AuthUser,
    revision: number,
    field: 'pendingGoal' | 'pending',
    proposalId: string,
  ) {
    await this.store.discard(user.id, revision, field, proposalId);
    return this.get(user);
  }

  async accept(user: AuthUser, revision: number, proposalId: string) {
    const { context, catalog } = await this.resources(user);
    await this.store.accept(
      user.id,
      revision,
      proposalId,
      learningFingerprint(context, catalog),
    );
    return this.get(user);
  }

  private async fallback(
    context: LearnerContext,
    query: string,
    reason: string,
  ): Promise<AssistantReply> {
    const sources = await this.retrieval.ruleBased(context, query);
    return {
      mode: 'RULE_BASED',
      intent: 'ADVICE',
      fallbackReason: reason,
      content:
        'The AI advisor is temporarily unavailable. I could not create a roadmap proposal. Your current roadmap is unchanged. Any course suggestions below use tag matching only; you can try again later.',
      sources: sources.map((source) => ({
        ...sourceRef(source),
        reason:
          'Matches a technology tag in your request; AI analysis is unavailable.',
      })),
    };
  }

  async send(
    user: AuthUser,
    dto: SendLearningMessageDto,
    forceRoadmap = false,
  ) {
    const turn = await this.store.begin(
      user.id,
      dto.expectedRevision,
      dto.content,
    );
    try {
      const [context, catalog, recent] = await Promise.all([
        this.context.forUser(user),
        this.catalog.approvedSources(),
        this.store.recent(turn),
      ]);
      const fingerprint = learningFingerprint(context, catalog);
      const history = boundedHistory(recent);
      let reply: AssistantReply;
      let changes: { pendingGoal?: GoalProposal; pending?: StoredRoadmap } = {};
      try {
        const route: LearningIntent = forceRoadmap
          ? { intent: 'ROADMAP', query: context.goal ?? '', goal: null }
          : await this.ai.route(context, history, dto.content);
        const newGoal =
          route.goal && route.goal.toLowerCase() !== context.goal?.toLowerCase()
            ? route.goal
            : null;
        if (route.intent === 'OUT_OF_SCOPE') {
          reply = systemReply(
            'OUT_OF_SCOPE',
            'I can help with your CodeNest learning goals, assessment evidence, internal courses and learning roadmap. I cannot write/debug code, provide general programming lessons or search external sources.',
          );
        } else if (newGoal) {
          const goal: GoalProposal = {
            id: String(new Types.ObjectId()),
            goal: newGoal,
            baseGoal: context.goal,
            createdAt: new Date().toISOString(),
          };
          changes.pendingGoal = goal;
          reply = {
            ...systemReply(
              'GOAL',
              `Would you like to save "${goal.goal}" as your learning goal? Please confirm the goal proposal to save it. Your current goal and roadmap have not changed.`,
            ),
            goalProposalId: goal.id,
          };
        } else if (route.intent === 'GOAL') {
          reply = systemReply(
            'GOAL',
            'That is already your confirmed learning goal. You can ask me to create or review a roadmap for it.',
          );
        } else if (route.intent === 'ROADMAP' && !context.goal) {
          reply = systemReply(
            'GOAL',
            'Please tell me your learning goal first. I will ask you to confirm it before saving the goal or creating a roadmap proposal.',
            'GOAL_REQUIRED',
          );
        } else {
          const result = await this.retrieval.forContext(
            context,
            route.intent === 'ROADMAP'
              ? context.goal!
              : route.query || context.goal || dto.content,
          );
          if (
            result.fallbackReason?.startsWith('PROVIDER_') ||
            result.fallbackReason === 'INVALID_EMBEDDING'
          ) {
            reply = await this.fallback(
              context,
              forceRoadmap ? (context.goal ?? dto.content) : dto.content,
              result.fallbackReason,
            );
          } else if (route.intent === 'ROADMAP' && !result.sources.length) {
            reply = systemReply(
              'ROADMAP',
              'No reviewed published CodeNest courses currently match your confirmed goal. I could not create a roadmap proposal. Your current roadmap is unchanged; I will not invent courses to fill the gap.',
              'NO_MATCH',
            );
          } else {
            const answer = await this.ai.compose(
              context,
              result.sources,
              history,
              dto.content,
              route.intent === 'ROADMAP',
            );
            const chosen = answer.courses.map((course) => {
              const source = result.sources.find(
                (s) => s.courseId === course.courseId,
              )!;
              return { ...sourceRef(source), reason: course.reason };
            });
            reply = {
              mode: 'AI',
              intent: route.intent,
              content: answer.answer,
              sources: chosen,
              fallbackReason: null,
            };
            if (route.intent === 'ROADMAP') {
              const proposal: StoredRoadmap = {
                id: String(new Types.ObjectId()),
                version: 0,
                baseActiveVersion: turn.state.activeVersion,
                goal: context.goal!,
                fingerprint,
                evidence: context,
                createdAt: new Date().toISOString(),
                retrievalMode: result.mode,
                stages: chosen.map((choice) => {
                  const source = result.sources.find(
                    (s) => s.courseId === choice.courseId,
                  )!;
                  return {
                    ...choice,
                    id: `course:${source.courseId}`,
                    title: source.title,
                    objective: source.summary,
                    completion: {
                      type: 'COURSE_COMPLETED',
                      courseId: source.courseId,
                    },
                  };
                }),
              };
              changes.pending = proposal;
              reply.proposalId = proposal.id;
            }
          }
        }
      } catch (error) {
        const invalid =
          error instanceof z.ZodError ||
          (error instanceof Error &&
            ['INVALID_AI_RESPONSE', 'CONTEXT_TOO_LARGE'].includes(
              error.message,
            ));
        if (!(error instanceof RagProviderError) && !invalid) throw error;
        const reason =
          error instanceof RagProviderError
            ? `PROVIDER_${error.code}`
            : 'INVALID_AI_RESPONSE';
        this.logger.warn(`learning.generation.fallback reason=${reason}`);
        changes = {};
        reply = await this.fallback(
          context,
          forceRoadmap ? (context.goal ?? dto.content) : dto.content,
          reason,
        );
      }
      const [currentContext, currentCatalog] = await Promise.all([
        this.context.forUser(user),
        this.catalog.approvedSources(),
      ]);
      if (fingerprint !== learningFingerprint(currentContext, currentCatalog)) {
        changes = {};
        reply = systemReply(
          'ADVICE',
          'Your learning data changed while I was preparing this reply. I have not saved a proposal. Please try again using the latest data.',
          'CONTEXT_CHANGED',
        );
      }
      const saved = await this.store.finish(
        turn,
        currentContext.goal,
        reply,
        changes,
      );
      const resources = await this.resources(user);
      const state = await this.store.read(user.id);
      if (
        !state ||
        String(state.conversationId) !== String(turn.state.conversationId)
      )
        throw learningConflict();
      return {
        ...this.present(state, resources),
        userMessage: this.message(turn.userMessage, resources, state),
        assistantMessage: this.message(saved.message, resources, state),
      };
    } catch (error) {
      await this.store.release(turn);
      throw error;
    }
  }

  propose(user: AuthUser, revision: number) {
    return this.send(
      user,
      {
        expectedRevision: revision,
        content: 'Create a learning roadmap for my confirmed learning goal.',
      },
      true,
    );
  }
}
