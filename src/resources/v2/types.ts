// V2 (ADE gateway) types.
//
// The response models below mirror the wire JSON (snake_case), matching the
// convention used by the rest of the SDK. The unified `Job` / `JobList` shapes
// are a hand-written, normalized ergonomic layer over the divergent parse and
// extract job envelopes and therefore use idiomatic camelCase; the full
// original envelope is always available on `Job.raw`.

/**
 * Common job status across parse, extract, and workflow jobs. Parse and extract
 * listings both report `cancelled`; workflow jobs never do, but the union is
 * shared so callers only learn one enum.
 */
export type JobStatus = 'pending' | 'processing' | 'completed' | 'failed' | 'cancelled';

export interface JobError {
  code: string | null;

  message: string | null;
}

/**
 * One normalized job shape across parse, extract, build-schema, ground, and
 * workflow (the envelopes diverge upstream). `result` is a `V2ParseResponse`
 * for parse jobs, a `V2ExtractResult` for extract jobs, a `V2BuildSchemaResult`
 * for build-schema jobs, a `V2GroundResult` for ground jobs, and a
 * `V2WorkflowResult` for workflow jobs, or `null` until completion. `raw`
 * retains the full original envelope for any field not surfaced here (e.g.
 * `org_id`, `output_url`, `model_version`).
 */
export interface Job {
  job_id: string;

  status: JobStatus;

  created_at: Date | null;

  completed_at: Date | null;

  /**
   * Estimated completion as a decimal from 0 to 1 while `processing` — an
   * estimate, not a measurement: it typically advances between polls, may jump
   * forward when the service reports a real milestone (e.g. parsed pages), and
   * approaches but never reaches 1 (long-running jobs plateau near 0.98).
   * Completion is signalled by `status`, and a job may complete from any
   * progress value.
   */
  progress: number | null;

  result: V2ParseResponse | V2ExtractResult | V2BuildSchemaResult | V2GroundResult | V2WorkflowResult | null;

  /**
   * The result's metadata block (billing included), present alongside
   * `raw.output_url` once a job created with `output_save_url` has `completed`
   * — the delivery moves the content, not the receipt. Parse jobs carry a
   * `V2ParseMetadata`; extract jobs carry an untyped block of the same shape as
   * their inline `result.metadata`. `null` for inline jobs, which carry their
   * metadata inside `result` instead.
   */
  metadata?: V2ParseMetadata | Record<string, unknown> | null;

  error: JobError | null;

  /**
   * Why a `processing` job is waiting. `rate_limited` means the job is queued
   * until your plan's rate limit has room for it; it can appear up to a minute
   * after the wait starts. Absent when the job is not waiting. Reported by
   * extract jobs.
   */
  pending_reason?: 'rate_limited' | null;

  /** `true` when `status` is `completed`, `failed`, or `cancelled`. */
  is_terminal: boolean;

  raw: Record<string, unknown>;
}

/**
 * A page of normalized jobs plus the pagination envelope. `org_id` is populated
 * for parse listings, `page`/`page_size` for extract/workflow listings.
 */
export interface JobList {
  jobs: Array<Job>;

  has_more: boolean;

  org_id: string | null;

  page: number | null;

  page_size: number | null;
}

/** Billing summary: the service tier the request ran in and the credits charged. */
export interface V2Billing {
  service_tier?: 'standard' | 'priority' | null;

  total_credits?: number | null;

  /** Characters in the input markdown as submitted — the input basis of the charge. Extract responses only. */
  input_markdown_chars?: number | null;

  /** Characters in the serialized extraction output — the output basis of the charge. Extract responses only. */
  output_extraction_chars?: number | null;
}

// ---- Parse ----

export interface V2ParseBilling {
  service_tier?: 'standard' | 'priority' | null;

  total_credits?: number | null;
}

export interface V2ParseMetadata {
  req_id?: string | null;

  job_id?: string | null;

  model_version?: string | null;

  page_count?: number | null;

  markdown_chars?: number | null;

