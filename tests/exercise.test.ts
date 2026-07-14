import { describe, expect, it } from 'vitest';
import {
  createBalancedExerciseSet,
  createExercise,
  createExerciseSet,
  createRandomAnswerSequence,
  findArticleMatches,
  formatArticleForGap,
  getArticleSearchPriorities,
  hasArticle,
  type SentenceRecord,
} from '../src/domain/exercise';

function sentence(id: number, text: string): SentenceRecord {
  return {
    id,
    text,
    owner: 'Teacher',
    license: 'CC BY 2.0 FR',
    url: `https://tatoeba.org/en/sentences/show/${id}`,
  };
}

describe('article matching', () => {
  it('finds every standalone article with its original casing', () => {
    expect(findArticleMatches('The artist bought an easel and a brush.')).toEqual([
      { answer: 'the', surface: 'The', start: 0, end: 3 },
      { answer: 'an', surface: 'an', start: 18, end: 20 },
      { answer: 'a', surface: 'a', start: 31, end: 32 },
    ]);
  });

  it('does not match articles inside other words', () => {
    expect(hasArticle('Another theatre has reopened.')).toBe(false);
    expect(findArticleMatches('A theatre has reopened.')).toHaveLength(1);
  });

  it('handles articles next to punctuation', () => {
    expect(findArticleMatches('She said, “an apple.”').map((match) => match.answer)).toEqual([
      'an',
    ]);
  });
});

describe('exercise creation', () => {
  it('hides one deterministic article while preserving the surrounding text', () => {
    const exercise = createExercise(sentence(1, 'The artist bought an easel.'), () => 0.99);

    expect(exercise.answer).toBe('an');
    expect(exercise.before).toBe('The artist bought ');
    expect(exercise.after).toBe(' easel.');
  });

  it('deduplicates identical sentences and ignores unusable entries', () => {
    const exercises = createExerciseSet([
      sentence(1, 'This is a useful example.'),
      sentence(2, 'THIS IS A USEFUL EXAMPLE.'),
      sentence(3, 'No missing word here.'),
      sentence(4, 'The second example works.'),
    ]);

    expect(exercises.map((exercise) => exercise.sentence.id)).toEqual([1, 4]);
  });

  it('preserves sentence-start capitalization in the displayed selection', () => {
    expect(formatArticleForGap('the', 'The')).toBe('The');
    expect(formatArticleForGap('an', 'a')).toBe('an');
  });

  it('rejects a sentence without an article', () => {
    expect(() => createExercise(sentence(5, 'Nothing is missing.'))).toThrow(
      'does not contain an article',
    );
  });
});

