import { describe, expect, it, vi } from 'vitest';
import { SentenceCache } from '../src/data/sentence-cache';
import type { SentenceRecord } from '../src/domain/exercise';

const sentences: SentenceRecord[] = [
  {
    id: 1,
    text: 'This is a cached sentence.',
    owner: 'Teacher',
    license: 'CC BY 2.0 FR',
    url: 'https://tatoeba.org/en/sentences/show/1',
  },
];

describe('SentenceCache', () => {
  it('restores recent sentences for the same normalized topic', () => {
    const cache = new SentenceCache(localStorage);
    cache.save('  Music! ', sentences);

    expect(cache.load('music')).toEqual(sentences);
    expect(cache.load('travel')).toBeNull();
  });

  it('ignores expired data', () => {
    const cache = new SentenceCache(localStorage);
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(1_000_000_000);
    cache.save('music', sentences);
    now.mockReturnValue(1_000_000_000 + 8 * 24 * 60 * 60 * 1000);

    expect(cache.load('music')).toBeNull();
    now.mockRestore();
  });
});
