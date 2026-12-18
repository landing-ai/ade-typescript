import LandingAIADE, { LandingAIADEError, toFile } from 'landingai-ade';
import type { Fetch } from 'landingai-ade/internal/builtin-types';
import type { V2ParseResponse, V2RecipeRunResult } from 'landingai-ade/resources/v2';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** A client backed by a stub fetch, recording request URLs, methods and the last request body. */
function stubClient(handler: (url: string) => Response): {
  client: LandingAIADE;
  calls: Array<{ url: string; method: string }>;
  sentForm: () => FormData;
} {
  const calls: Array<{ url: string; method: string }> = [];
  let sentBody: unknown;
  const fetch: Fetch = async (input, init) => {
    const url = String(input);
    if (!url.startsWith('data:')) {
      // ignore the FormData-support probe
      calls.push({ url, method: init?.method ?? 'GET' });
      sentBody = init?.body;
    }
    return handler(url);
  };
  const client = new LandingAIADE({ apikey: 'k', environment: 'staging', maxRetries: 0, fetch });
  return {
    client,
    calls,
    sentForm: () => {
      if (sentBody === undefined) throw new Error('no request was recorded');
      return sentBody as FormData;
    },
  };
}

const RECIPE_RESULT: V2RecipeRunResult = {
  status: 'needs_attention',
  output: { patient: { date_of_birth: '1970-01-01' } },
  review: [
    {
      reason: 'The date is hard to read.',
      field: '/patient/date_of_birth',
      sources: [{ document: 'intake.pdf', page: 2, box: { xmin: 0.1, ymin: 0.2, xmax: 0.5, ymax: 0.25 } }],
    },
  ],
  checks: [
    {
      name: 'dob_present',
      passed: true,
      result: 'passed',
      by: 'code',
      problems: [],
      sources: [{ document: 'intake.pdf' }],
    },
    { name: 'signature_matches', passed: false, result: 'undetermined', by: 'agent', reason: 'Too blurry.' },
  ],
  highlights: {
    headline: { label: 'Date of birth', value: '1970-01-01', format: 'date', tone: 'neutral' },
    figures: [{ label: 'Pages', value: 3, format: 'number' }],
    tables: [{ label: 'Visits', columns: [{ label: 'Year' }, { label: 'Count' }], rows: [[2025, 4]] }],
    watch: [{ label: 'Years with no K-1', items: ['2023'] }],
  },
  metadata: {
    run_id: 'run-1',
    version: 'recipe-run-20261210',
    documents: 2,
    pages: 3,
    duration_ms: 1234,
    openapi_spec: 'https://example.com/openapi.json',
    recipe: { name: 'intake', digest: 'abc123' },
    reference: 'case-42',
  },
};

describe('client.v2.recipesJobs', () => {
  test('create posts a multipart form to /v2/recipes/jobs with documents repeated under one name', async () => {
    const { client, calls, sentForm } = stubClient(() =>
      jsonResponse({ job_id: 'recipe-run-1', status: 'pending', created_at: '2026-12-15T00:00:00Z' }, 202),
    );
    const job = await client.v2.recipesJobs.create({
      recipe: await toFile(Buffer.from('PK'), 'recipe.zip'),
      documents: [await toFile(Buffer.from('%PDF-a'), 'a.pdf'), await toFile(Buffer.from('%PDF-b'), 'b.pdf')],
      reference: 'case-42',
      version: 'recipe-run-20261210',
    });

    expect(calls).toEqual([{ url: 'https://api.ade.staging.landing.ai/v2/recipes/jobs', method: 'POST' }]);
    const form = sentForm();
    expect((form.get('recipe') as File).name).toBe('recipe.zip');
    const documents = form.getAll('documents') as File[];
    expect(documents.map((f) => f.name)).toEqual(['a.pdf', 'b.pdf']);
    // Never the indexed `documents[0]` spelling.
    expect(form.get('documents[0]')).toBeNull();
    expect(form.get('reference')).toBe('case-42');
    expect(form.get('version')).toBe('recipe-run-20261210');

    expect(job.job_id).toBe('recipe-run-1');
    expect(job.status).toBe('pending');
    expect(job.is_terminal).toBe(false);
    expect(job.created_at).toEqual(new Date('2026-12-15T00:00:00Z'));
    expect(job.result).toBeNull();
  });

  test('create leaves unset optional fields out of the form', async () => {
    const { client, sentForm } = stubClient(() => jsonResponse({ job_id: 'recipe-run-2' }, 202));
    await client.v2.recipesJobs.create({
      recipe: await toFile(Buffer.from('PK'), 'recipe.zip'),
      reference: null,
    });
    const form = sentForm();
    expect([...form.keys()]).toEqual(['recipe']);
  });

  test('get normalizes a completed job and types its result', async () => {
    const { client, calls } = stubClient(() =>
      jsonResponse({
        job_id: 'recipe-run-1',
        status: 'completed',
        created_at: '2026-12-15T00:00:00Z',
        completed_at: '2026-12-15T00:01:00Z',
        result: RECIPE_RESULT,
      }),
    );
    const job = await client.v2.recipesJobs.get('recipe-run-1');
    expect(calls).toEqual([
      { url: 'https://api.ade.staging.landing.ai/v2/recipes/jobs/recipe-run-1', method: 'GET' },
    ]);
    expect(job.status).toBe('completed');
    expect(job.is_terminal).toBe(true);
    expect(job.completed_at).toEqual(new Date('2026-12-15T00:01:00Z'));
    expect(job.result?.status).toBe('needs_attention');
    expect(job.result?.review?.[0]?.sources?.[0]?.box?.xmin).toBe(0.1);
    expect(job.result?.checks?.[1]?.result).toBe('undetermined');
    expect(job.result?.highlights?.headline?.value).toBe('1970-01-01');
    expect(job.result?.metadata?.reference).toBe('case-42');
    expect(job.result?.metadata?.recipe?.digest).toBe('abc123');
  });

  test('get maps a failed job error object', async () => {
    const { client } = stubClient(() =>
      jsonResponse({
        job_id: 'recipe-run-3',
        status: 'failed',
        error: { code: 'internal_error', message: 'boom' },
      }),
    );
    const job = await client.v2.recipesJobs.get('recipe-run-3');
    expect(job.status).toBe('failed');
    expect(job.is_terminal).toBe(true);
    expect(job.error).toEqual({ code: 'internal_error', message: 'boom' });
    expect(job.result).toBeNull();
  });

  test('get rejects an empty job ID before sending a request', async () => {
    const { client, calls } = stubClient(() => jsonResponse({}));
    await expect(client.v2.recipesJobs.get('')).rejects.toBeInstanceOf(LandingAIADEError);
    expect(calls).toEqual([]);
  });

  test('list sends pageSize and normalizes a cancelled job as terminal', async () => {
    const { client, calls } = stubClient(() =>
      jsonResponse({
        jobs: [
          { job_id: 'recipe-run-1', status: 'cancelled' },
          { job_id: 'recipe-run-2', status: 'failed', failure_reason: 'bad zip' },
        ],
        has_more: true,
        page: 1,
        page_size: 2,
      }),
    );
    const list = await client.v2.recipesJobs.list({ page: 1, page_size: 2 });
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe('/v2/recipes/jobs');
    expect(url.searchParams.get('pageSize')).toBe('2');
    expect(url.searchParams.get('page_size')).toBeNull();
    expect(list.jobs.map((j) => j.status)).toEqual(['cancelled', 'failed']);
    expect(list.jobs[0]!.is_terminal).toBe(true);
    expect(list.jobs[1]!.error).toEqual({ code: null, message: 'bad zip' });
    expect(list.has_more).toBe(true);
    expect(list.page).toBe(1);
    expect(list.page_size).toBe(2);
  });

  test('wait polls until the job is terminal', async () => {
    let polls = 0;
    const { client } = stubClient(() => {
      polls += 1;
      return polls < 2 ?
          jsonResponse({ job_id: 'recipe-run-1', status: 'processing', progress: 0.5 })
        : jsonResponse({ job_id: 'recipe-run-1', status: 'completed', result: RECIPE_RESULT });
    });
    const job = await client.v2.recipesJobs.wait('recipe-run-1', { pollInterval: 1 });
    expect(polls).toBe(2);
    expect(job.result?.output).toEqual(RECIPE_RESULT.output);
  });
});

