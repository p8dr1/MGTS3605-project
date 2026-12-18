import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import { spawn } from "node:child_process";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import { sampleCourse } from "./seed.mjs";
import vm from "node:vm";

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
  assert.match(script, /本单元参考/);
  assert.match(script, /isCanvasLocalSource/);
  assert.match(script, /source\?\.visualContext/);
  assert.match(script, /source\?\.imageUrls\?\.length/);
  assert.match(html, /id="homeCoursewareFile"/);
  assert.match(html, /id="openCanvasImport"/);
  assert.match(html, /openBlankCourseEditor\(\)/);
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
  assert.match(script, /id="pdfFile"[^>]*multiple/);
  assert.match(script, /data-pdf-append-document/);
  assert.match(script, /endpoint\("pdf-append"\)/);
  assert.match(script, /pdf-jobs/);
  assert.match(script, /openPdfEvidence/);
  assert.match(script, /页码未返回/);
  assert.match(script, /原课程未修改/);
});

test("PDF document groups render counts, empty states, escaped errors and working actions", async () => {
  const script = await readFile(new URL("./public/integration.js", import.meta.url), "utf8");
  const nodes = new Map();
  const bindings = new Map();
  const events = [];
  const element = () => ({ innerHTML: "", textContent: "", querySelectorAll: (selector) => bindings.get(selector) || [] });
  for (const name of ["pdfDocumentList", "pdfJobList", "pdfLiveStatus", "pdfAppendBtn"]) nodes.set(name, element());
  const escapeHTML = (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const context = vm.createContext({
    el: (name) => nodes.get(name), escapeHTML,
    serverMode: { pdfTextbook: "enabled" }, pdfActionPending: false,
    pdfAppendSelections: new Map(), pdfModalCourseId: "course",
    lucide: { createIcons() {} },
    retryPdfIndex: (id) => events.push(["retry", id]),
    deleteFailedPdf: (id) => events.push(["delete", id]),
    startPdfRebuild: (id) => events.push(["rebuild", id]),
    openRebuiltCourse: (id) => events.push(["open", id]),
  });
  vm.runInContext(script.slice(script.indexOf("function formatPdfSize("), script.indexOf("function pdfWorkflowActive(")), context);
  const docs = [
    { id: "ready", name: "ready.pdf", bytes: 12, status: "ready", canRebuild: true },
    { id: "working", name: "working.pdf", bytes: 12, status: "indexing", stage: "正在索引" },
    { id: "queued", name: "queued.pdf", bytes: 12, status: "uploaded" },
    { id: "failed", name: "failed.pdf", bytes: 12, status: "failed", error: '<script>alert("x")</script>' },
  ];
  for (const [selector, dataset] of [
    ["[data-pdf-retry]", { pdfRetry: "failed" }],
    ["[data-pdf-delete]", { pdfDelete: "failed" }],
    ["[data-pdf-open-course]", { pdfOpenCourse: "new-course" }],
  ]) bindings.set(selector, [{ dataset, addEventListener: (_name, callback) => callback() }]);
  context.renderPdfWorkflow(docs, [{ status: "completed", resultCourse: "new-course", progress: 100 }]);
  const html = nodes.get("pdfDocumentList").innerHTML;
  assert.match(html, /已上传文档（3）/);
  assert.match(html, /上传失败文档（1）/);
  const [uploaded, failed] = html.split('id="pdfFailedTitle"');
  assert.match(uploaded, /ready\.pdf/);
  assert.match(uploaded, /working\.pdf/);
  assert.match(uploaded, /queued\.pdf/);
  assert.doesNotMatch(uploaded, /failed\.pdf/);
  assert.match(failed, /failed\.pdf/);
  assert.match(failed, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(nodes.get("pdfJobList").innerHTML, /资料生成任务/);
  assert.match(uploaded, /data-pdf-append-document="ready"/);
  assert.deepEqual(events, [["retry", "failed"], ["delete", "failed"], ["open", "new-course"]]);
  assert.match(failed, /aria-label="删除失败文档"/);
  assert.match(failed, /失败原因：/);
  assert.match(failed, /建议处理：/);
  assert.match(failed, /<details class="pdf-error-details"><summary>技术详情<\/summary>/);
  assert.doesNotMatch(uploaded, /data-pdf-delete/);
  context.renderPdfWorkflow([], []);
  assert.match(nodes.get("pdfDocumentList").innerHTML, /已上传文档（0）/);
  assert.match(nodes.get("pdfDocumentList").innerHTML, /上传失败文档（0）/);
  assert.match(nodes.get("pdfDocumentList").innerHTML, /暂无已上传文档/);
  assert.match(nodes.get("pdfDocumentList").innerHTML, /暂无上传失败文档/);
});

test("PDF failure reasons distinguish known errors without guessing unknown causes", async () => {
  const script = await readFile(new URL("./public/integration.js", import.meta.url), "utf8");
  const context = vm.createContext({});
  vm.runInContext(script.slice(script.indexOf("function pdfFailureExplanation("), script.indexOf("function renderPdfWorkflow(")), context);
  for (const [error, expected] of [
    ["Code=Index.BailianIndexServiceOutOfCredit", /额度或余额不足/],
    ["InvalidAccessKeyId.NotFound", /身份验证失败/],
    ["Forbidden", /权限/],
    ["PARSE_FAILED", /未能成功解析/],
    ["SAFE_CHECK_FAILED", /安全检查/],
    ["ETIMEDOUT", /超时/],
    ["本地 PDF 已清理", /本地待处理文件缺失/],
    ["mysterious response", /暂无法判断/],
  ]) assert.match(context.pdfFailureExplanation({ error }).reason, expected);
  const pending = context.pdfFailureExplanation({ error: "OutOfCredit", stage: "云端操作结果待核对，已暂停自动重试" });
  assert.match(pending.reason, /额度/);
  assert.match(pending.suggestion, /不要盲目重试/);
});

test("Failed PDF deletion confirms scope and refreshes only after successful deletion", async () => {
  const script = await readFile(new URL("./public/integration.js", import.meta.url), "utf8");
  const source = script.slice(script.indexOf("async function deleteFailedPdf("), script.indexOf("async function retryPdfIndex("));
  for (const scenario of ["cancel", "success", "failure", "pending"]) {
    const calls = [], notices = [], errors = [];
    let refreshed = 0;
    const context = vm.createContext({
      pdfActionPending: scenario === "pending",
      confirm: (message) => { assert.match(message, /不会删除百炼云端/); assert.match(message, /重复云资源/); return scenario !== "cancel"; },
      endpoint: (value) => "/courses/course/" + value,
      request: async (...args) => { calls.push(args); if (scenario === "failure") throw Error("delete denied"); },
      showToast: (message) => notices.push(message), error: (error) => errors.push(error.message),
      refreshPdfView: async () => { refreshed += 1; assert.equal(context.pdfActionPending, false); return { docs: [], jobs: [] }; },
      pdfWorkflowActive: () => false, schedulePdfPoll() { throw Error("unexpected poll"); },
    });
    vm.runInContext(source, context);
    const button = { disabled: false, isConnected: true };
    await context.deleteFailedPdf("failed", button);
    assert.equal(button.disabled, false);
    assert.equal(calls.length, ["cancel", "pending"].includes(scenario) ? 0 : 1);
    assert.equal(refreshed, scenario === "success" ? 1 : 0);
    assert.equal(notices.length, scenario === "success" ? 1 : 0);
    assert.equal(errors.length, scenario === "failure" ? 1 : 0);
    if (calls.length) assert.deepEqual(calls[0], ["/courses/course/pdf-documents/failed", "DELETE"]);
  }
});

test("PDF duplicate upload feedback preserves server messages and polls only active workflows", async () => {
  const script = await readFile(new URL("./public/integration.js", import.meta.url), "utf8");
  const source = script.slice(script.indexOf("async function uploadPdfTextbook("), script.indexOf("async function retryPdfIndex("));
  for (const active of [false, true]) {
    const nodes = { pdfFile: { files: [{ name: "same.pdf", size: 12 }], value: "file" }, pdfConsent: { checked: true }, pdfLiveStatus: { textContent: "" } };
    const notices = [], polls = [];
    const context = vm.createContext({
      pdfActionPending: false, el: (name) => nodes[name], serverMode: {},
      showToast: (text) => notices.push(text), endpoint: () => "/courses/course/pdf-documents",
      fetch: async () => ({ ok: true, json: async () => ({ duplicate: true, message: "该文档已创建索引，无需重复上传。" }) }),
      refreshPdfView: async () => ({ docs: [{ status: active ? "indexing" : "ready" }], jobs: [] }),
      pdfWorkflowActive: (docs) => docs.some((doc) => doc.status === "indexing"),
      schedulePdfPoll: (delay) => polls.push(delay), error: (err) => { throw err; },
    });
    vm.runInContext(source, context);
    const button = { disabled: false, textContent: "", isConnected: true };
    await context.uploadPdfTextbook(button);
    assert.deepEqual(notices, ["该文档已创建索引，无需重复上传。"]);
    assert.equal(nodes.pdfLiveStatus.textContent, notices[0]);
    assert.equal(polls.length, active ? 1 : 0);
    assert.equal(nodes.pdfFile.value, "");
    assert.equal(nodes.pdfConsent.checked, false);
    assert.equal(button.disabled, false);
    assert.equal(button.textContent, "逐份上传并开始索引");
  }
});

async function start(data, overrides = {}) {
  const mockBase = overrides.LLM_BASE_URL;
  const preload = mockBase ? ['--import', 'data:text/javascript,' + encodeURIComponent(`const original = globalThis.fetch; globalThis.fetch = (url, options) => original(String(url).replace('https://api.deepseek.com', ${JSON.stringify(mockBase)}), options);`)] : [];
  const child = spawn(process.execPath, [...preload, "server.mjs"], {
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
      ...(mockBase ? { LLM_BASE_URL: "https://api.deepseek.com" } : {}),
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

test("课程删除校验版本范围，保留无关课程，清空后重启不重新播种",async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),"course-delete-"));
  let app;
  try {
    app=await start(dir);
    const seeded=(await request("/courses?view=cards")).data;
    const c=(await request("/courses/blank","POST",{title:"测试课程"})).data;
    const db=new DatabaseSync(path.join(dir,"app.sqlite"));
    try {
      const v2={...c,versionOf:c.id,version:2,id:"copy2"};
      db.prepare("INSERT INTO courses VALUES(?,?,?)").run(v2.id,JSON.stringify(v2),v2.created);
      db.prepare("INSERT INTO events(course,kind) VALUES(?,?)").run(c.id,"test");
      assert.equal((await request("/courses/copy2?version=copy2","DELETE")).status,409);
      assert.equal((await request("/courses/"+c.id)).status,200);
      const removed=await request("/courses/copy2?version=copy2&version="+c.id,"DELETE");
      assert.equal(removed.status,200);
      assert.equal(removed.data.deleted.length,2);
      assert.equal(db.prepare("SELECT count(*) n FROM events WHERE course=?").get(c.id).n,0);
      assert.equal((await request("/courses/"+c.id)).status,404);
      assert.equal((await request("/courses")).data.length,seeded.length);
      for(const item of seeded)
        assert.equal((await request("/courses/"+item.id+"?version="+item.id,"DELETE")).status,200);
    }finally{db.close();}
    await app.stop();app=null;
    app=await start(dir);
    assert.deepEqual((await request("/courses")).data,[]);
  }finally{await app?.stop();await rm(dir,{recursive:true,force:true});}
});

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
test("Regeneration refuses stale source content without overwriting concurrent notes", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "rea-regenerate-race-"));
  let release, entered;
  const ready = new Promise((resolve) => { entered = resolve; });
  const stub = http.createServer(async (req, res) => {
    for await (const chunk of req) {}
    entered();
    await new Promise((resolve) => { release = resolve; });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ title: "课程", units: [{ title: "单元", lessons: [{ title: "旧请求生成", slides: [{ title: "旧生成内容", bullets: [], narration: "讲解" }], quiz: [] }] }] }) } }] }));
  });
  await new Promise((resolve) => stub.listen(0, "127.0.0.1", resolve));
  let app, db;
  try {
    app = await start(dir, { LLM_BASE_URL: `http://127.0.0.1:${stub.address().port}`, LLM_API_KEY: "race-fixture-only" });
    const course = (await request("/courses")).data[0];
    const lesson = course.units[0].lessons[0];
    const work = request(`/courses/${course.id}/regenerate`, "POST", { lesson: lesson.id });
    await ready;
    db = new DatabaseSync(path.join(dir, "app.sqlite"));
    course.units[0].lessons[0].slides[0].title = "新版讲次";
    course.notes[lesson.id] = "同时保存的笔记";
    db.prepare("UPDATE courses SET body=? WHERE id=?").run(JSON.stringify(course), course.id);
    release();
    const result = await work;
    assert.equal(result.status, 409);
    assert.match(result.data.error, /内容已变化/);
    const latest = (await request(`/courses/${course.id}`)).data;
    assert.equal(latest.units[0].lessons[0].slides[0].title, "新版讲次");
    assert.equal(latest.notes[lesson.id], "同时保存的笔记");
  } finally {
    release?.();
    db?.close();
    await app?.stop();
    await new Promise((resolve) => stub.close(resolve));
    await rm(dir, { recursive: true, force: true });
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
    assert.ok(creationPrompt.includes("不要返回 sourceIds"));
    assert.ok(creationPrompt.includes("后端会根据单元内容和真实证据确定性分配来源编号"));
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


test("course creation ignores missing, malformed and fabricated model sourceIds", async () => {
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
      assert.equal(response.status, 201, response.data.error);
      const assigned = response.data.units[0].sourceIds;
      assert.deepEqual(assigned, ["S1"], "缺失、错误类型和虚构编号均由真实证据重新分配");
      assert.ok(!assigned.includes("S999"));
      assert.ok(assigned.every((id) => response.data.research.sources.some((source) => source.id === id)));
      assert.equal(calls.length, (index + 1) * 2);
      assert.equal((await request("/courses")).data.length, 4 + index);
    }
    assert.equal((await request("/history")).data.filter((item) => item.kind === "DeepSeek检索验证").length, cases.length);
  } finally {
    if (app) await app.stop();
    await new Promise((resolve) => stub.close(resolve));
    assert.ok(path.basename(data).startsWith("rea-citation-test-"));
    await rm(data, { recursive: true, force: true });
  }
});

