import { hasArticle, type Article, type SentenceRecord } from '../domain/exercise';
import {
  SentenceSourceError,
  type SentenceSearchOptions,
  type SentenceSearchResult,
  type SentenceSource,
} from './sentence-source';

const API_ORIGIN = 'https://api.tatoeba.org';
const SEARCH_PATH = '/v1/sentences';
const MAX_PAGES = 3;

interface TatoebaSentence {
  id: number;
  text: string;
  owner: string | null;
  license: string;
}

interface TatoebaPayload {
  data: TatoebaSentence[];
  paging: {
    hasNext: boolean;
    next: string | null;
  };
}

type Fetcher = typeof fetch;

export function normalizeTopic(input: string): string {
  const tokens = input
    .normalize('NFKC')
    .replaceAll('’', "'")
    .match(/[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*/gu);

  return (tokens ?? []).slice(0, 8).join(' ').slice(0, 80).trim();
}

export function buildTatoebaSearchUrl(topic: string, count = 5, article?: Article): URL {
  const normalizedTopic = normalizeTopic(topic);

  if (!normalizedTopic) {
    throw new RangeError('Enter a topic containing at least one letter or number.');
  }

  const requestedCount = Math.min(Math.max(Math.trunc(count), 1), 40);
  const url = new URL(SEARCH_PATH, API_ORIGIN);
  url.search = new URLSearchParams({
    lang: 'eng',
    q: `${normalizedTopic} ${article ? `=${article}` : '(=the|=a|=an)'}`,
    sort: 'random',
    word_count: '5-25',
    list: '907',
    is_unapproved: 'no',
    tag: '!vulgar,offensive',
    showtrans: 'none',
    limit: String(Math.min(Math.max(requestedCount * 4, 20), 40)),
  }).toString();

  return url;
}

export class TatoebaSentenceSource implements SentenceSource {
  constructor(private readonly fetcher: Fetcher = globalThis.fetch.bind(globalThis)) {}

  async search(topic: string, options: SentenceSearchOptions = {}): Promise<SentenceSearchResult> {
    const count = Math.min(Math.max(Math.trunc(options.count ?? 5), 1), 40);
    let nextUrl: URL | null = buildTatoebaSearchUrl(topic, count, options.article);
    const sentences = new Map<string, SentenceRecord>();
    let exhausted = false;

    try {
      for (let page = 0; page < MAX_PAGES && nextUrl && sentences.size < count; page += 1) {
        const response = await this.fetcher(nextUrl, {
          headers: { Accept: 'application/json' },
          signal: options.signal,
        });

        if (!response.ok) {
          throw new SentenceSourceError(`Tatoeba returned HTTP ${response.status}.`);
        }

        const payload = parsePayload(await response.json());

        let consumedWholePage = true;

        for (const [index, sentence] of payload.data.entries()) {
          if (!isUsableSentence(sentence)) continue;

          const record: SentenceRecord = {
            id: sentence.id,
            text: sentence.text.trim(),
            owner: sentence.owner,
            license: sentence.license,
            url: `https://tatoeba.org/en/sentences/show/${sentence.id}`,
          };

          const key = record.text.toLocaleLowerCase('en');
          if (!sentences.has(key)) sentences.set(key, record);
          if (sentences.size === count) {
            consumedWholePage = index === payload.data.length - 1;
            break;
          }
        }

        const safeNext = payload.paging.hasNext ? safeNextUrl(payload.paging.next) : null;

        if (sentences.size === count) {
          exhausted = consumedWholePage && !payload.paging.hasNext;
          nextUrl = null;
        } else if (!payload.paging.hasNext) {
          exhausted = true;
          nextUrl = null;
        } else {
          nextUrl = safeNext;
        }
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      if (error instanceof SentenceSourceError) throw error;
      throw new SentenceSourceError('Unable to load sentences from Tatoeba.', error);
    }

    return {
      sentences: Array.from(sentences.values()).slice(0, count),
      exhausted,
    };
  }
}

function parsePayload(value: unknown): TatoebaPayload {
  if (!isRecord(value) || !Array.isArray(value.data)) {
    throw new SentenceSourceError('Tatoeba returned an unexpected response.');
  }

  const data = value.data.filter(isTatoebaSentence);
  const paging = isRecord(value.paging) ? value.paging : {};

  return {
    data,
    paging: {
      hasNext: paging.has_next === true,
      next: typeof paging.next === 'string' ? paging.next : null,
    },
  };
}

function isTatoebaSentence(value: unknown): value is TatoebaSentence {
  return (
    isRecord(value) &&
    Number.isInteger(value.id) &&
    typeof value.text === 'string' &&
    (typeof value.owner === 'string' || value.owner === null) &&
    typeof value.license === 'string'
  );
}

function isUsableSentence(sentence: TatoebaSentence): boolean {
  const text = sentence.text.trim();

  return (
    text.length >= 10 &&
    text.length <= 240 &&
    !/(?:https?:\/\/|www\.)/iu.test(text) &&
    hasArticle(text)
  );
}

function safeNextUrl(value: string | null): URL | null {
  if (!value) return null;

  const url = new URL(value, API_ORIGIN);
  return url.origin === API_ORIGIN && url.pathname === SEARCH_PATH ? url : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
