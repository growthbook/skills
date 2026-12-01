---
name: dashboard-edit
description: Change a GrowthBook Analytics dashboard that already exists — add or remove a chart, swap a metric, change the timeframe, rename it, or re-scope it. Use when the user asks to "add a chart to this dashboard", "remove that block", "change the dashboard to last 90 days", "rename this dashboard", or refers to a dashboard they are already looking at. For building one from scratch, use dashboard-create.
---

# dashboard-edit

Changes go into the dashboard's **draft**, one block at a time. Viewers keep seeing the published dashboard until the draft is published, so an edit is safe to make and easy for the user to check first.

Each call changes one thing. There is no block list to send back, so a tile you do not touch cannot be lost.

## Contents

- Workflow
  - 1. Resolve the dashboard
  - 2. Open its draft
  - 3. Apply the change
  - 4. Hand it over
- Without drafts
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

```bash
gb-call GET /api/v2/dashboards/<id>/draft
```

This returns the draft, or the published content a new draft would start from. Reading never creates a draft; your first write does: `{ "draft": { "version", "title", "globalControls", "blocks": [...] } }`. Each block carries its `id`, `layout`, and — on a chart block — its `config`. Read it in the same turn you change it; block ids from an earlier turn may be gone.

**If this call is refused because drafts are not available**, this GrowthBook changes dashboards the older way. That is a 400 saying the dashboard builder is not enabled, or a 404 for the `/draft` path on a dashboard step 1 found. Follow **Without drafts** below instead of steps 3 and 4.

### 3. Apply the change

| Change | Call |
| --- | --- |
| Add a tile | `POST /api/v2/dashboards/<id>/draft/blocks` with `type`, `title`, `description`, `config`, and a `layout` placing it below the others. Use the `description` to say what the chart shows and what to read from it. |
| Reconfigure, retitle, move or resize a tile | `PUT /api/v2/dashboards/<id>/draft/blocks/<blockId>` with the whole block: copy every field the draft returned for it and apply the change. That is `type`, `title`, `description` and `layout`, plus the fields its type carries: `config` on a chart, `content` on `markdown`, `savedQueryId` and `blockConfig` on `sql-explorer`. Leave out only `id`, `uid`, `organization` and `explorerAnalysisId`. A chart is run again. |
| Remove a tile | `DELETE /api/v2/dashboards/<id>/draft/blocks/<blockId>` |
| Rename the dashboard | `PUT /api/v2/dashboards/<id>/draft` with `title` |
| Change the timeframe | `PUT /api/v2/dashboards/<id>/draft` with `globalControls.dateRange`. Only the nine `predefined` names are real; anything else is `customLookback`. Every chart that follows the dashboard's date range is run again. |

```bash
echo '<block-json>' | gb-call PUT /api/v2/dashboards/<id>/draft/blocks/<blockId> -
```

Draft changes need no confirmation: the draft is private to the people who can edit the dashboard. Do say what you changed once it is done.

**`markdown` blocks are the user's words.** Leave every one as it is. Add or reword one only when the user asks.

For block shapes, the config schema, and the layout arithmetic, read `references/dashboard-create.md`.

### 4. Hand it over

Report the change in a sentence: tiles added, removed or reconfigured, and anything dashboard-wide such as the date range. Say it is in the draft and that viewers still see the published version.

Publish only when the user says to:

```bash
echo '{}' | gb-call POST /api/v2/dashboards/<id>/draft/publish -
```

## Without drafts

Some GrowthBook servers have no dashboard drafts: an older version, or one where the dashboard builder is turned off. There a change is written straight to the saved dashboard and everyone with access sees it at once. Use this only after step 2 was refused for that reason.

An update replaces the dashboard's block list outright, so read the dashboard in the same turn you change it. Sending a block list assembled from memory is how a tile the user still wants gets deleted.

### Read it

```bash
gb-call GET /api/v1/dashboards/<id>
```

Capture `title`, `projects`, `globalControls`, `comparison`, and the full `blocks` array. Each stored block carries `id`, `uid`, `organization`, `layout`, and — on a chart block — `explorerAnalysisId` and `config`.

The response also carries `owner` (a userId) and `ownerEmail`. Use them to tell the user who owns the dashboard, but never copy either into the update body. An empty `owner` means the dashboard was created through the old v1 endpoint with a secret key and has no owner. Tell the user that, and offer to set one. Don't set it unless they say yes.

### Apply the change

Start from the blocks you just read and change only what was asked. What you send for each one depends on whether you touched it:

