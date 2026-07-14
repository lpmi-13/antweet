import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const apiSentences = [
  {
    id: 101,
    text: 'The violin produces beautiful music.',
    owner: 'Alice',
    license: 'CC BY 2.0 FR',
  },
  { id: 102, text: 'She played a gentle melody.', owner: 'Ben', license: 'CC BY 2.0 FR' },
  { id: 103, text: 'He wrote an unusual song.', owner: 'Cara', license: 'CC BY 2.0 FR' },
  { id: 104, text: 'Music filled the quiet room.', owner: 'Diego', license: 'CC BY 2.0 FR' },
  { id: 105, text: 'They joined a local orchestra.', owner: 'Eve', license: 'CC BY 2.0 FR' },
  { id: 106, text: 'It was an inspiring concert.', owner: 'Fatima', license: 'CC BY 2.0 FR' },
];

const answerByOwner: Record<string, string> = {
  Alice: 'the',
  Ben: 'a',
  Cara: 'an',
  Diego: 'the',
  Eve: 'a',
  Fatima: 'an',
};

async function mockTatoeba(page: Page): Promise<void> {
  await page.route('https://api.tatoeba.org/v1/sentences?**', async (route) => {
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ data: apiSentences, paging: { has_next: false } }),
    });
  });
}

async function getAnswerSequence(page: Page): Promise<string[]> {
  const sources = await page.locator('.sentence-source').allTextContents();

  return sources.map((source) => {
    const owner = Object.keys(answerByOwner).find((candidate) => source.includes(candidate));
    if (!owner) throw new Error(`No test answer configured for source: ${source}`);
    return answerByOwner[owner] ?? '';
  });
}

async function chooseCorrectAnswers(page: Page): Promise<string[]> {
  const answers = await getAnswerSequence(page);

  for (const [index, answer] of answers.entries()) {
    await page
      .locator('.exercise-card')
      .nth(index)
      .getByRole('button', { name: answer, exact: true })
      .click();
  }

  return answers;
}

test.beforeEach(async ({ page }) => {
  await mockTatoeba(page);
  await page.goto('/');
});

test('exposes complete social preview metadata', async ({ page }) => {
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    'https://antweet.netlify.app/',
  );
  await expect(page.locator('meta[property="og:type"]')).toHaveAttribute('content', 'website');
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
    'content',
    'A(n)Tweet — Small words. Big difference.',
  );
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    'content',
    'https://antweet.netlify.app/social-preview.png',
  );
  await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute('content', '1200');
  await expect(page.locator('meta[property="og:image:height"]')).toHaveAttribute('content', '630');
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
    'content',
    'summary_large_image',
  );
  await expect(page.locator('meta[name="twitter:image:alt"]')).toHaveAttribute(
    'content',
    'A(n)Tweet article practice: Small words. Big difference.',
  );
});

test('completes an attributed balanced six-sentence exercise', async ({ page }) => {
  await page.getByLabel('What do you want to read about?').fill('music');
  await page.getByRole('button', { name: 'Start practicing' }).click();

  await expect(page.getByRole('heading', { name: 'Articles in music' })).toBeVisible();
  await expect(page.locator('.exercise-card')).toHaveCount(6);
  await expect(page.getByText('Alice on Tatoeba')).toHaveAttribute(
    'href',
    'https://tatoeba.org/en/sentences/show/101',
  );

  await chooseCorrectAnswers(page);

  const selectedArticles = await page
    .locator('.article-choice[aria-pressed="true"]')
    .allTextContents();
  const selectedCounts = selectedArticles.reduce<Record<string, number>>((result, article) => {
    result[article] = (result[article] ?? 0) + 1;
    return result;
  }, {});
  expect(Object.keys(selectedCounts).toSorted()).toEqual(['a', 'an', 'the']);
  expect(Object.values(selectedCounts).toSorted()).toEqual([2, 2, 2]);

  await page.getByRole('button', { name: 'Check my answers' }).click();
  await expect(page.getByText('6 / 6 correct')).toBeVisible();
  await expect(
    page.getByText('Perfect set — every article matches the original sentence.'),
  ).toBeVisible();
  await expect(page).toHaveURL(/\?topic=music$/);
});

test('uses a three-sentence fallback when only one of each article is available', async ({
  page,
}) => {
  await page.unroute('https://api.tatoeba.org/v1/sentences?**');
  await page.route('https://api.tatoeba.org/v1/sentences?**', async (route) => {
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ data: apiSentences.slice(0, 3), paging: { has_next: false } }),
    });
  });

  await page.getByRole('button', { name: 'music', exact: true }).click();

  await expect(page.locator('.exercise-card')).toHaveCount(3);
  await chooseCorrectAnswers(page);
  await page.getByRole('button', { name: 'Check my answers' }).click();
  await expect(page.getByText('3 / 3 correct')).toBeVisible();
});

