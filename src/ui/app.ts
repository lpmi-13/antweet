import { TatoebaSentenceSource, normalizeTopic } from '../api/tatoeba';
import type { SentenceSearchResult, SentenceSource } from '../api/sentence-source';
import { AnswerSequenceStore, SentenceCache } from '../data/sentence-cache';
import {
  ARTICLES,
  createBalancedExerciseSet,
  findArticleMatches,
  formatArticleForGap,
  getArticleSearchPriorities,
  type Article,
  type Exercise,
  type SentenceRecord,
} from '../domain/exercise';

type Grade = 'idle' | 'correct' | 'incorrect';
type StatusTone = 'neutral' | 'success' | 'error';

interface ExerciseState {
  exercise: Exercise;
  selection: Article | null;
  grade: Grade;
}

interface AppElements {
  form: HTMLFormElement;
  input: HTMLInputElement;
  formError: HTMLElement;
  searchButton: HTMLButtonElement;
  globalStatus: HTMLElement;
  exerciseSection: HTMLElement;
  exerciseTopic: HTMLElement;
  exerciseList: HTMLOListElement;
  scorePill: HTMLElement;
  checkButton: HTMLButtonElement;
  newSetButton: HTMLButtonElement;
  changeTopicButton: HTMLButtonElement;
}

const MIN_EXERCISE_COUNT = 3;
const IDEAL_EXERCISE_COUNT = 6;
const CANDIDATE_COUNT = 40;
const TARGETED_CANDIDATE_COUNT = 6;
const REQUEST_TIMEOUT_MS = 12_000;

export class AntweetApp {
  private readonly elements: AppElements;
  private readonly source: SentenceSource;
  private readonly cache: SentenceCache;
  private readonly answerSequenceStore: AnswerSequenceStore;
  private states: ExerciseState[] = [];
  private currentTopic = '';
  private requestSequence = 0;
  private activeRequest: AbortController | null = null;

  constructor(
    source: SentenceSource = new TatoebaSentenceSource(),
    cache: SentenceCache = new SentenceCache(),
    private readonly document: Document = globalThis.document,
    answerSequenceStore: AnswerSequenceStore = new AnswerSequenceStore(),
  ) {
    this.source = source;
    this.cache = cache;
    this.answerSequenceStore = answerSequenceStore;
    this.elements = this.getElements();
  }

  mount(): void {
    this.elements.form.addEventListener('submit', (event) => {
      event.preventDefault();
      void this.startSearch(this.elements.input.value);
    });

    this.document.querySelectorAll<HTMLButtonElement>('[data-topic]').forEach((button) => {
      button.addEventListener('click', () => {
        const topic = button.dataset.topic ?? '';
        this.elements.input.value = topic;
        void this.startSearch(topic);
      });
    });

    this.elements.exerciseList.addEventListener('click', (event) => this.handleChoice(event));
    this.elements.checkButton.addEventListener('click', () => this.checkAnswers());
    this.elements.newSetButton.addEventListener('click', () => {
      if (this.currentTopic) void this.startSearch(this.currentTopic);
    });
    this.elements.changeTopicButton.addEventListener('click', () => this.focusTopicInput());

    const initialTopic = new URL(globalThis.location.href).searchParams.get('topic');
    if (initialTopic) {
      this.elements.input.value = initialTopic;
      void this.startSearch(initialTopic, false);
    }
  }

  private async startSearch(rawTopic: string, updateHistory = true): Promise<void> {
    const topic = normalizeTopic(rawTopic);

    if (!topic) {
      this.elements.formError.textContent = 'Enter a topic with at least one letter or number.';
      this.elements.input.setAttribute('aria-invalid', 'true');
      this.elements.input.focus();
      return;
    }

    this.elements.formError.textContent = '';
    this.elements.input.removeAttribute('aria-invalid');
    this.elements.input.value = topic;
    this.activeRequest?.abort();

    const requestId = ++this.requestSequence;
    const controller = new AbortController();
    this.activeRequest = controller;
    let timedOut = false;
    const timeout = globalThis.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);

    this.setLoading(true);
    this.showStatus(`Finding sentences about “${topic}”…`, 'neutral');

