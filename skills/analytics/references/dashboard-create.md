---
name: dashboard-create
description: Build a new GrowthBook Analytics dashboard from a goal or a set of metrics — settle the brief, pick the blocks, and create it in one call. Use when the user asks to "build me a dashboard", "make a dashboard for X", "put these metrics on a dashboard", "I want to track X and Y", or "set up reporting for X". For changing a dashboard that already exists, use dashboard-edit. For a single one-off chart, use analytics-explore.
---

# dashboard-create

Create a general (Product Analytics) dashboard: a saved page of chart tiles over the metrics and fact tables the organization already has.

Where the GrowthBook has drafts (the router's rule says how you know), a dashboard is built in a **draft**. You create the dashboard unpublished, then add its blocks to the draft a row at a time, the blocks of each row in parallel. Each chart block carries a `config` and nothing else: the call that adds it runs the chart server-side, so this workflow never runs an exploration of its own. The user can open the dashboard while it fills in, and nobody else sees it until the draft is published.

It stops when the draft is built. Changing a dashboard that already has content belongs to `dashboard-edit`. Everywhere else, step 7a creates the dashboard in one call.

## Contents

- Workflow
  - 1. Pick the datasource
  - 2. Settle the name and the project
  - 3. Pick the shape
  - 4. Find the metrics
  - 5. Look up columns and values
  - 6. Build the blocks
  - 7. Create the unpublished dashboard
  - 7a. Without drafts: create it in one call
  - 8. Add the blocks
  - 9. Hand it over
- Block reference
- Layout
- Ask budget
- Guardrails
- Endpoints used
- Handoffs

## Workflow

### 1. Pick the datasource

Each chart carries its own `config.datasource`, so one dashboard can span several. This step picks the **default** — the source a chart uses when nothing else pins it, and the one to browse when the user named no metrics. Step 4 can add more: a named metric brings its own datasource with it. If one is already established in this conversation, reuse it.

```bash
gb-call GET /api/v1/data-sources
```

Mixpanel and Google Analytics cannot run explorations. Drop them from the list first, then count what is left:

- **0** → tell the user no chartable datasource is configured, and stop there.
- **1** → use it and say which one.
- **2+** → use the one the user named; otherwise ask.

### 2. Settle the name and the project

These are the two things the user cannot fix afterwards without a separate edit, so settle both before building.

- **Name** — use the user's own words. Ask when they gave none.
- **Project** — `gb-call GET /api/v1/projects`. None or one → send `[]` or that single id without asking. Two or more and the user named none → ask. `[]` means visible in every project.

Ask for both in one question, not two round-trips.

### 3. Pick the shape

Pick an archetype before picking blocks — one decision here replaces half a dozen field-by-field questions.

| Archetype | Blocks, in order |
| --- | --- |
| **KPI overview** | one `bigNumber` metric-exploration per metric, then one `line` trend per metric |
| **Funnel / conversion** | `funnel-exploration` full width, then a `line` trend of the entry metric, then a breakdown of it by one dimension |
| **Single-metric deep dive** | `bigNumber`, `line` trend, one `bar` breakdown per dimension, optional `fact-table-exploration` table |
| **Experiment program review** | `experiments-status` + `experiments-win-rate`, then `metric-experiments` + `experiments-scaled-impact` |

Archetypes compose: "signup funnel plus how our tests are doing" is the funnel set followed by the experiment-program set.

If the request clearly implies an archetype, pick it and say which one you picked. Only ask when two or more are genuinely plausible.

### 4. Find the metrics

Use `metric-search` if the user's metrics are not resolved yet, or list directly:

```bash
# The user named metrics: search every datasource, so one outside the default is still found.
gb-call GET '/api/v1/fact-metrics?limit=100'

# They named none: browse what the default can chart.
gb-call GET '/api/v1/fact-metrics?datasourceId=<ds_id>&limit=100'
```

Filtering by the step-1 pick before the metrics are resolved is how a requested metric goes missing. Each hit's own `datasource` becomes that chart's `config.datasource`; when a hit belongs to a source that cannot run explorations, say so rather than dropping it quietly.

Only fact metrics (`fact__...`) are chartable. Capture `id`, `metricType`, and `numerator.factTableId` for each, then fetch the fact table for its `userIdTypes`:

```bash
gb-call GET /api/v1/fact-tables/<factTableId>
```

### 5. Look up columns and values

Only when the dashboard needs a breakdown or a row filter. `columns[]` on the fact table gives the column names and datatypes; `topValues` on a string column is the only value lookup the API offers. Take every filter value from `topValues`. A column with `disableTopValues: true` has no `topValues`; treat it as absent. When the one you need is absent, ask the user or fall back to a `contains` filter, and say which you did.

### 6. Build the blocks

Every block needs `type`, `title`, and `description`. Always give a chart a real title — it is the tile's heading. Chart blocks add `config`. See **Block reference** below, and **Layout** for `layout`.

Each chart explains itself. Put one or two sentences in its `description`, which shows under the title: what the chart shows and what to read from it. Do not add a `markdown` block to introduce or explain the dashboard; add one only when the user asks for a text block.

### 7. Create the unpublished dashboard

Only when you were told this GrowthBook has dashboard drafts (the router's rule). Otherwise skip to **7a**.

Say what the dashboard will contain and get a yes, then create it empty and unpublished:

```bash
echo '<dashboard-json>' | gb-call POST /api/v2/dashboards -
```

```json
{
  "title": "Growth KPIs",
  "isDraft": true,
  "editLevel": "private",
  "shareLevel": "private",
  "enableAutoUpdates": false,
  "projects": ["prj_abc123"],
  "globalControls": {
    "dateRange": { "predefined": "last30Days" },
    "dateGranularity": "auto"
  },
  "blocks": []
}
```

Leave `owner` out: a draft belongs to the API key's user (the router's owner rule).

The response is `{ "dashboard": { "id": "dash_...", ... } }`. Keep the id. A `202` here, or on any draft call, is a write waiting for a person to confirm: it carries no `dashboard.id`, so follow the router's `202` rule before going on.

If the `400` says the dashboard builder is not enabled or that a draft needs a Personal Access Token, nothing was created: go to **7a** instead of steps 8 and 9. Any other `400` is about the field it names; fix that and stay on this path.

### 7a. Without drafts: create it in one call

The path whenever you were not told this GrowthBook has dashboard drafts. Here a dashboard is created whole and is saved as soon as it exists.

Send the step 7 payload with two changes: no `isDraft`, and `blocks` holding every block from step 6 in the order they should read, each with the `layout` worked out under **Layout**. First say what the dashboard will contain and that it is saved with the sharing shown as soon as it is created, and get a yes.

```bash
echo '<dashboard-json>' | gb-call POST /api/v2/dashboards -
```

```json
{
  "title": "Growth KPIs",
  "editLevel": "private",
  "shareLevel": "private",
  "enableAutoUpdates": false,
  "projects": ["prj_abc123"],
  "globalControls": {
    "dateRange": { "predefined": "last30Days" },
    "dateGranularity": "auto"
  },
  "blocks": [
    {
      "type": "metric-exploration",
      "title": "Revenue",
      "description": "Total revenue in the period.",
      "layout": { "x": 0, "y": 0, "w": 8, "h": 4 },
      "config": { "...": "a bigNumber metric config" }
    }
  ]
}
```

The call runs every chart server-side and returns `{ "dashboard": { "id": "dash_...", ... } }`. `owner` follows the router's rule for a create without a draft, including an owner the user named before step 7.

Report what is on the dashboard in a sentence, plus any assumption you made, and link it at `/product-analytics/dashboards/<id>`. It is not a draft, so there is no draft to publish: it is saved with the sharing you set, and with `shareLevel: "private"` only its owner can see it. Say so, and that sharing can be changed later. Stop here; steps 8 and 9 do not apply. Later changes follow `references/dashboard-edit.md`.

### 8. Add the blocks

Add the blocks a row at a time, rows in the order they should read. A row is what the layout rule under **Layout** puts side by side: up to three `bigNumber` tiles, up to two charts, or one table, funnel or `markdown` block. Send the blocks of a row together, one call each as parallel calls, and wait for all of them before starting the next row. Each call waits for its chart, so a row takes as long as its slowest chart instead of the sum of them; these block calls are the exception to running explorations one at a time. Inside a row, blocks land left to right in the order their charts finish.

```bash
echo '<block-json>' | gb-call POST /api/v2/dashboards/<id>/draft/blocks -
```

```json
{
  "type": "metric-exploration",
  "title": "Revenue over time",
  "description": "Daily revenue; watch for step changes.",
  "config": { "...": "a line metric config" }
}
```

The call waits for the chart's query and returns `{ "block": { "id": "dshblk_...", ... }, "draft": { ... } }`. A block whose chart cannot run fails only its own call, and the error names the field: fix it and send that block once more. If it fails again, the router's rule for a build applies: skip it and carry on with the rest.

### 9. Hand it over

Report what is in the draft in a sentence, plus any block you skipped and any assumption you made, and link it at `/product-analytics/dashboards/<id>`. Say that it is a draft only its owner can see.

Publish only when the user says to, and call it published, not shared: publishing leaves `shareLevel` as it is (the router's rule).

```bash
echo '{}' | gb-call POST /api/v2/dashboards/<id>/draft/publish -
```

## Block reference

**Required top-level fields on the create call:** `title`, `editLevel`, `shareLevel`, `enableAutoUpdates`, `blocks` (`[]` on the draft create; every block in 7a). `isDraft`, `projects`, `globalControls`, `comparison`, and `owner` are optional.

- `owner` — only where the router's owner rule allows it (7a). A userId (`u_...`) or the email of an organization member. A display name, an email that matches no member, and `""` are all rejected. Omit `experimentId` — a general dashboard has none, and setting it makes an experiment dashboard instead.

- `editLevel` — `"private"` (only you can edit) or `"published"` (members with permission can). Default to `"private"`.
- `shareLevel` — same two values, for viewing. Default to `"private"`; the user can publish it afterwards.
- `enableAutoUpdates` — `false` unless the user asks for a refresh schedule, which also needs `updateSchedule` (`{ "type": "stale", "hours": 24 }` or `{ "type": "cron", "cron": "0 6 * * *" }`).
- `globalControls` — the dashboard-wide filter bar: `dateRange`, `dateGranularity`, and for experimentation blocks `projects` and `experimentSearchString`. A chart block is enrolled in the date range automatically, and queried over it.
- `comparison` — dashboard-wide compare-to-previous-period, e.g. `{ "enabled": true, "mode": "previousPeriod" }`. Modes: `previousPeriod`, `previousPeriodMatchDayOfWeek`, `previousYear`, `previousYearMatchDayOfWeek`, `custom`.

### Chart blocks

`metric-exploration`, `fact-table-exploration`, `data-source-exploration`, and `funnel-exploration` each carry a `config` — the same exploration config `analytics-explore` posts, with the same rules for `unit`, dimensions, chart types, and date ranges. Read that workflow for the config shape.

**Omit `explorerAnalysisId`.** The call that adds the block runs its `config` and fills it in. Sending one binds the tile to a run you made yourself, which is only worth doing when you already have it.

`config.type` is the **dataset kind** — `metric`, `fact_table`, `data_source`, or `funnel` — and it must match `dataset.type`. The picture is `chartType`, a separate field: `line`, `area`, `bar`, `stackedBar`, `horizontalBar`, `stackedHorizontalBar`, `table`, `timeseries-table`, `bigNumber`. A chart type is never a `config.type`.

`datasource`, `dimensions`, `chartType`, `dateRange`, `type`, and `dataset` are all required. `dimensions: []` when the tile has no breakdown — leaving it out fails the write.

**`dimensions` takes one of exactly two shapes**, copied literally:

| What the tile does | The dimension to send |
| --- | --- |
| Trend over time | `{ "dimensionType": "date", "column": null, "dateGranularity": "auto" }` |
| Break down by a column | `{ "dimensionType": "dynamic", "column": "browser", "maxValues": 5 }` |
| Neither (single total) | `[]` |

`dimensionType` is the **kind** of dimension, never the thing you are grouping by: `"dimension"`, `"browser"`, `"user"` and `"column"` are all rejected, and `"dimension"` is the guess the API sees most. `maxValues` is required on `dynamic` (1–20) and meaningless on `date`; `dateGranularity` is required on `date` and meaningless on `dynamic`. The validator also accepts `static` and `slice` — internal UI surface, don't emit them.

A `metric-exploration` config, the one most tiles use:

```json
{
  "type": "metric",
  "datasource": "ds_abc123",
  "chartType": "line",
  "dateRange": { "predefined": "last30Days" },
  "dimensions": [{ "dimensionType": "date", "column": null, "dateGranularity": "auto" }],
  "dataset": {
    "type": "metric",
    "values": [
      { "type": "metric", "name": "Revenue per User", "metricId": "fact__abc", "unit": "user_id", "denominatorUnit": null, "rowFilters": [] }
    ]
  }
}
```

The same tile broken down by browser rather than over time is that config with `"chartType": "bar"` and:

```json
"dimensions": [{ "dimensionType": "dynamic", "column": "browser", "maxValues": 5 }]
```

A big-number tile is that same config with `"chartType": "bigNumber"` and `"dimensions": []`. There is no `metric` shorthand — one metric is a `dataset.values` array of length one, and several big numbers on one tile are several entries in it.

A `funnel-exploration` config uses the funnel dataset:

```json
{
  "type": "funnel",
  "datasource": "ds_abc123",
  "chartType": "bar",
  "dateRange": { "predefined": "last30Days" },
  "dimensions": [],
  "dataset": {
    "type": "funnel",
    "unit": "user_id",
    "steps": [
      { "name": "Viewed pricing", "factTableId": "ftb_abc", "rowFilters": [], "optional": false },
      { "name": "Started signup", "factTableId": "ftb_abc", "rowFilters": [], "optional": false }
    ],
    "yAxisScale": "percent"
  }
}
```

`unit` must exist on every step's fact table. `optional` is required per step. At most 10 steps.

### Experimentation blocks

These compute from experiment data and take no `config`.

| Type | Required fields |
| --- | --- |
| `experiments-status` | `dateRange`, `projects` |
| `experiments-win-rate` | `dateRange`, `projects`, `showProjectBreakdown` |
| `experiments-scaled-impact` | `dateRange`, `projects`, `metricId` |
| `metric-experiments` | `metricId`, `projects`, `experimentSearchString`, `differenceType`, `bandits` |

`projects: []` means every project. `experimentSearchString: ""` means no filter. `differenceType` is `absolute`, `relative`, or `scaled`. `dateRange` takes the same shape as an exploration's.

### Other blocks

- `markdown` — `content`. Only when the user asks for a text block.
- `sql-explorer` — `savedQueryId` and `blockConfig` (an array of visualization ids; `[]` is valid). Only for a saved query that already exists.

### Blocks that do not belong here

The per-experiment result blocks — `experiment-metric`, `experiment-dimension`, `experiment-time-series`, `experiment-metadata`, `experiment-traffic` — read from one experiment's snapshot and belong on that experiment's own dashboard. The API accepts them on a general dashboard, where they render nothing. If the user wants one experiment's results, say they live on the experiment's page and offer the **experiments** skill (`experiment-analyze` workflow).

`metric-explorer` is deprecated. Use `metric-exploration`.

## Layout

The grid is 24 columns wide and a row is 40px tall. A block's `layout: { x, y, w, h }` has `x` and `w` in columns, `y` and `h` in rows. Who works it out depends on the path.

**In a draft (steps 7 to 9), leave `layout` off every block.** The dashboard places them in the order they are added and sizes each for its content: `bigNumber` tiles three to a row, charts two to a row, tables, funnels and `markdown` full width, each row stretched to fill the grid. So list blocks in reading order — KPI tiles first, then charts, then tables.

**In the one-call create (7a), give every block a `layout`.** Without drafts the dashboard does not arrange blocks: one sent without a `layout` gets a row of its own at its default size, so three KPI tiles would stack in a column. Size each block from this table:

| Block | `w` | `h` |
| --- | --- | --- |
| KPI tile (`bigNumber`) | 8 | 4 |
| Chart | 12 | 8 |
| Table or funnel | 24 | 8 |
| A `markdown` block the user asked for | 24 | 3 |

To place them: walk the blocks in reading order, filling a row left to right while the widths still fit in 24, then start a new row. `x` is the running total of widths in the current row; `y` is the running total of the heights of the rows above; a row is as tall as its tallest block. A row that falls short of 24 is stretched to fill it: a chart with no partner takes `w: 24`, two KPI tiles `w: 12` each.

Three KPI tiles then one chart:

```json
[
  { "x": 0, "y": 0, "w": 8, "h": 4 },
  { "x": 8, "y": 0, "w": 8, "h": 4 },
  { "x": 16, "y": 0, "w": 8, "h": 4 },
  { "x": 0, "y": 4, "w": 24, "h": 8 }
]
```

**On either path, the user's own words about size or position decide the `layout`**: "make revenue full width", "put signups next to orders", "taller", "move the table to the top". In a draft that is the only time you send one.

| The user says | `layout` |
| --- | --- |
| Full width | `x: 0, w: 24` |
| Half width, side by side | `w: 12`, at `x: 0` and `x: 12` on the same `y` |
| A third | `w: 8`, at `x: 0`, `8`, `16` |
| Taller or shorter | `h` up or down by about half, never under 4 (3 for `markdown`) |
| Bigger or smaller, nothing else said | the next width up or down (8, 12, 24) and `h` to match |

Keep `w` at 8 or more, and 12 or more for `metric-experiments` and `experiments-scaled-impact`.

A resize moves the neighbours too, so two tiles never overlap and a row is never left with a hole:

- Widen a tile and the tiles that shared its row no longer fit: move them to the row below, or shrink them to share what is left when the user asked for that.
- Narrow a tile and its row has a gap: widen a neighbour into it, or pull the next tile up beside it.
- Change `h` and the row may change height: a row is as tall as its tallest tile. Shift every tile below by the change in the row's height, which is zero when a taller neighbour still sets it.
- Move a tile to another row and both rows change: widen what stays behind into the gap, and shift the tiles below each row by the change in that row's height. That is nothing when a neighbour as tall stays behind, and the tile's full height when it empties its old row or starts a new one.

Send one `PUT` for every tile whose `layout` changed, not only the one the user named.

## Ask budget

The name and the project have no default. Ask for both in one question, then **at most one more**, bundling any remaining gaps into it.

| Slot | Default | Ask only when |
| --- | --- | --- |
| Name | none | always, unless the user already named it |
| Project | none | the org has 2+ projects and the user named none |
| Datasource | the only one | 2+ exist and none is named |
| Archetype | inferred from wording | 2+ genuinely plausible |
| Metrics | search hits | 0 hits, or one named metric matches 2+ results |
| Timeframe | `{ "predefined": "last30Days" }` | the user is vague about a period |
| Granularity | `"auto"` | never |
| Breakdown | none | the user said "by X" and X maps to 2+ columns |
| Comparison | off | the user implies one but the mode is unclear |
| Share and edit level | `"private"` | never |
| Auto-updates | `false` | never |

Ask only where the answer changes a block. Everywhere else, build something reasonable and state the assumption you made.

## Guardrails

- **Create on `/api/v2/dashboards`, never `/api/v1/dashboards`.** The v1 create is deprecated and ignores `owner`. With a secret key it saves a dashboard that has no owner at all.
- **With drafts, create it unpublished and empty, then a row at a time.** `isDraft: true` and `blocks: []` on the create, then one `POST /api/v2/dashboards/<id>/draft/blocks` per block, the blocks of a row sent in parallel and rows in reading order. Do not POST explorations first; the block call runs the chart.
- **Say what the dashboard will contain, then get a yes, before creating it.** Lead with the name and where it lands, then one bullet per tile — chart type, metric, timeframe — in the words the user would use.
- **`explorerAnalysisId` is the server's to fill.** Omit it on every chart block you have not run yourself.
- **A chart that cannot run fails only its own call.** The other blocks stay in the draft, and the error names the field. The router says what to do when it fails again.
- **A failed comparison does not fail the block.** Only a chart's primary query does. A block whose compare-to-previous-period run fails is saved without the comparison, so the tile lands showing a single series — say so rather than reporting the comparison as built.
- **One datasource per chart.** Every metric in a chart's `values[]`, every fact table, and every raw table must belong to that chart's own `config.datasource`, or the run fails. Different tiles may use different ones.
- **Always set `unit` explicitly** on each `dataset.values[]` entry, never on the config, which rejects it: `userIdTypes[0]` for `mean`, `proportion`, `retention`, and `dailyParticipation`; `null` for `ratio` and `quantile`. A missing unit is not backfilled — it silently switches to event-level aggregation.
- **A date range's `predefined` comes from the closed list in the router's shared conventions.** Anything outside it is `customLookback` with `lookbackValue` and `lookbackUnit` (`hour`, `day`, `week`, `month`) — six months is `{ "predefined": "customLookback", "lookbackValue": 6, "lookbackUnit": "month" }`. This holds for `globalControls.dateRange` and each block's `config.dateRange`.
- **No legend block.** The explanation lives in each chart's `description`. No `markdown` intro, section headings or per-group captions unless the user asks for a text block.
- **Charts cost money and time.** Every chart block runs a real warehouse query when it is added. A twelve-tile dashboard is twelve queries — build what the user asked for, not a speculative superset.

## Endpoints used

- `GET /api/v1/data-sources` — pick the datasource
- `GET /api/v1/projects` — settle which project the dashboard belongs to
- `GET /api/v1/fact-metrics` — find chartable metrics
- `GET /api/v1/fact-tables` and `GET /api/v1/fact-tables/:id` — fact tables, columns, `userIdTypes`, `topValues`
- `POST /api/v2/dashboards` — create the dashboard unpublished (`isDraft: true`, `blocks: []`), without `owner`
- `POST /api/v2/dashboards/:id/draft/blocks` — add one block; runs its chart
- `POST /api/v2/dashboards/:id/draft/publish` — publish the draft, only when the user says so
- `POST /api/v2/dashboards` with every block and no `isDraft` — the one-call create, when drafts are not in use (7a)

## Handoffs

- `references/dashboard-edit.md` — to change a dashboard that already exists
- `references/analytics-explore.md` — for the exploration config shape, and when the user only wanted one chart
- `references/metric-search.md` — to resolve which metrics exist before building
- the **experiments** skill (`experiment-analyze` workflow) — for one experiment's results