test("Canvas 解绑跨重启生效，验证成功后才可再次读取课程", async () => {
  const dir = await mkdtemp(path.join(tmpdir(),"canvas-binding-"));
  const log = path.join(dir,"calls");
  const runner = path.join(dir,"binding-python");
  const env = {CANVAS_PYTHON:runner};
  let app;
  try {
    await writeFile(runner, await readFile(new URL("./canvas/fixtures/binding-python.py",import.meta.url)), {mode:0o700});
    app = await start(dir,env);
    assert.deepEqual((await request("/canvas/binding")).data,{bound:false});
    assert.equal((await request("/canvas/courses")).status,409);
    assert.equal((await request("/canvas/connect","POST",{})).status,400);
    const invalid = await request("/canvas/connect","POST",{token:"invalid-fixture"});
    assert.match(invalid.data.error,/401/);
    assert(!JSON.stringify(invalid.data).includes("invalid-fixture"));
    assert.equal((await request("/canvas/binding")).data.bound,false);
    await writeFile(path.join(dir,"forbidden"),"");
    const forbidden = await request("/canvas/connect","POST",{token:"fixture-account-one"});
    assert.match(forbidden.data.error,/403/);
    assert(!(await readFile(log,"utf8")).includes("save"));
    await rm(path.join(dir,"forbidden"));
    const connected = await request("/canvas/connect","POST",{token:"fixture-account-one"});
    assert.equal(connected.data.courses[0].id,"42");
    await app.stop();
    app = null;
    app = await start(dir,env);
    assert.equal((await request("/canvas/courses")).data[0].id,"42");
    const course = {courseId:"42",selectedFileIds:[]};
    assert.equal((await request("/canvas/import-course","POST",course)).status,200);
    assert.equal((await request("/canvas/disconnect","POST",{})).status,200);
    assert((await readFile(log,"utf8")).endsWith("delete\n"));
    await app.stop();
    app = null;
    app = await start(dir,env);
    assert.equal((await request("/canvas/binding")).data.bound,false);
    const previousLog = await readFile(log,"utf8");
    for (const [url, method] of [["courses","GET"],["catalog/42","GET"],["course-files/42","GET"],
      ["import-course","POST"],["prepare","POST"],["check-updates","POST"]]) {
      const result = await request("/canvas/"+url,method,method==="POST" ? course : undefined);
      assert.equal(result.data.code,"CANVAS_UNBOUND");
    }
    assert.equal((await request("/canvas/learning-course","POST",course)).data.canvas.id,"42");
    assert.equal(await readFile(log,"utf8"),previousLog);
    assert.equal((await request("/canvas/connect","POST",{token:"fixture-account-two"})).data.bound,true);
    assert.equal((await request("/canvas/courses")).data[0].id,"85");
  } finally {
    await app?.stop();
    await rm(dir,{recursive:true,force:true});
  }
});

