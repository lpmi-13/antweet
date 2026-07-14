import { describe, expect, it } from 'vitest';
import {
  createExercise,
  createExerciseSet,
  findArticleMatches,
  formatArticleForGap,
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
