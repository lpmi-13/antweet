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
const IDEAL_ARTICLE_COUNTS: ArticleCounts = { a: 2, an: 2, the: 2 };
const ARTICLE_COUNT_OPTIONS: readonly (readonly ArticleCounts[])[] = [
  [IDEAL_ARTICLE_COUNTS],
  [
    { a: 1, an: 2, the: 2 },
    { a: 2, an: 1, the: 2 },
    { a: 2, an: 2, the: 1 },
  ],
  [
    { a: 2, an: 1, the: 1 },
    { a: 1, an: 2, the: 1 },
    { a: 1, an: 1, the: 2 },
  ],
  [{ a: 1, an: 1, the: 1 }],
];

export interface BalancedExerciseOptions {
  previousSequence?: readonly Article[] | null;
  random?: () => number;
}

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

export function createBalancedExerciseSet(
  sentences: SentenceRecord[],
  options: BalancedExerciseOptions = {},
): Exercise[] {
  const { previousSequence = null, random = Math.random } = options;
  const candidates = createBalancedCandidates(sentences);

  const plans = ARTICLE_COUNT_OPTIONS.map((countOptions) =>
    countOptions.flatMap((counts) => {
      const assignments = findBalancedAssignments(candidates, { ...counts });
      return assignments ? [{ assignments, counts }] : [];
    }),
  ).find((viablePlans) => viablePlans.length > 0);
  if (!plans) return [];

  const plan = plans[boundedRandomIndex(plans.length, random)];
  if (!plan) return [];

  const assignmentsByArticle: Record<Article, BalancedAssignment[]> = { a: [], an: [], the: [] };
  plan.assignments.forEach((assignment) => {
    assignmentsByArticle[assignment.article].push(assignment);
  });

  return createRandomAnswerSequence(previousSequence, random, plan.counts).map((article) => {
    const assignment = assignmentsByArticle[article].shift();
    if (!assignment) throw new Error(`Unable to assign an exercise for “${article}”.`);

    return createExerciseForArticle(assignment.candidate.sentence, article, random);
  });
}

export function getArticleSearchPriorities(sentences: SentenceRecord[]): Article[] {
  const candidates = createBalancedCandidates(sentences);
  if (findBalancedAssignments(candidates, { ...IDEAL_ARTICLE_COUNTS })) return [];

  const availability = Object.fromEntries(
    ARTICLES.map((article) => [
      article,
      candidates.filter((candidate) => candidate.articles.has(article)).length,
    ]),
  ) as ArticleCounts;
  const underrepresented = ARTICLES.filter((article) => availability[article] < 2);

  return [...(underrepresented.length > 0 ? underrepresented : ARTICLES)].toSorted(
    (left, right) => availability[left] - availability[right],
  );
}

export function createRandomAnswerSequence(
  previousSequence: readonly Article[] | null = null,
  random: () => number = Math.random,
  counts: ArticleCounts = IDEAL_ARTICLE_COUNTS,
): Article[] {
  const answerSequences = buildAnswerSequences(counts);
  const availableSequences = previousSequence
    ? answerSequences.filter((sequence) => !sequencesEqual(sequence, previousSequence))
    : answerSequences;
  const randomIndex = boundedRandomIndex(availableSequences.length, random);
  return [...(availableSequences[randomIndex] ?? answerSequences[0] ?? [])];
}

export function formatArticleForGap(article: Article, answerSurface: string): string {
  return answerSurface[0] === answerSurface[0]?.toLocaleUpperCase('en')
    ? `${article[0]?.toLocaleUpperCase('en')}${article.slice(1)}`
    : article;
}

interface BalancedCandidate {
  index: number;
  sentence: SentenceRecord;
  articles: Set<Article>;
}

type ArticleCounts = Record<Article, number>;

interface BalancedAssignment {
  candidate: BalancedCandidate;
  article: Article;
}

function findBalancedAssignments(
  candidates: BalancedCandidate[],
  remaining: Record<Article, number>,
  used = new Set<number>(),
  assignments: BalancedAssignment[] = [],
): BalancedAssignment[] | null {
  if (ARTICLES.every((article) => remaining[article] === 0)) return assignments;

  const next = ARTICLES.filter((article) => remaining[article] > 0)
    .map((article) => ({
      article,
      available: candidates.filter(
        (candidate) => !used.has(candidate.index) && candidate.articles.has(article),
      ),
    }))
    .toSorted(
      (left, right) =>
        left.available.length -
        remaining[left.article] -
        (right.available.length - remaining[right.article]),
    )[0];

  if (!next || next.available.length < remaining[next.article]) return null;

  for (const candidate of next.available) {
    used.add(candidate.index);
    remaining[next.article] -= 1;
    assignments.push({ candidate, article: next.article });

    const result = findBalancedAssignments(candidates, remaining, used, assignments);
    if (result) return result;

    assignments.pop();
    remaining[next.article] += 1;
    used.delete(candidate.index);
  }

  return null;
}

function createExerciseForArticle(
  sentence: SentenceRecord,
  article: Article,
  random: () => number,
): Exercise {
  const matches = findArticleMatches(sentence.text).filter((match) => match.answer === article);
  const randomIndex = Math.floor(random() * matches.length);
  const match = matches[Math.min(randomIndex, matches.length - 1)];

  if (!match) {
    throw new Error(`Sentence ${sentence.id} does not contain the requested article.`);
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

function uniqueArticleSentences(sentences: SentenceRecord[]): SentenceRecord[] {
  const seen = new Set<string>();

  return sentences.filter((sentence) => {
    const key = sentence.text.toLocaleLowerCase('en');
    if (seen.has(key) || !hasArticle(sentence.text)) return false;
    seen.add(key);
    return true;
  });
}

function createBalancedCandidates(sentences: SentenceRecord[]): BalancedCandidate[] {
  return uniqueArticleSentences(sentences).map((sentence, index) => ({
    index,
    sentence,
    articles: new Set(findArticleMatches(sentence.text).map((match) => match.answer)),
  }));
}

function buildAnswerSequences(counts: ArticleCounts): Article[][] {
  const sequences: Article[][] = [];
  const remaining = { ...counts };
  const sequenceLength = ARTICLES.reduce((total, article) => total + counts[article], 0);

  function visit(sequence: Article[]): void {
    if (sequence.length === sequenceLength) {
      sequences.push(sequence);
      return;
    }

    ARTICLES.forEach((article) => {
      if (remaining[article] === 0) return;
      remaining[article] -= 1;
      visit([...sequence, article]);
      remaining[article] += 1;
    });
  }

  visit([]);
  return sequences;
}

function sequencesEqual(left: readonly Article[], right: readonly Article[]): boolean {
  return left.length === right.length && left.every((article, index) => article === right[index]);
}

function boundedRandomIndex(length: number, random: () => number): number {
  return Math.min(Math.max(Math.floor(random() * length), 0), Math.max(length - 1, 0));
}
