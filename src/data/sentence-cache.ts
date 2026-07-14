import { normalizeTopic } from '../api/tatoeba';
import type { SentenceRecord } from '../domain/exercise';

const CACHE_KEY = 'antweet:last-search';
const CACHE_VERSION = 1;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

interface CachedSearch {
  version: number;
  topic: string;
  savedAt: number;
  sentences: SentenceRecord[];
}

export class SentenceCache {
  constructor(private readonly storage: Storage | null = getDefaultStorage()) {}

  save(topic: string, sentences: SentenceRecord[]): void {
    if (!this.storage || sentences.length === 0) return;

    const value: CachedSearch = {
      version: CACHE_VERSION,
      topic: normalizeTopic(topic).toLocaleLowerCase('en'),
      savedAt: Date.now(),
      sentences,
    };

    try {
      this.storage.setItem(CACHE_KEY, JSON.stringify(value));
    } catch {
      // Storage can be unavailable in privacy modes; the live app still works without caching.
    }
  }

  load(topic: string): SentenceRecord[] | null {
    if (!this.storage) return null;

    try {
      const rawValue = this.storage.getItem(CACHE_KEY);
      if (!rawValue) return null;

      const value = JSON.parse(rawValue) as Partial<CachedSearch>;
      const normalizedTopic = normalizeTopic(topic).toLocaleLowerCase('en');

      if (
        value.version !== CACHE_VERSION ||
        value.topic !== normalizedTopic ||
        typeof value.savedAt !== 'number' ||
        Date.now() - value.savedAt > MAX_AGE_MS ||
        !Array.isArray(value.sentences)
      ) {
        return null;
      }

      return value.sentences.filter(isSentenceRecord);
    } catch {
      return null;
    }
  }
}

function getDefaultStorage(): Storage | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

function isSentenceRecord(value: unknown): value is SentenceRecord {
  if (typeof value !== 'object' || value === null) return false;

  const sentence = value as Partial<SentenceRecord>;
  return (
    typeof sentence.id === 'number' &&
    typeof sentence.text === 'string' &&
    (typeof sentence.owner === 'string' || sentence.owner === null) &&
    typeof sentence.license === 'string' &&
    typeof sentence.url === 'string'
  );
}