test("导入后本机已有分析，跨月截止、作业附件与重新导入的勾选范围均同步",async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),"canvas-calendar-"));
  const db=new DatabaseSync(path.join(dir,"app.sqlite"));
  db.exec("CREATE TABLE canvas_binding(id INTEGER PRIMARY KEY,bound INTEGER);INSERT INTO canvas_binding VALUES(1,1)");
  let app;
  try {
    app=await start(dir,{SJTU_CANVAS_CLIENT:path.join(import.meta.dirname,"canvas/fixtures/homework-client.py")});
    const course={courseId:"61",selectedFileIds:["1","3"]};
    const imported=await request("/canvas/import-course","POST",course);
    assert.equal(imported.data.assignmentCount,3);
    assert.equal(db.prepare("select count(*) n from canvas_analyses").get().n,3);
    const logs=()=>readFile(path.join(dir,"calls"),"utf8");
    const before=await logs();
    const entries=(await request("/canvas/course-work","POST",course)).data.assignments;
    assert.deepEqual(entries.map(a=>a.id),["20","21","22","file-3"]);
    assert(entries[2].locked && !entries[2].contextId);
    const detail=(await request("/canvas/assignment-analysis/"+entries[0].contextId)).data;
    assert.deepEqual(detail.materials.map(f=>f.name),["统计学讲义.md"]);
    assert.deepEqual(detail.attachments.map(f=>f.name),["作业附件.txt"]);
    assert.equal(detail.analysis.questions[0].knowledgePoints[0].citations[0].fileId,"1");
    assert.equal(detail.analysis.questions[0].hints.length,3);
    const calendar=async()=>(await request("/canvas/calendar")).data.courses[0].assignments;
    assert.equal((await calendar()).find(a=>a.id==="file-3").dueAt,"2026-12-20");
    assert.equal((await calendar()).find(a=>a.id==="21").dueAt,null);
    assert.equal(await logs(),before);
    await writeFile(path.join(dir,"change"),"");
    const updates=await request("/canvas/check-updates","POST",course);
    assert.equal(updates.data.pending.filter(e=>e.kind==="rescheduled").length,1);
    assert.equal((await calendar())[0].dueAt,"2027-01-01T16:30:00Z");
    const changed=(await request("/canvas/course-work","POST",course)).data.assignments;
    assert.notEqual(changed[0].contextId,entries[0].contextId);
    assert.equal(changed[1].contextId,entries[1].contextId);
    await request("/canvas/import-course","POST",{...course,selectedFileIds:[]});
    const filtered=(await request("/canvas/course-work","POST",course)).data.assignments;
    assert(!filtered.some(a=>a.id==="file-3"));
    assert.equal((await request("/canvas/assignment-analysis/"+filtered[0].contextId)).data.analysis.materialCount,0);
    assert((await request("/canvas/disconnect","POST",{})).data.bound===false);
    assert.equal((await request("/canvas/assignment-analysis/"+filtered[0].contextId)).status,200);
  } finally {await app?.stop();db.close();await rm(dir,{recursive:true,force:true});}
});