describe('client.v2 response fields', () => {
  test('extractJobs.get surfaces pending_reason while a job waits on the rate limit', async () => {
    const { client } = stubClient(() =>
      jsonResponse({ job_id: 'ej-1', status: 'processing', pending_reason: 'rate_limited', progress: 0 }),
    );
    const job = await client.v2.extractJobs.get('ej-1');
    expect(job.pending_reason).toBe('rate_limited');
  });

  test('extractJobs.get leaves pending_reason absent when the job is not waiting', async () => {
    const { client } = stubClient(() => jsonResponse({ job_id: 'ej-1', status: 'processing' }));
    const job = await client.v2.extractJobs.get('ej-1');
    expect(job.pending_reason == null).toBe(true);
  });

  test('parse surfaces filename, org_id, element attributes, and spreadsheet grounding', async () => {
    const body: V2ParseResponse = {
      markdown: 'x',
      metadata: { duration_ms: 1, filename: 'book.xlsx', org_id: 'org-1' },
      structure: {
        type: 'document',
        children: [
          {
            type: 'page',
            page: 1,
            span: [0, 1],
            id: 'Sales',
            children: [
              {
                type: 'text',
                id: 'e1',
                span: [0, 1],
                attributes: { handwritten: 'written', confidence: 0.9 },
                grounding: {
                  page: 1,
                  range: { start: 0, end: 1 },
                  box: { xmin: 0, ymin: 0, xmax: 1, ymax: 1 },
                  address: 'Sales!C5',
                },
              },
            ],
          },
        ],
      },
    };
    const { client } = stubClient(() => jsonResponse(body));
    const res = await client.v2.parse({ document: await toFile(Buffer.from('x'), 'book.xlsx') });
    expect(res.metadata.filename).toBe('book.xlsx');
    expect(res.metadata.org_id).toBe('org-1');
    const page = res.structure!.children![0]!;
    expect(page.id).toBe('Sales');
    const element = page.children![0]!;
    expect(element.attributes).toEqual({ handwritten: 'written', confidence: 0.9 });
    expect(element.grounding?.address).toBe('Sales!C5');
  });

  test('extract and ground surface filename and org_id in metadata', async () => {
    const { client } = stubClient((url) =>
      url.endsWith('/v2/extract') ?
        jsonResponse({
          extraction: {},
          extraction_metadata: {},
          markdown: '',
          metadata: {
            job_id: 'j',
            version: 'v',
            duration_ms: 1,
            filename: 'inline_markdown.md',
            org_id: 'org-1',
          },
        })
      : jsonResponse({ grounding: {}, metadata: { job_id: 'g', duration_ms: 1, org_id: 'org-1' } }),
    );
    const extracted = await client.v2.extract({ schema: { type: 'object' }, markdown: 'hi' });
    expect(extracted.metadata.filename).toBe('inline_markdown.md');
    expect(extracted.metadata.org_id).toBe('org-1');
    const grounded = await client.v2.ground({ extraction_metadata: {}, structure: {} });
    expect(grounded.metadata.org_id).toBe('org-1');
    expect(grounded.metadata.filename == null).toBe(true);
  });
});
