// Normalize the divergent parse/extract/workflow job envelopes into one `Job`.
//
// The upstream envelopes differ in timestamp encoding (epoch seconds vs ISO
// strings), terminal payload field (`data`/`output_url` vs `result`), and
// failure representation (`failure_reason` string vs `error {code, message}`).

import {
  Job,
  JobError,
  JobStatus,
  V2BuildSchemaResult,
  V2ExtractResult,
  V2ParseResponse,
  V2RecipeJob,
  V2RecipeRunResult,
  V2WorkflowResult,
  isTerminalStatus,
} from './types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Parse an epoch-seconds number or an ISO string into a Date; `null` on failure. */
function toDate(value: unknown): Date | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'number') {
    // Epoch is in seconds (e.g. 1_700_000_000 -> 2023); 0 is a valid instant,
    // not "missing", so it must round-trip to 1970-01-01T00:00:00Z.
    const date = new Date(value * 1000);
    return isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === 'string') {
    const date = new Date(value);
    return isNaN(date.getTime()) ? null : date;
  }
  return null;
}

function toProgress(value: unknown): number | null {
  return typeof value === 'number' ? value : null;
}

function toStatus(value: unknown): JobStatus {
  // Unknown/renamed status from the gateway must not crash the normalizer; the
  // original raw status is still available via `job.raw`.
  if (
    value === 'pending' ||
    value === 'processing' ||
    value === 'completed' ||
    value === 'failed' ||
    value === 'cancelled'
  ) {
    return value;
  }
  return 'pending';
}

/**
 * Top-level envelope `metadata`: the receipt (billing included) a completed job
 * returns alongside `output_url` when its result was delivered to an
 * `output_save_url`. Absent on inline jobs, which carry it inside `result`.
 */
function toMetadata(raw: Record<string, unknown>): Record<string, unknown> | null {
  const metadata = raw['metadata'];
  return isRecord(metadata) ? metadata : null;
}

/** Extract job error: an `error {code, message}` object, or a `failure_reason` string (list envelope). */
function isoError(raw: Record<string, unknown>): JobError | null {
  const err = raw['error'];
  if (isRecord(err)) {
    return {
      code: typeof err['code'] === 'string' ? (err['code'] as string) : null,
      message: typeof err['message'] === 'string' ? (err['message'] as string) : null,
    };
  }
  if (raw['failure_reason']) {
    return { code: null, message: String(raw['failure_reason']) };
  }
  return null;
}

/**
 * Shared skeleton for the ISO-timestamp envelopes (extract, workflow), which
 * agree on everything except the concrete `result` payload type.
 */
function baseIsoJob(raw: Record<string, unknown>): Job {
  const status = toStatus(raw['status']);
  return {
    job_id: String(raw['job_id']),
    status,
    created_at: toDate(raw['created_at']),
    completed_at: toDate(raw['completed_at']),
    progress: toProgress(raw['progress']),
    result: null,
    error: isoError(raw),
    is_terminal: isTerminalStatus(status),
    raw,
  };
}

export function normalizeParseJob(raw: Record<string, unknown>): Job {
  const status = toStatus(raw['status']);
  // The parse-job envelope now carries the result under `result` (ISO-timestamp
  // shape, like extract); older servers used `data`. Accept either.
  const payload = raw['result'] ?? raw['data'];
  const result = isRecord(payload) ? (payload as unknown as V2ParseResponse) : null;

  // Prefer `created_at`; fall back to `received_at` (older envelope). Use `??`
  // (not truthiness) so an epoch-zero `created_at` is preserved rather than
  // falling through.
  const created = raw['created_at'] ?? raw['received_at'];

  return {
    job_id: String(raw['job_id']),
    status,
    created_at: toDate(created),
    completed_at: toDate(raw['completed_at']),
    progress: toProgress(raw['progress']),
    result,
    // Typed as `V2ParseMetadata` upstream; kept as the raw record so an
    // unrecognized field is never dropped (see `Job.metadata`).
    metadata: toMetadata(raw),
    // The get envelope carries `error {code, message}`; the list envelope a
    // `failure_reason` string. `isoError` handles both.
    error: isoError(raw),
    is_terminal: isTerminalStatus(status),
    raw,
  };
}

export function normalizeExtractJob(raw: Record<string, unknown>): Job {
  const job = baseIsoJob(raw);
  const payload = raw['result'];
  job.result = isRecord(payload) ? (payload as unknown as V2ExtractResult) : null;
  // Same receipt-alongside-`output_url` block as parse; the extract envelope
  // types it as a bare object upstream.
  job.metadata = toMetadata(raw);
  // Only `rate_limited` is documented; any other value is still on `job.raw`.
  const pendingReason = raw['pending_reason'];
  if (pendingReason === 'rate_limited' || pendingReason === null) {
    job.pending_reason = pendingReason;
  }
  return job;
}

export function normalizeBuildSchemaJob(raw: Record<string, unknown>): Job {
  const job = baseIsoJob(raw);
  const payload = raw['result'];
  job.result = isRecord(payload) ? (payload as unknown as V2BuildSchemaResult) : null;
  return job;
}

export function normalizeWorkflowJob(raw: Record<string, unknown>): Job {
  const job = baseIsoJob(raw);
  const payload = raw['result'];
  job.result = isRecord(payload) ? (payload as unknown as V2WorkflowResult) : null;
  return job;
}

/**
 * Normalize a recipe job (create, get, or list entry). Same ISO-timestamp shape
 * as extract: `result` once `completed`, `error {code, message}` once `failed`,
 * and a `failure_reason` string on list entries.
 */
export function normalizeRecipeJob(raw: Record<string, unknown>): V2RecipeJob {
  const { result: _unused, ...job } = baseIsoJob(raw);
  const payload = raw['result'];
  return { ...job, result: isRecord(payload) ? (payload as unknown as V2RecipeRunResult) : null };
}