test("从更新气泡增量加入所选课件，保留学习进度、本地文件和其他未读事件",async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),"canvas-add-updates-"));
  const db=new DatabaseSync(path.join(dir,"app.sqlite"));
  db.exec("CREATE TABLE canvas_binding(id INTEGER PRIMARY KEY,bound INTEGER);INSERT INTO canvas_binding VALUES(1,1)");
  const post=(action,payload={})=>request("/canvas/"+action,"POST",{courseId:"61",...payload});
  const add=(...fileIds)=>post("add-update-files",{fileIds});
  let app;
  try {
    app=await start(dir,{SJTU_CANVAS_CLIENT:path.join(import.meta.dirname,"canvas/fixtures/homework-client.py")});
    assert.equal((await post("import-course",{selectedFileIds:["1"]})).status,200);
    const lesson=(await post("learning-course")).data.units[0].id;
    assert.equal((await request("/courses/canvas-61/progress","POST",{lesson,done:true})).status,200);
    const upload=await fetch("http://127.0.0.1:18788/api/canvas/upload/61?role=material",{method:"POST",
      headers:{"Content-Type":"application/octet-stream","X-Filename":"notes.md"},body:"课堂笔记\n均值用于描述一组观测数据的集中趋势，可以用于比较不同样本。"});
    assert.equal(upload.status,200);
    const marker=path.join(dir,"new-files");
    await writeFile(marker,"");
    await writeFile(path.join(dir,"change"),"");
    const pending=(await post("check-updates")).data.pending;
    assert.deepEqual(pending.map(e=>[e.kind,e.after.id]),[["added","5"],["added","6"],["rescheduled","20"]]);
    assert.equal((await add("2")).status,409);
    assert.equal((await add()).status,400);
    await rm(marker);
    assert.notEqual((await add("5","6")).status,200);
    const failed=(await post("learning-course")).data;
    assert.equal(failed.canvas.files.length,2);
    assert.deepEqual(failed.updates.pending,pending);
    assert((await post("check-updates")).data.pending.filter(e=>e.kind==="added").every(e=>e.unavailable));
    await writeFile(marker,"");
    const fresh=(await post("check-updates")).data.pending;
    const {data:result,status}=await add("5","5");
    assert.equal(status,200,JSON.stringify(result));
    assert.equal(result.addedCount,1);
    const {canvas,units,updates}=result.directory;
    assert.deepEqual(canvas.files.map(f=>f.name),["统计学讲义.md","抽样分布.md","notes.md"]);
    assert(units.some(u=>u.sourceFileId==="5"));
    assert.deepEqual(updates.pending,fresh.filter(e=>e.after.id!=="5"));
    assert.equal((await request("/courses/canvas-61")).data.progress[lesson].done,true);
    const row=(await post("course-work")).data.assignments[0];
    const detail=(await request("/canvas/assignment-analysis/"+row.contextId)).data;
    assert.deepEqual(new Set(detail.materials.map(f=>f.name)),new Set(canvas.files.map(f=>f.name)));
    assert.equal((await add("5")).data.addedCount,0);
    assert.equal((await post("check-updates")).data.found,0);
    assert.equal((await add("6")).data.directory.updates.pending[0].kind,"rescheduled");
  } finally {await app?.stop();db.close();await rm(dir,{recursive:true,force:true});}
});