  /** Number of Unicode code points in the returned `markdown` string. */
  output_markdown_chars?: number | null;

  /** 1-indexed pages that failed to parse. Empty when all pages succeed. */
  failed_pages?: Array<number> | null;

  /** Total processing time in milliseconds. Required per spec; the value may be `null`. */
  duration_ms: number | null;

  billing?: V2ParseBilling | null;

  /**
   * Units of every `range` offset in the response. Always `unicode_codepoints`
   * (Unicode code points into `markdown`).
   */
  range_units?: 'unicode_codepoints';

  /** URL of the OpenAPI spec covering this API, for inspection and client generation. */
  openapi_spec?: string;

  /**
   * The name of the parsed document: the uploaded file's name, or the name
   * taken from `document_url`. `null` when the document has no name. Under
   * zero data retention, also `null` when every page failed or the result was
   * delivered to `output_save_url`.
   */
  filename: string | null;

  /** The ID of the organization that sent the request. */
  org_id: string | null;
}

/** `[start, end)` Unicode code-point offsets into the top-level `markdown`. */
export type V2Span = [number, number];

/** A `[start, end)` slice of the top-level `markdown` string, in `metadata.range_units`. */
export interface V2Range {
  start: number;

  end: number;
}

/**
 * Axis-aligned bounding box in normalized page coordinates: each value is a
 * fraction of the page width (`xmin`/`xmax`) or height (`ymin`/`ymax`) in
 * `[0, 1]`, carried to at most 5 decimal places. To convert to pixels,
 * multiply by the dimensions of whatever raster of the page you are drawing
 * on. The gateway clamps and rounds before serializing, so the value read
 * back here is exactly the stored one — there is nothing finer behind it.
 */
export interface V2GroundingBox {
  xmin: number;

  ymin: number;

  xmax: number;

  ymax: number;
}

/**
 * Where a node lives: its 1-indexed `page`, its `range` slice of the top-level
 * `markdown`, and its bounding `box` in normalized page coordinates. The same
 * shape is used for page nodes, element nodes, and each `atomic_grounding`
 * entry, so any grounding object is self-contained.
 */
export interface V2Grounding {
  /**
   * 1-indexed page number. Omitted (or `null`) when the source is a workbook,
   * which has no pages. Test with `== null` to cover both.
   */
  page?: number | null;

  range: V2Range;

  /**
   * Bounding box in normalized page coordinates (`0`–`1` fractions of page
   * width/height, at most 5 decimal places). A page node's box is always the
   * full page `{ xmin: 0, ymin: 0, xmax: 1, ymax: 1 }`. Omitted (or `null`)
   * when the source is a workbook, which has no visual position; for content
   * parsed out of an image embedded in a spreadsheet, it is the fraction of
   * that image. Test with `== null` to cover both.
   */
  box?: V2GroundingBox | null;

  /**
   * How sure the model is of the text in this segment, in `[0, 1]`.
   *
   * Scored per **word**, and only there: it appears on the `atomic_grounding`
   * entries of a word-granularity model (`dpt-3-verity`), where it is the
   * lowest per-character OCR confidence in the word — so a word is only as
   * trustworthy as its weakest character. Optional per spec (it is not in
   * `Grounding.required`): the gateway *omits* the key on node-level grounding
   * — the `grounding` of a page, element, `table_cell`, or `table` — and on
   * models that ground at line granularity (`dpt-3-pro`), so it reads back as
   * `undefined` there rather than `null`. Test with `== null` to cover both.
   *
   * There is no rolled-up score to read off a parent: to judge a node, take
   * the minimum `confidence` over the segments below it yourself.
   *
   * No precision is promised — unlike a `box` coordinate, the value is not
   * documented as rounded, so compare against a threshold rather than
   * expecting a fixed number of decimal places.
   */
  confidence?: number | null;