    try {
      const initialResult = await this.source.search(topic, {
        count: CANDIDATE_COUNT,
        signal: controller.signal,
      });
      const result = await this.improveCandidatePool(topic, initialResult, controller.signal);
      const { sentences } = result;

      if (requestId !== this.requestSequence) return;

      if (sentences.length === 0) {
        this.hideExercises();
        this.showStatus(
          result.retryMayHelp
            ? `No suitable sentences found for “${topic}” in this sample. Try again, or choose a different topic such as music, travel, or food.`
            : `Tatoeba has no suitable sentences for “${topic}” under the current filters. Try a different or broader topic such as music, travel, or food.`,
          'error',
        );
        return;
      }

      if (!this.showExercises(topic, sentences)) {
        this.hideExercises();
        this.showStatus(
          result.retryMayHelp
            ? `This sample did not contain enough variety for “${topic}”. Try again, or choose a different topic.`
            : `Tatoeba does not appear to have enough a, an, and the examples for “${topic}”. Further searches are unlikely to help, so try a different or broader topic.`,
          'error',
        );
        return;
      }

      this.cache.save(topic, sentences);
      this.showStatus(`Your practice set about “${topic}” is ready.`, 'success');

      if (updateHistory) this.updateTopicInUrl(topic);
    } catch (error) {
      if (requestId !== this.requestSequence) return;

      const cachedSentences = this.cache.load(topic);
      if (cachedSentences?.length && this.showExercises(topic, cachedSentences)) {
        this.showStatus(
          'Tatoeba is temporarily unavailable, so this is your most recently saved set.',
          'neutral',
        );
        return;
      }

      this.hideExercises();
      this.showStatus(
        timedOut
          ? 'The sentence search took too long. Check your connection and try again.'
          : 'We could not reach Tatoeba just now. Please try again in a moment.',
        'error',
      );

      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        console.error(error);
      }
    } finally {
      globalThis.clearTimeout(timeout);
      if (requestId === this.requestSequence) {
        this.activeRequest = null;
        this.setLoading(false);
      }
    }
  }

  private async improveCandidatePool(
    topic: string,
    initialResult: SentenceSearchResult,
    signal: AbortSignal,
  ): Promise<{ sentences: SentenceRecord[]; retryMayHelp: boolean }> {
    let sentences = initialResult.sentences;
    if (initialResult.exhausted || this.canBuildIdealSet(sentences)) {
      return { sentences, retryMayHelp: !initialResult.exhausted };
    }

    const queriedArticles = new Set<Article>();
    const exhaustedArticles = new Set<Article>();

    for (let attempt = 0; attempt < ARTICLES.length; attempt += 1) {
      const article = getArticleSearchPriorities(sentences).find(
        (candidate) => !queriedArticles.has(candidate),
      );
      if (!article) break;
      queriedArticles.add(article);

      let targetedResult: SentenceSearchResult;
      try {
        targetedResult = await this.source.search(topic, {
          article,
          count: TARGETED_CANDIDATE_COUNT,
          signal,
        });
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') throw error;
        console.error(error);
        break;
      }

      if (targetedResult.exhausted) exhaustedArticles.add(article);
      sentences = mergeSentences(sentences, targetedResult.sentences);
      if (this.canBuildIdealSet(sentences)) break;
    }

    return {
      sentences,
      retryMayHelp: canAnotherSearchHelp(sentences, queriedArticles, exhaustedArticles),
    };
  }

  private canBuildIdealSet(sentences: SentenceRecord[]): boolean {
    return (
      createBalancedExerciseSet(sentences, { random: () => 0 }).length === IDEAL_EXERCISE_COUNT
    );
  }

  private showExercises(topic: string, sentences: SentenceRecord[]): boolean {
    const exercises = createBalancedExerciseSet(sentences, {
      previousSequence: this.answerSequenceStore.load(),
    });
    if (exercises.length < MIN_EXERCISE_COUNT) return false;

    this.answerSequenceStore.save(exercises.map((exercise) => exercise.answer));

    this.states = exercises.map((exercise) => ({
      exercise,
      selection: null,
      grade: 'idle',
    }));
    this.currentTopic = topic;
    this.elements.exerciseTopic.textContent = topic;
    this.elements.exerciseSection.hidden = false;
    this.elements.checkButton.disabled = false;
    this.renderExercises();
    this.updateScore();

    globalThis.requestAnimationFrame(() => {
      this.elements.exerciseSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    return true;
  }

  private hideExercises(): void {
    this.states = [];
    this.elements.exerciseSection.hidden = true;
  }

  private renderExercises(focusChoice?: { index: number; article: Article }): void {
    const fragment = this.document.createDocumentFragment();

    this.states.forEach((state, index) => {
      fragment.append(this.createExerciseCard(state, index));
    });

    this.elements.exerciseList.replaceChildren(fragment);

    if (focusChoice) {
      this.elements.exerciseList
        .querySelector<HTMLButtonElement>(
          `[data-exercise-index="${focusChoice.index}"][data-article="${focusChoice.article}"]`,
        )
        ?.focus({ preventScroll: true });
    }
  }

  private createExerciseCard(state: ExerciseState, index: number): HTMLLIElement {
    const { exercise, selection, grade } = state;
    const item = this.document.createElement('li');
    item.className = `exercise-card exercise-card-${grade}`;

    const top = this.document.createElement('div');
    top.className = 'exercise-card-top';

    const number = this.document.createElement('span');
    number.className = 'exercise-number';
    number.textContent = String(index + 1).padStart(2, '0');
    number.setAttribute('aria-hidden', 'true');

    const feedback = this.document.createElement('p');
    feedback.className = 'exercise-feedback';
    feedback.id = `feedback-${exercise.id}`;
    feedback.setAttribute('aria-live', 'polite');
    feedback.textContent =
      grade === 'correct' ? '✓ Correct' : grade === 'incorrect' ? 'Try another article' : '';

    top.append(number, feedback);

    const heading = this.document.createElement('h3');
    heading.className = 'visually-hidden';
    heading.textContent = `Sentence ${index + 1}`;

    const sentence = this.document.createElement('p');
    sentence.className = 'exercise-sentence';
    sentence.append(this.document.createTextNode(exercise.before));

    const gap = this.document.createElement('span');
    gap.className = 'sentence-gap';
    gap.textContent = selection
      ? formatArticleForGap(selection, exercise.answerSurface)
      : '\u00a0\u00a0\u00a0';
    gap.setAttribute('aria-hidden', 'true');

    const accessibleGap = this.document.createElement('span');
    accessibleGap.className = 'visually-hidden';
    accessibleGap.textContent = selection
      ? ` ${formatArticleForGap(selection, exercise.answerSurface)} `
      : ' [missing article] ';
    sentence.append(gap, accessibleGap, this.document.createTextNode(exercise.after));

    const choices = this.document.createElement('div');
    choices.className = 'article-choices';
    choices.setAttribute('role', 'group');
    choices.setAttribute('aria-label', `Choose the missing article for sentence ${index + 1}`);
    choices.setAttribute('aria-describedby', feedback.id);

    ARTICLES.forEach((article) => {
      const button = this.document.createElement('button');
      button.type = 'button';
      button.className = 'article-choice';
      button.textContent = article;
      button.dataset.exerciseIndex = String(index);
      button.dataset.article = article;
      button.setAttribute('aria-pressed', String(selection === article));
      button.disabled = grade === 'correct';
      choices.append(button);
    });

    const attribution = this.document.createElement('p');
    attribution.className = 'sentence-source';
    attribution.append('Adapted from ');

    const sourceLink = this.document.createElement('a');
    sourceLink.href = exercise.sentence.url;
    sourceLink.target = '_blank';
    sourceLink.rel = 'external noopener';
    sourceLink.textContent = exercise.sentence.owner
      ? `${exercise.sentence.owner} on Tatoeba`
      : 'Tatoeba';
    attribution.append(sourceLink, ` · ${exercise.sentence.license}`);

    item.append(top, heading, sentence, choices, attribution);
    return item;
  }

  private handleChoice(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLButtonElement)) return;

    const index = Number(target.dataset.exerciseIndex);
    const article = target.dataset.article;
    const state = this.states[index];

    if (!state || !isArticle(article) || state.grade === 'correct') return;

    state.selection = article;
    state.grade = 'idle';
    this.renderExercises({ index, article });
  }

  private checkAnswers(): void {
    const firstMissingIndex = this.states.findIndex((state) => state.selection === null);

    if (firstMissingIndex >= 0) {
      this.showStatus(
        'Choose an article for every sentence before checking your answers.',
        'error',
      );
      this.elements.exerciseList
        .querySelector<HTMLButtonElement>(`[data-exercise-index="${firstMissingIndex}"]`)
        ?.focus();
      return;
    }

    this.states.forEach((state) => {
      state.grade = state.selection === state.exercise.answer ? 'correct' : 'incorrect';
    });
    this.renderExercises();

    const correct = this.countCorrect();
    this.updateScore();

    if (correct === this.states.length) {
      this.elements.checkButton.disabled = true;
      this.showStatus('Perfect set — every article matches the original sentence.', 'success');
    } else {
      this.showStatus(
        `${correct} of ${this.states.length} correct. Adjust the highlighted answers and check again.`,
        'neutral',
      );
    }
  }

  private updateScore(): void {
    const correct = this.countCorrect();
    this.elements.scorePill.textContent = `${correct} / ${this.states.length} correct`;
    this.elements.scorePill.classList.toggle(
      'score-complete',
      this.states.length > 0 && correct === this.states.length,
    );
  }

  private countCorrect(): number {
    return this.states.filter((state) => state.grade === 'correct').length;
  }

  private setLoading(isLoading: boolean): void {
    this.elements.searchButton.disabled = isLoading;
    this.elements.newSetButton.disabled = isLoading;
    this.elements.searchButton.classList.toggle('is-loading', isLoading);
    const buttonLabel = this.elements.searchButton.querySelector('.button-label');
    if (buttonLabel) {
      buttonLabel.textContent = isLoading ? 'Finding sentences…' : 'Start practicing';
    }
  }

  private showStatus(message: string, tone: StatusTone): void {
    this.elements.globalStatus.hidden = false;
    this.elements.globalStatus.className = `status-banner status-${tone}`;
    this.elements.globalStatus.textContent = message;
  }

  private focusTopicInput(): void {
    this.elements.input.focus();
    this.elements.input.select();
    this.elements.input.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  private updateTopicInUrl(topic: string): void {
    const url = new URL(globalThis.location.href);
    url.searchParams.set('topic', topic);
    globalThis.history.replaceState({}, '', url);
  }

  private getElements(): AppElements {
    return {
      form: getRequiredElement(this.document, '#topic-form', HTMLFormElement),
      input: getRequiredElement(this.document, '#topic-input', HTMLInputElement),
      formError: getRequiredElement(this.document, '#topic-error', HTMLElement),
      searchButton: getRequiredElement(this.document, '#search-button', HTMLButtonElement),
      globalStatus: getRequiredElement(this.document, '#global-status', HTMLElement),
      exerciseSection: getRequiredElement(this.document, '#exercise-section', HTMLElement),
      exerciseTopic: getRequiredElement(this.document, '#exercise-topic', HTMLElement),
      exerciseList: getRequiredElement(this.document, '#exercise-list', HTMLOListElement),
      scorePill: getRequiredElement(this.document, '#score-pill', HTMLElement),
      checkButton: getRequiredElement(this.document, '#check-answers', HTMLButtonElement),
      newSetButton: getRequiredElement(this.document, '#new-set', HTMLButtonElement),
      changeTopicButton: getRequiredElement(this.document, '#change-topic', HTMLButtonElement),
    };
  }
}

