import { describe, expect, it, vi } from 'vitest';
import { AnswerSequenceStore, SentenceCache } from '../src/data/sentence-cache';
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

describe('AnswerSequenceStore', () => {
  it('persists a valid ideal sequence across sets', () => {
    const store = new AnswerSequenceStore(localStorage);
    const sequence = ['a', 'the', 'an', 'the', 'a', 'an'] as const;

    store.save(sequence);

    expect(store.load()).toEqual(sequence);
  });

  it.each([
    ['a', 'an', 'the'],
    ['a', 'a', 'an', 'the'],
    ['a', 'a', 'an', 'an', 'the'],
  ] as const)('persists the supported fallback sequence %j', (...sequence) => {
    const store = new AnswerSequenceStore(localStorage);

    store.save(sequence);

    expect(store.load()).toEqual(sequence);
  });

  it('ignores sequences that do not include every article', () => {
    localStorage.setItem('antweet:last-answer-sequence', JSON.stringify(['the', 'the']));

    expect(new AnswerSequenceStore(localStorage).load()).toBeNull();
  });

  it('ignores fallback-sized sequences containing an unsupported value', () => {
    localStorage.setItem(
      'antweet:last-answer-sequence',
      JSON.stringify(['a', 'an', 'the', 'some']),
    );

    expect(new AnswerSequenceStore(localStorage).load()).toBeNull();
  });
});
