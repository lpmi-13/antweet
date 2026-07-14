export const ARTICLES = ['a', 'an', 'the'] as const;

export type Article = (typeof ARTICLES)[number];

export interface SentenceRecord {
  id: number;
  text: string;
  owner: string | null;
  license: string;
  url: string;
}

export interface ArticleMatch {
  answer: Article;
  surface: string;
  start: number;
  end: number;
}

export interface Exercise {
  id: string;
  sentence: SentenceRecord;
  before: string;
  after: string;
  answer: Article;
  answerSurface: string;
}

const ARTICLE_PATTERN = /\b(a|an|the)\b/gi;

export function findArticleMatches(text: string): ArticleMatch[] {
  return Array.from(text.matchAll(ARTICLE_PATTERN), (match) => {
    const surface = match[0];
    const start = match.index;

    return {
      answer: surface.toLocaleLowerCase('en') as Article,
      surface,
      start,
      end: start + surface.length,
    };
  });
}

export function hasArticle(text: string): boolean {
  return findArticleMatches(text).length > 0;
}

export function createExercise(
  sentence: SentenceRecord,
  random: () => number = Math.random,
): Exercise {
  const matches = findArticleMatches(sentence.text);

  if (matches.length === 0) {
    throw new Error(`Sentence ${sentence.id} does not contain an article.`);
  }

  const randomIndex = Math.floor(random() * matches.length);
  const match = matches[Math.min(randomIndex, matches.length - 1)];

  if (!match) {
    throw new Error(`Unable to select an article from sentence ${sentence.id}.`);
  }

  return {
    id: `${sentence.id}-${match.start}`,
    sentence,
    before: sentence.text.slice(0, match.start),
    after: sentence.text.slice(match.end),
    answer: match.answer,
    answerSurface: match.surface,
  };
}

export function createExerciseSet(
  sentences: SentenceRecord[],
  count = 5,
  random: () => number = Math.random,
): Exercise[] {
  const seen = new Set<string>();
  const uniqueSentences = sentences.filter((sentence) => {
    const key = sentence.text.toLocaleLowerCase('en');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return uniqueSentences
    .filter((sentence) => hasArticle(sentence.text))
    .slice(0, count)
    .map((sentence) => createExercise(sentence, random));
}

export function formatArticleForGap(article: Article, answerSurface: string): string {
  return answerSurface[0] === answerSurface[0]?.toLocaleUpperCase('en')
    ? `${article[0]?.toLocaleUpperCase('en')}${article.slice(1)}`
    : article;
}