- **Unchanged block** → `{ "id": "dshblk_…" }`. The id alone keeps the tile exactly as saved — its config, its position, and its last result.
- **Changed block** → the full block copied from the `GET`, with the requested change applied — `organization` and `uid` included. An `id` marks the block as one the dashboard already has, and a saved block is validated whole, so `id` plus a partial block is rejected.
- **Changed a chart's `config`** → also drop that block's `explorerAnalysisId`, so the write re-runs it. Leave `comparisonExplorerAnalysisId` alone either way — the write discards whatever you send and keeps only its own comparison run, so a copied one can never end up beside fresh primary numbers.

| Change | What to do |
| --- | --- |
| Add a tile | Append a new block with `type`, `title`, `description`, `config`, and a `layout` placing it below the others. Omit `explorerAnalysisId` — the write runs the chart. |
| Remove a tile | Leave it out of the array. |
| Reorder or resize | Change the `layout` on the blocks involved. |
| Reconfigure a chart | Change its `config` **and drop its `explorerAnalysisId`**, so the write re-runs it. Keeping the old id leaves the tile showing the old numbers. |
| Rename the dashboard | Send `title`. |
| Change the timeframe | Send `globalControls.dateRange`. Only the nine `predefined` names below are real; anything else is `customLookback`. |
| Turn comparison on | Send `comparison`. |
| Change the owner | Only when the user asks. Send `{ "owner": "<email or userId>" }` and nothing else, using exactly what the user gave. It must be an email or a `u_...` id; a bare name is rejected, so ask for the email instead of guessing one. Confirm first. |

**`markdown` blocks on a saved dashboard are the user's words.** Carry every one through verbatim and in place, however many there are. Add or reword one only when the user asks — a dashboard with none may well have had one removed on purpose. If your change leaves a legend describing a chart that is gone, say so in your reply and offer to update it, leaving their words as they are.

**Changing the owner is its own write.** Before sending it, tell the user who owns the dashboard now and who will own it after. Only the current owner or an admin can change it. The new owner must be an organization member with permission to manage the dashboard. A private dashboard is visible only to its owner, so handing one to someone else can take it out of the user's view. A 400 naming the owner means one of those checks failed. Say which one, and don't retry with a different value.

For block shapes, the config schema, and the layout arithmetic, read `references/dashboard-create.md`.

### Write it back

```bash
echo '<update-json>' | gb-call PUT /api/v1/dashboards/<id> -
```

```json
{
  "globalControls": { "dateRange": { "predefined": "last90Days" } },
  "blocks": ["...the full list, kept blocks unchanged..."]
}
```

Show the user what changes and get a yes before the PUT, since it takes effect for everyone at once: which tiles are being added, which removed, and which settings altered. Then report what changed in a sentence, and say it is live.

### What each field does when omitted

Every field on an update is optional, and leaving one out keeps the saved value. That makes a narrow change genuinely narrow — a timeframe change needs `globalControls` alone.

That includes `owner`: leave it out and the dashboard keeps its owner. There is no "set it to the same value to be safe." An `owner` in the body is a request to reassign the dashboard, and for an admin it succeeds without a warning.

The exception is `blocks`. Send it and it replaces the list; omit it and every tile is left alone.

**Carry a tile you are not changing as `{ "id": "dshblk_…" }`.** The list still defines membership and order, so a tile you leave out is deleted — but a tile you are keeping needs nothing but its id. Only write out a block in full when you are adding it or changing it. Copying a saved tile back verbatim is a transcription job with nothing to gain and a metric id to get wrong.

Adding one chart to a five-tile dashboard is therefore five refs and one new block:

```json
{
  "blocks": [
    { "id": "dshblk_a" },
    { "id": "dshblk_b" },
    { "id": "dshblk_c" },
    { "id": "dshblk_d" },
    { "id": "dshblk_e" },
    { "type": "metric-exploration", "title": "Revenue per User — past 6 months", "description": "", "layout": { "x": 0, "y": 24, "w": 24, "h": 8 }, "config": { "…": "…" } }
  ]
}
```

An id that is not on the dashboard is rejected, so a mistyped ref fails the write instead of quietly dropping a tile. So is the same id listed twice — a duplicate would save two tiles sharing one id, which breaks their layout and every later edit of either.

Changing `globalControls.dateRange` re-runs every chart enrolled in it, against the new range, and changing `comparison` re-runs every chart — a dashboard-wide comparison overrides each block's own. The write does that itself: a tile you carried by id comes back with fresh numbers, not the previous window. A dashboard with many tiles is many warehouse queries, so change either only when that is what the user asked for.

