---
name: dimension-settings
description: Choose which dimensions a data source pre-computes for experiment results and set the values of exposure dimensions. Use when the user asks to "pre-compute a dimension", "set the values for the country dimension", "refresh top values", "turn off pre-compute for a SQL dimension", or "why does this dimension have no breakdown". For charting data, use analytics-explore.
---

# dimension-settings

Read and change a data source's dimension settings: whether each exposure dimension (a column of an assignment query) and each SQL dimension is pre-computed, and the values each exposure dimension breaks down by on each assignment query. Values come from a Top Values refresh of the assignment query or from a list the user supplies.

This workflow writes organization configuration, and every change alters how running experiments on the data source are analyzed at their next update. It does not create dimensions, assignment queries, or data sources.

## Workflow

### 1. Resolve the data source and read its settings

```bash
gb-call GET '/api/v1/data-sources?limit=100'
gb-call GET /api/v1/data-sources/<ds_id>/dimension-settings
```

Match the data source on `name` and `type`. Paginate with `offset` while `hasMore` is true. Assignment query ids are `assignmentQueries[].id` on the data source.

`dimensionSettings.dimensions` lists every exposure dimension, then every SQL dimension. Each has `precompute`. An exposure dimension also lists, per assignment query that has its column, `valuesSource` (`topValues` or `custom`), `values`, and the read-only `postStratified` and `traffic`. Settings the data source has never saved are derived from saved values, so read this before assuming a dimension is off.

### 2. Get values for an exposure dimension (only when it needs them)

For `custom` values, use the list the user gives you: 1 to 20 strings. For Top Values, tell the user the refresh runs one warehouse query per assignment query over the last 14 days, then start it after they agree:

```bash
echo '{"assignmentQueryIds": ["<assignment-query-id>"]}' | gb-call POST /api/v1/data-sources/<ds_id>/dimension-settings/top-values/refresh -
```

The `200` body is `{ "topValuesRuns": [{ "runId", "assignmentQueryId", "status", "error", "columns", ... }] }`, one per query in the order sent. Poll each run until `status` is no longer `running`:

```bash
sleep 10
gb-call GET /api/v1/data-sources/<ds_id>/dimension-settings/top-values/refresh/runs/<run-id>
```

Stop after about 12 polls (two minutes), report the latest `status` and the `runId`. On `succeeded`, show the user `columns[].topValues`. On `failed`, surface `error` and stop. To save values without a second step, send `"applyWhenFinished": true` with the refresh; each succeeded refresh then saves its values to that query's `topValues` exposure dimensions. That request can return a `202` held for a person's confirmation, with no refresh started; handle it as the router's failure modes describe.

### 3. Preview the change

List only the dimensions that change. Run it with `dryRun` first:

```bash
echo '{
  "dimensions": [
    { "type": "exposure", "column": "country", "precompute": true,
      "assignmentQueries": [{ "id": "<assignment-query-id>", "valuesSource": "custom", "values": ["US", "CA", "GB"] }] },
    { "type": "exposure", "column": "browser",
      "assignmentQueries": [{ "id": "<assignment-query-id>", "valuesSource": "topValues", "runId": "<run-id>" }] },
    { "type": "sql", "dimensionId": "<sql-dimension-id>", "precompute": false }
  ],
  "dryRun": true
}' | gb-call POST /api/v1/data-sources/<ds_id>/dimension-settings -
```

Nothing is saved. The response holds `dimensionSettings` as they would be and `warnings[]` (`path`, `assignmentQueryId`, `message`). Show the user the changes and every warning.

### 4. Apply

After the user confirms, send the same body without `dryRun`. Branch on the response:

- **200** → the saved `dimensionSettings`. Report what changed and any `warnings`.
- **202** → held for a person's confirmation; nothing changed. Handle it as the router's failure modes describe.
- **400** with `code: "invalid_dimension_changes"` → nothing was saved. `details.errors[]` lists every problem as `path` (for example `dimensions[0].assignmentQueries[1]`) and `message`. Fix all of them with the user, run step 3 again, and resend once.
- **403** → the key lacks permission to change this data source's settings, to edit a SQL dimension, or to run queries on the data source (refresh). Stop and say so.

## Guardrails

- **Send only the dimensions that change, each once.** Anything not listed keeps its settings, and a dimension listed twice fails with a 400. `assignmentQueries` replaces the values on the listed assignment queries only.
- **Pre-compute is the only flag you can set.** `postStratified` is read-only: an exposure dimension is post-stratified on an assignment query when it is pre-computed and has values there.
- **Values apply before pre-compute.** Setting an exposure dimension's first values turns its pre-compute on unless the same request sends `precompute: false`.
- **Without incremental refresh, pre-computing an exposure dimension with no values anywhere fails with a 400.** Set its values in the same request. A pre-computed dimension with no values on one assignment query saves with a warning.
- **The first request that sets `precompute` on an exposure dimension saves the settings, even when the flag is unchanged.** After that, pre-compute flags no longer follow saved values.
- **A SQL dimension can be pre-computed only on a data source with Pipeline Mode, and at most 3 per identifier type.** A SQL dimension managed by `config.yml` cannot be changed, and every write here fails with a 400 while the data source is managed by `config.yml`.
- **A `topValues` update without `runId` saves the assignment query's latest finished refresh.** If none has finished, the saved values stay. A refresh saves values for every `topValues` exposure dimension of its query, so name one `runId` per assignment query.
- **A refresh that is already running is returned instead of a new one.** Turning `applyWhenFinished` on for it fails with a 409; wait for it to finish, then save it with a `topValues` update that names its `runId`.
- **A refresh that fails to start comes back in a `200` with `status: "failed"`.** Check every run's `status`, not the HTTP status.
- **Assignment queries managed by Event Forwarder reject value changes.**
- **A refresh costs warehouse queries; a dry run costs nothing.** Never start a refresh the user has not agreed to.

## Endpoints used

- `GET /api/v1/data-sources` — resolve the data source and its assignment query ids
- `GET /api/v1/data-sources/:id/dimension-settings` — read the settings
- `POST /api/v1/data-sources/:id/dimension-settings` — preview and apply changes
- `POST /api/v1/data-sources/:id/dimension-settings/top-values/refresh` — start Top Values refreshes
- `GET /api/v1/data-sources/:id/dimension-settings/top-values/refresh/runs/:topValuesRunId` — poll a refresh
- `GET /api/v1/confirmations/:id` — poll a held write

## Handoffs

- `references/analytics-explore.md` — chart data once the settings are in place
- the **experiments** skill (`experiment-analyze` workflow) — read an experiment's results after the settings take effect
- **gb-setup** — when `gb-call` reports a missing or invalid `GB_API_KEY`
