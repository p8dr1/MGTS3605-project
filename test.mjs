import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import { sampleCourse } from "./seed.mjs";

test("generated formulas accept outer delimiters without breaking KaTeX", async () => {
  await import("./public/math-utils.js");
  const { default: katex } = await import("katex");
  const formula = String.raw`\mathbf r_u\times\mathbf r_v\neq\mathbf0`;
  for (const [left, right] of [["", ""], ["$", "$"], ["$$", "$$"], [String.raw`\(`, String.raw`\)`], [String.raw`\[`, String.raw`\]`]]) {
    const result = globalThis.REAMath.normalizeFormula(left + formula + right);
    assert.equal(result, formula);
    assert.doesNotThrow(() => katex.renderToString(result, { throwOnError: true }));
  }
  assert.equal(globalThis.REAMath.normalizeFormula(null), "");
});

test("research source UI exposes all sources and direct unit links", async () => {
  const html = await readFile(new URL("./public/index.html", import.meta.url), "utf8");
  const script = await readFile(
    new URL("./public/integration.js", import.meta.url),
    "utf8",
  );
  assert.match(html, /id="researchSourcesBtn"/);
  assert.match(html, /onclick="openResearchSources\(\)"/);
  assert.match(html, /id="researchSourceCount"/);
  assert.match(script, /activeCourse\?\.research\?\.sources/);
  assert.match(script, /unit\.sourceIds\.map/);
  assert.match(script, /target="_blank" rel="noopener noreferrer"/);
  assert.match(script, /research-source-list/);
  assert.match(script, /课程大纲/);
  assert.match(script, /书籍目录/);
});

test("course materials UI contains only Bailian PDF and preserves consent, progress and evidence", async () => {
  const html = await readFile(new URL("./public/index.html", import.meta.url), "utf8");
  const script = await readFile(
    new URL("./public/integration.js", import.meta.url),
    "utf8",
  );
  assert.match(html, /research-source-evidence/);
  assert.match(html, /查百炼 PDF 教材后回答/);
  assert.doesNotMatch(script, /materialFile|materialText|saveMaterial|本地课堂资料/);
  assert.doesNotMatch(script, /endpoint\("documents"\)/);
  assert.match(script, /课程资料 · 百炼 PDF/);
  assert.match(script, /id="pdfFile"/);
  assert.match(script, /id="pdfConsent"/);
  assert.match(script, /X-PDF-Consent/);
  assert.match(script, /aliyun-bailian-knowledge-base-v1/);
  assert.match(script, /阿里云百炼 Retrieve/);
  assert.doesNotMatch(script, /serverMode\.geminiModel/);
  assert.match(script, /body: file/);
  assert.match(script, /data-pdf-rebuild/);
  assert.match(script, /pdf-jobs/);
  assert.match(script, /openPdfEvidence/);
  assert.match(script, /页码未返回/);
  assert.match(script, /原课程未修改/);
});

async function start(data, overrides = {}) {
  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: import.meta.dirname,
    env: {
      ...process.env,
      DATA_DIR: data,
      PORT: "18788",
      LLM_API_KEY: "",
      ALIBABA_CLOUD_ACCESS_KEY_ID: "",
      ALIBABA_CLOUD_ACCESS_KEY_SECRET: "",
      WORKSPACE_ID: "",
      BAILIAN_WORKSPACE_ID: "",
      ...overrides,
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let output = "";
  child.stdout.on("data", (x) => (output += x));
  child.stderr.on("data", (x) => (output += x));
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(Error("Server timeout: " + output)),
      10000,
    );
    child.stdout.on("data", (x) => {
      if (String(x).includes("HyperLearn local:")) {
        clearTimeout(timeout);
        resolve();
      }
    });
    child.once("exit", (code) => {
      clearTimeout(timeout);
      reject(Error("Server exited " + code + ": " + output));
    });
  });
  return {
    stop: async () => {
      const exit = once(child, "exit");
      child.kill();
      await exit;
    },
  };
}
async function request(url, method = "GET", body, headers = {}) {
  const r = await fetch("http://127.0.0.1:18788/api" + url, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, data: await r.json() };
}

