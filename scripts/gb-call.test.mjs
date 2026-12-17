import assert from "node:assert/strict";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import test from "node:test";

const script = fileURLToPath(new URL("gb-call", import.meta.url));

function runAppOrigin({ env = {}, config = "" } = {}) {
  const home = mkdtempSync(join(tmpdir(), "gb-call-test-"));
  try {
    if (config) {
      const configPath = join(home, ".config", "growthbook", ".env");
      mkdirSync(dirname(configPath), { recursive: true });
      writeFileSync(configPath, config);
    }

    const childEnv = { ...process.env, HOME: home };
    delete childEnv.GB_API_KEY;
    delete childEnv.GB_API_URL;
    delete childEnv.GB_APP_URL;
    Object.assign(childEnv, env);

    return spawnSync(process.execPath, [script, "app-origin"], {
      encoding: "utf8",
      env: childEnv,
    });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

test("app-origin returns the cloud default without an API key", () => {
  const result = runAppOrigin();
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "https://app.growthbook.io");
});

test("app-origin recognizes the cloud API with an explicit default port", () => {
  const result = runAppOrigin({
    env: { GB_API_URL: "https://api.growthbook.io:443" },
  });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "https://app.growthbook.io");
});

test("app-origin returns a normalized configured origin", () => {
  const result = runAppOrigin({
    env: { GB_APP_URL: "https://growthbook.internal/" },
  });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "https://growthbook.internal");
});

test("environment configuration takes precedence over the config file", () => {
  const result = runAppOrigin({
    env: { GB_APP_URL: "https://env.example" },
    config: "GB_APP_URL=https://file.example\n",
  });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "https://env.example");
});

test("app-origin reads the config file", () => {
  const result = runAppOrigin({
    config:
      "GB_API_URL=https://api.internal\nGB_APP_URL=https://app.internal\n",
  });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "https://app.internal");
});

test("a self-hosted API requires an explicit app origin", () => {
  const result = runAppOrigin({
    env: { GB_API_URL: "https://api.internal" },
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /GB_APP_URL is required/);
  assert.match(result.stderr, /gb-setup/);
});

for (const appUrl of [
  "http://growthbook.internal",
  "https://growthbook.internal/app",
  "https://growthbook.internal?org=acme",
  "https://growthbook.internal#settings",
  "https://user:password@growthbook.internal",
  "not-a-url",
]) {
  test(`app-origin rejects malformed GB_APP_URL: ${appUrl}`, () => {
    const result = runAppOrigin({ env: { GB_APP_URL: appUrl } });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /valid HTTPS origin/);
  });
}

// Runs `gb-call GET /api/v1/projects` against a local API with a stand-in
// `growthbook` CLI on PATH. The stand-in logs its arguments and prints
// `cliToken` (or fails when cliToken is null). Resolves with what the API and
// the CLI each saw.
async function runWithCli({ env = {}, cliToken = "gbo_from_cli" } = {}) {
  const home = mkdtempSync(join(tmpdir(), "gb-call-test-"));
  const cliLog = join(home, "cli-args");
  const cli = join(home, "growthbook");
  writeFileSync(
    cli,
    `#!${process.execPath}
require("node:fs").appendFileSync(${JSON.stringify(cliLog)}, process.argv.slice(2).join(" ") + "\\n");
${cliToken === null ? 'process.stderr.write("not signed in"); process.exit(1);' : `console.log(${JSON.stringify(cliToken)});`}
`,
  );
  chmodSync(cli, 0o755);

  let authorization;
  const server = createServer((req, res) => {
    authorization = req.headers.authorization;
    res.setHeader("Content-Type", "application/json");
    res.end('{"projects":[]}');
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const apiUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const childEnv = {
      ...process.env,
      HOME: home,
      PATH: `${home}${delimiter}${process.env.PATH}`,
      GB_API_URL: apiUrl,
    };
    delete childEnv.GB_API_KEY;
    delete childEnv.GB_APP_URL;
    Object.assign(childEnv, env);

    const child = spawn(process.execPath, [script, "GET", "/api/v1/projects"], {
      env: childEnv,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    const status = await new Promise((resolve) => child.on("close", resolve));
    let cliArgs = "";
    try {
      cliArgs = readFileSync(cliLog, "utf8").trim();
    } catch {
      // the CLI was never invoked
    }
    return { status, stdout, stderr, authorization, cliArgs, apiUrl };
  } finally {
    server.close();
    rmSync(home, { recursive: true, force: true });
  }
}

test("without an API key, gb-call uses the CLI browser sign-in for this server", async () => {
  const result = await runWithCli();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.authorization, "Bearer gbo_from_cli");
  // The CLI is told which server the token is for, so it can refuse a
  // sign-in that belongs to a different one.
  assert.equal(
    result.cliArgs,
    `auth token --profile agent-skills --server-url ${result.apiUrl}/api --no-update-check`,
  );
});

test("a configured API key wins and the CLI is not consulted", async () => {
  const result = await runWithCli({ env: { GB_API_KEY: "secret_explicit" } });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.authorization, "Bearer secret_explicit");
  assert.equal(result.cliArgs, "");
});

test("no API key and no usable CLI sign-in points at gb-setup without calling the API", async () => {
  const result = await runWithCli({ cliToken: null });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Run the gb-setup skill to sign in/);
  assert.equal(result.authorization, undefined);
});

test("a CLI token with control characters is refused, not sent", async () => {
  const result = await runWithCli({ cliToken: "gbo_x\r\nX-Injected: 1" });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /control characters/);
  assert.equal(result.authorization, undefined);
});

test("each skill bundles a regular-file copy of gb-call", () => {
  const skillsDir = fileURLToPath(new URL("../skills", import.meta.url));
  const canonical = readFileSync(script);
  const skills = readdirSync(skillsDir, { withFileTypes: true }).filter((e) =>
    e.isDirectory(),
  );
  assert.ok(skills.length > 0);
  for (const skill of skills) {
    const copy = join(skillsDir, skill.name, "scripts", "gb-call");
    const hint = `${skill.name}: run \`node scripts/sync-gb-call.mjs\``;
    const stat = lstatSync(copy);
    assert.ok(stat.isFile(), `${hint} (must be a regular file, not a symlink)`);
    assert.ok(stat.mode & 0o100, `${hint} (must be executable)`);
    assert.ok(readFileSync(copy).equals(canonical), `${hint} (out of date)`);
  }
});