test("按所选版本替换已导入讲义，校验版本、保留笔记并更新课次和引用",async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),"canvas-replace-"));
  const db=new DatabaseSync(path.join(dir,"app.sqlite"));
  db.exec("CREATE TABLE canvas_binding(id INTEGER PRIMARY KEY,bound INTEGER);INSERT INTO canvas_binding VALUES(1,1)");
  const post=(action,body={})=>request("/canvas/"+action,"POST",{courseId:"61",...body});
  const check=async()=>(await post("check-updates")).data;
  const apply=(...eventIds)=>post("add-update-files",{eventIds});
  const material=async id=>(await fetch("http://127.0.0.1:18788/api/canvas/material/61/"+id)).text();
  const revise=mode=>writeFile(path.join(dir,"revision"),mode);
  let app;
  try {
    app=await start(dir,{SJTU_CANVAS_CLIENT:path.join(import.meta.dirname,"canvas/fixtures/homework-client.py")});
    await post("import-course",{selectedFileIds:["1"]});
    const lesson=(await post("learning-course")).data.units[0].id;
    await request("/courses/canvas-61/notes","POST",{lesson,text:"课上的笔记"});
    const original=await material("1");
    await revise("overwrite");
    await writeFile(path.join(dir,"change"),"");
    const first=await check();
    assert.deepEqual(first.choices.map(c=>[c.previousId,c.fileId]),[["1","1"]]);
    assert.equal(await material("1"),original);
    const event=first.choices[0].eventId;
    assert.equal(first.pending.find(e=>e.eventId===event).kind,"updated");
    await revise("reupload");
    assert.notEqual((await apply(event)).status,200);
    assert.equal(await material("1"),original);
    assert.equal((await post("learning-course")).data.updates.choices[0].eventId,event);
    await revise("overwrite");
    const overwritten=await apply(event);
    assert.equal(overwritten.data.replacedCount,1,JSON.stringify(overwritten.data));
    assert.equal(overwritten.data.addedCount,0);
    assert.match(await material("1"),/样本中位/);
    await revise("removed");
    assert.equal((await check()).choices.length,0);
    await revise("reupload");
    await writeFile(path.join(dir,"new-files"),"");
    const second=await check(), replacement=second.choices.find(c=>c.fileId==="7");
    assert.equal(replacement.previousId,"1");
    assert(!second.choices.some(c=>c.fileId==="2"));
    assert.equal((await apply(event)).status,409);
    const mixed=await apply(replacement.eventId,second.choices.find(c=>c.fileId==="5").eventId);
    assert.equal(mixed.status,200,JSON.stringify(mixed.data));
    const {directory,addedCount,replacedCount}=mixed.data;
    assert.equal(addedCount,1);assert.equal(replacedCount,1);
    assert.deepEqual(directory.canvas.files.map(f=>f.id),["7","5"]);
    assert.deepEqual(directory.updates.choices.map(c=>c.fileId),["6"]);
    assert(directory.updates.pending.some(e=>e.kind==="rescheduled"));
    assert.match(await material("7"),/新版统计方法/);
    const course=(await request("/courses/canvas-61")).data;
    assert.equal(course.notes[lesson],"课上的笔记");
    assert.equal(course.units.find(u=>u.id===lesson).sourceFileId,"7");
    assert.match(JSON.stringify(course.units.find(u=>u.id===lesson).lessons),/新版统计方法/);
    const work=(await post("course-work")).data.assignments[0];
    const context=(await request("/canvas/context/"+work.contextId)).data;
    assert.deepEqual(context.materials.map(f=>f.id),["7","5"]);
    assert.match(JSON.stringify(context.materials[0].sections),/新版统计方法/);
    assert.equal((await check()).found,0);
  } finally {await app?.stop();db.close();await rm(dir,{recursive:true,force:true});}
});

