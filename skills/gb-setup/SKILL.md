---
name: gb-setup
description: Configure GrowthBook API credentials and the trusted app origin so the other skills can run and link to the UI. Use when the user says "set up growthbook", "sign in to growthbook", "configure my api key", "growthbook isn't working", "where do I put my key", or when another skill emits an error pointing here ("GB_API_KEY is not set", "authentication failed", "GB_APP_URL is required"). Signs in through the browser with the GrowthBook CLI when it is installed, otherwise takes an API key. Writes ~/.config/growthbook/.env with chmod 600 and validates against the live API. For listing flags or running experiments, the domain skills handle that.
allowed-tools: Bash(${CLAUDE_PLUGIN_ROOT}/scripts/gb-call *) Bash(mkdir -p ~/.config/growthbook) Bash(chmod 700 ~/.config/growthbook) Bash(chmod 600 ~/.config/growthbook/.env) Bash(test -f ~/.config/growthbook/.env) Bash(growthbook auth login --web --agent-mode --profile agent-skills --server-url *)
---

# gb-setup

One-skill onboarding for GrowthBook Agent Skills. Walks the user through `GB_API_URL` and `GB_APP_URL` for self-hosted, then a credential: a browser sign-in through the GrowthBook CLI (preferred — no secret is typed into the chat) or a pasted `GB_API_KEY`. Validates the credentials and trusted app origin, then writes `~/.config/growthbook/.env` with `chmod 600`.

Either credential is tied to a GrowthBook user (a browser sign-in, or a Personal Access Token), so the API attributes any flags or experiments the write skills create to that user automatically — there's no separate owner identifier to configure.

`gb-call` reads this file when the corresponding environment variables aren't set, so the user gets a one-time config rather than editing their shell rc. Real environment variables always win over the file — useful for CI and one-off overrides.

Resolve the bundled helper for the current client before using it: under the Claude Code plugin it is `${CLAUDE_PLUGIN_ROOT}/scripts/gb-call`; under a standalone Agent Skills install it is `scripts/gb-call` relative to this skill directory. Substitute that resolved command for `<gb-call>` below.

## Workflow

1. **Detect current state.** Check what's already configured. Don't ask the user for values they already have unless they want to change them.

   ```bash
   test -f ~/.config/growthbook/.env && echo "exists" || echo "missing"
   ```

   If the file exists, read it with the Read tool, parse the `KEY=value` lines, and surface a masked summary:

   ```
   I see existing config at ~/.config/growthbook/.env:
     GB_API_KEY = gb_pat_****wxyz   (last 4 shown)
     GB_API_URL = (not set — defaults to https://api.growthbook.io)
     GB_APP_URL = (not set — defaults to https://app.growthbook.io because the API URL uses GrowthBook Cloud)

   Want to keep these, update one, or start fresh?
   ```

   Describe an unset `GB_APP_URL` based on the effective API origin: it defaults to `https://app.growthbook.io` when the API origin is GrowthBook Cloud, but is required when a custom self-hosted `GB_API_URL` is configured.

   A file with URLs but no `GB_API_KEY` line means the skills use a browser sign-in; say so instead of reporting the key as missing.

   Also note what's in `process.env` — if the user has shell exports, those will override the file. Surface that ("`GB_API_KEY` is also set in your shell environment; the file value won't be used unless you unset the shell var.")

