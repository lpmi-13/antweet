# A(n)Tweet

A(n)Tweet is a static English-learning app for practicing the articles **a**, **an**, and
**the**. A learner searches for a topic, restores one missing article in each real English
sentence, and checks their answers.

The original project searched Twitter from an Express server (hence the name). This version is a
browser-only TypeScript application that searches the public
[Tatoeba API](https://api.tatoeba.org/) and can be deployed as static files on Netlify.

## Stack

- Node.js 24.17.0 LTS and npm 12.0.1
- Vite 8 and TypeScript 7
- Vitest for unit tests
- Playwright CLI with axe-core for desktop, mobile, security, and accessibility flows
- Biome for linting and formatting

There are no runtime npm dependencies, API credentials, server processes, or Netlify Functions.

## Development

Install the Node version declared in `.nvmrc`, then run:

```sh
npm ci
npm run dev
```

Useful commands:

```sh
npm run lint       # static analysis
npm test           # unit tests
npm run test:e2e   # Playwright CLI tests using installed Chrome
npm run build      # type-check and create dist/
npm run check      # lint, unit tests, build, and formatting
```

## Sentence selection

`TatoebaSentenceSource` searches the stable `/v1/sentences` endpoint with:

- English language and the learner's normalized topic
- an exact-match requirement for `a`, `an`, or `the`
- random ordering and a 5–25 word range
- Tatoeba's proofread English list 907
- unapproved and tagged vulgar/offensive sentences excluded

The client validates the JSON shape, only follows pagination URLs on `api.tatoeba.org`, removes
duplicates and URLs, and keeps each sentence's ID, contributor, and license. The last successful
topic is cached locally for seven days so a repeat exercise can survive a temporary API outage.

The app fetches a larger candidate pool and prefers a six-sentence set with exactly two examples
each of **a**, **an**, and **the**. When the available data cannot support that ideal set, it falls
back to five examples in a 2/2/1 distribution, four in a 2/1/1 distribution, or three with one of
each article. If the initial randomized response may have omitted usable matches, the app makes
targeted follow-up searches for the underrepresented articles and stops as soon as the ideal set
is possible. A response that exhausts the available matches is not retried; when it cannot support
even the three-question minimum, the learner is encouraged to choose a different or broader topic.

Answer order is randomized across the valid sequences. Only the complete sequence used for the
previous set is excluded; individual question positions may repeat, so a learner cannot rule out
an answer based on the preceding set. One article is hidden per sentence. The app restores the
original corpus wording rather than claiming that no other article could ever be grammatical in a
different context.

## Attribution

Tatoeba sentence text is generally provided under CC BY 2.0 FR. Every exercise links to its
source sentence, displays its contributor and license, and states that the sentence was adapted
by hiding an article.

See [Tatoeba's reuse guidance](https://en.wiki.tatoeba.org/articles/show/using-the-tatoeba-corpus)
before changing the attribution behavior or adding other corpus data.

## Netlify

`netlify.toml` configures:

- build command: `npm run build`
- publish directory: `dist`
- exact Node and npm versions
- a restrictive Content Security Policy and common security headers
- immutable caching for hashed Vite assets

Connect this repository to a Netlify project and deploy. No environment variables are required.

## Project layout

```text
src/api/       Tatoeba and replaceable sentence-source boundary
src/data/      local fallback cache
src/domain/    article matching and exercise creation
src/ui/        application state and safe DOM rendering
tests/         Vitest unit tests
e2e/           Playwright CLI browser tests
static/        files copied directly into the production build
```