test("本地上传在离线课程中识别正文、更新资料并保留个人提交状态",async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),"canvas-uploads-"));
  const db=new DatabaseSync(path.join(dir,"app.sqlite"));
  db.exec("CREATE TABLE canvas_binding(id INTEGER PRIMARY KEY,bound INTEGER);INSERT INTO canvas_binding VALUES(1,1)");
  let app;
  const course={courseId:"61",selectedFileIds:["1"]};
  const list=async()=>(await request("/canvas/course-work","POST",course)).data.assignments;
  const calendar=async()=>(await request("/canvas/calendar")).data.courses[0].assignments;
  const upload=async(name,content,role="auto")=>{
    const res=await fetch("http://127.0.0.1:18788/api/canvas/upload/61?role="+role,{method:"POST",
      headers:{"Content-Type":"application/octet-stream","X-Filename":encodeURIComponent(name)},body:content});
    return {status:res.status,...await res.json()};
  };
  try{
    app=await start(dir,{SJTU_CANVAS_CLIENT:path.join(import.meta.dirname,"canvas/fixtures/homework-client.py")});
    await request("/canvas/import-course","POST",course);
    assert.equal((await list()).find(a=>a.id==="22").submitted,true);
    assert.equal((await calendar()).find(a=>a.id==="20").submitted,false);
    const calls=await readFile(path.join(dir,"calls"),"utf8");
    const lecture=await upload("补充讲义.md","向量的方向\n余弦相似度用来衡量向量方向的一致性。向量的点积与夹角密切相关。");
    assert.equal(lecture.role,"material",JSON.stringify(lecture));
    const text="Q1. 说明余弦相似度。\n截止日期：2026年12月12日";
    const task=await upload("课堂任务.txt",text);
    assert.equal(task.role,"assignment",JSON.stringify(task));assert(task.assignmentId);
    const extra=(await list()).find(a=>a.id===task.assignmentId);
    const detail=(await request("/canvas/assignment-analysis/"+extra.contextId)).data;
    assert.equal(detail.analysis.questions.length,1);assert(detail.materials.some(m=>m.name==="补充讲义.md"));
    assert.equal(extra.submitted,false);assert.equal(extra.dueAt,"2026-12-12");
    const again=await upload("课堂任务.txt",text);assert.equal(again.duplicate,true);
    assert.equal((await upload("课堂任务.txt",text.replace("12日","14日"))).assignmentId,task.assignmentId);
    assert.equal((await calendar()).find(a=>a.id===extra.id).dueAt,"2026-12-14");
    assert.equal((await upload("空文件.txt","")).status,400);
    assert.equal((await upload("异常.pdf","broken")).status,400);
    assert.equal(await readFile(path.join(dir,"calls"),"utf8"),calls);
    const sameAttachment=await upload("作业附件 (1).txt","Q1. 如何计算余弦相似度？\n请比较两个向量的方向。");
    assert.equal(sameAttachment.assignmentId,"20");
    const merged=(await list()).find(a=>a.id==="20");
    assert.equal((await request("/canvas/assignment-analysis/"+merged.contextId)).data.analysis.questions.length,1);
    const locked=await upload("往期作业.txt",text);
    assert.equal(locked.assignmentId,"22");
    assert.equal((await list()).find(a=>a.id==="22").localCopy,true);
    await writeFile(path.join(dir,"change"),"");
    await request("/canvas/check-updates","POST",course);
    const after=await list();
    assert.equal(after.find(a=>a.id==="20").submitted,true);
    assert.equal(after.find(a=>a.id==="22").submitted,true);
    assert(after.some(a=>a.id===extra.id));
    await request("/canvas/import-course","POST",{...course,selectedFileIds:[]});
    assert((await list()).some(a=>a.id===extra.id));
    await request("/canvas/disconnect","POST",{});
    const offline=await upload("线下练习.txt","Q1. 给出一个估计总体均值的例子。");
    assert.equal(offline.role,"assignment",JSON.stringify(offline));
    assert((await calendar()).some(a=>a.id===offline.assignmentId));
  }finally{await app?.stop();db.close();await rm(dir,{recursive:true,force:true});}
});

