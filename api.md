# LandingAIADE

Types:

- <code><a href="./src/resources/top-level.ts">ClassifyResponse</a></code>
- <code><a href="./src/resources/top-level.ts">ExtractResponse</a></code>
- <code><a href="./src/resources/top-level.ts">ExtractBuildSchemaResponse</a></code>
- <code><a href="./src/resources/top-level.ts">ParseResponse</a></code>
- <code><a href="./src/resources/top-level.ts">SectionResponse</a></code>
- <code><a href="./src/resources/top-level.ts">SplitResponse</a></code>

Methods:

- <code title="post /v1/ade/classify">client.<a href="./src/index.ts">classify</a>({ ...params }) -> ClassifyResponse</code>
- <code title="post /v1/ade/extract">client.<a href="./src/index.ts">extract</a>({ ...params }) -> ExtractResponse</code>
- <code title="post /v1/ade/extract/build-schema">client.<a href="./src/index.ts">extractBuildSchema</a>({ ...params }) -> ExtractBuildSchemaResponse</code>
- <code title="post /v1/ade/parse">client.<a href="./src/index.ts">parse</a>({ ...params }) -> ParseResponse</code>
- <code title="post /v1/ade/section">client.<a href="./src/index.ts">section</a>({ ...params }) -> SectionResponse</code>
- <code title="post /v1/ade/split">client.<a href="./src/index.ts">split</a>({ ...params }) -> SplitResponse</code>

# Shared

Types:

- <code><a href="./src/resources/shared.ts">ParseGroundingBox</a></code>
- <code><a href="./src/resources/shared.ts">ParseMetadata</a></code>

# ParseJobs

Types:

- <code><a href="./src/resources/parse-jobs.ts">ParseJobCreateResponse</a></code>
- <code><a href="./src/resources/parse-jobs.ts">ParseJobListResponse</a></code>
- <code><a href="./src/resources/parse-jobs.ts">ParseJobGetResponse</a></code>

Methods:

- <code title="post /v1/ade/parse/jobs">client.parseJobs.<a href="./src/resources/parse-jobs.ts">create</a>({ ...params }) -> ParseJobCreateResponse</code>
- <code title="get /v1/ade/parse/jobs">client.parseJobs.<a href="./src/resources/parse-jobs.ts">list</a>({ ...params }) -> ParseJobListResponse</code>
- <code title="get /v1/ade/parse/jobs/{job_id}">client.parseJobs.<a href="./src/resources/parse-jobs.ts">get</a>(jobID) -> ParseJobGetResponse</code>

# ExtractJobs

Types:

- <code><a href="./src/resources/extract-jobs.ts">ExtractJobCreateResponse</a></code>
- <code><a href="./src/resources/extract-jobs.ts">ExtractJobListResponse</a></code>
- <code><a href="./src/resources/extract-jobs.ts">ExtractJobGetResponse</a></code>

Methods:

- <code title="post /v1/ade/extract/jobs">client.extractJobs.<a href="./src/resources/extract-jobs.ts">create</a>({ ...params }) -> ExtractJobCreateResponse</code>
- <code title="get /v1/ade/extract/jobs">client.extractJobs.<a href="./src/resources/extract-jobs.ts">list</a>({ ...params }) -> ExtractJobListResponse</code>
- <code title="get /v1/ade/extract/jobs/{job_id}">client.extractJobs.<a href="./src/resources/extract-jobs.ts">get</a>(jobID) -> ExtractJobGetResponse</code>

# V2

The `client.v2` sub-client targets LandingAI's next-generation ADE gateway on its own host (`api.ade.[env].landing.ai`), separate from the V1 host (`api.va.[env].landing.ai`). It is **additive** — `client.v2.*` is a separate surface from the top-level `client.*` (V1) methods above, and using it does not change any V1 behavior.

Every node in a parse `structure` tree carries a <a href="./src/resources/v2/types.ts">`V2Grounding`</a> (`{ page, range, box }`, plus an optional `confidence`). `confidence` is scored per **word** and only there: word-granularity models (`dpt-3-verity`) populate it on each `atomic_grounding` entry, where it is the lowest per-character OCR confidence in that word. It is omitted on node-level grounding — the `grounding` of a page, element, `table_cell`, or `table` — and on line-granularity models (`dpt-3-pro`), so test it with `== null`. There is no rolled-up score on a parent: to judge a node, take the minimum over the segments below it.