These re-runs are best-effort, unlike the blocks you sent in full. A carried tile whose query fails does not fail the `PUT` — the new setting is saved and that one tile keeps its previous result, so the dashboard is saved as 90 days with a tile still showing 30. Nothing in the response says which, so after a timeframe change tell the user the tiles will refresh and to say if one still reads the old window.

## Changes that are not part of the draft

Ownership, sharing and deletion act on the dashboard itself, straight away, with no draft.

- **Change the owner** — only when the user asks. `PUT /api/v1/dashboards/<id>` with `{ "owner": "<email or userId>" }` and nothing else, using exactly what the user gave. It must be an email or a `u_...` id; a bare name is rejected, so ask for the email instead of guessing one. Before sending it, tell the user who owns the dashboard now (`owner` and `ownerEmail` on `GET /api/v1/dashboards/<id>`) and who will own it after, and get a yes. Only the current owner or an admin can change it, the new owner must be a member who can manage the dashboard, and a private dashboard is visible only to its owner, so handing one over can take it out of the user's view.
- **Delete the dashboard** — `DELETE /api/v1/dashboards/<id>`, only when the user explicitly asks for that.

## Guardrails

- **Edit the draft, never the published dashboard's blocks.** Do not send `blocks`, `title` or `globalControls` to `PUT /api/v1/dashboards/<id>`. That writes straight to what viewers see and skips the draft. The one exception is a server without drafts, where **Without drafts** uses that call because there is no other.
- **The draft guardrails below apply to the draft path.** On a server without drafts, **Without drafts** has its own rules: read the dashboard before writing, and confirm before every write.
- **Read the draft before you change it.** `GET` it in the same turn as the write, and take block ids from that response.
- **A block is replaced whole.** A `PUT` on a block is the full block, not a patch. Copy it from the draft and change only what was asked.
- **A chart that cannot run fails only its own call.** Nothing else in the draft changes, and the error names the field. Fix it and send that block again once. If it fails a second time, stop and tell the user rather than guessing another value.
- **A `409` means the draft was published or discarded while you were working.** `GET` the draft again to see what it holds now, and re-apply the change; the next write starts a new draft.
- **Never publish on your own.** Publishing changes what everyone with access sees. It waits for the user's word.
- **The closed `predefined` list applies twice here**: to `globalControls.dateRange` and to each block's `config.dateRange`. The names are in the router's shared conventions; anything outside them is `customLookback`, so six months is `{ "predefined": "customLookback", "lookbackValue": 6, "lookbackUnit": "month" }` in both places.
- **Charts cost money and time.** Adding or replacing a chart block runs a real warehouse query, and changing the date range re-runs every chart that follows it. Change only what the user asked for.
- **Never send `owner` unless the user asked to change the owner.** An admin's write with a wrong `owner` silently reassigns the dashboard.
- **Renaming a tile is not renaming the dashboard.** A block's `title` is the tile heading; the draft's `title` is the page name.

## Endpoints used

- `GET /api/v1/dashboards` — list dashboards
- `GET /api/v2/dashboards/:id/draft` — read the draft, or the content a new draft would start from (reading never creates one)
- `PUT /api/v2/dashboards/:id/draft` — rename, or change dashboard-wide controls
- `POST /api/v2/dashboards/:id/draft/blocks` — add one block; runs its chart
- `PUT /api/v2/dashboards/:id/draft/blocks/:blockId` — replace one block; runs its chart
- `DELETE /api/v2/dashboards/:id/draft/blocks/:blockId` — remove one block
- `POST /api/v2/dashboards/:id/draft/publish` — publish the draft, only when the user says so
- `GET /api/v1/dashboards/:id` and `PUT /api/v1/dashboards/:id` — read and change the owner, only when the user asks; and read and write the whole dashboard on a server without drafts
- `DELETE /api/v1/dashboards/:id` — delete a dashboard, when the user explicitly asks for that
- `GET /api/v1/fact-metrics` and `GET /api/v1/fact-tables/:id` — when the change needs a metric or column the conversation has not resolved

## Handoffs

- `references/dashboard-create.md` — for block shapes, config schema, and layout rules, or to build a new dashboard
- `references/analytics-explore.md` — if the user just wants to look at a chart rather than change the dashboard
- `references/metric-search.md` — to resolve a metric the change needs
