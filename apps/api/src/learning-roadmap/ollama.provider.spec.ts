import { ConfigService } from '@nestjs/config';
import { OllamaProvider } from './ollama.provider';
import { RagProviderError } from './rag-provider';

const digest = 'a'.repeat(64);
const tags = (extra = {}) => ({
  models: [
    { name: 'qwen3-embedding:0.6b', digest, ...extra },
    { name: 'qwen3:4b', digest, ...extra },
  ],
});
const vector = () => Array.from({ length: 1024 }, (_, i) => (i === 0 ? 1 : 0));
const json = (body: unknown) => new Response(JSON.stringify(body));

describe('local Ollama adapter', () => {
  let fetchMock: jest.SpiedFunction<typeof fetch>;
  let provider: OllamaProvider;
  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
    provider = new OllamaProvider(new ConfigService({}));
  });
  afterEach(() => jest.restoreAllMocks());

  it('pins vectors to the model digest and disables silent truncation', async () => {
    fetchMock
      .mockResolvedValueOnce(json(tags()))
      .mockResolvedValueOnce(json({ embeddings: [vector()] }))
      .mockResolvedValueOnce(json(tags()));
    expect(await provider.embed(['Public course metadata'])).toEqual({
      space: {
        key: `ollama/qwen3-embedding:0.6b@${digest}/1024`,
        dimensions: 1024,
      },
      vectors: [vector()],
    });
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual(
      expect.objectContaining({
        truncate: false,
        dimensions: 1024,
        keep_alive: 0,
      }),
    );
    expect(fetchMock.mock.calls[1][1]?.redirect).toBe('error');
    expect(fetchMock.mock.calls[1][1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    { embeddings: [Array(768).fill(1)] },
    { embeddings: [Array(1024).fill(0)] },
    { embeddings: [vector(), vector()] },
    { embeddings: [[null]] },
  ])('rejects malformed, zero or mismatched embeddings', async (body) => {
    fetchMock
      .mockResolvedValueOnce(json(tags()))
      .mockResolvedValueOnce(json(body));
    await expect(provider.embed(['metadata'])).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('rejects a model tag replaced during inference', async () => {
    fetchMock
      .mockResolvedValueOnce(json(tags()))
      .mockResolvedValueOnce(json({ embeddings: [vector()] }))
      .mockResolvedValueOnce(
        json({
          models: [{ name: 'qwen3-embedding:0.6b', digest: 'b'.repeat(64) }],
        }),
      );
    await expect(provider.embed(['metadata'])).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it.each([
    { remote_host: 'https://example.test' },
    { remote_model: 'qwen-cloud' },
  ])('never sends inference to cloud models', async (extra) => {
    fetchMock.mockResolvedValueOnce(json(tags(extra)));
    await expect(provider.embed(['metadata'])).rejects.toMatchObject({
      code: 'UNAVAILABLE',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    'https://example.test',
    'http://user:pass@localhost:11434',
    'http://localhost:11434/proxy',
    'file:///tmp/model',
  ])(
    'rejects non-local or ambiguous endpoints before any network call',
    async (url) => {
      const local = new OllamaProvider(
        new ConfigService({ RAG_BASE_URL: url }),
      );
      await expect(local.describe()).rejects.toMatchObject({
        code: 'UNAVAILABLE',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('returns structured data and discards model thinking', async () => {
    fetchMock.mockResolvedValueOnce(json(tags())).mockResolvedValueOnce(
      json({
        done: true,
        done_reason: 'stop',
        message: {
          role: 'assistant',
          content: '{"ok":true}',
          thinking: 'hidden',
        },
      }),
    );
    expect(
      await provider.generate([{ role: 'user', content: 'Reply with ok.' }], {
        type: 'object',
      }),
    ).toEqual({ ok: true });
    const body = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(body).toMatchObject({
      stream: false,
      think: false,
      truncate: false,
      shift: false,
      options: { num_ctx: 4096 },
    });
  });

  it.each([
    {
      done: true,
      done_reason: 'length',
      message: { role: 'assistant', content: '{}' },
    },
    {
      done: true,
      done_reason: 'stop',
      message: { role: 'assistant', content: 'not JSON' },
    },
    {
      done: false,
      done_reason: 'stop',
      message: { role: 'assistant', content: '{}' },
    },
  ])('rejects incomplete or invalid generation', async (response) => {
    fetchMock
      .mockResolvedValueOnce(json(tags()))
      .mockResolvedValueOnce(json(response));
    await expect(
      provider.generate([{ role: 'user', content: 'test' }], {}),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('bounds input and prevents simultaneous GPU inference; releases the lock after failure', async () => {
    await expect(provider.embed(['x'.repeat(4001)])).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    let reject!: (error: Error) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail;
        }),
    );
    const pending = provider.embed(['metadata']);
    await expect(provider.describe()).rejects.toMatchObject({ code: 'BUSY' });
    reject(new Error('secret internal error'));
    await expect(pending).rejects.toEqual(new RagProviderError('UNAVAILABLE'));
    fetchMock.mockResolvedValueOnce(json(tags()));
    await expect(provider.describe()).resolves.toHaveProperty(
      'dimensions',
      1024,
    );
  });

  it('maps timeout/network errors to a safe provider error', async () => {
    fetchMock.mockRejectedValueOnce(
      new DOMException('private address', 'TimeoutError'),
    );
    await expect(provider.embed(['metadata'])).rejects.toEqual(
      new RagProviderError('UNAVAILABLE'),
    );
  });
});