A <a href="./src/resources/v2/types.ts">`V2GroundingBox`</a> coordinate arrives at a fixed precision — at most 5 decimal places, clamped and rounded by the gateway before serializing, so it is the stored value rather than a truncation of something finer. `confidence` carries no such promise: the spec pins its `[0, 1]` range only, so compare it against a threshold rather than expecting a fixed number of decimal places.

`client.v2.parse` and `client.v2.parseJobs.create` accept an optional `password` for an encrypted PDF (sent inside `options` on the wire); the document is decrypted at the start of processing and the password is not retained with the result. It is for PDFs only — a password sent with an image or an Office document is a `422` (`password_unsupported_content_type`), as are a wrong password (`encrypted_pdf_wrong_password`) and a locked PDF submitted without one (`encrypted_pdf_password_required`).

`client.v2.parseJobs` and `client.v2.extractJobs` both return a single, unified <a href="./src/resources/v2/types.ts">`Job`</a> shape even though the underlying parse/extract job envelopes differ upstream — `Job.raw` retains the full original envelope as an escape hatch. `Job.metadata` carries the envelope's top-level metadata receipt (a <a href="./src/resources/v2/types.ts">`V2ParseMetadata`</a> for parse jobs), returned alongside `raw.output_url` when a job created with `output_save_url` completes; it is `null` for inline jobs, whose metadata lives on `Job.result`.

`client.v2.extract` and `client.v2.extractJobs.create` take `strict` and `grounding`. Both are hand-written top-level shorthands: the contract declares them inside the nested `options` object, which neither method surfaces, and `ade-python` exposes the same two with the same semantics. `grounding: false` skips the grounding stage, so every `extraction_metadata` leaf comes back with `ranges: null` and the request finishes faster. With grounding off, the `extraction` itself can differ slightly from a grounded run (empty leaves are not nulled, all-empty array rows are not dropped). Omitting either one — or passing `null` — leaves its key out, so the server default applies (`strict` false, `grounding` true).

`client.v2.parseJobs.list` and `client.v2.extractJobs.list` take `page_size`, which the request carries as the contract's `pageSize` query parameter (the listing still echoes the effective size back as `JobList.page_size`, so the SDK name follows the response). An extract listing can report a `cancelled` job, the same terminal status parse listings already use; `Job.is_terminal` is `true` for it. While an extract job is `processing` but queued behind your plan's rate limit, `Job.pending_reason` is `'rate_limited'`; it is absent otherwise.

`client.v2.recipesJobs` runs a recipe on the documents of one case. It is async only: `create` takes the recipe folder as a zip (`recipe`), the case's files (`documents`, each sent as its own `documents` part, so each needs its own file name), and optional `reference` and `version`. It returns a <a href="./src/resources/v2/types.ts">`V2RecipeJob`</a>, the unified `Job` shape with `result` typed as a <a href="./src/resources/v2/types.ts">`V2RecipeRunResult`</a>: the `output`, the `review` items a person must look at, the result of each of the recipe's `checks`, and the recipe's `highlights`.

`V2ParseMetadata` carries the parsed document's `filename` and the requesting `org_id` (each `null` when not available); `V2ExtractMetadata` and `V2GroundMetadata` carry the same two fields, omitted when not available. For spreadsheets, a `V2Grounding` carries an Excel-style `address` (such as `Sales!C5`) that is stable across re-parses, and a sheet's node in `structure` carries the sheet name as `id`. On models that classify elements, a `V2ParseElement` carries the classifier answers in `attributes`.

Types:

- <code><a href="./src/resources/v2/types.ts">Job</a></code>
- <code><a href="./src/resources/v2/types.ts">JobError</a></code>
- <code><a href="./src/resources/v2/types.ts">JobList</a></code>
- <code><a href="./src/resources/v2/types.ts">JobStatus</a></code>
- <code><a href="./src/resources/v2/types.ts">V2ParseResponse</a></code>
- <code><a href="./src/resources/v2/types.ts">V2ParseMetadata</a></code>
- <code><a href="./src/resources/v2/types.ts">V2Grounding</a></code>
- <code><a href="./src/resources/v2/types.ts">V2GroundingBox</a></code>
- <code><a href="./src/resources/v2/types.ts">V2ExtractResult</a></code>
- <code><a href="./src/resources/v2/types.ts">V2BuildSchemaResult</a></code>
- <code><a href="./src/resources/v2/types.ts">V2BuildSchemaMetadata</a></code>
- <code><a href="./src/resources/v2/types.ts">BuildSchemaWarning</a></code>
- <code><a href="./src/resources/v2/types.ts">V2GroundResult</a></code>
- <code><a href="./src/resources/v2/types.ts">V2GroundMetadata</a></code>
- <code><a href="./src/resources/v2/types.ts">V2WorkflowResult</a></code>
- <code><a href="./src/resources/v2/types.ts">V2RecipeJob</a></code>
- <code><a href="./src/resources/v2/types.ts">V2RecipeJobList</a></code>
- <code><a href="./src/resources/v2/types.ts">V2RecipeRunResult</a></code>
- <code><a href="./src/resources/v2/types.ts">V2RecipeRunMetadata</a></code>
- <code><a href="./src/resources/v2/types.ts">V2RecipeCheckResult</a></code>
- <code><a href="./src/resources/v2/types.ts">V2RecipeReviewItem</a></code>
- <code><a href="./src/resources/v2/types.ts">V2RecipeHighlights</a></code>

Methods:

- <code title="post /v2/parse">client.v2.<a href="./src/resources/v2/v2.ts">parse</a>({ ...params }) -> V2ParseResponse</code>
- <code title="post /v2/extract">client.v2.<a href="./src/resources/v2/v2.ts">extract</a>({ ...params }) -> V2ExtractResult</code>
- <code title="post /v2/ground">client.v2.<a href="./src/resources/v2/v2.ts">ground</a>({ ...params }) -> V2GroundResult</code>
- <code title="post /v2/parse/jobs">client.v2.parseJobs.<a href="./src/resources/v2/parse.ts">create</a>({ ...params }) -> Job</code>
- <code title="get /v2/parse/jobs/{job_id}">client.v2.parseJobs.<a href="./src/resources/v2/parse.ts">get</a>(jobID) -> Job</code>
- <code title="get /v2/parse/jobs">client.v2.parseJobs.<a href="./src/resources/v2/parse.ts">list</a>({ ...params }) -> JobList</code>
- <code>client.v2.parseJobs.<a href="./src/resources/v2/parse.ts">wait</a>(jobID, { ...options }) -> Job</code>
- <code title="post /v2/extract/jobs">client.v2.extractJobs.<a href="./src/resources/v2/extract.ts">create</a>({ ...params }) -> Job</code>
- <code title="get /v2/extract/jobs/{job_id}">client.v2.extractJobs.<a href="./src/resources/v2/extract.ts">get</a>(jobID) -> Job</code>
- <code title="get /v2/extract/jobs">client.v2.extractJobs.<a href="./src/resources/v2/extract.ts">list</a>({ ...params }) -> JobList</code>
- <code>client.v2.extractJobs.<a href="./src/resources/v2/extract.ts">wait</a>(jobID, { ...options }) -> Job</code>
- <code title="post /v2/recipes/jobs">client.v2.recipesJobs.<a href="./src/resources/v2/recipes.ts">create</a>({ ...params }) -> V2RecipeJob</code>
- <code title="get /v2/recipes/jobs/{job_id}">client.v2.recipesJobs.<a href="./src/resources/v2/recipes.ts">get</a>(jobID) -> V2RecipeJob</code>
- <code title="get /v2/recipes/jobs">client.v2.recipesJobs.<a href="./src/resources/v2/recipes.ts">list</a>({ ...params }) -> V2RecipeJobList</code>
- <code>client.v2.recipesJobs.<a href="./src/resources/v2/recipes.ts">wait</a>(jobID, { ...options }) -> V2RecipeJob</code>
- <code title="post /v2/workflow">client.v2.<a href="./src/resources/v2/v2.ts">workflow</a>({ ...params }) -> V2WorkflowResult</code>
- <code title="post /v2/workflow/jobs">client.v2.workflowJobs.<a href="./src/resources/v2/workflow.ts">create</a>({ ...params }) -> Job</code>
- <code title="get /v2/workflow/jobs/{job_id}">client.v2.workflowJobs.<a href="./src/resources/v2/workflow.ts">get</a>(jobID) -> Job</code>
- <code title="get /v2/workflow/jobs">client.v2.workflowJobs.<a href="./src/resources/v2/workflow.ts">list</a>({ ...params }) -> JobList</code>
- <code>client.v2.workflowJobs.<a href="./src/resources/v2/workflow.ts">wait</a>(jobID, { ...options }) -> Job</code>
