import { describe, expect, it, vi } from 'vitest';
import { buildTatoebaSearchUrl, normalizeTopic, TatoebaSentenceSource } from '../src/api/tatoeba';

const validSentence = {
  id: 42,
  text: 'Music is a universal language.',
  owner: 'ExampleUser',
  license: 'CC BY 2.0 FR',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Tatoeba query construction', () => {
  it('normalizes user text without exposing search operators', () => {
    expect(normalizeTopic('  music | travel! <script>  ')).toBe('music travel script');
  });

  it('uses exact article matching and quality filters', () => {
    const url = buildTatoebaSearchUrl('climate change', 5);

    expect(url.origin).toBe('https://api.tatoeba.org');
    expect(url.searchParams.get('q')).toBe('climate change (=the|=a|=an)');
    expect(url.searchParams.get('list')).toBe('907');
    expect(url.searchParams.get('is_unapproved')).toBe('no');
    expect(url.searchParams.get('word_count')).toBe('5-25');
    expect(url.searchParams.get('limit')).toBe('20');
  });

  it('rejects punctuation-only topics', () => {
    expect(() => buildTatoebaSearchUrl('!!!')).toThrow('at least one letter or number');
  });
});

describe('TatoebaSentenceSource', () => {
  it('maps valid API data to attributed sentence records', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        data: [validSentence],
        paging: { has_next: false },
      }),
    );
    const source = new TatoebaSentenceSource(fetcher);

    await expect(source.search('music', { count: 1 })).resolves.toEqual([
      {
        ...validSentence,
        url: 'https://tatoeba.org/en/sentences/show/42',
      },
    ]);
  });

  it('deduplicates results, skips unusable text, and follows safe pagination', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({
          data: [
            validSentence,
            { ...validSentence, id: 43 },
            { ...validSentence, id: 44, text: 'No article appears here.' },
          ],
          paging: {
            has_next: true,
            next: 'https://api.tatoeba.org/v1/sentences?lang=eng&after=cursor',
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [{ ...validSentence, id: 45, text: 'The melody was unforgettable.' }],
          paging: { has_next: false },
        }),
      );
    const source = new TatoebaSentenceSource(fetcher);

    const results = await source.search('music', { count: 2 });

    expect(results.map(({ id }) => id)).toEqual([42, 45]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('does not follow an untrusted next-page URL', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        data: [],
        paging: { has_next: true, next: 'https://example.com/steal' },
      }),
    );
    const source = new TatoebaSentenceSource(fetcher);

    await expect(source.search('music')).resolves.toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('reports HTTP and malformed-response failures', async () => {
    const httpFailure = new TatoebaSentenceSource(
      vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({}, 503)),
    );
    const malformed = new TatoebaSentenceSource(
      vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ unexpected: true })),
    );

    await expect(httpFailure.search('music')).rejects.toThrow('HTTP 503');
    await expect(malformed.search('music')).rejects.toThrow('unexpected response');
  });
});
