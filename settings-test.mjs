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
import { createSettings, checkSettingsRequest, createApiSession } from "./settings.mjs";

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
    assert.doesNotMatch(source, /data-provider-delete|取消编辑/);
    assert.match(source, /id="useApi"/);
    assert.match(source, /id="useMagpie"/);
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

test("API activation uses one model, protects keys across providers and restores startup settings", () => {
  const api=createApiSession({key:"old-private",base:"https://api.deepseek.com",protocol:"chat-completions",model:"initial"});
  assert.throws(()=>api.activate({provider:"openai",model:"test",key:""}),/API Key/);
  assert.throws(()=>api.activate({provider:"other",model:"test",key:"secret"}),/供应商/);
  api.activate({provider:"openai",model:"test",key:"new-private"});
  assert.deepEqual(api.current().models,{planner:"test",writer:"test",extractor:"test"});
  assert.equal(api.current().protocol,"responses");
  assert.doesNotMatch(JSON.stringify(api.describe()),/private/);
  api.activate({provider:"deepseek",model:"test2"});
  assert.equal(api.current().key,"old-private");
  api.activate({action:"restore"});
  assert.equal(api.current().model,"initial");
});

test("Settings dialog offers two modes, clears unsubmitted keys, never persists secrets in the browser", async()=>{
  const script=await readFile(new URL("./public/integration.js",import.meta.url),"utf8");
  const code=script.slice(script.indexOf("let settingsFormState ="),script.indexOf('window.addEventListener("DOMContentLoaded"',script.indexOf("let settingsFormState =")));
  const elements={};
  const el=id=>elements[id]??={setAttribute(){},add(){},querySelectorAll(){return []},classList:{add(){}}};
  const calls=[];
  const ctx={el,window:{addEventListener(){}},Option:class{},escapeHTML:String,serverMode:{},request:async()=>({mode:"live",model:"test"}),
    fetch:async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>({api})};}};
  const api=createApiSession({base:"https://api.deepseek.com",key:"private-key",model:"test",protocol:"chat-completions"}).describe();
  vm.createContext(ctx);
  vm.runInContext(code,ctx);
  ctx.renderSettingsForm({api});
  const html=el("settingsForm").innerHTML;
  assert.match(html,/API 密钥/);
  assert.match(html,/Magpie 订阅/);
  assert.doesNotMatch(html,/private-key|搜索服务配置|百炼 PDF 配置|新增供应商|角色模型/);
  assert.doesNotMatch(code,/localStorage|sessionStorage/);
  el("apiSecret").value="typed";
  el("useMagpie").onclick();
  assert.equal(el("apiSecret").value,"");
  assert.equal(el("apiPanel").hidden,true);
  el("useApi").onclick();
  el("apiSecret").value="new-private";
  await ctx.saveServiceSettings({preventDefault(){}});
  assert.equal(calls[0].url,"/api/settings/api");
  assert.equal(calls[0].options.headers["X-HyperKnow-Settings"],"1");
  assert.equal(JSON.parse(calls[0].options.body).key,"new-private");
  assert.equal(el("apiSecret").value,"");
});
