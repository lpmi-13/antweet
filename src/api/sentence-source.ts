import type { SentenceRecord } from '../domain/exercise';

export interface SentenceSearchOptions {
  count?: number;
  signal?: AbortSignal;
}

export interface SentenceSource {
  search(topic: string, options?: SentenceSearchOptions): Promise<SentenceRecord[]>;
}

export class SentenceSourceError extends Error {
  constructor(
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'SentenceSourceError';
  }
}