test('targets an underrepresented article before falling back', async ({ page }) => {
  const broadResults = Array.from({ length: 40 }, (_, index) => ({
    id: 1_000 + index,
    text:
      index % 2 === 0
        ? `A music example number ${index} is ready.`
        : `The music example number ${index} is ready.`,
    owner: `Broad${index}`,
    license: 'CC BY 2.0 FR',
  }));
  const targetedResults = [
    {
      id: 2_001,
      text: 'An unusual music lesson began today.',
      owner: 'TargetOne',
      license: 'CC BY 2.0 FR',
    },
    {
      id: 2_002,
      text: 'We heard an inspiring music performance.',
      owner: 'TargetTwo',
      license: 'CC BY 2.0 FR',
    },
  ];
  let targetedRequests = 0;

  await page.unroute('https://api.tatoeba.org/v1/sentences?**');
  await page.route('https://api.tatoeba.org/v1/sentences?**', async (route) => {
    const query = new URL(route.request().url()).searchParams.get('q');
    const data = query === 'music =an' ? targetedResults : broadResults;
    if (query === 'music =an') targetedRequests += 1;

    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        data,
        paging:
          data === broadResults
            ? {
                has_next: true,
                next: 'https://api.tatoeba.org/v1/sentences?lang=eng&after=next',
              }
            : { has_next: false },
      }),
    });
  });

  await page.getByRole('button', { name: 'music', exact: true }).click();

  await expect(page.locator('.exercise-card')).toHaveCount(6);
  await expect(page.getByText(/TargetOne on Tatoeba|TargetTwo on Tatoeba/).first()).toBeVisible();
  expect(targetedRequests).toBe(1);
});

test('recommends another topic when the complete result pool lacks variety', async ({ page }) => {
  let requestCount = 0;

  await page.unroute('https://api.tatoeba.org/v1/sentences?**');
  await page.route('https://api.tatoeba.org/v1/sentences?**', async (route) => {
    requestCount += 1;
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ data: apiSentences.slice(0, 2), paging: { has_next: false } }),
    });
  });

  await page.getByRole('button', { name: 'music', exact: true }).click();

  await expect(
    page.getByText(/Further searches are unlikely to help, so try a different or broader topic/),
  ).toBeVisible();
  await expect(page.locator('.exercise-card')).toHaveCount(0);
  expect(requestCount).toBe(1);
});

test('requires every answer and supports correction without revealing it', async ({ page }) => {
  await page.getByRole('button', { name: 'music', exact: true }).click();
  await expect(page.locator('.exercise-card')).toHaveCount(6);

  await page
    .locator('.exercise-card')
    .first()
    .getByRole('button', { name: 'a', exact: true })
    .click();
  await page.getByRole('button', { name: 'Check my answers' }).click();
  await expect(
    page.getByText('Choose an article for every sentence before checking'),
  ).toBeVisible();

  for (const card of await page.locator('.exercise-card').all()) {
    await card.getByRole('button', { name: 'a', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Check my answers' }).click();
  await expect(page.getByText('Try another article').first()).toBeVisible();
});

test('renders API text as text rather than executable markup', async ({ page }) => {
  const unsafeSentence = {
    ...apiSentences[0],
    text: '<img src=x onerror="document.body.dataset.pwned=1"> The image is broken.',
  };

  await page.unroute('https://api.tatoeba.org/v1/sentences?**');
  await page.route('https://api.tatoeba.org/v1/sentences?**', async (route) => {
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        data: [unsafeSentence, ...apiSentences.slice(1)],
        paging: { has_next: false },
      }),
    });
  });

  await page.getByRole('button', { name: 'music', exact: true }).click();

  await expect(page.locator('.exercise-card', { hasText: '<img src=x onerror=' })).toHaveCount(1);
  await expect(page.locator('.exercise-card img')).toHaveCount(0);
  await expect(page.locator('body')).not.toHaveAttribute('data-pwned', '1');
});

test('does not repeat the previous complete answer sequence', async ({ page }) => {
  await page.getByRole('button', { name: 'music', exact: true }).click();
  await expect(page.locator('.exercise-card')).toHaveCount(6);
  const firstSequence = await getAnswerSequence(page);

  await page.getByRole('button', { name: 'Try another set' }).click();
  await expect
    .poll(async () => (await getAnswerSequence(page)).join(','))
    .not.toBe(firstSequence.join(','));

  const secondSequence = await getAnswerSequence(page);
  expect(secondSequence).not.toEqual(firstSequence);
});

test('has no automatically detectable accessibility violations', async ({ page }) => {
  await page.getByRole('button', { name: 'music', exact: true }).click();
  await expect(page.locator('.exercise-card')).toHaveCount(6);

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
