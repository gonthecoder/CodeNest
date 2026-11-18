import { Types } from 'mongoose';
import { CourseCatalogService } from './services/course-catalog.service';
import {
  COURSE_VECTOR_INDEX,
  CourseIndexService,
  vectorIndexDefinition,
} from './services/course-index.service';

const courseId = '1'.repeat(24);
const source = {
  metadata: { courseId },
  metadataHash: 'a'.repeat(64),
  text: 'Public metadata',
};
const space = { key: 'test/model@digest/2', dimensions: 2 };
const readyIndex = {
  name: COURSE_VECTOR_INDEX,
  type: 'vectorSearch',
  status: 'READY',
  queryable: true,
  latestDefinition: vectorIndexDefinition(2),
};

function fixture() {
  const native = {
    listSearchIndexes: jest
      .fn()
      .mockImplementation(() => ({ toArray: async () => [readyIndex] })),
    createSearchIndex: jest.fn(),
    updateSearchIndex: jest.fn(),
  };
  const knowledge = {
    db: { db: { collection: () => native } },
    collection: { name: 'courseknowledges', createIndex: jest.fn() },
    createCollection: jest.fn(),
    deleteMany: jest.fn().mockResolvedValue({ deletedCount: 0 }),
    find: jest.fn().mockReturnValue({ lean: async () => [] }),
    bulkWrite: jest.fn(),
  };
  const catalog = { approvedSources: jest.fn().mockResolvedValue([source]) };
  const provider = {
    describe: jest.fn().mockResolvedValue(space),
    embed: jest.fn().mockResolvedValue({ space, vectors: [[1, 0]] }),
  };
  const service = new CourseIndexService(
    knowledge as never,
    catalog as unknown as CourseCatalogService,
    provider as never,
  );
  return { native, knowledge, catalog, provider, service };
}

describe('derived course vector indexing', () => {
  it('upserts reviewed public metadata only and never touches source course collections', async () => {
    const f = fixture();
    expect(await f.service.reindex()).toMatchObject({
      indexed: 1,
      unchanged: 0,
      pruned: 0,
      status: 'READY',
    });
    const op = f.knowledge.bulkWrite.mock.calls[0][0][0].updateOne;
    expect(op.filter).toEqual({ courseId: new Types.ObjectId(courseId) });
    expect(op).toMatchObject({
      upsert: true,
      update: {
        $set: {
          metadataHash: source.metadataHash,
          text: source.text,
          embedding: [1, 0],
          spaceKey: space.key,
          dimensions: 2,
        },
      },
    });
    expect(f.knowledge.deleteMany).toHaveBeenCalledWith({
      courseId: { $nin: [new Types.ObjectId(courseId)] },
    });
  });

  it('skips unchanged embeddings but refreshes metadata, text recipe or model-space changes', async () => {
    const f = fixture();
    const stored = {
      courseId: new Types.ObjectId(courseId),
      metadataHash: source.metadataHash,
      text: source.text,
      spaceKey: space.key,
      dimensions: 2,
    };
    f.knowledge.find.mockReturnValue({ lean: async () => [stored] });
    expect(await f.service.reindex()).toMatchObject({
      indexed: 0,
      unchanged: 1,
    });
    expect(f.provider.embed).not.toHaveBeenCalled();
    for (const change of [
      { metadataHash: 'b'.repeat(64) },
      { text: 'Old text recipe' },
      { spaceKey: 'old-model' },
      { dimensions: 3 },
    ]) {
      f.knowledge.find.mockReturnValue({
        lean: async () => [{ ...stored, ...change }],
      });
      expect((await f.service.reindex()).indexed).toBe(1);
    }
    expect(f.provider.embed).toHaveBeenCalledTimes(4);
  });

  it('prunes only derived entries when sources are withdrawn; keeps valid vectors if inference fails', async () => {
    const f = fixture();
    f.provider.describe.mockRejectedValueOnce(new Error('offline'));
    await expect(f.service.reindex()).rejects.toThrow('offline');
    expect(f.knowledge.bulkWrite).not.toHaveBeenCalled();
    f.catalog.approvedSources.mockResolvedValue([]);
    f.knowledge.deleteMany.mockResolvedValue({ deletedCount: 1 });
    expect((await f.service.reindex()).pruned).toBe(1);
    expect(f.knowledge.deleteMany).toHaveBeenLastCalledWith({
      courseId: { $nin: [] },
    });
  });

  it('does not write if approval or embedding identity changes mid-job', async () => {
    const f = fixture();
    f.catalog.approvedSources
      .mockResolvedValueOnce([source])
      .mockResolvedValueOnce([]);
    await expect(f.service.reindex()).rejects.toThrow(
      'RAG_SOURCE_CHANGED_DURING_INDEXING',
    );
    expect(f.knowledge.bulkWrite).not.toHaveBeenCalled();
    f.provider.embed.mockResolvedValueOnce({
      space: { key: 'different', dimensions: 2 },
      vectors: [[1, 0]],
    });
    await expect(f.service.reindex()).rejects.toThrow(
      'RAG_EMBEDDING_SPACE_CHANGED',
    );
    expect(f.knowledge.bulkWrite).not.toHaveBeenCalled();
  });

  it('rejects invalid vectors before persisting any part of a batch', async () => {
    const f = fixture();
    f.provider.embed.mockResolvedValueOnce({ space, vectors: [[0, 0]] });
    await expect(f.service.reindex()).rejects.toThrow('RAG_INVALID_EMBEDDING');
    expect(f.knowledge.bulkWrite).not.toHaveBeenCalled();
  });

  it('creates its named vector index or updates dimensions without touching other indexes', async () => {
    const f = fixture();
    f.native.listSearchIndexes.mockReturnValueOnce({ toArray: async () => [] });
    await f.service.reindex();
    expect(f.native.createSearchIndex).toHaveBeenCalledWith({
      name: COURSE_VECTOR_INDEX,
      type: 'vectorSearch',
      definition: vectorIndexDefinition(2),
    });
    f.native.listSearchIndexes.mockReturnValueOnce({
      toArray: async () => [
        { ...readyIndex, latestDefinition: vectorIndexDefinition(3) },
      ],
    });
    await f.service.reindex();
    expect(f.native.updateSearchIndex).toHaveBeenCalledWith(
      COURSE_VECTOR_INDEX,
      vectorIndexDefinition(2),
    );
    expect(
      f.native.listSearchIndexes.mock.calls.every(
        ([name]) => name === COURSE_VECTOR_INDEX,
      ),
    ).toBe(true);
  });
});