test("REA persistence, stage-specific grading, import and access boundaries", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "rea-test-"));
  let app;
  try {
    app = await start(data);
    const list = (await request("/courses")).data;
    assert.equal(list.length, 3);
    const c = list.find((c) => c.seedKey === "economics");
    const l = c.units.find((u) => u.id === "e2").lessons[0];
    assert.ok(l.originalSteps[1].diagramHtml);
    assert.equal(c.units[0].lessons[0].pending, false);
    const u = "/courses/" + c.id;
    const evidence = await request(u + "/evidence");
    assert.equal(evidence.status, 200);
    assert.deepEqual(evidence.data, { items: [], pending: 0 });
    await request(u + "/study", "POST", {
      lesson: l.id,
      stage: "lecture",
      count: 2,
    });
    await request(u + "/notes", "POST", { lesson: l.id, text: "边际效用笔记" });
    const removedDocuments = await request(u + "/documents", "POST", {
      name: "讲义.txt",
      text: "本地课堂资料入口已移除。",
    });
    assert.equal(removedDocuments.status, 404, "本地 documents 写入路由已移除");
    const bad = await request(u + "/attempt", "POST", {
      lesson: l.id,
      stage: "practice",
      answers: [null],
    });
    assert.equal(bad.status, 400);
    const practice = (
      await request(u + "/attempt", "POST", {
        lesson: l.id,
        stage: "practice",
        answers: [l.quiz[0].answer],
      })
    ).data;
    assert.equal(practice.score, 100);
    assert.equal(practice.study.stages.practice, true);
    assert.ok(!practice.study.stages.test);
    const exam = (
      await request(u + "/attempt", "POST", {
        lesson: l.id,
        stage: "test",
        answers: [(l.quiz[1].answer + 1) % l.quiz[1].options.length],
      })
    ).data;
    assert.equal(exam.score, 0);
    assert.equal(exam.results[0].question, l.quiz[1].question);
    const reply = await request(u + "/interrupt", "POST", {
      lesson: l.id,
      question: "边际效用是什么？",
      count: 1,
    });
    assert.equal(reply.status, 400);
    assert.match(reply.data.error, /API_KEY/);
    assert.equal(
      (
        await request(u + "/study", "POST", {
          lesson: "missing",
          stage: "lecture",
        })
      ).status,
      400,
    );
    for (const f of ["/.env", "/server.mjs", "/presets.json"])
      assert.ok((await fetch("http://127.0.0.1:18788" + f)).status >= 400);
    assert.equal(
      (
        await request(
          "/courses",
          "POST",
          { title: "x" },
          { Origin: "https://example.com" },
        )
      ).status,
      403,
    );
    await app.stop();
    app = await start(data);
    const restored = (await request(u)).data;
    assert.equal(restored.notes[l.id], "边际效用笔记");
    assert.equal(restored.study[l.id].count, 2);
    assert.equal(restored.attempts.length, 2);
    assert.equal((await request(u + "/documents")).status, 405, "本地 documents 接口不得继续读取");
  } finally {
    if (app) await app.stop();
    assert.ok(path.basename(data).startsWith("rea-test-"));
    await rm(data, { recursive: true, force: true });
  }
});
test("REA model generation, contextual interruption, deepen cache and regeneration", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "rea-live-test-"));
  let app,
    calls = [];
  const fixture = {
    title: "测试课程",
    description: "测试",
    units: [
      {
        title: "单元一",
        sourceIds: ["S1", "S2"],
        lessons: [
          {
            title: "讲次一",
            originalSteps: [{ diagramHtml: "<script>bad()</script>" }],
            slides: [
              {
                title: "标题",
                bullets: ["解释"],
                narration: "讲解",
                formula: "x+1",
              },
            ],
            quiz: Array.from({ length: 4 }, (_, i) => ({
              question: "题目" + i,
              options: ["是", "否"],
              answer: 0,
              explanation: "解析" + i,
            })),
          },
        ],
      },
    ],
  };
  const stub = http.createServer(async (req, res) => {
    let b = "";
    for await (const x of req) b += x;
    const x = JSON.parse(b);
    calls.push(x);
    const prompt = x.messages[0].content;
    if (x.tools?.some((tool) => tool.type === "deepseek_web_search")) {
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  "调研报告：课程大纲包含 Week 1 Foundations；教材目录包含 Chapter 2 Models。",
                server_tool_calls: [
                  {
                    index: 0,
                    calls: [
                      {
                        id: "search-syllabus",
                        type: "deepseek_web_search",
                        kind: "search",
                        action: {
                          type: "search",
                          queries: ["测试课程 university syllabus"],
                        },
                        status: "completed",
                        sources: [
                          {
                            title: "Example University Course Syllabus",
                            url: "https://example.edu/syllabus",
                            snippet: "Week 1 Foundations",
                            site_name: "Example University",
                          },
                        ],
                      },
                      {
                        id: "search-books",
                        type: "deepseek_web_search",
                        kind: "search",
                        action: {
                          type: "search",
                          queries: ["测试课程 textbook table of contents"],
                        },
                        status: "completed",
                        sources: [
                          {
                            title: "Example Textbook Table of Contents",
                            url: "https://publisher.example/contents",
                            snippet: "Chapter 2 Models",
                            site_name: "Example Publisher",
                          },
                        ],
                      },
                    ],
                  },
                  {
                    index: 1,
                    calls: [
                      {
                        id: "open-syllabus",
                        type: "deepseek_web_search",
                        kind: "deep_search",
                        action: {
                          type: "open_page",
                          url: "https://example.edu/syllabus",
                        },
                        status: "completed",
                        page: {
                          title: "Example University Course Syllabus",
                          url: "https://example.edu/syllabus",
                        },
                      },
                    ],
                  },
                ],
              },
            },
          ],
          usage: {
            server_tool_use: {
              tool_search: 2,
              tool_fetch: 1,
              tool_image_search: 0,
            },
          },
        }),
      );
      return;
    }
    const output = prompt.includes("chatReply")
      ? {
          chatReply: "有适用条件 [1]",
          boardTitle: "反例",
          boardExplain: "结合讲义解释",
          formula: "",
        }
      : prompt.includes("迁移应用")
        ? { slides: fixture.units[0].lessons[0].slides }
        : fixture;
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify(output) } }],
      }),
    );
  });
  await new Promise((r) => stub.listen(0, "127.0.0.1", r));
  try {
    app = await start(data, {
      LLM_API_KEY: "test-only",
      LLM_BASE_URL: "http://127.0.0.1:" + stub.address().port,
      LLM_MODEL: "test",
    });
    const courseResponse = await request("/courses", "POST", {
      title: "测试课程",
    });
    assert.equal(courseResponse.status, 201);
    const c = courseResponse.data;
    assert.equal(calls.length, 2);
    assert.equal(calls[0].tools[0].type, "deepseek_web_search");
    assert.deepEqual(calls[0].thinking, { type: "enabled" });
    assert.equal(calls[0].response_format, undefined);
    const creationPrompt = calls[1].messages[0].content;
    assert.ok(creationPrompt.includes("调研报告：课程大纲包含 Week 1 Foundations"));
    assert.ok(creationPrompt.includes("https://publisher.example/contents"));
    assert.ok(creationPrompt.includes('"id":"S1"'));
    assert.ok(creationPrompt.includes('"sourceIds"'));
    assert.ok(creationPrompt.includes("只能使用下方来源列表中真实存在的 id"));
    assert.equal(calls[1].response_format.type, "json_object");
    assert.equal(c.research.kind, "deepseek-server-tool-trace");
    assert.equal(c.research.searchExecuted, true);
    assert.equal(c.research.sourceContentVerified, false);
    assert.equal(c.research.status, "completed");
    assert.equal(c.research.toolUsage.tool_search, 2);
    assert.equal(c.research.toolUsage.tool_fetch, 1);
    assert.equal(c.research.openedPages, 1);
    assert.equal(c.research.sources.length, 2);
    assert.deepEqual(
      c.research.sources.map((source) => source.id),
      ["S1", "S2"],
    );
    assert.deepEqual(c.units[0].sourceIds, ["S1", "S2"]);
    assert.ok(c.research.queries.includes("测试课程 university syllabus"));
    const history = (await request("/history")).data;
    assert.ok(history.some((item) => item.kind === "DeepSeek检索验证"));
    const l = c.units[0].lessons[0];
    assert.equal(l.originalSteps, undefined);
    const u = "/courses/" + c.id;
    const reply = (
      await request(u + "/interrupt", "POST", {
        lesson: l.id,
        question: "适用条件是什么",
        count: 1,
      })
    ).data;
    assert.equal(reply.boardTitle, "反例");
    assert.deepEqual(reply.sources, [], "旧追问不再读取本地课堂资料");
    assert.ok(calls.at(-1).messages[0].content.includes("当前没有额外参考资料"));
    await request(u + "/deepen", "POST", { lesson: l.id });
    const count = calls.length;
    await request(u + "/deepen", "POST", { lesson: l.id });
    assert.equal(calls.length, count);
    const updated = (await request(u + "/regenerate", "POST", { lesson: l.id }))
      .data;
    assert.equal(updated.units[0].lessons[0].id, l.id);
    assert.equal(updated.units[0].lessons[0].pending, false);
    assert.equal(updated.conversations[l.id].length, 2);
  } finally {
    if (app) await app.stop();
    await new Promise((r) => stub.close(r));
    assert.ok(path.basename(data).startsWith("rea-live-test-"));
    await rm(data, { recursive: true, force: true });
  }
});


