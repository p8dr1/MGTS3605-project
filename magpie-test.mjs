import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

test("Magpie discovers subscriptions and switches live without sharing API keys or falling back", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "学习助手 Magpie-"));
  const configRoot = path.join(dir, "配置 目录");
  const settingsFile = path.join(configRoot, "magpie", "settings.json");
  const calls = [];
  let name = "magpie", failure = 0, empty = false;
  const model = "codex/chat-test";
  const gateway = http.createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    const reply = value => res.end(JSON.stringify(value));
    if (req.url === "/api/hello") return reply({ name, version: "fixture" });
    if (req.url === "/v1/models") {
      if (req.headers.authorization !== "Bearer magpie-sjtuknow") res.statusCode = 403;
      return reply({ data: empty ? [] : [
        { id: model }, { id: model }, { id: "claude/sonnet" }, { id: "openai/paid-api" },
        { id: "group/automatic" }, { id: "local/embedding" }, { id: "codex/bad id" },
        { id: "copilot/voice", kind: "audio" }, null,
      ] });
    }
    const api = req.url === "/original/v1/chat/completions";
    if (!api && req.url !== "/v1/chat/completions") { res.statusCode = 404; return reply({}); }
    let raw = "";
    for await (const piece of req) raw += piece;
    const payload = JSON.parse(raw);
    calls.push({ api, auth: req.headers.authorization, ...payload });
    if (!api && failure) { res.statusCode = failure; return reply({ error: "sensitive-provider-error" }); }
    const structured = payload.messages.some(m => m.content.includes("你是作业助教"))
      ? { hints: ["圈出关键词", "计算两个词频向量", "核对向量的夹角"] }
      : { objective: "模拟课程调研", steps: [{ query: "条件概率" }] };
    const content = api ? "API response" : payload.response_format ? JSON.stringify(structured) : "Mock subscription response";
    reply({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] });
  });
  gateway.listen(0, "127.0.0.1");
  await once(gateway, "listening");
  const port = gateway.address().port;
  const origin = "http://127.0.0.1:18796";
  const env = {
    ...process.env, DATA_DIR: dir, XDG_CONFIG_HOME: configRoot, PORT: "18796", LLM_PROTOCOL: "chat-completions",
    LLM_BASE_URL: "http://127.0.0.1:" + port + "/original/v1", LLM_API_KEY: "api-key-fixture",
    LLM_MODEL: "original-model", CANVAS_LOCAL_MODEL: "test-local", RESEARCH_WRITER_MODEL: "original-writer", SEARCH_PROVIDER: "duckduckgo",
  };
  let child;
  async function start() {
    child = spawn(process.execPath, ["server.mjs"], {
      cwd: path.dirname(fileURLToPath(import.meta.url)), env, stdio: ["ignore", "pipe", "pipe"],
    });
    await new Promise((resolve, reject) => {
      let log = "";
      child.stdout.on("data", chunk => { log += chunk; if (log.includes("HyperLearn local:")) resolve(); });
      child.stderr.on("data", chunk => { log += chunk; });
      child.once("exit", code => reject(new Error("server exit " + code + log)));
    });
  }
  async function stop() {
    if (!child || child.exitCode !== null) return;
    const done = once(child, "exit");
    child.kill();
    await done;
    child = null;
  }
  async function call(route, payload, from = origin) {
    const res = await fetch(origin + "/api/" + route, {
      method: payload ? "POST" : "GET",
      headers: { Origin: from, "Content-Type": "application/json", "X-HyperKnow-Settings": "1" },
      body: payload && JSON.stringify(payload),
    });
    const data = await res.json();
    assert.doesNotMatch(JSON.stringify(data), /api-key-fixture|sensitive-provider-error|unrelated-setting-fixture/);
    return { status: res.status, data };
  }
  const action = (action, params = {}) => call("settings/magpie", { action, port, model, ...params });
  const status = async () => (await call("status")).data;
  try {
    await start();
    assert.equal((await call("settings")).data.magpiePort, 3425);
    await mkdir(path.dirname(settingsFile), { recursive: true });
    for (const invalid of ["{", '{"port":-1}', '{"port":"99999"}', '{"port":"3425/example"}']) {
      await writeFile(settingsFile, invalid);
      assert.equal((await call("settings")).data.magpiePort, 3425);
    }
    const contents = "\uFEFF" + JSON.stringify({ port: String(port), other: "unrelated-setting-fixture" });
    await writeFile(settingsFile, contents);
    assert.equal((await call("settings")).data.magpiePort, port);
    assert.equal(await readFile(settingsFile, "utf8"), contents);
    assert.equal((await call("settings/magpie", { action: "enable", port, model }, "https://other.invalid")).status, 403);
    assert.equal((await action("detect", { port: "3425/elsewhere" })).status, 400);
    name = "wrong-service";
    assert.match((await action("detect")).data.error, /其他服务/);
    name = "magpie";
    empty = true;
    assert.deepEqual((await action("detect")).data.models, []);
    empty = false;
    assert.deepEqual((await action("detect")).data.models, [model, "claude/sonnet"]);
    assert.equal((await action("enable", { model: "openai/paid-api" })).status, 400);
    assert.equal((await action("enable", { model: "codex/missing" })).status, 400);
    assert.equal(calls.length, 0);
    assert.equal((await action("test")).data.ok, true);
    assert.deepEqual(calls[0].messages, [{ role: "user", content: "Reply with OK only." }]);
    assert.equal((await status()).model, "original-model");
    assert.deepEqual((await action("enable")).data.selection, { port, model });
    assert.equal(calls.length, 1);
    assert.equal((await status()).researchModels.writer, model);
    const [course] = (await call("courses")).data;
    const chat = () => call("courses/" + course.id + "/chat", { lesson: course.units[0].lessons[0].id, question: "请解释本节的例子" });
    assert.equal((await chat()).data.answer, "Mock subscription response");
    assert.equal(calls.at(-1).messages.at(-1).content, "请解释本节的例子");
    assert.equal(calls.at(-1).temperature, undefined);
    const plan = await call("research-plans", { title: "入门概率论" });
    assert.equal(plan.data.plan.objective, "模拟课程调研");
    assert.equal(calls.at(-1).response_format.type, "json_object");
    assert.match(calls.at(-1).messages[0].content, /JSON/);
    assert.equal((await call("canvas/library")).data.modelLabel, "Magpie 订阅");
    const tutoring = { contextId: "demo", questionId: "q1" };
    assert.equal((await call("canvas/coach", tutoring)).status, 400);
    const coach = await call("canvas/coach", { ...tutoring, allowModel: true });
    assert.equal(coach.data.mode, "model");
    assert.equal(coach.data.hints.length, 3);
    for (const code of [429, 401, 404]) {
      failure = code;
      const error = (await chat()).data.error;
      assert.match(error, code === 429 ? /额度/ : code === 401 ? /授权/ : /找不到/);
    }
    failure = 0;
    name = "wrong-service";
    assert.match((await chat()).data.error, /其他服务/);
    assert.equal(calls.length, 7);
    assert.ok(calls.every(c => !c.api && c.auth === "Bearer magpie-sjtuknow" && c.model === model));
    await stop();
    await writeFile(settingsFile, '{"port":3426}');
    await start();
    assert.equal((await call("settings")).data.magpiePort, 3426);
    assert.deepEqual((await call("settings")).data.magpie, { port, model });
    assert.equal((await status()).modelProvider, "Magpie");
    assert.equal((await action("disable")).data.selection, null);
    assert.equal((await status()).researchModels.writer, "original-writer");
    assert.equal((await call("canvas/library")).data.modelLabel, "本机 test-local");
    assert.equal((await chat()).data.answer, "API response");
    assert.equal(calls.at(-1).auth, "Bearer api-key-fixture");
    assert.equal(calls.at(-1).model, "original-model");
    await stop();
    name = "magpie";
    env.LLM_API_KEY = "";
    await start();
    assert.equal((await status()).mode, "demo");
    await action("enable");
    assert.equal((await status()).mode, "live");
    assert.equal((await chat()).data.answer, "Mock subscription response");
    const api=await call("settings/api",{provider:"openai",model:"temp-model",key:"temp-secret"});
    assert.equal(api.status,200);
    assert.doesNotMatch(JSON.stringify(api.data),/temp-secret/);
    assert.equal((await status()).magpie,false);
    assert.deepEqual((await status()).researchModels,{planner:"temp-model",writer:"temp-model",extractor:"temp-model"});
    assert.equal((await call("settings/api",{provider:"deepseek",model:"test"})).status,400);
    await call("settings/api",{action:"restore"});
    assert.equal((await status()).mode, "demo");
  } finally {
    await stop();
    gateway.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