  /**
   * Spreadsheets only: an Excel-style reference, with the sheet name, to the
   * content this grounding covers: `Sales!C5` for a cell, `Sales!C5:F20` for a
   * table, or the anchor cell (`Sales!B2`) for content parsed out of an
   * embedded image. Stable across re-parses of the same file, unlike an
   * element `id`. Omitted for page-based documents.
   */
  address?: string | null;
}

export type V2ElementType =
  | 'text'
  | 'table'
  | 'table_cell'
  | 'figure'
  | 'marginalia'
  | 'attestation'
  | 'logo'
  | 'card'
  | 'scan_code'
  | 'container'
  | 'field'
  | 'stamp'
  | 'watermark'
  | 'stroke';

/** A node in the `structure` tree (non-page element). */
export interface V2ParseElement {
  type: V2ElementType;

  /**
   * Element ID, unique within the document. Treat it as an opaque string: do not
   * parse it or assume a format. Stable within a response but not across
   * re-parses of the same document; for spreadsheet content, use
   * `grounding.address`, which is.
   */
  id: string;

  span: V2Span;

  /**
   * The element's spatial data: the page it appears on, its `[start, end)`
   * range in `markdown`, and its bounding box in normalized page coordinates.
   * Node-level grounding is unscored — `confidence` is omitted here, and lives
   * on the per-word `atomic_grounding` segments below instead.
   */
  grounding?: V2Grounding;

  /**
   * Fine-grained grounding segments, at whichever granularity the model reads
   * at: one entry per visual line for `dpt-3-pro`, one per word for
   * `dpt-3-verity` (each with its `confidence` where the snapshot reports it),
   * including the words inside table cells.
   * Present only on leaf elements; omitted entirely when
   * `options.atomic_grounding` is `false`. These segments are the only place a
   * `confidence` appears, so an element-level score is the minimum over the
   * segments here (for a `table`, over the segments of its cells).
   */
  atomic_grounding?: Array<V2Grounding> | null;

  /** This element's slice of `markdown`. Present only with `options.inline_markdown`. */
  markdown?: string | null;

  /**
   * The cells (`table_cell` elements) of a `table` element. On a model that
   * returns nested regions (the DPT-V preview of `dpt-3-verity`), also the
   * nested elements of a `container` and of any other element that holds
   * regions, such as the text inside a `figure` or the value written into a
   * `field`, in reading order. An element other than a `table` that has
   * `children` carries no `atomic_grounding`; its descendants do.
   */
  children?: Array<V2ParseElement> | null;

  /**
   * The model's classifier answers for this element, each with its confidence
   * in `[0, 1]`: `handwritten` (`printed` or `written`) on `text` elements,
   * `field_class` on `field` elements (`checkbox_on`, `checkbox_off`,
   * `radio_on`, `radio_off`, `write_in_blank`, `write_in_filled`, `box_blank`,
   * `box_filled`), and `stroke_class` on `stroke` elements. Present only on
   * models that classify elements (the DPT-V preview of `dpt-3-verity`);
   * omitted otherwise.
   */
  attributes?: Record<string, string | number | boolean> | null;

  row?: number | null;

  col?: number | null;

  colspan?: number | null;

  rowspan?: number | null;
}

export interface V2ParsePage {
  /** `page` for a page of a parsed document, `sheet` for one sheet of a parsed spreadsheet. */
  type?: 'page' | 'sheet';

  /** Absent on a `sheet` node, which has no page number. */
  page?: number;

  span: V2Span;

  width?: number | null;

  height?: number | null;

  dpi?: number | null;

  status?: 'ok' | 'failed';

  reason?: string | null;

  children?: Array<V2ParseElement>;

  /**
   * The page's spatial data: 1-indexed `page` number, `range` into `markdown`,
   * and a full-page `box`. A page node is unscored — `confidence` is omitted
   * here, and lives on the per-word `atomic_grounding` segments of the leaf
   * elements below.
   */
  grounding?: V2Grounding;

  /** This page's slice of `markdown`. Present only with `options.inline_markdown`. */
  markdown?: string | null;

