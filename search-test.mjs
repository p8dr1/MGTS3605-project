import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import {
  readSource,
  searchConfigFromEnv,
  searchQueryForProvider,
  searchWeb,
} from "./course-search-agent.mjs";
import { runPlannedCourseResearch } from "./research-agent.mjs";

test("DeepSeek search configuration reuses keys only for the official model endpoint", () => {
  const official = searchConfigFromEnv({
    SEARCH_PROVIDER: "auto",
    LLM_API_KEY: "official-model-key",
    LLM_BASE_URL: "https://api.deepseek.com",
  });
  assert.equal(official.provider, "deepseek");
  assert.equal(official.deepseekKey, "official-model-key");
  assert.equal(official.deepseekBase, "https://api.deepseek.com");

  const existingTavily = searchConfigFromEnv({
    SEARCH_PROVIDER: "auto",
    LLM_API_KEY: "official-model-key",
    LLM_BASE_URL: "https://api.deepseek.com/v1",
    TAVILY_API_KEY: "existing-tavily-key",
  });
  assert.equal(existingTavily.provider, "tavily");

  const customGateway = searchConfigFromEnv({
    SEARCH_PROVIDER: "deepseek",
    LLM_API_KEY: "third-party-gateway-key",
    LLM_BASE_URL: "https://gateway.example/v1",
  });
  assert.equal(customGateway.deepseekKey, "");

  const explicit = searchConfigFromEnv({
    SEARCH_PROVIDER: "auto",
    LLM_API_KEY: "third-party-gateway-key",
    LLM_BASE_URL: "https://gateway.example/v1",
    DEEPSEEK_SEARCH_API_KEY: "separate-search-key",
  });
  assert.equal(explicit.provider, "deepseek");
  assert.equal(explicit.deepseekKey, "separate-search-key");
});

test("DeepSeek Search and Fetch support real planned research through local protocol fixtures", async (t) => {
  const searchRequests = [];
  const fetchRequests = [];
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const data = JSON.parse(body || "{}");
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/v1/tools/search") {
      searchRequests.push({ data, authorization: req.headers.authorization });
      const cases = /案例|case|applications/i.test(data.query);
      res.end(JSON.stringify({
        results: [{
          title: cases ? "经济学应用案例" : "经济学核心概念指南",
          url: `http://127.0.0.1:${server.address().port}/${cases ? "cases" : "concepts"}`,
          snippet: "短摘要",
          summary: cases ? "案例长摘要：包含实际应用。" : "概念长摘要：包含核心原理。",
          content: "不应请求搜索内正文",
        }],
      }));
      return;
    }
    if (req.url === "/v1/tools/fetch") {
      fetchRequests.push({ data, authorization: req.headers.authorization });
      const content = data.url.endsWith("/cases")
        ? "# 应用案例\n通过案例解释稀缺、选择与激励机制。"
        : data.url.endsWith("/concepts")
          ? "# 核心概念\n稀缺、选择、供给与需求的基本原理。"
          : "# 公开网页\nDeepSeek Fetch 返回的 Markdown 正文。";
      res.end(JSON.stringify({ title: "模拟网页", content }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: "unknown endpoint" }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const config = searchConfigFromEnv({
    SEARCH_PROVIDER: "deepseek",
    DEEPSEEK_SEARCH_API_KEY: "test-search-key",
    DEEPSEEK_SEARCH_BASE_URL: base,
    LLM_API_KEY: "must-not-be-used",
    LLM_BASE_URL: "https://gateway.example/v1",
    SEARCH_ALLOW_PRIVATE_URLS: "true",
    SEARCH_MAX_RESULTS: "5",
    SEARCH_EXCERPT_CHARS: "6000",
  });

  const longQuery = "经".repeat(140);
  const direct = await searchWeb(longQuery, config);
  assert.equal(Array.from(searchRequests[0].data.query).length, 128);
  assert.equal(searchRequests[0].data.count, 5);
  assert.equal(searchRequests[0].data.need_content, false);
  assert.equal(direct[0].snippet, "概念长摘要：包含核心原理。");
  const article = await readSource({ url: `${base}/article` }, config);
  assert.match(article, /Markdown 正文/);
  assert.equal(fetchRequests[0].data.url, `${base}/article`);

  const research = await runPlannedCourseResearch({
    topic: "经济学基础",
    plan: {
      objective: "核验核心概念与实际应用",
      steps: [
        { goal: "核心概念", query: `经济学基础 concepts principles ${"原".repeat(140)}`, category: "direct" },
        { goal: "应用案例", query: "经济学基础 应用 案例", category: "supplement" },
      ],
    },
    config,
    llm: null,
  });
  assert.equal(research.kind, "independent-planned-web-research");
  assert.equal(research.sourceContentVerified, true);
  assert.deepEqual(new Set(research.sources.map((item) => item.category)), new Set(["direct", "supplement"]));
  assert.ok(research.sources.every((item) => item.verification === "full-text"));
  assert.equal(research.toolUsage.tool_search, 2);
  assert.equal(research.toolUsage.tool_fetch, 2);
  assert.ok(research.queries.some((query) => Array.from(query).length === 128));
  assert.ok(research.operations.filter((item) => item.type === "search").every((item) => Array.from(item.query).length <= 128));
  for (const request of [...searchRequests, ...fetchRequests])
    assert.equal(request.authorization, "Bearer test-search-key");
  assert.equal(searchRequests.length, 3);
  assert.equal(fetchRequests.length, 3);
});

test("DeepSeek provider rejects missing keys, private URLs and malformed long queries safely", async () => {
  await assert.rejects(
    () => searchWeb("经济学", { provider: "deepseek", deepseekKey: "" }),
    /DEEPSEEK_SEARCH_API_KEY/,
  );
  await assert.rejects(
    () => readSource(
      { url: "http://127.0.0.1:8788/private" },
      {
        provider: "deepseek",
        deepseekKey: "test-key",
        deepseekBase: "https://api.deepseek.com",
        allowPrivateUrls: false,
        timeoutMs: 1000,
        excerptChars: 6000,
      },
    ),
    /不允许读取内网地址/,
  );
  const emojiQuery = searchQueryForProvider("😀".repeat(140), "deepseek");
  assert.equal(Array.from(emojiQuery).length, 128);
  assert.equal(searchQueryForProvider("  普通检索式  ", "tavily"), "普通检索式");
});