test("DeepSeek course generation is blocked when no real search trace exists", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "rea-search-block-test-"));
  let app;
  const calls = [];
  const stub = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    calls.push(JSON.parse(raw));
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: "我声称已经调研，但没有提供任何工具调用记录。",
            },
          },
        ],
        usage: { server_tool_use: { tool_search: 0, tool_fetch: 0 } },
      }),
    );
  });
  await new Promise((resolve) => stub.listen(0, "127.0.0.1", resolve));
  try {
    app = await start(data, {
      LLM_API_KEY: "test-only",
      LLM_BASE_URL: "http://127.0.0.1:" + stub.address().port,
      LLM_MODEL: "test",
    });
    const response = await request("/courses", "POST", {
      title: "不应生成的课程",
    });
    assert.equal(response.status, 400);
    assert.match(response.data.error, /未执行有效搜索/);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].tools[0].type, "deepseek_web_search");
    assert.equal((await request("/courses")).data.length, 3);
    const history = (await request("/history")).data;
    assert.ok(!history.some((item) => item.kind === "DeepSeek检索验证"));
  } finally {
    if (app) await app.stop();
    await new Promise((resolve) => stub.close(resolve));
    assert.ok(path.basename(data).startsWith("rea-search-block-test-"));
    await rm(data, { recursive: true, force: true });
  }
});


