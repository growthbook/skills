---
name: holdout-create
description: Create a GrowthBook holdout via the REST API, size its holdout group and measurement group, and start it. Use when the user says "create a holdout", "hold back 5% of traffic", "set up a holdout group", "change the holdout size", "set the measurement group size", or "start the holdout". For stopping or analyzing a standard experiment, use experiment-stop or experiment-analyze.
---

# holdout-create

Create a holdout in `draft`, size it, and start it. A holdout keeps a share of traffic out of every flag and experiment linked to it, and compares that held-out group against a sample of the remaining traffic. It does not link flags or experiments to the holdout, and it does not move a running holdout into its analysis period or stop it.

## Workflow

1. **Collect the inputs.** Required: `name`. Optional, ask only for what the user cares about:

   - `holdoutSize` — proportion of traffic held out, a decimal (`0.05` is 5%). Greater than 0 and at most `0.5`. Defaults to `0.05`.
   - `measurementSize` — proportion of traffic sampled from outside the holdout group to compare against it. Greater than 0 and at most `1`. Defaults to `holdoutSize`.
   - `hashAttribute` (defaults to `id`), `targetingCondition`, `projects`, `datasourceId`, `assignmentQuery`, `goalMetrics`, `secondaryMetrics`, `environments`.

   Resolve the hash attribute, datasource, assignment query, and goal and secondary metrics the way step 2 of `references/experiment-launch.md` does. A holdout has no guardrail metrics.

2. **Check the sizes.** `holdoutSize` plus `measurementSize` must be at most `1`. For example `holdoutSize: 0.1` with `measurementSize: 0.2` puts 30% of traffic in the holdout experiment.

3. **Create the holdout.**

   ```bash
   echo '{
     "name": "<holdout name>",
     "holdoutSize": 0.05,
     "measurementSize": 0.05,
     "datasourceId": "<datasource-id>",
     "assignmentQuery": { "id": "<assignment-query-id>" },
     "goalMetrics": ["<metric-id>"],
     "environments": { "production": { "enabled": true } }
   }' | gb-call POST /api/v1/holdouts -
   ```

   Capture `holdout.id` and `holdout.stage` from the response. A new holdout is always `draft`. `holdout.coverage` is `holdoutSize` plus `measurementSize`.

4. **Change the sizes while it is a draft.** Send both fields, even if only one changes:

   ```bash
   echo '{ "holdoutSize": 0.05, "measurementSize": 0.1 }' | gb-call PUT /api/v1/holdouts/<holdout-id> -
   ```

5. **Confirm, then start.** Restate the sizes and the enabled environments, and get an explicit yes. Starting puts live traffic in the holdout.

   ```bash
   gb-call POST /api/v1/holdouts/<holdout-id>/start
   ```

   On `409` with code `invalid_status`, the holdout is not a `draft`; `details.currentStatus` is its current stage.

6. **Report.** State `stage`, `holdoutSize`, `measurementSize`, and the environments with `enabled: true`.

## Guardrails

- **Send `holdoutSize` and `measurementSize` together to change either.** A request with only one of them fails. Send the unchanged value back as well.
- **Sizes are fixed once the holdout leaves `draft`.** A `PUT` that changes either size on a `running`, `analysis-period`, or `stopped` holdout fails, because results compare traffic against the stored split. Settle the sizes before step 5.
- **`measurementSize` is not required to equal `holdoutSize`.** Omit it on create for an equal-size comparison group; set it when the user wants a different one.
- **Read sizes from `holdoutSize` and `measurementSize`, not `coverage` or `trafficSplit`.** `coverage` is the sum of the two, and `trafficSplit` weights are fractions of `coverage`.
- **`environments` replaces the whole map on `PUT`.** Environments not listed are disabled; fetch the holdout and send the full map when changing one. A holdout with no enabled environment serves no traffic once started.
- **Starting needs permission to run holdouts in every enabled environment,** and the organization needs the holdouts feature; without it the create and update calls fail with "Your organization does not have access to this feature."
- **`statusUpdateSchedule` dates must be in the future and consecutive:** `startAt` before `startAnalysisPeriodAt` before `stopAt`. A `stopAt` on a draft also needs the other two.
- **Metrics must live on the holdout's datasource,** as for experiments.

## Endpoints used

- `POST /api/v1/holdouts` — create the draft holdout
- `GET /api/v1/holdouts` — list holdouts; filter with `projectId`, `datasourceId`, `stage`, `archived`
- `GET /api/v1/holdouts/<id>` — fetch one holdout
- `PUT /api/v1/holdouts/<id>` — change sizes, targeting, metrics, or environments
- `POST /api/v1/holdouts/<id>/start` — move a draft holdout to `running`

## Handoffs

- `references/experiment-launch.md` — datasource, assignment query, and metric selection (step 2).
- the **feature-flags** skill (`flag-graph` workflow) — see which holdout a flag participates in.
