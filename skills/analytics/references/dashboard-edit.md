---
name: dashboard-edit
description: Change a GrowthBook Analytics dashboard that already exists — add or remove a chart, swap a metric, change the timeframe, rename it, or re-scope it. Use when the user asks to "add a chart to this dashboard", "remove that block", "change the dashboard to last 90 days", "rename this dashboard", or refers to a dashboard they are already looking at. For building one from scratch, use dashboard-create.
---

# dashboard-edit

Where the GrowthBook has drafts (the router's rule says how you know), changes go into the dashboard's **draft**, one block at a time. Viewers keep seeing the published dashboard until the draft is published, so an edit is safe to make and easy for the user to check first.

Each call changes one thing. There is no block list to send back, so a tile you do not touch cannot be lost. Everywhere else, step 2a applies, and there the block list is sent back whole.

## Contents

- Workflow
  - 1. Resolve the dashboard
  - 2. Open its draft
  - 2a. Without drafts: read, change, write back
  - 3. Apply the change
  - 4. Hand it over
- Changes that are not part of the draft
- Guardrails
- Endpoints used
- Handoffs

## Workflow

### 1. Resolve the dashboard

Take the first of these that applies:

- **The dashboard the user is already working on.** Once this conversation has read or written one, every follow-up is about that one. "Remove the win-rate tile" and "make it 90 days" are about the dashboard on screen — do not ask which one, or whether to make a new one instead.
- **One the user named.** Match it in the list below.
- **A list, when the conversation has neither.**

  ```bash
  gb-call GET /api/v1/dashboards
  ```

  One clear match → use it. Several → ask which.

A dashboard with an `experimentId` belongs to that experiment and is edited on the experiment's own page. It has no draft. Say so and stop rather than writing to it.

### 2. Open its draft

Only when you were told this GrowthBook has dashboard drafts (the router's rule). Otherwise skip to **2a**.

```bash
gb-call GET /api/v2/dashboards/<id>/draft
```

This returns `{ "draft": { "version", "title", "globalControls", "blocks": [...] } }`: the draft, or the published content a new draft would start from. Reading never creates a draft. Your first write does. Each block carries its `id`, `layout`, and — on a chart block — its `config`. Read it in the same turn you change it; block ids from an earlier turn may be gone.

If the `400` says the dashboard builder is not enabled, go to **2a** instead of steps 3 and 4. A `404` means the dashboard is missing or not yours to read: stop.

### 2a. Without drafts: read, change, write back

The path whenever you were not told this GrowthBook has dashboard drafts. Here a change is written straight to the saved dashboard and everyone with access sees it at once. Steps 3 and 4 do not apply.

1. **Read it**, in the same turn as the write.

   ```bash
   gb-call GET /api/v1/dashboards/<id>
   ```

   Capture `title`, `projects`, `globalControls`, `comparison`, and the full `blocks` array. Each stored block carries `id`, `uid`, `organization`, `layout`, and — on a chart block — `explorerAnalysisId` and `config`.

2. **Build the update.** `blocks` replaces the list outright, so it is the dashboard the user ends up with, and a tile you leave out is deleted. What to send for each tile differs from the draft path:

   - **Keeping a tile unchanged** → `{ "id": "dshblk_…" }`. The id alone keeps its config, its position and its last result.
   - **Changing a tile** → the full block copied from the `GET` with the change applied, `organization` and `uid` included. This call validates a saved block whole, so an `id` with a partial block is rejected.
   - **Changing a chart's `config`** → also drop that block's `explorerAnalysisId`, so the write runs it again. Leave `comparisonExplorerAnalysisId` alone; the write keeps only its own comparison run.
   - **Adding a tile** → a new block with `type`, `title`, `description`, `config`, no `explorerAnalysisId`, and a `layout` only to put it beside another tile: without one it lands on a row of its own below the others.

   An id that is not on the dashboard, or one listed twice, is rejected. Carry every `markdown` block through unchanged unless the user asks otherwise.

   Every other field is optional and keeps its saved value when left out. Send `title` to rename, the captured `globalControls` with its `dateRange` changed for the timeframe, and `comparison` to turn comparison on. Leave `blocks` out entirely when no tile changes. Never send `owner` or `ownerEmail` here, and never copy them from the read.

3. **Confirm, then write.** Show the user which tiles are added, removed or changed and which settings change, say it takes effect at once for everyone with access, and get a yes.

   ```bash
   echo '<update-json>' | gb-call PUT /api/v1/dashboards/<id> -
   ```

   ```json
   {
     "globalControls": {
       "dateRange": { "predefined": "last90Days" },
       "dateGranularity": "auto"
     },
     "blocks": [{ "id": "dshblk_a" }, { "id": "dshblk_b" }]
   }
   ```

   A `409` follows the router's rule: read the dashboard again and re-apply the change; never re-send the same body.

   A new date range re-runs every chart enrolled in it, and a new `comparison` re-runs every chart. Those re-runs are best effort: a tile whose query fails keeps its previous result and nothing in the response says which, so tell the user the tiles will refresh and to say if one still shows the old window.

   Report what changed in a sentence and say it is live.

### 3. Apply the change

| Change | Call |
| --- | --- |
| Add a tile | `POST /api/v2/dashboards/<id>/draft/blocks` with `type`, `title`, `description`, `config`. Leave `layout` off: the dashboard places and sizes the tile, beside a matching tile on the bottom row when there is room. Use the `description` to say what the chart shows and what to read from it. |
| Reconfigure, retitle, move or resize a tile | `PUT /api/v2/dashboards/<id>/draft/blocks/<blockId>` with the whole block: copy every field the draft returned for it and apply the change. That is `type`, `title`, `description` and `layout`, plus the fields its type carries: `config` on a chart, `content` on `markdown`, `savedQueryId` and `blockConfig` on `sql-explorer`. Leave out only `id`, `uid`, `organization`, `explorerAnalysisId` and `comparisonExplorerAnalysisId`. A chart is run again. To move or resize, change `layout` and fix the neighbours' `layout` the same way: see **Layout** in `references/dashboard-create.md`. |
| Remove a tile | `DELETE /api/v2/dashboards/<id>/draft/blocks/<blockId>` |
| Rename the dashboard | `PUT /api/v2/dashboards/<id>/draft` with `title` |
| Change the timeframe | `PUT /api/v2/dashboards/<id>/draft` with the whole `globalControls` from the draft `GET` and only its `dateRange` changed. The call replaces `globalControls`, so sending `dateRange` alone drops the granularity and filters. Only the nine `predefined` names are real; anything else is `customLookback`. Every chart that follows the dashboard's date range is run again. |
| Turn comparison on or off | `PUT /api/v2/dashboards/<id>/draft` with `comparison`, e.g. `{ "enabled": true, "mode": "previousPeriod" }` (modes under `comparison` in `references/dashboard-create.md`). It replaces the whole comparison, and every chart is run again. If the `400` names `comparison` as an unrecognized key, this GrowthBook is older: tell the user to change it with the comparison control on the dashboard in GrowthBook. Do not try `PUT /api/v1/dashboards/<id>`; it is refused while a draft exists. |

```bash
echo '<block-json>' | gb-call PUT /api/v2/dashboards/<id>/draft/blocks/<blockId> -
```

Say what you changed once it is done.

**`markdown` blocks are the user's words.** Leave every one as it is. Add or reword one only when the user asks.

For block shapes, the config schema, and the layout rules, read `references/dashboard-create.md`.

### 4. Hand it over

Report the change in a sentence: tiles added, removed or reconfigured, and anything dashboard-wide such as the date range. Say it is in the draft and that viewers still see the published version.

Publish only when the user says to, and call it published, not shared: publishing leaves `shareLevel` as it is (the router's rule).

```bash
echo '{}' | gb-call POST /api/v2/dashboards/<id>/draft/publish -
```

## Changes that are not part of the draft

Ownership, sharing and deletion act on the dashboard itself, straight away, with no draft.

- **Change the owner** — only when the user asks. `PUT /api/v1/dashboards/<id>` with `{ "owner": "<email or userId>" }` and nothing else, using exactly what the user gave. It must be an email or a `u_...` id; a bare name is rejected, so ask for the email instead of guessing one. Before sending it, tell the user who owns the dashboard now (`owner` and `ownerEmail` on `GET /api/v1/dashboards/<id>`) and who will own it after, and get a yes. Only the current owner or an admin can change it, the new owner must be a member who can manage the dashboard, and a private dashboard is visible only to its owner, so handing one over can take it out of the user's view.
- **Change who can see or edit it** — only when the user asks. `PUT /api/v1/dashboards/<id>` with `shareLevel` and/or `editLevel` and nothing else: `published` for organization members with access, `private` for the owner only. Say who will be able to see or edit it afterwards, and get a yes.
- **Delete the dashboard** — `DELETE /api/v1/dashboards/<id>`, only when the user explicitly asks for that.

## Guardrails

- **Edit the draft, never the published dashboard's blocks.** Do not send `blocks`, `title` or `globalControls` to `PUT /api/v1/dashboards/<id>`. That writes straight to what viewers see and skips the draft. The one exception is when drafts are not in use, where step 2a uses that call because there is no other.
- **Read before you change.** `GET` the draft (or, in 2a, the dashboard) in the same turn as the write, and take block ids from that response.
- **Know what a block write replaces.** On the draft path a `PUT` on a block is the full block, not a patch: copy it from the draft and change only what was asked. In 2a the whole block list is replaced, and a tile you are keeping is sent as its id alone.
- **A chart that cannot run fails only its own call**, and the error names the field. The router says what to do when it fails again.
- **After a `409`, read again before sending again.** The router says what each one means; a draft is never discarded to get a write through.
- **The closed `predefined` list applies twice here**: to `globalControls.dateRange` and to each block's `config.dateRange`. The names are in the router's shared conventions; anything outside them is `customLookback`, so six months is `{ "predefined": "customLookback", "lookbackValue": 6, "lookbackUnit": "month" }` in both places.
- **Charts cost money and time.** Adding or replacing a chart block runs a real warehouse query, and changing the date range re-runs every chart that follows it. Change only what the user asked for.
- **Never send `owner` unless the user asked to change the owner** (the router's owner rule).
- **Renaming a tile is not renaming the dashboard.** A block's `title` is the tile heading; the dashboard's `title` is the page name.

## Endpoints used

- `GET /api/v1/dashboards` — list dashboards
- `GET /api/v2/dashboards/:id/draft` — read the draft, or the content a new draft would start from (reading never creates one)
- `PUT /api/v2/dashboards/:id/draft` — rename, or change dashboard-wide controls
- `POST /api/v2/dashboards/:id/draft/blocks` — add one block; runs its chart
- `PUT /api/v2/dashboards/:id/draft/blocks/:blockId` — replace one block; runs its chart
- `DELETE /api/v2/dashboards/:id/draft/blocks/:blockId` — remove one block
- `POST /api/v2/dashboards/:id/draft/publish` — publish the draft, only when the user says so
- `GET /api/v1/dashboards/:id` and `PUT /api/v1/dashboards/:id` — read the dashboard and change its owner or sharing, only when the user asks; and read and write the whole dashboard when drafts are not in use (2a)
- `DELETE /api/v1/dashboards/:id` — delete a dashboard, when the user explicitly asks for that
- `GET /api/v1/fact-metrics` and `GET /api/v1/fact-tables/:id` — when the change needs a metric or column the conversation has not resolved

## Handoffs

- `references/dashboard-create.md` — for block shapes, config schema, and layout rules, or to build a new dashboard
- `references/analytics-explore.md` — if the user just wants to look at a chart rather than change the dashboard
- `references/metric-search.md` — to resolve a metric the change needs