test("course creation rejects missing, malformed and fabricated unit sourceIds", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "rea-citation-test-"));
  let app;
  const calls = [];
  const cases = [
    { title: "虚构编号", sourceIds: ["S999"], error: /不存在的来源编号：S999/ },
    { title: "缺少引用", error: /缺少有效的 sourceIds/ },
    { title: "格式错误", sourceIds: [1], error: /缺少有效的 sourceIds/ },
  ];
  const stub = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const requestBody = JSON.parse(raw);
    calls.push(requestBody);
    res.setHeader("Content-Type", "application/json");
    if (requestBody.tools?.some((tool) => tool.type === "deepseek_web_search")) {
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content: "已检索核心概念、权威解释与应用案例。",
                server_tool_calls: [
                  {
                    calls: [
                      {
                        id: "search-general",
                        type: "deepseek_web_search",
                        action: {
                          type: "search",
                          queries: ["course core concepts applications"],
                        },
                        status: "completed",
                        sources: [
                          {
                            title: "Core Concepts and Applications Guide",
                            url: "https://example.edu/guide",
                            snippet: "Core concepts, principles and applications",
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            },
          ],
          usage: { server_tool_use: { tool_search: 1, tool_fetch: 0 } },
        }),
      );
      return;
    }
    const title = requestBody.messages[1].content.match(/创建中文课程：([^\n]+)/)?.[1];
    const testCase = cases.find((item) => item.title === title);
    const unit = {
      title: "单元一",
      ...(testCase.sourceIds === undefined
        ? {}
        : { sourceIds: testCase.sourceIds }),
      lessons: [
        {
          title: "讲次一",
          slides: [{ title: "标题", bullets: ["内容"], narration: "讲解" }],
          quiz: [],
        },
      ],
    };
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                title,
                description: "测试",
                units: [unit],
              }),
            },
          },
        ],
      }),
    );
  });
  await new Promise((resolve) => stub.listen(0, "127.0.0.1", resolve));
  try {
    app = await start(data, {
      LLM_API_KEY: "test-only",
      LLM_BASE_URL: "http://127.0.0.1:" + stub.address().port,
      LLM_MODEL: "test",
    });
    for (const [index, testCase] of cases.entries()) {
      const response = await request("/courses", "POST", { title: testCase.title });
      assert.equal(response.status, 400);
      assert.match(response.data.error, testCase.error);
      assert.equal(calls.length, (index + 1) * 2);
      assert.equal((await request("/courses")).data.length, 3);
    }
    assert.ok(!(await request("/history")).data.some((item) => item.kind === "DeepSeek检索验证"));
  } finally {
    if (app) await app.stop();
    await new Promise((resolve) => stub.close(resolve));
    assert.ok(path.basename(data).startsWith("rea-citation-test-"));
    await rm(data, { recursive: true, force: true });
  }
});
