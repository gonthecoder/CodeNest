import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuthUser } from '../../common';
import { CourseCatalogService } from './course-catalog.service';
import { COURSE_VECTOR_INDEX } from './course-index.service';
import { LearningContextService } from './learning-context.service';
import { embeddingQuery, rankSources } from '../utils/learning-sources.logic';
import { RagProvider, RagProviderError } from '../providers/rag-provider';
import { CourseKnowledge } from '../schemas/course-knowledge.schema';
import type { LearnerContext } from '../types/learning-assistant.types';

type FallbackReason =
  | 'NO_QUERY'
  | 'NO_APPROVED_SOURCES'
  | 'PROVIDER_UNAVAILABLE'
  | 'PROVIDER_BUSY'
  | 'INVALID_EMBEDDING'
  | 'INDEX_NOT_READY'
  | 'VECTOR_SEARCH_UNAVAILABLE';

@Injectable()
export class LearningSourcesService {
  constructor(
    private readonly context: LearningContextService,
    private readonly catalog: CourseCatalogService,
    private readonly provider: RagProvider,
    @InjectModel(CourseKnowledge.name)
    private readonly knowledge: Model<CourseKnowledge>,
  ) {}

  async forUser(user: AuthUser, query?: string) {
    return this.forContext(await this.context.forUser(user), query);
  }

  async ruleBased(context: LearnerContext, query: string) {
    return rankSources(
      await this.catalog.approvedSources(),
      context,
      query,
      null,
    );
  }

  async forContext(context: LearnerContext, query?: string) {
    const initialSources = await this.catalog.approvedSources();
    // An explicit new topic takes precedence over a previously saved goal.
    const effectiveQuery =
      query ??
      context.goal ??
      context.topics
        .filter((t) => t.followed)
        .map((t) => t.tag.name)
        .join(', ');
    let fallbackReason: FallbackReason | null = null;
    let scores: Map<string, number> | null = null;
    if (!effectiveQuery) fallbackReason = 'NO_QUERY';
    else if (!initialSources.length) fallbackReason = 'NO_APPROVED_SOURCES';
    else {
      let embedding;
      try {
        embedding = await this.provider.embed([embeddingQuery(effectiveQuery)]);
      } catch (error) {
        if (!(error instanceof RagProviderError)) throw error;
        fallbackReason =
          error.code === 'BUSY'
            ? 'PROVIDER_BUSY'
            : error.code === 'INVALID_RESPONSE'
              ? 'INVALID_EMBEDDING'
              : 'PROVIDER_UNAVAILABLE';
      }
      if (embedding) {
        const { space, vectors } = embedding;
        if (
          vectors.length !== 1 ||
          vectors[0].length !== space.dimensions ||
          !vectors[0].every(Number.isFinite) ||
          !vectors[0].some((n) => n !== 0)
        ) {
          fallbackReason = 'INVALID_EMBEDDING';
        } else {
          const ids = initialSources.map(
            (s) => new Types.ObjectId(s.metadata.courseId),
          );
          // Database errors propagate: they are different from an unavailable AI provider.
          const indexed = await this.knowledge
            .find({
              courseId: { $in: ids },
              spaceKey: space.key,
              dimensions: space.dimensions,
            })
            .lean();
          const complete = initialSources.every((source) =>
            indexed.some(
              (item) =>
                String(item.courseId) === source.metadata.courseId &&
                item.metadataHash === source.metadataHash &&
                item.text === source.text,
            ),
          );
          if (!complete) fallbackReason = 'INDEX_NOT_READY';
          else {
            try {
              const hits = await this.knowledge
                .aggregate<{
                  courseId: Types.ObjectId;
                  metadataHash: string;
                  score: number;
                }>([
                  {
                    $vectorSearch: {
                      index: COURSE_VECTOR_INDEX,
                      path: 'embedding',
                      queryVector: vectors[0],
                      numCandidates: 100,
                      limit: ids.length,
                      filter: {
                        $and: [
                          { spaceKey: space.key },
                          { courseId: { $in: ids } },
                          // Prefilter the indexed revision: projected fields may already be newer than Atlas's vector.
                          {
                            metadataHash: {
                              $in: initialSources.map((s) => s.metadataHash),
                            },
                          },
                        ],
                      },
                    },
                  },
                  {
                    $project: {
                      _id: 0,
                      courseId: 1,
                      metadataHash: 1,
                      score: { $meta: 'vectorSearchScore' },
                    },
                  },
                ])
                .option({ maxTimeMS: 10000 });
              const valid = hits.filter(
                (h) =>
                  Number.isFinite(h.score) &&
                  h.score >= 0 &&
                  h.score <= 1 &&
                  initialSources.some(
                    (s) =>
                      s.metadata.courseId === String(h.courseId) &&
                      s.metadataHash === h.metadataHash,
                  ),
              );
              if (
                new Set(valid.map((h) => String(h.courseId))).size !==
                ids.length
              )
                fallbackReason = 'INDEX_NOT_READY';
              else
                scores = new Map(
                  valid.map((h) => [String(h.courseId), h.score]),
                );
            } catch {
              fallbackReason = 'VECTOR_SEARCH_UNAVAILABLE';
            }
          }
        }
      }
    }
    // Atlas search is asynchronous; verify publication/approval again after inference and retrieval.
    const current = await this.catalog.approvedSources();
    const sources = current.filter((s) =>
      initialSources.some(
        (old) =>
          old.metadata.courseId === s.metadata.courseId &&
          old.metadataHash === s.metadataHash,
      ),
    );
    const ranked = rankSources(sources, context, effectiveQuery, scores);
    return {
      mode: scores ? ('VECTOR' as const) : ('RULE_BASED' as const),
      fallbackReason,
      coverage: ranked.length
        ? ('PARTIAL_METADATA_ONLY' as const)
        : ('NO_MATCH' as const),
      limitations: [
        'PUBLIC_METADATA_ONLY',
        'PREREQUISITES_NOT_VERIFIED',
        'FULL_LEARNING_COVERAGE_NOT_VERIFIED',
      ],
      sources: ranked,
    };
  }
}
