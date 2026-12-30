---
name: datasource-connection-update
description: Change the connection of an existing GrowthBook data source. Use when the user asks to "rotate the warehouse password", "update the data source credentials", "change the Postgres host", "fix our Snowflake connection", or "swap the BigQuery key". For finding or charting data, use metric-search or analytics-explore.
---

# datasource-connection-update

Change the credentials or host of a data source that already exists, without recreating it. The server tests the new connection before it saves anything, and stored credentials are never returned.

This workflow writes organization configuration and handles credentials. It changes `connection` only; names, projects, and query settings are other fields of the same endpoint that this workflow leaves out.

## Workflow

### 1. Find the data source

```bash
gb-call GET '/api/v1/data-sources?limit=100'
```

Match on `name` and `type`. Paginate with `offset` while `hasMore` is true. Keep the data source's `id` and `type`. If several match, ask the user which one.

The response has no connection fields. Every non-secret value you need, such as `host` or `database`, comes from the user.

### 2. Collect the connection

Send `connection.type` equal to the stored `type`, plus every required field for that warehouse, the same fields the create call takes. For the field list per `type`, read the `<Type> Connection` schema in the API reference through the **growthbook-docs** skill. Take credentials from the user only. Before they paste a secret, tell them it stays in this conversation's transcript.

For each other field:

- **Keep the stored value** by leaving an optional field out. Send `""` for a required secret such as `password`.
- **Replace it** by sending the new value.
- **Remove it** by sending `null`. This works for any optional field, secret or not.

### 3. Confirm and update

Show the user the `connection` with every secret replaced by `<redacted>`. After they confirm:

```bash
echo '{
  "connection": {
    "type": "postgres",
    "host": "db.example.com",
    "port": 5432,
    "database": "analytics",
    "user": "growthbook_reader",
    "password": "<new-password>",
    "caCert": null
  }
}' | gb-call POST /api/v1/data-sources/<ds_id> -
```

Branch on the response:

- **200** → `{ "dataSource": { ... } }`. Go to step 4.
- **202** → held for a person's confirmation; nothing changed. Handle it as the router's failure modes describe, and go to step 4 only when the confirmation is `completed` with a `200` `response`.
- **400** → read `message`. A failed connection test names the connection error and saves nothing. Fix the field it names with the user and resend once.
- **403** → the key lacks permission to change this data source's connection. Stop and say so.

### 4. Report the result

Tell the user the connection was tested and saved. If the response has `eventForwarderWarning`, the update saved but syncing the Event Forwarder failed; surface the warning.

## Guardrails

- **Send `connection` only when the connection changes.** Every `connection` in a request is tested against the warehouse and needs permission to edit connection parameters, so a rename or a project change goes without it.
- **A changed `host`, `port`, `server`, `url`, `account`, `accessUrl`, or `apiEndpoint` drops every stored secret.** Send each secret again with it; a blank one has nothing stored to keep.
- **`connection.type` must match the data source.** A different type fails with a 400, so a switch to another warehouse needs a new data source.
- **Do not send a `connection` for the Managed Warehouse (`growthbook_clickhouse`) or a Google Analytics data source.** The first is refused with a 400 and the second has no `connection` schema. Direct the user to the GrowthBook app.
- **`authType: "auto"` on `bigquery` and `athena`, and the ClickHouse `caCertPath`, `clientCertPath`, `clientKeyPath`, and `clientCertChainPath` fields, use the server's own identity or files.** They work on self-hosted only. Use `json`, `accessKey`, or the PEM contents in `caCert`, `clientCert`, and `clientKey` instead.
- **A held request keeps `connection` encrypted.** Never resend a held request.

## Endpoints used

- `GET /api/v1/data-sources` — find the data source and its `type`
- `POST /api/v1/data-sources/:id` — change the connection
- `GET /api/v1/confirmations/:id` — poll a held update

## Handoffs

- `references/analytics-explore.md` — chart data once the connection works
- The **growthbook-docs** skill — look up a connection field the user names that this file does not cover
- **gb-setup** — when `gb-call` reports a missing or invalid `GB_API_KEY`
