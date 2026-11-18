import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuthUser } from '../../common';
import { CourseCatalogService } from './course-catalog.service';
import { COURSE_VECTOR_INDEX } from './course-index.service';
import { LearningContextService } from './learning-context.service';
import type { CatalogSources } from '../utils/learning-roadmap.logic';
import { embeddingQuery, rankSources } from '../utils/learning-sources.logic';
import {
  Embeddings,
  RagProvider,
  RagProviderError,
} from '../providers/rag-provider';
import { CourseKnowledge } from '../schemas/course-knowledge.schema';
import type { LearnerContext } from '../types/learning-assistant.types';

type VectorResult =
  { scores: Map<string, number> } | { fallbackReason: FallbackReason };

const providerFallback = (error: RagProviderError): FallbackReason =>
  error.code === 'BUSY'
    ? 'PROVIDER_BUSY'
    : error.code === 'INVALID_RESPONSE'
      ? 'INVALID_EMBEDDING'
      : 'PROVIDER_UNAVAILABLE';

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
    const vector: VectorResult = !effectiveQuery
      ? { fallbackReason: 'NO_QUERY' }
      : !initialSources.length
        ? { fallbackReason: 'NO_APPROVED_SOURCES' }
        : await this.vectorScores(initialSources, effectiveQuery);
    const scores = 'scores' in vector ? vector.scores : null;
    const fallbackReason =
      'fallbackReason' in vector ? vector.fallbackReason : null;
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

  /**
   * Semantic scores for every approved source, or the reason the caller must fall back to tag matching.
   * Each check returns as soon as it fails.
   */
  private async vectorScores(
    sources: CatalogSources,
    query: string,
  ): Promise<VectorResult> {
    let embedding: Embeddings;
    try {
      embedding = await this.provider.embed([embeddingQuery(query)]);
    } catch (error) {
      if (!(error instanceof RagProviderError)) throw error;
      return { fallbackReason: providerFallback(error) };
    }
    const { space, vectors } = embedding;
    if (
      vectors.length !== 1 ||
      vectors[0].length !== space.dimensions ||
      !vectors[0].every(Number.isFinite) ||
      !vectors[0].some((n) => n !== 0)
    )
      return { fallbackReason: 'INVALID_EMBEDDING' };

    const ids = sources.map((s) => new Types.ObjectId(s.metadata.courseId));
    // Database errors propagate: they are different from an unavailable AI provider.
    const indexed = await this.knowledge
      .find({
        courseId: { $in: ids },
        spaceKey: space.key,
        dimensions: space.dimensions,
      })
      .lean();
    const complete = sources.every((source) =>
      indexed.some(
        (item) =>
          String(item.courseId) === source.metadata.courseId &&
          item.metadataHash === source.metadataHash &&
          item.text === source.text,
      ),
    );
    if (!complete) return { fallbackReason: 'INDEX_NOT_READY' };

    let hits: {
      courseId: Types.ObjectId;
      metadataHash: string;
      score: number;
    }[];
    try {
      hits = await this.knowledge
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
                      $in: sources.map((s) => s.metadataHash),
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
    } catch {
      return { fallbackReason: 'VECTOR_SEARCH_UNAVAILABLE' };
    }
    const valid = hits.filter(
      (h) =>
        Number.isFinite(h.score) &&
        h.score >= 0 &&
        h.score <= 1 &&
        sources.some(
          (s) =>
            s.metadata.courseId === String(h.courseId) &&
            s.metadataHash === h.metadataHash,
        ),
    );
    if (new Set(valid.map((h) => String(h.courseId))).size !== ids.length)
      return { fallbackReason: 'INDEX_NOT_READY' };
    return { scores: new Map(valid.map((h) => [String(h.courseId), h.score])) };
  }
}