test("Canvas 目录只给未完成的讲次提供重试入口，失败后仍可再试",async()=>{
  const script=await readFile(new URL("./public/canvas-ui.js",import.meta.url),"utf8");
  const node=(tag,textContent)=>({tag,textContent,children:[],setAttribute(){},
    append(...items){this.children.push(...items);},replaceChildren(...items){this.children=items;}});
  const elements={lessonList:node("div"),lessonCount:node("p")};
  const units=[{id:"a",title:"le04",boards:7,enhanced:false,canEnhance:true},{id:"b",title:"le05",boards:7,enhanced:true}];
  const directory={units,unavailable:[]};
  let count=0;
  const context={node,$:id=>elements[id],scopeId:"61",URLSearchParams,api:async(path,body)=>{
    assert.equal(path,"retry-lesson");
    assert.equal(body.unitId,"a");
    if(!count++) throw Error("模型限流");
    return {...directory,units:units.map(u=>({...u,enhanced:true}))};
  }};
  vm.runInNewContext(script.slice(script.indexOf("function renderLessonList("),script.indexOf('window.addEventListener("DOMContentLoaded"')),context);
  context.renderLessonList(directory);
  const [failed,good]=elements.lessonList.children;
  assert.equal(good.tag,"a");
  const [message,retry]=failed.children[1].children;
  assert.match(retry.textContent,/生成本讲 AI 板书/);
  await retry.onclick();
  assert.equal(message.textContent,"模型限流");
  assert.equal(retry.disabled,false);
  await retry.onclick();
  assert(elements.lessonList.children.every(link=>link.tag==="a"));
});