  /**
   * The sheet name, present only on the node for one sheet of a parsed
   * spreadsheet. Omitted on a page node.
   */
  id?: string | null;
}

/** The document's hierarchical `structure`: pages and their elements. */
export interface V2ParseStructure {
  type?: 'document';

  children?: Array<V2ParsePage>;

  /** The full document markdown, mirroring the top-level `markdown`. Present only with `options.inline_markdown`. */
  markdown?: string | null;
}

/** V2 parse result: full `markdown` and hierarchical `structure` (grounding is inline on each node). */
export interface V2ParseResponse {
  markdown?: string | null;

  structure?: V2ParseStructure | null;

  metadata: V2ParseMetadata;
}

// ---- Extract ----

export interface V2ExtractMetadata {
  job_id: string;

  version: string;

  /** Resolved model version. Spec renamed `version` → `model_version`; both are surfaced. */
  model_version?: string;

  duration_ms: number;

  doc_id?: string | null;

  credit_usage?: number;

  billing?: V2Billing | null;

  /** Characters (Unicode code points) in the input markdown as submitted — the input basis of the credit charge. */
  input_markdown_chars?: number | null;

  /** Characters in the serialized extraction output — the output basis of the credit charge. */
  output_extraction_chars?: number | null;

  /**
   * Units of every `range` offset in the response. Always `unicode_codepoints`
   * (Unicode code points into `markdown`).
   */
  range_units?: 'unicode_codepoints';

  /** URL of the OpenAPI spec covering this API, for inspection and client generation. */
  openapi_spec?: string;

  /**
   * The name of the input markdown: the uploaded file's name,
   * `inline_markdown.md` for an inline `markdown` string, or the name taken
   * from `markdown_url`. `null` under zero data retention.
   */
  filename?: string | null;

  /** The ID of the organization that sent the request. */
  org_id?: string | null;
}

export interface V2ExtractResult {
  extraction: Record<string, unknown>;

  extraction_metadata: Record<string, unknown>;

  markdown: string;

  metadata: V2ExtractMetadata;

  /** Present when the output was delivered out-of-band (e.g. a ZDR save URL) instead of inline. */
  output_ref?: string | null;

  /**
   * Set when `options.strict` is false and the schema contained fields the
   * model could not extract — the extraction is partial.
   */
  schema_violation_error?: string | null;

  /** Non-fatal warnings emitted during extraction. */
  warnings?: Array<Record<string, unknown>>;
}

// ---- Build schema ----

/**
 * A structured warning from the schema-generation process. `code` classifies
 * the warning (e.g. `nonconformant_schema`); `msg` is the human-readable
 * description.
 */
export interface BuildSchemaWarning {
  code: string;

  msg: string;
}

/** Response metadata for a v2 build-schema call. */
export interface V2BuildSchemaMetadata {
  /** URL of the OpenAPI spec covering this API, for inspection and client generation. */
  openapi_spec: string;

  /** Gateway job id (workflow id). */
  job_id?: string;

  /** End-to-end request duration in milliseconds. Server-defaulted to `0`, so always present. */
  duration_ms: number;

  /**
   * Name of the first source document. Retained for v1 compatibility but not
   * populated in this version — always `null`.
   */
  filename?: string | null;

  /** Organization ID. */
  org_id?: string | null;

  /**
   * Model version used for generation. build-schema is version-free, so this is
   * always `null`; retained for v1 response-shape compatibility.
   */
  version?: string | null;

  billing?: V2Billing | null;

  /** Structured warnings from the schema-generation process. */
  warnings?: Array<BuildSchemaWarning>;
}

/**
 * V2 build-schema result. `extraction_schema` is the generated JSON Schema
 * serialized as a string (VTRA parity — the field is a string, not an object).
 */
export interface V2BuildSchemaResult {
  extraction_schema: string;

  metadata: V2BuildSchemaMetadata;
}

// ---- Ground ----

/** Response metadata for a v2 ground call. */
export interface V2GroundMetadata {
  job_id: string;

  duration_ms: number;

