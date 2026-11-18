import { ConfigService } from '@nestjs/config';
import { OllamaProvider } from './providers/ollama.provider';
import { RagProviderError } from './providers/rag-provider';

const digest = 'a'.repeat(64);
const tags = (extra = {}) => ({
  models: [
    { name: 'qwen3-embedding:0.6b', digest, ...extra },
    { name: 'qwen3:4b-instruct-2507-q4_K_M', digest, ...extra },
  ],
});
const vector = () => Array.from({ length: 1024 }, (_, i) => (i === 0 ? 1 : 0));
const json = (body: unknown) => new Response(JSON.stringify(body));

describe('local Ollama adapter', () => {
  let fetchMock: jest.SpiedFunction<typeof fetch>;
  let provider: OllamaProvider;
  beforeEach(() => {
    fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('Unexpected mocked request'));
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
    fetchMock
      .mockResolvedValueOnce(json(tags()))
      .mockResolvedValueOnce(json({}))
      .mockResolvedValueOnce(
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
    const body = JSON.parse(String(fetchMock.mock.calls[2][1]?.body));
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
      .mockResolvedValueOnce(json({}))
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

  it.each(
    [[], ['   '], Array(17).fill('metadata')].map((texts) => ({ texts })),
  )(
    'rejects an empty, blank or oversized embedding batch before connecting',
    async ({ texts }) => {
      await expect(provider.embed(texts)).rejects.toEqual(
        new RagProviderError('INVALID_RESPONSE'),
      );
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each(
    [
      [],
      [{ role: 'tool', content: 'untrusted role' }],
      [{ role: 'user', content: 12 }],
      Array(21).fill({ role: 'user', content: 'hello' }),
      [{ role: 'user', content: 'x'.repeat(16001) }],
    ].map((messages) => ({ messages })),
  )(
    'rejects invalid generation inputs before connecting',
    async ({ messages }) => {
      await expect(
        provider.generate(
          messages as Parameters<OllamaProvider['generate']>[0],
          {},
        ),
      ).rejects.toEqual(new RagProviderError('INVALID_RESPONSE'));
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    { remote_host: 'https://untrusted.example.test' },
    { remote_model: 'cloud-model' },
  ])(
    'rejects remote inference markers even after local model discovery',
    async (remote) => {
      fetchMock
        .mockResolvedValueOnce(json(tags()))
        .mockResolvedValueOnce(json({ embeddings: [vector()], ...remote }));
      await expect(provider.embed(['metadata'])).rejects.toEqual(
        new RagProviderError('INVALID_RESPONSE'),
      );
      fetchMock
        .mockResolvedValueOnce(json(tags()))
        .mockResolvedValueOnce(json({}))
        .mockResolvedValueOnce(
          json({
            done: true,
            done_reason: 'stop',
            message: { role: 'assistant', content: '{"ok":true}' },
            ...remote,
          }),
        );
      await expect(
        provider.generate([{ role: 'user', content: 'reply' }], {}),
      ).rejects.toEqual(new RagProviderError('INVALID_RESPONSE'));
    },
  );

  it('cancels an oversized response stream before parsing and releases inference capacity', async () => {
    const cancel = jest.fn();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(2_000_001));
      },
      cancel,
    });
    fetchMock.mockResolvedValueOnce(new Response(body));
    await expect(provider.describe()).rejects.toEqual(
      new RagProviderError('INVALID_RESPONSE'),
    );
    expect(cancel).toHaveBeenCalledTimes(1);
    fetchMock.mockResolvedValueOnce(json(tags()));
    await expect(provider.describe()).resolves.toHaveProperty(
      'dimensions',
      1024,
    );
  });

  it('cancels unsuccessful upstream bodies and never exposes their error text', async () => {
    const cancel = jest.fn();
    fetchMock.mockResolvedValueOnce(
      new Response(new ReadableStream({ cancel }), { status: 503 }),
    );
    await expect(provider.describe()).rejects.toEqual(
      new RagProviderError('UNAVAILABLE'),
    );
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('uses one operation deadline across model discovery and inference, then frees the lock on abort', async () => {
    const deadline = new AbortController();
    const timeout = jest
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValueOnce(deadline.signal);
    fetchMock
      .mockResolvedValueOnce(json(tags()))
      .mockResolvedValueOnce(json({}))
      .mockImplementationOnce(
        async (_input, options) =>
          new Promise<Response>((_resolve, reject) => {
            options?.signal?.addEventListener('abort', () =>
              reject(options.signal?.reason),
            );
          }),
      );
    const pending = provider.generate([{ role: 'user', content: 'reply' }], {});
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(timeout).toHaveBeenCalledWith(90_000);
    expect(fetchMock.mock.calls).toHaveLength(3);
    expect(
      fetchMock.mock.calls.every(
        ([, options]) => options?.signal === deadline.signal,
      ),
    ).toBe(true);
    await expect(provider.describe()).rejects.toEqual(
      new RagProviderError('BUSY'),
    );
    deadline.abort(new DOMException('private timeout detail', 'TimeoutError'));
    await expect(pending).rejects.toEqual(new RagProviderError('UNAVAILABLE'));
    fetchMock.mockResolvedValueOnce(json(tags()));
    await expect(provider.describe()).resolves.toHaveProperty(
      'dimensions',
      1024,
    );
  });

  it('rejects an already-aborted generation without connecting and leaves inference available', async () => {
    const cancelled = AbortSignal.abort(
      new DOMException('private cancellation', 'AbortError'),
    );
    await expect(
      provider.generate([{ role: 'user', content: 'reply' }], {}, cancelled),
    ).rejects.toEqual(new RagProviderError('UNAVAILABLE'));
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(json(tags()));
    await expect(provider.describe()).resolves.toHaveProperty(
      'dimensions',
      1024,
    );
  });

  it.each(['show', 'chat'])(
    'forwards in-flight external cancellation during %s and releases the BUSY lock',
    async (stage) => {
      const cancelled = new AbortController();
      fetchMock.mockResolvedValueOnce(json(tags()));
      if (stage === 'chat') fetchMock.mockResolvedValueOnce(json({}));
      fetchMock.mockImplementationOnce(
        async (_input, options) =>
          new Promise<Response>((_resolve, reject) => {
            options?.signal?.addEventListener('abort', () =>
              reject(options.signal?.reason),
            );
          }),
      );
      const pending = provider.generate(
        [{ role: 'user', content: 'reply' }],
        {},
        cancelled.signal,
      );
      await new Promise<void>((resolve) => setImmediate(resolve));
      const last = fetchMock.mock.calls.at(-1)!;
      expect(last[1]?.signal).toBe(fetchMock.mock.calls[0][1]?.signal);
      expect(last[1]?.signal).not.toBe(cancelled.signal);
      await expect(provider.describe()).rejects.toEqual(
        new RagProviderError('BUSY'),
      );
      cancelled.abort(new DOMException('private cancellation', 'AbortError'));
      await expect(pending).rejects.toEqual(
        new RagProviderError('UNAVAILABLE'),
      );
      expect(last[1]?.signal?.aborted).toBe(true);
      expect(String(last[0])).toMatch(new RegExp(`/api/${stage}$`));
      fetchMock.mockResolvedValueOnce(json(tags()));
      await expect(provider.describe()).resolves.toHaveProperty(
        'dimensions',
        1024,
      );
    },
  );

  it('does not reset a shared generation deadline when a correction starts after the first call', async () => {
    jest.useFakeTimers();
    try {
      const shared = new AbortController();
      setTimeout(
        () => shared.abort(new DOMException('shared deadline', 'TimeoutError')),
        90_000,
      );
      const completed = () =>
        json({
          done: true,
          done_reason: 'stop',
          message: { role: 'assistant', content: '{"ok":true}' },
        });
      fetchMock
        .mockResolvedValueOnce(json(tags()))
        .mockResolvedValueOnce(json({}))
        .mockImplementationOnce(
          async () =>
            new Promise<Response>((resolve) => {
              setTimeout(() => resolve(completed()), 80_000);
            }),
        );
      const first = provider.generate(
        [{ role: 'user', content: 'first' }],
        {},
        shared.signal,
      );
      await jest.advanceTimersByTimeAsync(80_000);
      await expect(first).resolves.toEqual({ ok: true });

      fetchMock
        .mockResolvedValueOnce(json(tags()))
        .mockResolvedValueOnce(json({}))
        .mockImplementationOnce(
          async (_input, options) =>
            new Promise<Response>((_resolve, reject) => {
              options?.signal?.addEventListener('abort', () =>
                reject(options.signal?.reason),
              );
            }),
        );
      let settled = false;
      const correction = provider.generate(
        [{ role: 'user', content: 'correction' }],
        {},
        shared.signal,
      );
      const outcome = correction.then(
        (value) => {
          settled = true;
          return value;
        },
        (error: unknown) => {
          settled = true;
          return error;
        },
      );
      await jest.advanceTimersByTimeAsync(9_999);
      expect(settled).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      expect(await outcome).toEqual(new RagProviderError('UNAVAILABLE'));
      expect(shared.signal.aborted).toBe(true);
      expect(fetchMock.mock.calls[5][1]?.signal?.aborted).toBe(true);
    } finally {
      jest.clearAllTimers();
      jest.useRealTimers();
    }
  });

  it.each(
    [[true], [], ['low', 'medium', 'high']].map((values) => ({ values })),
  )(
    'rejects a thinking-only generation model before chat: %p',
    async ({ values }) => {
      const name = 'custom-local-model:latest';
      const local = new OllamaProvider(
        new ConfigService({ RAG_GENERATION_MODEL: name }),
      );
      fetchMock
        .mockResolvedValueOnce(json({ models: [{ name, digest }] }))
        .mockResolvedValueOnce(json({ thinking: { values } }));
      await expect(
        local.generate([{ role: 'user', content: 'reply' }], {}),
      ).rejects.toEqual(new RagProviderError('UNAVAILABLE'));
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(String(fetchMock.mock.calls[1][0])).toMatch(/\/api\/show$/);
      expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({
        model: name,
      });
    },
  );

  it.each([
    {},
    { thinking: null },
    { thinking: {} },
    { thinking: { values: [false] } },
    { thinking: { values: [true, false], default: true } },
  ])(
    'supports explicitly non-thinking models and legacy omitted capability metadata: %p',
    async (details) => {
      fetchMock
        .mockResolvedValueOnce(json(tags()))
        .mockResolvedValueOnce(json(details))
        .mockResolvedValueOnce(
          json({
            done: true,
            done_reason: 'stop',
            message: { role: 'assistant', content: '{"ok":true}' },
          }),
        );
      await expect(
        provider.generate([{ role: 'user', content: 'reply' }], {}),
      ).resolves.toEqual({ ok: true });
      expect(String(fetchMock.mock.calls[2][0])).toMatch(/\/api\/chat$/);
      expect(JSON.parse(String(fetchMock.mock.calls[2][1]?.body)).think).toBe(
        false,
      );
    },
  );

  it.each([
    { remote_model: 'cloud-model' },
    { remote_host: 'https://untrusted.example.test' },
  ])(
    'rejects remote markers in model details before chat: %p',
    async (details) => {
      fetchMock
        .mockResolvedValueOnce(json(tags()))
        .mockResolvedValueOnce(json(details));
      await expect(
        provider.generate([{ role: 'user', content: 'reply' }], {}),
      ).rejects.toEqual(new RagProviderError('UNAVAILABLE'));
      expect(fetchMock).toHaveBeenCalledTimes(2);
    },
  );

  it('does not coerce a string false capability into permission to infer', async () => {
    fetchMock
      .mockResolvedValueOnce(json(tags()))
      .mockResolvedValueOnce(json({ thinking: { values: [true, 'false'] } }));
    await expect(
      provider.generate([{ role: 'user', content: 'reply' }], {}),
    ).rejects.toEqual(new RagProviderError('UNAVAILABLE'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('rejects malformed thinking metadata before chat', async () => {
    fetchMock
      .mockResolvedValueOnce(json(tags()))
      .mockResolvedValueOnce(json({ thinking: { values: [{ false: true }] } }));
    await expect(
      provider.generate([{ role: 'user', content: 'reply' }], {}),
    ).rejects.toEqual(new RagProviderError('INVALID_RESPONSE'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
