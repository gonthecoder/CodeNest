import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import {
  EmbeddingSpace,
  RagMessage,
  RagProvider,
  RagProviderError,
} from './rag-provider';

const tagsSchema = z.object({
  models: z.array(
    z.object({
      name: z.string(),
      digest: z.string().regex(/^[a-f\d]{64}$/i),
      remote_model: z.string().optional(),
      remote_host: z.string().optional(),
    }),
  ),
});
const vectorSchema = z.array(z.number().finite()).length(1024);
const embeddingsSchema = z.object({
  embeddings: z.array(vectorSchema).min(1).max(16),
  remote_model: z.string().optional(),
  remote_host: z.string().optional(),
});
const chatSchema = z.object({
  done: z.literal(true),
  done_reason: z.literal('stop'),
  message: z.object({
    role: z.literal('assistant'),
    content: z.string().min(1).max(20000),
  }),
  remote_model: z.string().optional(),
  remote_host: z.string().optional(),
});
const showSchema = z.object({
  thinking: z
    .object({ values: z.array(z.union([z.boolean(), z.string()])).optional() })
    .nullish(),
  remote_model: z.string().optional(),
  remote_host: z.string().optional(),
});

@Injectable()
export class OllamaProvider extends RagProvider {
  private busy = false;

  constructor(private readonly config: ConfigService) {
    super();
  }

  private settings() {
    try {
      const url = new URL(
        this.config.get<string>('RAG_BASE_URL') || 'http://127.0.0.1:11434',
      );
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        url.pathname !== '/'
      )
        throw new Error();
      return {
        base: url.origin,
        embedding:
          this.config.get<string>('RAG_EMBEDDING_MODEL') ||
          'qwen3-embedding:0.6b',
        generation:
          this.config.get<string>('RAG_GENERATION_MODEL') ||
          'qwen3:4b-instruct-2507-q4_K_M',
      };
    } catch {
      throw new RagProviderError('UNAVAILABLE');
    }
  }

  private async request(
    path: string,
    signal: AbortSignal,
    body?: object,
  ): Promise<unknown> {
    const response = await fetch(this.settings().base + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal,
      redirect: 'error',
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new RagProviderError('UNAVAILABLE');
    }
    // Reject an unexpectedly large upstream response before parsing it.
    const reader = response.body?.getReader();
    if (!reader) throw new RagProviderError('INVALID_RESPONSE');
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 2_000_000) throw new RagProviderError('INVALID_RESPONSE');
        chunks.push(value);
      }
    } finally {
      await reader.cancel();
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  }

  private async localModel(name: string, signal: AbortSignal) {
    const { models } = tagsSchema.parse(
      await this.request('/api/tags', signal),
    );
    const model = models.find((item) => item.name === name);
    if (
      !model ||
      model.remote_model ||
      model.remote_host ||
      /:cloud\b/i.test(name)
    )
      throw new RagProviderError('UNAVAILABLE');
    return model;
  }

  private async run<T>(
    work: (signal: AbortSignal) => Promise<T>,
    externalSignal?: AbortSignal,
  ): Promise<T> {
    if (this.busy) throw new RagProviderError('BUSY');
    this.busy = true;
    try {
      const deadline = AbortSignal.timeout(90_000);
      const signal = externalSignal
        ? AbortSignal.any([deadline, externalSignal])
        : deadline;
      signal.throwIfAborted();
      const result = await work(signal);
      signal.throwIfAborted();
      return result;
    } catch (error) {
      if (error instanceof RagProviderError) throw error;
      throw new RagProviderError(
        error instanceof z.ZodError || error instanceof SyntaxError
          ? 'INVALID_RESPONSE'
          : 'UNAVAILABLE',
      );
    } finally {
      this.busy = false;
    }
  }

  private space(name: string, digest: string): EmbeddingSpace {
    return { key: `ollama/${name}@${digest}/1024`, dimensions: 1024 };
  }

  describe() {
    return this.run(async (signal) => {
      const name = this.settings().embedding;
      const model = await this.localModel(name, signal);
      return this.space(name, model.digest);
    });
  }

  embed(texts: string[]) {
    return this.run(async (signal) => {
      if (
        !texts.length ||
        texts.length > 16 ||
        texts.some((s) => typeof s !== 'string' || !s.trim() || s.length > 4000)
      )
        throw new RagProviderError('INVALID_RESPONSE');
      const name = this.settings().embedding;
      const model = await this.localModel(name, signal);
      const result = embeddingsSchema.parse(
        await this.request('/api/embed', signal, {
          model: name,
          input: texts,
          dimensions: 1024,
          truncate: false,
          keep_alive: 0,
          options: { num_ctx: 4096 },
        }),
      );
      const { embeddings } = result;
      if (
        result.remote_model ||
        result.remote_host ||
        embeddings.length !== texts.length ||
        embeddings.some((v) => !v.some((n) => n !== 0))
      )
        throw new RagProviderError('INVALID_RESPONSE');
      if ((await this.localModel(name, signal)).digest !== model.digest)
        throw new RagProviderError('INVALID_RESPONSE');
      return { space: this.space(name, model.digest), vectors: embeddings };
    });
  }

  generate(
    messages: RagMessage[],
    schema: object,
    externalSignal?: AbortSignal,
  ) {
    return this.run(async (signal) => {
      if (
        !messages.length ||
        messages.length > 20 ||
        messages.some(
          (m) =>
            !['system', 'user', 'assistant'].includes(m.role) ||
            typeof m.content !== 'string',
        ) ||
        messages.reduce((n, m) => n + m.content.length, 0) > 16000
      )
        throw new RagProviderError('INVALID_RESPONSE');
      const name = this.settings().generation;
      await this.localModel(name, signal);
      const details = showSchema.parse(
        await this.request('/api/show', signal, { model: name }),
      );
      // A model that cannot disable thinking cannot honor this bounded JSON-only request.
      if (
        details.remote_model ||
        details.remote_host ||
        (details.thinking?.values && !details.thinking.values.includes(false))
      )
        throw new RagProviderError('UNAVAILABLE');
      const response = chatSchema.parse(
        await this.request('/api/chat', signal, {
          model: name,
          messages,
          format: schema,
          stream: false,
          think: false,
          truncate: false,
          shift: false,
          keep_alive: '5m',
          options: { temperature: 0, num_ctx: 4096, num_predict: 900 },
        }),
      );
      if (response.remote_model || response.remote_host)
        throw new RagProviderError('INVALID_RESPONSE');
      return JSON.parse(response.message.content) as unknown;
    }, externalSignal);
  }
}