2. **Ask about self-hosted** (optional `GB_API_URL` and `GB_APP_URL`).

   > Are you using GrowthBook Cloud (api.growthbook.io) or a self-hosted instance?

   - Cloud → skip, leaving both URLs unset (`gb-call` defaults to `https://api.growthbook.io` for API calls and `https://app.growthbook.io` for UI links).
   - Self-hosted → prompt separately for:
     - The API origin stored as `GB_API_URL` (e.g. `https://api.acme-internal.com`).
     - The user-facing GrowthBook UI origin stored as `GB_APP_URL` (e.g. `https://growthbook.acme-internal.com`).

   Do not derive one origin from the other. Self-hosted deployments may use unrelated hostnames or serve the API and UI from the same origin.

   **Validate each URL's shape** before accepting:

   - Must parse as a URL (i.e. `new URL(value)` does not throw).
   - Scheme must be `https://` (refuse `http://` — auth headers over cleartext leak credentials; refuse `file://`, `data://`, etc.).
   - Hostname must be non-empty.
   - No username or password.
   - **No path, query, or hash** — `new URL(value).pathname` must be `/` or empty, with empty `search` and `hash`. A value like `https://api.acme.com/v1` would silently mis-route requests or links; reject with a message that asks for just the origin.
   - Strip a single trailing slash before storing.

   Refuse any URL that fails these checks and loop back to ask again; don't silently coerce. Silent fix-ups train users to trust that the system "just works" when the value is sometimes wrong in ways the system can't fix.