function isArticle(value: string | undefined): value is Article {
  return ARTICLES.some((article) => article === value);
}

function mergeSentences(
  existing: SentenceRecord[],
  additional: SentenceRecord[],
): SentenceRecord[] {
  const sentences = new Map(
    existing.map((sentence) => [sentence.text.toLocaleLowerCase('en'), sentence]),
  );

  additional.forEach((sentence) => {
    const key = sentence.text.toLocaleLowerCase('en');
    if (!sentences.has(key)) sentences.set(key, sentence);
  });

  return [...sentences.values()];
}

function canAnotherSearchHelp(
  sentences: SentenceRecord[],
  queriedArticles: ReadonlySet<Article>,
  exhaustedArticles: ReadonlySet<Article>,
): boolean {
  const availableArticles = new Set(
    sentences.flatMap((sentence) => findArticleMatches(sentence.text).map((match) => match.answer)),
  );
  const missingArticles = ARTICLES.filter((article) => !availableArticles.has(article));

  if (missingArticles.some((article) => exhaustedArticles.has(article))) return false;

  return !(
    queriedArticles.size === ARTICLES.length &&
    ARTICLES.every((article) => exhaustedArticles.has(article))
  );
}

function getRequiredElement<T extends typeof Element>(
  document: Document,
  selector: string,
  elementType: T,
): InstanceType<T> {
  const element = document.querySelector(selector);
  if (!(element instanceof elementType)) throw new Error(`Missing required element: ${selector}`);
  return element as InstanceType<T>;
}
