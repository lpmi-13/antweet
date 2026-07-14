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
];

async function mockTatoeba(page: Page): Promise<void> {
  await page.route('https://api.tatoeba.org/v1/sentences?**', async (route) => {
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ data: apiSentences, paging: { has_next: false } }),
    });
  });
}

test.beforeEach(async ({ page }) => {
  await mockTatoeba(page);
  await page.goto('/');
});

test('completes an attributed five-sentence exercise', async ({ page }) => {
  await page.getByLabel('What do you want to read about?').fill('music');
  await page.getByRole('button', { name: 'Start practising' }).click();

  await expect(page.getByRole('heading', { name: 'Articles in music' })).toBeVisible();
  await expect(page.locator('.exercise-card')).toHaveCount(5);
  await expect(page.getByText('Alice on Tatoeba')).toHaveAttribute(
    'href',
    'https://tatoeba.org/en/sentences/show/101',
  );

  const answers = ['the', 'a', 'an', 'the', 'a'];
  for (const [index, answer] of answers.entries()) {
    await page
      .locator('.exercise-card')
      .nth(index)
      .getByRole('button', { name: answer, exact: true })
      .click();
  }

  await page.getByRole('button', { name: 'Check my answers' }).click();
  await expect(page.getByText('5 / 5 correct')).toBeVisible();
  await expect(
    page.getByText('Perfect set — every article matches the original sentence.'),
  ).toBeVisible();
  await expect(page).toHaveURL(/\?topic=music$/);
});

test('requires every answer and supports correction without revealing it', async ({ page }) => {
  await page.getByRole('button', { name: 'music', exact: true }).click();
  await expect(page.locator('.exercise-card')).toHaveCount(5);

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

  await expect(page.locator('.exercise-card').first()).toContainText('<img src=x onerror=');
  await expect(page.locator('.exercise-card img')).toHaveCount(0);
  await expect(page.locator('body')).not.toHaveAttribute('data-pwned', '1');
});

test('has no automatically detectable accessibility violations', async ({ page }) => {
  await page.getByRole('button', { name: 'music', exact: true }).click();
  await expect(page.locator('.exercise-card')).toHaveCount(5);

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
