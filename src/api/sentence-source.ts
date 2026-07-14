import type { Article, SentenceRecord } from '../domain/exercise';

export interface SentenceSearchOptions {
  article?: Article;
  count?: number;
  signal?: AbortSignal;
}

export interface SentenceSearchResult {
  sentences: SentenceRecord[];
  exhausted: boolean;
}

export interface SentenceSource {
  search(topic: string, options?: SentenceSearchOptions): Promise<SentenceSearchResult>;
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
