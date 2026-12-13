import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { once } from "node:events";
import vm from "node:vm";
import { createSettings, checkSettingsRequest } from "./settings.mjs";

const fixtureEnv = () => ({ LLM_API_KEY: "old-private-key", LLM_MODEL: "old-model", LLM_BASE_URL: "https://api.deepseek.com", ALIBABA_CLOUD_ACCESS_KEY_ID: "old-access-id", ALIBABA_CLOUD_ACCESS_KEY_SECRET: "old-access-secret", BAILIAN_WORKSPACE_ID: "legacy-workspace" });
test("Settings save atomically, retain blank credentials, clear overrides and apply only after restart", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "rea-settings-"));
  try {
    const env = fixtureEnv();
    const s = createSettings(dir, env);
    const before = s.snapshot();
    assert.equal(before.secrets.LLM_API_KEY, true);
    assert.equal(before.sources.LLM_API_KEY, "profile");
    assert.equal(before.values.WORKSPACE_ID, "legacy-workspace");
    assert.doesNotMatch(JSON.stringify(before), /old-private-key|old-access-id|old-access-secret/);
    assert.throws(() => s.save({ values: { LLM_BASE_URL: "https://models.example/v1" } }), /重新填写/);
    s.save({ values: { LLM_MODEL: "new-model", LLM_BASE_URL: "https://models.example/v1/", RESEARCH_PLANNER_MODEL: "", WORKSPACE_ID: "workspace-test", SEARCH_PROVIDER: "brave", COURSE_SEARCH_ENABLED: false }, secrets: { LLM_API_KEY: "retained-private-key", BRAVE_SEARCH_API_KEY: "new-search-key" } });
    assert.equal(env.LLM_MODEL, "old-model");
    assert.equal(env.BRAVE_SEARCH_API_KEY, undefined);
    assert.equal(s.snapshot().restartRequired, true);
    assert.equal(s.snapshot().secrets.LLM_API_KEY, true);
    s.save({ secrets: { LLM_API_KEY: "" } });
    const next = fixtureEnv();
    const restarted = createSettings(dir, next);
    assert.equal(next.LLM_MODEL, "new-model");
    assert.equal(next.LLM_API_KEY, "retained-private-key");
    assert.equal(next.RESEARCH_PLANNER_MODEL, "");
    assert.equal(next.LLM_BASE_URL, "https://models.example/v1");
    assert.equal(next.BRAVE_SEARCH_API_KEY, "new-search-key");
    assert.equal(restarted.snapshot().restartRequired, false);
    restarted.save({ clearSecrets: ["LLM_API_KEY"], values: { WORKSPACE_ID: "" } });
    const cleared = fixtureEnv();
    createSettings(dir, cleared);
    assert.equal(cleared.LLM_API_KEY, "");
    assert.equal(cleared.WORKSPACE_ID, "");
    assert.equal(cleared.BAILIAN_WORKSPACE_ID, "");
    assert.doesNotMatch(JSON.stringify(restarted.snapshot()), /new-search-key|old-access-secret/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("Settings reject unknown fields, unsafe endpoints and invalid secret operations without changing saved state", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "rea-settings-validation-"));
  try {
    const s = createSettings(dir, {});
    s.save({ values: { LLM_MODEL: "safe-model" } });
    const old = fs.readFileSync(path.join(dir, "settings.json"), "utf8");
    for (const payload of [
      { values: { PORT: "9999" } }, { values: { SEARCH_ALLOW_PRIVATE_URLS: true } },
      { values: { LLM_BASE_URL: "http://remote.example/v1" } },
      { values: { LLM_BASE_URL: "https://user:password@models.example" } },
      { values: { LLM_BASE_URL: "https://models.example/?key=secret" } },
      { values: { LLM_BASE_URL: "https://models.example/#secret" } },
      { values: { LLM_BASE_URL: "https://models.example/chat/completions" } },
      { values: { BAILIAN_ENDPOINT: "attacker.example" } },
      { values: { COURSE_SEARCH_ENABLED: "true" } },
      { secrets: { LLM_API_KEY: "********" } }, { secrets: { UNKNOWN_KEY: "test" } },
      { secrets: { LLM_API_KEY: "secret" }, clearSecrets: ["LLM_API_KEY"] },
      { clearSecrets: ["PORT"] }, { values: null }, { unexpected: "test" },
    ]) assert.throws(() => s.save(payload));
    assert.equal(fs.readFileSync(path.join(dir, "settings.json"), "utf8"), old);
    s.save({ values: { LLM_BASE_URL: "http://127.0.0.1:1234/v1" } });
    fs.rmSync(path.join(dir, "settings.json"));
    fs.mkdirSync(path.join(dir, "settings.json"));
    const before = s.snapshot();
    assert.throws(() => s.save({ values: { LLM_MODEL: "not-written" } }), /保存失败/);
    assert.deepEqual(s.snapshot(), before);
    assert.equal(fs.readdirSync(dir).filter((name) => name.endsWith(".tmp")).length, 0);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("Provider migration, CRUD, key isolation and startup selection preserve independent services", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "rea-profiles-"));
  try {
    fs.writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ LLM_API_KEY: "", LLM_MODEL: "legacy", BRAVE_SEARCH_API_KEY: "search-private" }));
    const env = fixtureEnv();
    const settings = createSettings(dir, env);
    assert.equal(env.LLM_API_KEY, "");
    assert.equal(settings.snapshot().profiles[0].model, "legacy");
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "settings.json"))).version, undefined);
    const profile = { name: "Relay", protocol: "responses", baseURL: "https://relay.example/v1", model: "model-a", models: { writer: "writer-a" }, apiKey: "relay-private" };
    let state = settings.save({ provider: { action: "save", profile } });
    const id = state.profiles[1].id;
    assert.equal(state.profiles[1].hasKey, true);
    assert.doesNotMatch(JSON.stringify(state), /relay-private|search-private/);
    assert.equal(env.LLM_MODEL, "legacy");
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "settings.json"))).version, 2);
    settings.save({ provider: { action: "save", profile: { ...profile, name: "No key", apiKey: "" } } });
    assert.equal(settings.snapshot().profiles[2].hasKey, false);
    settings.save({ provider: { action: "save", profile: { ...profile, id, apiKey: "", name: "Renamed" } } });
    assert.throws(() => settings.save({ provider: { action: "save", profile: { ...profile, id, apiKey: "", baseURL: "https://other.example" } } }), /重新填写/);
    assert.throws(() => settings.save({ provider: { action: "delete", id: "default" } }), /先选用/);
    state = settings.save({ provider: { action: "select", id } });
    assert.equal(state.runningProfile.id, "default");
    assert.equal(state.activeProfileId, id);
    const fresh = fixtureEnv();
    const next = createSettings(dir, fresh);
    const source = await readFile(new URL('./public/integration.js', import.meta.url), 'utf8');
    assert.match(source, /data-provider-delete/);
    assert.match(source, /取消编辑/);
    assert.equal(fresh.LLM_PROTOCOL, "responses");
    assert.equal(fresh.LLM_API_KEY, "relay-private");
    assert.equal(fresh.RESEARCH_WRITER_MODEL, "writer-a");
    assert.equal(fresh.BRAVE_SEARCH_API_KEY, "search-private");
    assert.equal(fresh.ALIBABA_CLOUD_ACCESS_KEY_SECRET, "old-access-secret");
    assert.equal(next.snapshot().restartRequired, false);
    next.save({ provider: { action: "delete", id: "default" } });
    assert.equal(next.snapshot().profiles.length, 2);
    next.save({ provider: { action: "save", profile: { ...profile, id, apiKey: "" }, clearKey: true } });
    const cleared = fixtureEnv(); createSettings(dir, cleared);
    assert.equal(cleared.LLM_API_KEY, "");
    assert.throws(() => next.save({ provider: { action: "save", profile: { ...profile, protocol: "made-up" } } }), /协议/);
    assert.throws(() => next.save({ provider: { action: "select", id: "unknown" } }), /不存在/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("Settings requests require loopback Host, exact Origin, custom header and JSON", () => {
  const req = (headers = {}, method = "POST") => ({ method, headers: { host: "127.0.0.1:18792", origin: "http://127.0.0.1:18792", "content-type": "application/json", "x-hyperknow-settings": "1", ...headers } });
  assert.doesNotThrow(() => checkSettingsRequest(req(), 18792));
  for (const headers of [{ host: "evil.example:18792" }, { host: "127.0.0.1:80" }, { origin: undefined }, { origin: "https://127.0.0.1:18792" }, { origin: "http://localhost:18792" }, { "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }, { "x-hyperknow-settings": undefined }])
    assert.throws(() => checkSettingsRequest(req(headers), 18792), /本机同源/);
  assert.throws(() => checkSettingsRequest(req({ "content-type": "text/plain" }), 18792), /JSON/);
  assert.doesNotThrow(() => checkSettingsRequest(req({ origin: undefined }, "GET"), 18792));
});

test("Settings HTTP save does not call providers and restart applies model, search and Bailian configuration", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "rea-settings-http-"));
  const port = 18792;
  const env = { ...process.env, DATA_DIR: dir, PORT: String(port), LLM_API_KEY: "", LLM_MODEL: "old-model", RESEARCH_PLANNER_MODEL: "", RESEARCH_WRITER_MODEL: "", CONTENT_EXTRACTOR_MODEL: "", ALIBABA_CLOUD_ACCESS_KEY_ID: "", ALIBABA_CLOUD_ACCESS_KEY_SECRET: "", WORKSPACE_ID: "", BAILIAN_WORKSPACE_ID: "", SEARCH_PROVIDER: "duckduckgo" };
  let child;
  let output = "";
  const start = async () => {
    output = "";
    child = spawn(process.execPath, ["server.mjs"], { cwd: path.dirname(fileURLToPath(import.meta.url)), env, stdio: ["ignore", "pipe", "pipe"] });
    await new Promise((resolve, reject) => {
      child.stdout.on("data", (chunk) => { output += chunk; if (output.includes("HyperLearn local:")) resolve(); });
      child.stderr.on("data", (chunk) => { output += chunk; });
      child.once("exit", (code) => reject(new Error(`server exit ${code}: ${output}`)));
    });
  };
  const stop = async () => { if (child) { const stopped = once(child, "exit"); child.kill(); await stopped; child = null; } };
  const call = async (method, payload, headers = {}) => {
    const response = await fetch(`http://127.0.0.1:${port}/api/settings`, { method, headers: { "X-HyperKnow-Settings": "1", ...(method === "POST" ? { Origin: `http://127.0.0.1:${port}`, "Content-Type": "application/json" } : {}), ...headers }, ...(payload ? { body: JSON.stringify(payload) } : {}) });
    return { status: response.status, data: await response.json(), headers: response.headers };
  };
  try {
    await start();
    assert.equal((await call("GET")).headers.get("cache-control"), "no-store");
    const changed = await call("POST", { values: { LLM_BASE_URL: "https://models.example/v1", LLM_MODEL: "configured-model", RESEARCH_PLANNER_MODEL: "", RESEARCH_WRITER_MODEL: "writer-model", CONTENT_EXTRACTOR_MODEL: "", SEARCH_PROVIDER: "brave", WORKSPACE_ID: "workspace-configured" }, secrets: { LLM_API_KEY: "private-model-fixture", BRAVE_SEARCH_API_KEY: "private-search-fixture", ALIBABA_CLOUD_ACCESS_KEY_ID: "private-access-fixture", ALIBABA_CLOUD_ACCESS_KEY_SECRET: "private-secret-fixture" } });
    assert.equal(changed.status, 200);
    assert.equal(changed.data.restartRequired, true);
    assert.doesNotMatch(JSON.stringify(changed.data), /private-.*-fixture/);
    let status = await fetch(`http://127.0.0.1:${port}/api/status`).then((r) => r.json());
    assert.equal(status.model, "old-model");
    assert.equal(status.mode, "demo");
    assert.equal(status.bailianConfigured, false);
    assert.equal(status.settingsRestartRequired, true);
    const rejected = await call("POST", { secrets: { LLM_API_KEY: "private-should-not-echo" }, values: { LLM_BASE_URL: "http://bad.example" } });
    assert.equal(rejected.status, 400);
    assert.doesNotMatch(JSON.stringify(rejected.data), /private-should-not-echo|bad.example/);
    assert.equal((await call("POST", {}, { Origin: "http://untrusted.example" })).status, 403);
    await stop(); await start();
    status = await fetch(`http://127.0.0.1:${port}/api/status`).then((r) => r.json());
    assert.equal(status.model, "configured-model");
    assert.equal(status.mode, "live");
    assert.equal(status.researchModels.planner, "configured-model");
    assert.equal(status.researchModels.writer, "writer-model");
    assert.equal(status.searchProvider, "brave");
    assert.equal(status.bailianConfigured, true);
    assert.equal(status.settingsRestartRequired, false);
    assert.doesNotMatch(output, /private-.*-fixture/);
  } finally { await stop(); await rm(dir, { recursive: true, force: true }); }
});

test("Settings UI renders all service groups without returning credentials and saves with explicit clear operations", async () => {
  const html = await readFile(new URL("./public/index.html", import.meta.url), "utf8");
  const script = await readFile(new URL("./public/integration.js", import.meta.url), "utf8");
  assert.match(html, /模型与服务配置/);
  assert.match(html, /settings-modal/);
  const begin = script.indexOf("let settingsFormState =");
  const end = script.indexOf('window.addEventListener("DOMContentLoaded"', begin);
  const elements = { settingsForm: { innerHTML: "", querySelectorAll: () => [] }, apiModeLabel: {}, apiModal: { classList: { contains: () => false, add() {} } }, settingsMessage: {}, providerMessage: {}, saveSettingsBtn: { disabled: false, isConnected: true } };
  const calls = [];
  const context = { window: { addEventListener() {} }, serverMode: { mode: 'demo', model: 'old' }, el: (id) => elements[id], escapeHTML: (v) => String(v).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;"), fetch: async (url, opts) => { calls.push({ url, opts }); return { ok: true, json: async () => context.responseState || {} }; } };
  vm.createContext(context);
  vm.runInContext(script.slice(begin, end), context);
  const state = { values: { LLM_BASE_URL: "https://api.deepseek.com", LLM_MODEL: "deepseek-flash", RESEARCH_PLANNER_MODEL: "", RESEARCH_WRITER_MODEL: "", CONTENT_EXTRACTOR_MODEL: "", SEARCH_PROVIDER: "deepseek", COURSE_SEARCH_ENABLED: true, SEARCH_FETCH_PAGES: true, WORKSPACE_ID: "" }, secrets: {}, restartRequired: false };
  context.renderSettingsForm(state);
  const providerState = { ...state, profiles: [{ id: "one", name: '<script>provider</script>', protocol: 'responses', model: 'model-a', hasKey: true, baseURL: 'https://relay.example/v1', models: {} }, { id: 'two', name: 'Other', protocol: 'anthropic-messages', model: 'claude-fixture', hasKey: false, baseURL: 'https://relay-two.example', models: {} }], activeProfileId: 'one', runningProfile: { name: 'Running' } };
  const cards = context.renderProviderManager(providerState);
  assert.match(cards, /OpenAI Responses/); assert.match(cards, /Anthropic Messages/);
  assert.match(cards, /data-provider-edit="one"/); assert.match(cards, /data-provider-select="two"/);
  assert.match(cards, /&lt;script>/); assert.doesNotMatch(cards, /<script>/);
  const callsBeforeProvider = calls.length;
  context.responseState = providerState;
  await context.providerOperation({ action: 'select', id: 'two' });
  assert.equal(JSON.parse(calls[callsBeforeProvider].opts.body).provider.id, 'two');
  const rendered = elements.settingsForm.innerHTML;
  assert.match(rendered, /Magpie 订阅/); assert.match(rendered, /检测模型/); assert.match(rendered, /启用订阅/);
  assert.match(context.magpiePanel({ port: 3425, model: "codex/test" }), /切回 API/);
  assert.match(context.magpiePanel(null, 13425), /value="13425"/);
  assert.match(context.magpiePanel({ port: 3425, model: "codex/test" }, 13425), /value="3425"/);
  assert.match(rendered, /模型供应商/); assert.match(rendered, /搜索服务配置/); assert.match(rendered, /百炼 PDF 配置/);
  assert.equal((rendered.match(/type="password"/g) || []).length, 5);
  assert.doesNotMatch(rendered, /type="password"[^>]*value=/);
  assert.match(rendered, /data-setting-clear/);
  assert.match(rendered, /重启后生效/);
  await context.settingsRequest("POST", { values: {} });
  assert.equal(calls[0].opts.headers["X-HyperKnow-Settings"], "1");
  assert.equal(calls[0].opts.headers["Content-Type"], "application/json");
  assert.doesNotMatch(script.slice(begin, end), /localStorage/);
  const secretInput = { value: "new-private-ui-key", dataset: { settingSecret: "LLM_API_KEY" } };
  elements.settingsForm.querySelectorAll = (selector) => ({
    '[data-setting-value]': [{ value: "new-model", dataset: { settingValue: "LLM_MODEL" } }],
    '[data-setting-boolean]': [{ checked: true, dataset: { settingBoolean: "COURSE_SEARCH_ENABLED" } }],
    '[data-setting-secret]': [secretInput],
    '[data-setting-clear]:checked': [{ dataset: { settingClear: "TAVILY_API_KEY" } }],
    'input[type="password"]': [secretInput],
  }[selector] || []);
  context.responseState = { ...state, restartRequired: true };
  await context.saveServiceSettings({ preventDefault() {} });
  const saved = JSON.parse(calls.at(-1).opts.body);
  assert.equal(saved.secrets.LLM_API_KEY, "new-private-ui-key");
  assert.deepEqual(saved.clearSecrets, ["TAVILY_API_KEY"]);
  assert.match(elements.apiModeLabel.textContent, /待重启/);
  assert.doesNotMatch(elements.settingsForm.innerHTML, /new-private-ui-key/);
  assert.match(elements.settingsMessage.textContent, /已保存/);
  const count = calls.length;
  context.closeApiModal();
  assert.equal(secretInput.value, "");
  assert.equal(calls.length, count);
});
