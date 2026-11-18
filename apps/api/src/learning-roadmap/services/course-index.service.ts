import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { setTimeout as delay } from 'node:timers/promises';
import { CourseCatalogService } from './course-catalog.service';
import { EmbeddingSpace, RagProvider } from '../providers/rag-provider';
import { CourseKnowledge } from '../schemas/course-knowledge.schema';

export const COURSE_VECTOR_INDEX = 'rag_course_metadata_v1';
type SearchIndex = {
  name: string;
  type?: string;
  status?: string;
  queryable?: boolean;
  latestDefinition?: { fields?: Record<string, unknown>[] };
};

export function vectorIndexDefinition(dimensions: number) {
  return {
    fields: [
      {
        type: 'vector',
        path: 'embedding',
        numDimensions: dimensions,
        similarity: 'cosine',
      },
      { type: 'filter', path: 'spaceKey' },
      { type: 'filter', path: 'courseId' },
      { type: 'filter', path: 'metadataHash' },
    ],
  };
}

@Injectable()
export class CourseIndexService {
  constructor(
    @InjectModel(CourseKnowledge.name)
    private readonly knowledge: Model<CourseKnowledge>,
    private readonly catalog: CourseCatalogService,
    private readonly provider: RagProvider,
  ) {}

  private collection() {
    const db = this.knowledge.db.db;
    if (!db) throw new Error('RAG_DATABASE_UNAVAILABLE');
    return db.collection(this.knowledge.collection.name);
  }

  private async ensureVectorIndex(space: EmbeddingSpace) {
    const collection = this.collection();
    const definition = vectorIndexDefinition(space.dimensions);
    const [existing] = (await collection
      .listSearchIndexes(COURSE_VECTOR_INDEX)
      .toArray()) as SearchIndex[];
    if (existing && existing.type !== 'vectorSearch')
      throw new Error('RAG_INDEX_NAME_CONFLICT');
    const matches = (index: SearchIndex | undefined) =>
      index?.latestDefinition?.fields?.length === definition.fields.length &&
      definition.fields.every((field) =>
        index?.latestDefinition?.fields?.some(
          (candidate: Record<string, unknown>) =>
            Object.entries(field).every(
              ([key, value]) => candidate[key] === value,
            ),
        ),
      );
    if (!existing) {
      await collection.createSearchIndex({
        name: COURSE_VECTOR_INDEX,
        type: 'vectorSearch',
        definition,
      });
      console.log(JSON.stringify({ event: 'rag-vector-index-building' }));
    } else if (!matches(existing)) {
      await collection.updateSearchIndex(COURSE_VECTOR_INDEX, definition);
      console.log(JSON.stringify({ event: 'rag-vector-index-updating' }));
    }
    const deadline = Date.now() + 300_000;
    while (Date.now() < deadline) {
      const [index] = (await collection
        .listSearchIndexes(COURSE_VECTOR_INDEX)
        .toArray()) as SearchIndex[];
      if (index?.status === 'FAILED')
        throw new Error('RAG_VECTOR_INDEX_FAILED');
      if (index?.queryable && index.status === 'READY' && matches(index))
        return;
      await delay(5000);
    }
    throw new Error('RAG_VECTOR_INDEX_NOT_READY');
  }

  async reindex() {
    const sources = await this.catalog.approvedSources();
    const ids = sources.map((s) => new Types.ObjectId(s.metadata.courseId));
    await this.knowledge.createCollection();
    await this.knowledge.collection.createIndex(
      { courseId: 1 },
      { unique: true },
    );
    const { deletedCount: pruned } = await this.knowledge.deleteMany({
      courseId: { $nin: ids },
    });
    const space = await this.provider.describe();
    const existing = await this.knowledge
      .find({ courseId: { $in: ids } })
      .lean();
    const changed = sources.filter(
      (source) =>
        !existing.some(
          (item) =>
            String(item.courseId) === source.metadata.courseId &&
            item.metadataHash === source.metadataHash &&
            item.text === source.text &&
            item.spaceKey === space.key &&
            item.dimensions === space.dimensions,
        ),
    );
    if (changed.length) {
      const result = await this.provider.embed(changed.map((s) => s.text));
      if (
        result.space.key !== space.key ||
        result.space.dimensions !== space.dimensions
      )
        throw new Error('RAG_EMBEDDING_SPACE_CHANGED');
      const current = await this.catalog.approvedSources();
      for (const [i, source] of changed.entries()) {
        if (
          !current.some(
            (s) =>
              s.metadata.courseId === source.metadata.courseId &&
              s.metadataHash === source.metadataHash,
          )
        )
          throw new Error('RAG_SOURCE_CHANGED_DURING_INDEXING');
        const vector = result.vectors[i];
        if (
          result.vectors.length !== changed.length ||
          vector?.length !== space.dimensions ||
          !vector.every(Number.isFinite) ||
          !vector.some((n) => n !== 0)
        )
          throw new Error('RAG_INVALID_EMBEDDING');
      }
      await this.knowledge.bulkWrite(
        changed.map((source, i) => ({
          updateOne: {
            filter: { courseId: new Types.ObjectId(source.metadata.courseId) },
            update: {
              $set: {
                courseId: new Types.ObjectId(source.metadata.courseId),
                metadataHash: source.metadataHash,
                text: source.text,
                embedding: result.vectors[i],
                spaceKey: space.key,
                dimensions: space.dimensions,
              },
            },
            upsert: true,
          },
        })),
      );
    }
    await this.ensureVectorIndex(space);
    return {
      indexed: changed.length,
      unchanged: sources.length - changed.length,
      pruned,
      dimensions: space.dimensions,
      spaceKey: space.key,
      index: COURSE_VECTOR_INDEX,
      status: 'READY',
    };
  }
}