  billing?: V2Billing | null;

  /** URL of the OpenAPI spec covering this API, for inspection and client generation. */
  openapi_spec?: string;

  /** Always `null` or omitted: ground takes no document input. */
  filename?: string | null;

  /** The ID of the organization that sent the request. */
  org_id?: string | null;
}

/**
 * V2 ground result. `grounding` mirrors the `extraction_metadata` tree: nested
 * objects and arrays keep their shape, and each `{value, ranges}` leaf is
 * replaced by the list of `structure` blocks its ranges overlap (each entry
 * carrying `block_id`, `type`, an optional `parent_id`, the block's own
 * `grounding`, and — when present — the overlapping `atomic_grounding` subset).
 * A leaf is `null` for a synthesised value and `[]` when no block overlapped.
 */
export interface V2GroundResult {
  grounding: Record<string, unknown>;

  metadata: V2GroundMetadata;
}

// ---- Workflow ----

export interface V2WorkflowMetadata {
  job_id: string;

  duration_ms: number;

  credit_usage?: number;

  billing?: V2Billing | null;
}

/** Result of a `parse-extract` workflow: step results keyed by step name (or a caller projection). */
export interface V2WorkflowResult {
  output: Record<string, unknown>;

  metadata: V2WorkflowMetadata;
}

// ---- Recipes ----

/** A region of a page, as fractions of the page's width and height in `[0, 1]`. */
export interface V2RecipeBox {
  /** Left edge, as a fraction of the page width. */
  xmin: number;

  /** Top edge, as a fraction of the page height. */
  ymin: number;

  /** Right edge, as a fraction of the page width. */
  xmax: number;

  /** Bottom edge, as a fraction of the page height. */
  ymax: number;
}

/** A page or file that a check or review item refers to. */
export interface V2RecipeSource {
  /** The file name. */
  document: string;

  /** The 1-based page, or `null` for the whole file. */
  page?: number | null;

  /**
   * The region of the page the source is about, such as the line or table cell
   * that shows a value; `null` for the whole page. Returned from runtime version
   * `recipe-run-20261210`.
   */
  box?: V2RecipeBox | null;
}

/** The result of one of the recipe's checks on the final output. */
export interface V2RecipeCheckResult {
  /** The check function's name. */
  name: string;

  /** `true` when `result` is `passed`. */
  passed: boolean;

  /**
   * `passed`, `failed`, or `undetermined` (the check could not decide). Rely on
   * the output only where no check failed or is undetermined.
   */
  result?: 'passed' | 'failed' | 'undetermined';

  /**
   * `agent` when the check had a model look at the case's pages, `code` when it
   * only ran code. Set by the run, never by the recipe.
   */
  by?: 'code' | 'agent';

  /** Why the check decided what it did, when it says. */
  reason?: string | null;

  /** What the check found. */
  problems?: Array<string>;

  /** The pages or files the check looked at. */
  sources?: Array<V2RecipeSource>;
}

/** Something the run could not settle, for a person to look at. */
export interface V2RecipeReviewItem {
  /** Why a person must look, in plain words. */
  reason: string;

  /**
   * A JSON pointer into `output`, such as `/patient/date_of_birth`, or `null`
   * for the whole case.
   */
  field?: string | null;

  /** The pages it is about. */
  sources?: Array<V2RecipeSource>;
}

/** How to show a highlighted value. */
export type V2RecipeHighlightFormat = 'money' | 'number' | 'percent' | 'date' | 'text' | 'yesno' | 'list';

/** A value in a highlight: a number, text, yes/no, a list, or `null`. */
export type V2RecipeHighlightValue =
  boolean | number | string | Array<boolean | number | string | null> | null;

/** One highlighted fact taken from the output. */
export interface V2RecipeHighlightFigure {
  /** What the value is, in the reader's words. */
  label: string;

  /** The value, taken from the output. */
  value: V2RecipeHighlightValue;

  /** How to show the value. */
  format?: V2RecipeHighlightFormat | null;