test("Canvas 同时整理两讲，重启后只重试失败或变更的讲次", async () => {
  const dir = await mkdtemp(path.join(tmpdir(),"canvas-model-reuse-"));
  const db = new DatabaseSync(path.join(dir,"app.sqlite"));
  db.exec("CREATE TABLE canvas_binding(id INTEGER PRIMARY KEY,bound INTEGER);INSERT INTO canvas_binding VALUES(1,1)");
  db.close();
  const calls = [];
  let active = 0, peak = 0, failOnce = true;
  const stub = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const payload = JSON.parse(JSON.parse(Buffer.concat(chunks)).messages.at(-1).content);
    if(payload.assignment) return res.end(JSON.stringify({choices:[{message:{content:'{}'}}]}));
    calls.push(payload.lesson);
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve,30));
    active--;
    const format = items => items?.map(s=>({index:s.index,title:payload.lesson,bullets:["课件要点"],narration:"课堂解说"}));
    if (failOnce && payload.lesson === "抽样分布") {
      failOnce = false;
      res.writeHead(429); return res.end();
    }
    const quiz = Array.from({length:4},(_,i)=>({question:"练习"+i,options:["甲","乙","丙","丁"],answer:2,explanation:"说明",sourceIndex:1}));
    const broken = payload.lesson==="抽样分布" && payload.slides && payload.deepSlides;
    const content=broken?"{":JSON.stringify({slides:format(payload.slides),deepSlides:format(payload.deepSlides),quiz});
    res.end(JSON.stringify({choices:[{message:{content}}]}));
  });
  await new Promise(resolve => stub.listen(0,"127.0.0.1",resolve));
  const env = {SJTU_CANVAS_CLIENT:path.join(import.meta.dirname,"canvas/fixtures/homework-client.py"),
    LLM_BASE_URL:"http://127.0.0.1:"+stub.address().port, LLM_API_KEY:"fixture", LLM_MODEL:"fixture-a"};
  async function importLessons() {
    const r = await request("/canvas/import-course","POST",{courseId:"61",selectedFileIds:["1","5","6"]});
    assert.equal(r.status,200,JSON.stringify(r.data));
    return (await request("/courses/canvas-61")).data.canvasLearningSnapshot.units;
  }
  let app;
  try {
    await writeFile(path.join(dir,"new-files"),"");
    app = await start(dir,env);
    const first = await importLessons();
    assert.equal(peak,2);
    assert.equal(calls.length,3);
    assert.equal(first.filter(u=>u.modelEnhanced).length,2);
    await app.stop();
    app = await start(dir,env);
    const directory=await request("/canvas/learning-course","POST",{courseId:"61"});
    const failed=directory.data.units.find(u=>!u.enhanced);
    assert.match(failed.issue,/限流/);
    const retry=await request("/canvas/retry-lesson","POST",{courseId:"61",unitId:failed.id});
    assert.equal(retry.status,200,JSON.stringify(retry.data));
    assert(retry.data.units.every(u=>u.enhanced && !u.issue));
    const second = await importLessons();
    assert.deepEqual(calls.slice(3),["抽样分布","抽样分布","抽样分布"]);
    for(const old of first.filter(u=>u.modelEnhanced)) assert.deepEqual(second.find(u=>u.id===old.id),old);
    assert(second.every(u=>u.modelEnhanced));
    assert.deepEqual(first.map(u=>u.id),second.map(u=>u.id));
    await writeFile(path.join(dir,"revision"),"overwrite");
    const third = await importLessons();
    assert.deepEqual(calls.slice(6),["统计学讲义"]);
    for (const unit of third) {
      const old = second.find(u=>u.id===unit.id);
      if (unit.sourceFileId === "1") {
        assert.notEqual(unit.sourceKey,old.sourceKey);
        assert.equal(unit.lessons[0].slides[0].canvasSource.sourceKey,unit.sourceKey);
      } else assert.deepEqual(unit,old);
    }
    await app.stop();
    app = await start(dir,{...env,LLM_MODEL:"fixture-b"});
    await importLessons();
    assert.equal(calls.length,12);
  } finally {
    await app?.stop();
    await new Promise(resolve=>stub.close(resolve));
    await rm(dir,{recursive:true,force:true});
  }
});
