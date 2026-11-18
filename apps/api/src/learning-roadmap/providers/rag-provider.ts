export type EmbeddingSpace = { key: string; dimensions: number };
export type Embeddings = { space: EmbeddingSpace; vectors: number[][] };
export type RagMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

export class RagProviderError extends Error {
  constructor(readonly code: 'UNAVAILABLE' | 'INVALID_RESPONSE' | 'BUSY') {
    super(code);
    this.name = 'RagProviderError';
  }
}

// The rest of RAG depends on this port, never on an Ollama HTTP response.
export abstract class RagProvider {
  abstract describe(): Promise<EmbeddingSpace>;
  abstract embed(texts: string[]): Promise<Embeddings>;
  abstract generate(
    messages: RagMessage[],
    schema: object,
    signal?: AbortSignal,
  ): Promise<unknown>;
}