  /** `good`, `warn`, `bad`, or `neutral`. */
  tone?: 'good' | 'warn' | 'bad' | 'neutral' | null;

  /** A short word that sums up the value, such as `NEGATIVE CASH FLOW`. */
  verdict?: string | null;
}

/** One column of a highlight table. */
export interface V2RecipeHighlightColumn {
  /** The column's heading. */
  label: string;

  /** How to show the column's values. */
  format?: V2RecipeHighlightFormat | null;
}

/** A small table in the highlights. */
export interface V2RecipeHighlightTable {
  /** The table's title. */
  label: string;

  /** The columns, in order. */
  columns: Array<V2RecipeHighlightColumn>;

  /** One cell per column in each row. */
  rows: Array<Array<V2RecipeHighlightValue>>;
}

/** A list of things a person should look at. */
export interface V2RecipeHighlightList {
  /** What the items are, such as `Years with no K-1`. */
  label: string;

  /** The things to look at. */
  items: Array<string>;
}

/** The summary a recipe computes from its output, to show first. Every part is optional. */
export interface V2RecipeHighlights {
  /** The one answer the reader waits for. */
  headline?: V2RecipeHighlightFigure | null;

  /** Key facts, most important first. */
  figures?: Array<V2RecipeHighlightFigure>;

  /** Small tables. */
  tables?: Array<V2RecipeHighlightTable>;

  /** Lists of things a person should look at. */
  watch?: Array<V2RecipeHighlightList>;
}

/** Which recipe produced the output. */
export interface V2RecipeInfo {
  /** The recipe's name, from its `SKILL.md`. */
  name: string;

  /** SHA-256 of the recipe zip, so you know which recipe made the output. */
  digest: string;
}

/** Information about a recipe run. */
export interface V2RecipeRunMetadata {
  /** The run's ID. Give it to support. */
  run_id: string;

  /** The runtime version that ran. */
  version: string;

  /** The number of documents. */
  documents: number;

  /** The number of pages. */
  pages: number;

  /** The time the run took, in milliseconds. */
  duration_ms: number;

  /** URL of the OpenAPI spec covering this API, for inspection and client generation. */
  openapi_spec: string;

  /** Which recipe produced the output. */
  recipe?: V2RecipeInfo | null;

  /** Your `reference` for the case, as sent. */
  reference?: string | null;
}

/**
 * The result of a completed recipe job: the output, what a person must
 * review, and the result of each of the recipe's checks.
 */
export interface V2RecipeRunResult {
  /**
   * `success`: no check failed and nothing needs a person, so use the output.
   * `needs_attention`: no check failed, but `review` lists what a person must
   * look at. `checks_failed`: a check failed or could not decide, so do not
   * rely on the fields it names.
   */
  status?: 'success' | 'needs_attention' | 'checks_failed' | null;

  /** The output, valid against the recipe's `schema.json`. */
  output?: Record<string, unknown> | null;

  /** What a person must look at; empty when nothing. */
  review?: Array<V2RecipeReviewItem>;

  /** The result of each check in the recipe's `checks/` on the final output. */
  checks?: Array<V2RecipeCheckResult>;

  /** The recipe's summary of the output, to show first; `null` when the recipe has none. */
  highlights?: V2RecipeHighlights | null;

  metadata?: V2RecipeRunMetadata | null;
}

/**
 * A recipe job: the unified `Job` shape with `result` typed as the recipe
 * output. `result` is `null` until the job has `completed`.
 */
export interface V2RecipeJob extends Omit<Job, 'result'> {
  result: V2RecipeRunResult | null;
}

/** A page of recipe jobs plus the pagination fields. */
export interface V2RecipeJobList extends Omit<JobList, 'jobs'> {
  jobs: Array<V2RecipeJob>;
}

const TERMINAL_STATUSES: ReadonlySet<JobStatus> = new Set<JobStatus>(['completed', 'failed', 'cancelled']);

export function isTerminalStatus(status: JobStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}