describe('balanced exercise sets', () => {
  it('prefers exactly two examples of every article', () => {
    const exercises = createBalancedExerciseSet(
      [
        sentence(1, 'A painter arrived early.'),
        sentence(2, 'We found a quiet table.'),
        sentence(3, 'An owl called outside.'),
        sentence(4, 'She drew an orange circle.'),
        sentence(5, 'The gallery opens tomorrow.'),
        sentence(6, 'They crossed the old bridge.'),
      ],
      { random: () => 0 },
    );

    const counts = exercises.reduce<Record<string, number>>((result, exercise) => {
      result[exercise.answer] = (result[exercise.answer] ?? 0) + 1;
      return result;
    }, {});

    expect(exercises).toHaveLength(6);
    expect(Object.keys(counts).toSorted()).toEqual(['a', 'an', 'the']);
    expect(Object.values(counts).toSorted()).toEqual([2, 2, 2]);
  });

  it('falls back to five examples with a 2/2/1 distribution', () => {
    const exercises = createBalancedExerciseSet(
      [
        sentence(1, 'A painter arrived early.'),
        sentence(2, 'We found a quiet table.'),
        sentence(3, 'An owl called outside.'),
        sentence(4, 'She drew an orange circle.'),
        sentence(5, 'The gallery opens tomorrow.'),
      ],
      { random: () => 0 },
    );

    expect(exercises).toHaveLength(5);
    expect(articleCounts(exercises.map((exercise) => exercise.answer))).toEqual({
      a: 2,
      an: 2,
      the: 1,
    });
  });

  it('falls back to four examples with a 2/1/1 distribution', () => {
    const exercises = createBalancedExerciseSet(
      [
        sentence(1, 'A painter arrived early.'),
        sentence(2, 'We found a quiet table.'),
        sentence(3, 'An owl called outside.'),
        sentence(4, 'The gallery opens tomorrow.'),
      ],
      { random: () => 0 },
    );

    expect(exercises).toHaveLength(4);
    expect(articleCounts(exercises.map((exercise) => exercise.answer))).toEqual({
      a: 2,
      an: 1,
      the: 1,
    });
  });

  it('falls back to three examples with one of every article', () => {
    const exercises = createBalancedExerciseSet(
      [
        sentence(1, 'A painter arrived early.'),
        sentence(2, 'An owl called outside.'),
        sentence(3, 'The gallery opens tomorrow.'),
      ],
      { random: () => 0 },
    );

    expect(exercises).toHaveLength(3);
    expect(articleCounts(exercises.map((exercise) => exercise.answer))).toEqual({
      a: 1,
      an: 1,
      the: 1,
    });
  });

  it('uses the largest valid fallback when extra candidates cannot complete the ideal set', () => {
    const exercises = createBalancedExerciseSet(
      [
        sentence(1, 'A painter arrived early.'),
        sentence(2, 'We found a quiet table.'),
        sentence(3, 'They rented a small studio.'),
        sentence(4, 'An owl called outside.'),
        sentence(5, 'She drew an orange circle.'),
        sentence(6, 'The gallery opens tomorrow.'),
      ],
      { random: () => 0 },
    );

    expect(exercises).toHaveLength(5);
    expect(
      Object.values(articleCounts(exercises.map((exercise) => exercise.answer))).toSorted(),
    ).toEqual([1, 2, 2]);
  });

  it('skips same-answer candidates when later sentences provide the required variety', () => {
    const exercises = createBalancedExerciseSet(
      [
        sentence(1, 'The first example is here.'),
        sentence(2, 'The second example is here.'),
        sentence(3, 'The third example is here.'),
        sentence(4, 'The fourth example is here.'),
        sentence(5, 'The fifth example is here.'),
        sentence(6, 'I saw a red kite.'),
        sentence(7, 'She has a new bicycle.'),
        sentence(8, 'He ate an apple outside.'),
        sentence(9, 'They found an empty room.'),
      ],
      { random: () => 0 },
    );

    expect(exercises).toHaveLength(6);
    expect(new Set(exercises.map((exercise) => exercise.answer))).toEqual(
      new Set(['a', 'an', 'the']),
    );
    expect(exercises.some((exercise) => exercise.sentence.id > 5)).toBe(true);
  });

  it('returns no set when one of the three articles is unavailable', () => {
    const exercises = createBalancedExerciseSet([
      sentence(1, 'The first example is here.'),
      sentence(2, 'The second example is here.'),
      sentence(3, 'The third example is here.'),
      sentence(4, 'The fourth example is here.'),
      sentence(5, 'The fifth example is here.'),
    ]);

    expect(exercises).toEqual([]);
  });

  it('prioritizes the articles needed to complete the ideal distribution', () => {
    const priorities = getArticleSearchPriorities([
      sentence(1, 'A painter arrived early.'),
      sentence(2, 'We found a quiet table.'),
      sentence(3, 'The gallery opens tomorrow.'),
      sentence(4, 'They crossed the old bridge.'),
      sentence(5, 'An owl called outside.'),
    ]);

    expect(priorities).toEqual(['an']);
  });

  it('does not request targeted searches when an ideal set is already possible', () => {
    const priorities = getArticleSearchPriorities([
      sentence(1, 'A painter arrived early.'),
      sentence(2, 'We found a quiet table.'),
      sentence(3, 'An owl called outside.'),
      sentence(4, 'She drew an orange circle.'),
      sentence(5, 'The gallery opens tomorrow.'),
      sentence(6, 'They crossed the old bridge.'),
    ]);

    expect(priorities).toEqual([]);
  });
});

describe('answer sequence randomization', () => {
  it('excludes only the previous complete sequence', () => {
    const previous = ['a', 'a', 'an', 'an', 'the', 'the'] as const;
    const possibleNextSequences = Array.from({ length: 89 }, (_, index) =>
      createRandomAnswerSequence(previous, () => (index + 0.1) / 89),
    );

    expect(new Set(possibleNextSequences.map((sequence) => sequence.join(','))).size).toBe(89);
    expect(possibleNextSequences).not.toContainEqual(previous);

    previous.forEach((article, index) => {
      expect(possibleNextSequences.some((sequence) => sequence[index] === article)).toBe(true);
      expect(possibleNextSequences.some((sequence) => sequence[index] !== article)).toBe(true);
    });
  });

  it('keeps two instances of each article in every possible next sequence', () => {
    const sequence = createRandomAnswerSequence(null, () => 0.73);

    expect(sequence.filter((article) => article === 'a')).toHaveLength(2);
    expect(sequence.filter((article) => article === 'an')).toHaveLength(2);
    expect(sequence.filter((article) => article === 'the')).toHaveLength(2);
  });

  it('randomizes fallback sequences without repeating the previous complete sequence', () => {
    const previous = ['a', 'an', 'the'] as const;
    const possibleNextSequences = Array.from({ length: 5 }, (_, index) =>
      createRandomAnswerSequence(previous, () => (index + 0.1) / 5, { a: 1, an: 1, the: 1 }),
    );

    expect(new Set(possibleNextSequences.map((sequence) => sequence.join(','))).size).toBe(5);
    expect(possibleNextSequences).not.toContainEqual(previous);
  });
});

function articleCounts(articles: string[]): Record<string, number> {
  return articles.reduce<Record<string, number>>((counts, article) => {
    counts[article] = (counts[article] ?? 0) + 1;
    return counts;
  }, {});
}
