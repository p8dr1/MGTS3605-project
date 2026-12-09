import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { callModel, modelEndpoint, supportsNativeDeepSeek } from "./model-client.mjs";
import { searchConfigFromEnv } from "./course-search-agent.mjs";

async function stub(handler) {
  const server = http.createServer(async (req, res) => {
    let raw = ""; for await (const chunk of req) raw += chunk;
    const value = handler(req, raw ? JSON.parse(raw) : {});
    res.writeHead(value.status || 200, { "Content-Type": "application/json", ...value.headers });
    res.end(JSON.stringify(value.body));
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((resolve) => server.close(resolve)) };
}
const messages = [{ role: "system", content: "system fixture" }, { role: "user", content: "question" }, { role: "assistant", content: "prior answer" }, { role: "user", content: "follow up" }];
for (const protocol of ["chat-completions", "responses", "anthropic-messages"]) test(`${protocol} sends correct authentication, messages and extracts only final text`, async () => {
  const calls = [];
  const server = await stub((req, body) => {
    calls.push({ url: req.url, body, headers: req.headers });
    const content = '{"ok":true}';
    return { body: protocol === "chat-completions" ? { choices: [{ finish_reason: "stop", message: { content } }] } : protocol === "responses" ? { status: "completed", output: [{ type: "reasoning", summary: [] }, { type: "message", content: [{ type: "output_text", text: content }] }] } : { id: "msg-test", type: "message", role: "assistant", model: "fixture", stop_reason: "end_turn", content: [{ type: "text", text: content }], usage: { input_tokens: 1, output_tokens: 1 } } };
  });
  try {
    const config = { protocol, base: protocol === "anthropic-messages" ? server.base + "/v1" : server.base + "/v1", key: "private-fixture-key", model: "fixture" };
    assert.deepEqual(await callModel(config, messages, true, "role-model"), { ok: true });
    const call = calls[0];
    assert.equal(calls.length, 1);
    assert.equal(call.body.model, "role-model");
    assert.equal(call.url, `/v1/${protocol === "chat-completions" ? "chat/completions" : protocol === "responses" ? "responses" : "messages"}`);
    if (protocol === "anthropic-messages") {
      assert.equal(call.headers["x-api-key"], "private-fixture-key");
      assert.ok(call.headers["anthropic-version"]);
      assert.match(call.body.system, /system fixture/);
      assert.equal(call.body.messages[0].role, "user");
      assert.equal(call.body.max_tokens, 16000);
      assert.equal(call.headers.authorization, undefined);
    } else {
      assert.equal(call.headers.authorization, "Bearer private-fixture-key");
      assert.equal(call.headers["x-api-key"], undefined);
      if (protocol === "responses") { assert.match(call.body.instructions, /system fixture/); assert.equal(call.body.input[0].role, "user"); }
      else assert.ok(call.body.messages.some((m) => m.role === "system"));
    }
  } finally { await server.close(); }
});

test("Anthropic SDK preserves reverse-proxy base prefixes", async () => {
  const paths = [];
  const server = await stub((req) => { paths.push(req.url); return { body: { id: "msg-prefix", type: "message", role: "assistant", model: "fixture", stop_reason: "end_turn", content: [{ type: "text", text: "prefix ok" }], usage: { input_tokens: 1, output_tokens: 1 } } }; });
  try {
    for (const base of [server.base + "/proxy", server.base + "/proxy/v1"])
      assert.equal(await callModel({ protocol: "anthropic-messages", base, key: "prefix-fixture", model: "fixture" }, messages), "prefix ok");
    assert.deepEqual(paths, ["/proxy/v1/messages", "/proxy/v1/messages"]);
  } finally { await server.close(); }
});

test("model endpoints do not duplicate v1 and reject secrets in URLs", () => {
  assert.equal(modelEndpoint("https://models.example/v1", "anthropic-messages"), "https://models.example/v1/messages");
  assert.equal(modelEndpoint("https://models.example/proxy/v1", "anthropic-messages"), "https://models.example/proxy/v1/messages");
  assert.equal(modelEndpoint("https://models.example/proxy", "anthropic-messages"), "https://models.example/proxy/v1/messages");
  assert.equal(modelEndpoint("https://models.example", "anthropic-messages"), "https://models.example/v1/messages");
  assert.throws(() => modelEndpoint("https://models.example/v1/messages", "anthropic-messages"));
  assert.throws(() => modelEndpoint("https://models.example/?key=secret", "responses"));
  assert.throws(() => modelEndpoint("https://models.example", "unknown"));
});

test("protocol clients reject truncation, refusal, non-JSON and redirect without leaking keys", async () => {
  for (const [protocol, body] of [
    ["chat-completions", { choices: [{ finish_reason: "length", message: { content: "partial" } }] }],
    ["responses", { status: "incomplete", output: [] }],
    ["responses", { status: "completed", output: [{ type: "message", content: [{ type: "refusal", refusal: "no" }] }] }],
    ["anthropic-messages", { type: "message", stop_reason: "max_tokens", content: [{ type: "text", text: "partial" }] }],
    ["anthropic-messages", { type: "message", stop_reason: "refusal", content: [] }],
  ]) {
    const server = await stub(() => ({ body }));
    try { await assert.rejects(callModel({ protocol, base: server.base, key: "private-fixture-key", model: "fixture" }, messages), /截断|拒绝|未完成/); }
    finally { await server.close(); }
  }
  let redirected = 0;
  const target = await stub(() => { redirected += 1; return { body: {} }; });
  const server = await stub(() => ({ status: 302, headers: { Location: target.base }, body: { error: "private-fixture-key" } }));
  try {
    for (const protocol of ["chat-completions", "responses", "anthropic-messages"]) await assert.rejects(callModel({ protocol, base: server.base, key: "private-fixture-key", model: "fixture" }, messages), (e) => !e.message.includes("private-fixture-key"));
    assert.equal(redirected, 0);
  } finally { await server.close(); await target.close(); }
});

test("DeepSeek native capabilities and search key reuse require official chat protocol", () => {
  assert.equal(supportsNativeDeepSeek({ base: "https://api.deepseek.com", protocol: "chat-completions" }), true);
  for (const protocol of ["responses", "anthropic-messages"]) {
    assert.equal(supportsNativeDeepSeek({ base: "https://api.deepseek.com", protocol }), false);
    assert.equal(searchConfigFromEnv({ LLM_BASE_URL: "https://api.deepseek.com", LLM_PROTOCOL: protocol, LLM_API_KEY: "not-search-key" }).deepseekKey, "");
  }
  assert.equal(supportsNativeDeepSeek({ base: "https://relay.example", protocol: "chat-completions" }), false);
  assert.equal(searchConfigFromEnv({ LLM_PROTOCOL: "responses", DEEPSEEK_SEARCH_API_KEY: "independent" }).deepseekKey, "independent");
});