3. **Get a credential.** If keeping the existing one, skip. Otherwise offer browser sign-in first:

   > I can sign you in through your browser with the GrowthBook CLI — nothing secret is typed here, and you choose the organization and what I'm allowed to do on GrowthBook's own page. Or you can paste an API key instead. Which do you prefer?

   Steer to an API key when the browser isn't on this machine (SSH, a remote dev box, CI): the sign-in redirects to the machine the CLI runs on.

   **Browser sign-in.** Run the CLI with the API origin from step 2 plus `/api` (GrowthBook Cloud: `https://api.growthbook.io/api`). Always pass `--server-url`, Cloud included, so an earlier sign-in to another server is never reused:

   ```bash
   growthbook auth login --web --agent-mode --profile agent-skills --server-url '<API origin>/api'
   ```

   The command opens the browser and then **waits for the user to approve, up to 5 minutes** — run it with a timeout that long, and tell the user a GrowthBook page is opening and what to do there. It prints the sign-in URL (pass it on if the browser didn't open) and never prints a token; `--agent-mode` makes the result machine-readable in every client. Interpret the result:
   - **`"status": "signed_in"`** → done. No `GB_API_KEY` is collected or stored; `gb-call` asks the CLI for a fresh token on each call. Go to step 4.
   - **`command not found`, or `unknown flag: --web`** → the CLI is missing or too old. Say so, point to <https://github.com/growthbook/cli#cli-installation>, and offer to continue with an API key now.
   - **`does not offer browser sign-in`** → this self-hosted server has the OAuth server turned off. Continue with an API key.
   - **Timed out, or denied** → ask whether to try again or use an API key.

   The `agent-skills` profile is dedicated to the skills. Do not substitute the user's other CLI profiles, and do not run `growthbook auth token` yourself — it prints the token into this conversation.

   **API key.** **Show the transcript-exposure notice first** so the user can make an informed choice:

   > Before you paste your key: anything you type into this chat may be stored by your agent client and is sent to your configured model provider as part of the conversation. The skill will mask the key in its replies, but the value you paste cannot be masked retroactively. Check your client's storage and retention settings if this is a concern.
   >
   > Recommendation: **generate a fresh PAT for this plugin** rather than reusing your personal admin token. That way you can revoke it independently if anything goes wrong, without affecting your other API access.

   Then ask:

   > Paste a Personal Access Token (PAT) or Secret Key. Get one at:
   > - Cloud: <https://app.growthbook.io/account/personal-access-tokens>
   > - Self-hosted: `https://<your-host>/account/personal-access-tokens`
   >
   > PATs start with `gb_pat_`; Secret Keys with `secret_`. Either works.

   Once captured, never echo the value back in any later step — mask all but the last 4 characters.

4. **Validate against the live API.** Set the collected values as ad-hoc env vars and call a lightweight authenticated endpoint. For a browser sign-in, leave `GB_API_KEY` out — `gb-call` then uses the sign-in:

   ```bash
   GB_API_KEY='<value, or omit this line for a browser sign-in>' \
   GB_API_URL='<cloud default or self-hosted API origin>' \
   GB_APP_URL='<cloud default or self-hosted app origin>' \
     <gb-call> GET /api/v1/projects
   ```

   Interpret the result:
   - **2xx** → credentials work. Move on.
   - **401 / 403** → "Authentication failed. The API key or sign-in is invalid, expired, or has been revoked. Sign in again, or generate a fresh key at `<url-from-step-3>`, and try again." Loop back to step 3.
   - **"no GrowthBook CLI browser sign-in to use"** (browser sign-in path) → the sign-in did not complete for this server. Loop back to step 3.
   - **404 on a `growthbook.io` host** → "Got a 404 from `api.growthbook.io`. If you're actually on self-hosted, set `GB_API_URL` to your API base URL." Loop back to step 2.
   - **Network error / DNS** → "Couldn't reach `<host>`. Check the URL and your network." Surface the raw error.

   Don't proceed past validation. If the user is stuck, halt and let them debug — don't write a broken config.

   One exception to validating before writing: a `GB_API_KEY` already in the file (or the shell environment) outranks a browser sign-in, so this check would exercise the old key. When switching an existing key to a browser sign-in, write the file first (step 5, without the `GB_API_KEY` line), validate, and put the previous contents back if validation fails. If the key comes from the shell environment, tell the user the sign-in is unused until they unset it.

   Then verify that the trusted app origin resolves exactly as expected:

   ```bash
   GB_API_URL='<cloud default or self-hosted API origin>' \
   GB_APP_URL='<cloud default or self-hosted app origin>' \
     <gb-call> app-origin
   ```

   The output must equal the expected UI origin with no trailing slash. If it fails, return to step 2.

5. **Write `~/.config/growthbook/.env` — order matters for security.**

   Create the directory and **lock it down first**:

   ```bash
   mkdir -p ~/.config/growthbook
   chmod 700 ~/.config/growthbook
   ```

   The directory's `0700` (owner-only) permission is what protects the file from being readable by other users on the system *during* the next step. Writing the file first and then chmod-ing it leaves a window where the file inherits the user's umask (typically `0022` → mode `0644`, world-readable). Locking the directory closes that window — files inside a `0700` directory aren't reachable by other users regardless of file mode.

   Then write with the client's file-writing tool. Format — one `KEY=value` per line, no quoting (our values never contain spaces, `=`, or newlines):

   ```
   GB_API_KEY=<value, or omit line for a browser sign-in>
   GB_API_URL=<value or omit line>
   GB_APP_URL=<value or omit line>
   ```

   Then set the file mode as belt-and-suspenders:

   ```bash
   chmod 600 ~/.config/growthbook/.env
   ```

   `0600` means owner-read/write only. With the directory at `0700` and the file at `0600`, the secret is unreachable to any other user on the system.

6. **Report.** Tell the user:
   - Where the file is (`~/.config/growthbook/.env`).
   - What's in it (mask the API key — show only last 4), or that the skills use the browser sign-in and no key is stored in the file.
   - For a browser sign-in: it renews itself, and they can end it with `growthbook profiles remove agent-skills` or from Personal Access Tokens in GrowthBook. (Not `growthbook auth logout`: that also clears the credentials they keep for their own CLI use.)
   - The trusted UI origin that `gb-call app-origin` returns.
   - That env vars take precedence over the file (so CI / one-off overrides keep working).
   - That re-running the **gb-setup** skill updates the file.
   - The next thing they probably want: the **feature-flags** skill (`flag-search` workflow) to see their flags, or the **experiments** skill (`experiment-brainstorm` workflow) to look at past results.

## Guardrails

- **Prefer browser sign-in; never work around it.** It keeps the credential out of the conversation entirely. Don't run `growthbook auth token`, read the CLI's files, or look in the OS keychain to obtain a token — `gb-call` gets it without exposing it.
- **Browser sign-in is the user's decision on GrowthBook's page.** Run the login command only when the user chose it, and never pick the organization or permissions for them.
- **Never echo the API key back in plain text.** Always mask except for the last 4 characters. The skill's output ends up in the user's terminal and transcript.
- **Surface the transcript-exposure risk before the user pastes a key.** The value typed into chat may be stored by the agent client and is sent to the configured model provider; the skill cannot retroactively redact it. Always recommend a freshly-scoped PAT over reusing an admin token. This isn't paranoia — it's the right way to handle a workflow that requires a user to paste a secret into a conversational interface.
- **Revocation guidance is a real fix, not a footnote.** If a key was ever exposed, the only effective remediation is to revoke and rotate it at `<GB_APP_URL>/account/personal-access-tokens` (or the cloud default). Surface this whenever the user expresses concern about an old or shared key.
- **Directory at `0700` before file write; file at `0600` after.** The order matters. The Write tool inherits the user's umask, which on most systems creates files at mode `0644` (world-readable). Locking the *directory* down first means even the brief window between Write and chmod is not reachable by other users. Then chmod the file as defense in depth. Both steps are non-optional; skipping either turns the PAT into a leak.
- **Env vars take precedence over the file per variable.** If a value is set in `process.env`, `gb-call` ignores that variable's file value. Surface this if both are configured so the user understands what's actually in effect.
- **Validate against a real endpoint, not just shape.** A token that "looks right" but doesn't work is worse than no token — the user thinks they're set up. `GET /api/v1/projects` is lightweight, requires auth, and works on every plan tier.
- **No owner identifier to collect.** The PAT is tied to a GrowthBook user, so the write skills (`flag-create`, `experiment-launch`) let the API attribute new flags and experiments to the token's user automatically. Don't prompt for an email or userId during setup.
- **Don't strip leading whitespace from line values, but strip trailing.** A PAT shouldn't have whitespace at all; if the user pasted one with a trailing newline from a clipboard, strip it. Leading whitespace is unusual enough that surfacing rather than silently fixing is safer.
- **Don't write a partial file.** If validation fails, halt without touching `~/.config/growthbook/.env`. The user re-runs setup; we never overwrite a working config with a broken one. (Switching an existing key to a browser sign-in writes first, as step 4 explains, and restores the previous contents on failure.)
- **Strip trailing slashes from both URLs.** `gb-call` normalizes `GB_APP_URL` too, but storing clean origins avoids inconsistent output and double-slash bugs.
- **Never infer `GB_APP_URL` from `GB_API_URL`.** The `api.` → `app.` convention is not guaranteed for self-hosted deployments. Ask for the app origin explicitly.
- **Don't propose env vars we don't actually use.** Only `GB_API_KEY`, `GB_API_URL`, and `GB_APP_URL`. Anything else is scope creep and will confuse future contributors.

## File format reference

`~/.config/growthbook/.env`:

```
GB_API_KEY=gb_pat_abc123def456
GB_API_URL=https://api.your-self-hosted.com
GB_APP_URL=https://growthbook.your-self-hosted.com
```

With a browser sign-in there is no `GB_API_KEY` line (and on GrowthBook Cloud the file can be empty or absent).

Lines starting with `#` are comments. Blank lines are ignored. No quoting; values are taken verbatim from the first `=` to end of line.

## Endpoints used

- `GET /api/v1/projects` — validation only. Lightweight, requires auth, available on every tier.

## Handoffs

- The **feature-flags** skill (`flag-search` workflow) — natural first call after setup completes (no required inputs, exercises the new config).
- The **experiments** skill (`experiment-brainstorm` workflow) — if the org already has stopped experiments, surfaces them immediately.
- Any skill that emits a config-related error points back here.
