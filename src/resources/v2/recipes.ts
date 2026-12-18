import { LandingAIADEError } from '../../core/error';
import { type Uploadable } from '../../core/uploads';
import { RequestOptions } from '../../internal/request-options';
import { RepeatedFormField, multipartFormRequestOptions } from '../../internal/uploads';
import { path } from '../../internal/utils/path';
import { V2Resource, WaitOptions, buildJobList, jobsFromEnvelope, pollUntilTerminal } from './_base';
import { normalizeRecipeJob } from './_normalize';
import { V2JobListParams, buildJobListQuery } from './parse';
import { V2RecipeJob, V2RecipeJobList } from './types';

export interface V2RecipeJobCreateParams {
  /**
   * The recipe folder as a zip: `SKILL.md`, `schema.json`, and optional
   * `code/`, `data/`, `checks/`, `highlights/` and `records.schema.json`.
   */
  recipe: Uploadable;

  /**
   * The case's files. Each file is sent as its own `documents` part, so each
   * one needs its own file name.
   */
  documents?: Array<Uploadable> | null;

  /** Your own ID for the case, up to 128 characters. It comes back in `metadata.reference`. */
  reference?: string | null;

  /** The runtime version, such as `recipe-run-20261210`. Defaults to `recipe-run-latest`. */
  version?: string | null;
}

/**
 * Build the multipart form body for a recipe job. Every file in `documents` is
 * sent under the same `documents` field name, once per file, as the API
 * expects. Unset (`undefined`/`null`) fields are dropped.
 */
export function buildRecipeForm(params: V2RecipeJobCreateParams): Record<string, unknown> {
  const body: Record<string, unknown> = { recipe: params.recipe };
  if (params.documents != null && params.documents.length > 0) {
    body['documents'] = new RepeatedFormField(params.documents);
  }
  if (params.reference != null) {
    body['reference'] = params.reference;
  }
  if (params.version != null) {
    body['version'] = params.version;
  }
  return body;
}

export class RecipesJobs extends V2Resource {
  /**
   * Run a recipe on the documents of one case (`POST /v2/recipes/jobs`). Send
   * the recipe folder as a zip plus the case's files. Returns a `V2RecipeJob`
   * immediately (typically `pending`). Poll with `.get(jobID)` or block until
   * terminal with `.wait(jobID)`; once `completed`, `result` holds the output,
   * the fields a person must review, and the result of each of the recipe's
   * checks.
   */
  async create(body: V2RecipeJobCreateParams, options?: RequestOptions): Promise<V2RecipeJob> {
    const raw = await this._client.post<Record<string, unknown>>(
      this.v2Url('/v2/recipes/jobs'),
      multipartFormRequestOptions({ body: buildRecipeForm(body), ...options }, this._client),
    );
    return normalizeRecipeJob(raw);
  }

  /** Get the current status of a recipe job by `jobID`, including its result once completed. */
  async get(jobID: string, options?: RequestOptions): Promise<V2RecipeJob> {
    if (!jobID) {
      throw new LandingAIADEError(
        `Expected a non-empty value for 'jobID' but received ${JSON.stringify(jobID)}`,
      );
    }
    const raw = await this._client.get<Record<string, unknown>>(
      this.v2Url(path`/v2/recipes/jobs/${jobID}`),
      options,
    );
    return normalizeRecipeJob(raw);
  }

  /**
   * List your recipe jobs, newest first. A listed job can report `cancelled`
   * alongside the other statuses.
   */
  async list(query: V2JobListParams = {}, options?: RequestOptions): Promise<V2RecipeJobList> {
    const raw = await this._client.get<Record<string, unknown>>(this.v2Url('/v2/recipes/jobs'), {
      query: buildJobListQuery(query),
      ...options,
    });
    const jobs = jobsFromEnvelope(raw).map(normalizeRecipeJob);
    const { jobs: _unused, ...page } = buildJobList([], raw);
    return { ...page, jobs };
  }

  /** Block, polling `.get(jobID)` with backoff, until the job is terminal. */
  wait(jobID: string, options: WaitOptions = {}): Promise<V2RecipeJob> {
    return pollUntilTerminal(() => this.get(jobID), options);
  }
}
