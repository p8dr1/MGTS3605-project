import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, rm, readdir, writeFile, access, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const PORT = 18789;
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n");

async function start(data, overrides = {}, { nativeDeepSeek = false } = {}) {
  const mockBase = nativeDeepSeek ? overrides.LLM_BASE_URL : "";
  const preload = mockBase ? ["--import", "data:text/javascript," + encodeURIComponent(`const original = globalThis.fetch; globalThis.fetch = (url, options) => original(String(url).replace("https://api.deepseek.com", ${JSON.stringify(mockBase)}), options);`)] : [];
  const child = spawn(process.execPath, [...preload, "server.mjs"], {
    cwd: import.meta.dirname,
    env: {
      ...process.env,
      DATA_DIR: data,
      PORT: String(PORT),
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
    const timeout = setTimeout(() => reject(Error("Server timeout: " + output)), 10000);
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

async function request(url, method = "GET", body) {
  const response = await fetch(`http://127.0.0.1:${PORT}/api${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, data: await response.json() };
}

async function upload(courseId, consent = true, bytes = PDF, name = "测试教材.pdf") {
  const response = await fetch(`http://127.0.0.1:${PORT}/api/courses/${courseId}/pdf-documents`, {
    method: "POST",
    headers: {
      "Content-Type": "application/pdf",
      "X-File-Name": encodeURIComponent(name),
      ...(consent ? { "X-PDF-Consent": "aliyun-bailian-knowledge-base-v1" } : {}),
    },
    body: bytes,
  });
  return { status: response.status, data: await response.json() };
}

async function waitFor(url, predicate, timeout = 10000) {
  const started = Date.now();
  let latest;
  while (Date.now() - started < timeout) {
    latest = (await request(url)).data;
    if (predicate(latest)) return latest;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("等待任务超时：" + JSON.stringify(latest));
}

function pdfWorkflowFinished(row) {
  return row?.status === "ready" && /自动图解完成|自动图解降级|当前尚无讲次|没有新增可关联证据|视觉服务不可用/.test(row.stage || "");
}

function pdfTerminal(row) {
  return row?.status === "failed" || pdfWorkflowFinished(row);
}

function json(res, body, headers = {}) {
  res.writeHead(200, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(body));
}

function serve(handler) {
  return http.createServer(async (req, res) => {
    try {
      await handler(req, res);
    } catch (error) {
      if (res.headersSent) return res.end();
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: error.stack || String(error) }));
    }
  });
}

function form(raw) {
  const text = raw.toString();
  try {
    return JSON.parse(text);
  } catch {
    return Object.fromEntries(new URLSearchParams(text));
  }
}

function cloudBody(data) {
  const officialCase = (value, preserve = false) => {
    if (Array.isArray(value)) return value.map((item) => officialCase(item));
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        preserve ? key : key.charAt(0).toUpperCase() + key.slice(1),
        officialCase(item, key === "metadata"),
      ]),
    );
  };
  return {
    Success: true,
    Status: "200",
    RequestId: "local-test",
    Data: officialCase(data),
  };
}

function node(text, pageNumber, pageKey = "pageNumber") {
  return {
    text,
    score: 0.88,
    metadata: {
      _id: `chunk-${text.length}-${pageNumber || "none"}`,
      doc_name: "测试教材.pdf",
      ...(pageNumber ? { [pageKey]: pageNumber } : {}),
    },
  };
}

async function bailianStub({ emptyOutline = false, crossUnit = false, homeMixed = false, failFirstParse = false, indexResponse, jobResponse, failFirstJobQuery = false, pdfs = [PDF], calls, deepseekCalls, retrieveHook = null }) {
  let parseAttempts = 0;
  let jobQueries = 0;
  let fileSequence = 0;
  let indexSequence = 0;
  let jobSequence = 0;
  const indexFiles = new Map();
  const jobFiles = new Map();
  const jobIndexes = new Map();
  const missingIndexIds = new Set();
  const stub = serve(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    let raw = Buffer.alloc(0);
    for await (const chunk of req) raw = Buffer.concat([raw, chunk]);
    calls.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), headers: req.headers });

    if (req.method === "POST" && url.pathname === "/ws-test/datacenter/category/default") {
      const body = form(raw);
      assert.equal(body.FileName, "测试教材.pdf");
      assert.ok(pdfs.some((pdf) => body.Md5 === createHash("md5").update(pdf).digest("hex") && String(body.SizeInBytes) === String(pdf.length)));
      return json(res, cloudBody({
        fileUploadLeaseId: "lease-test",
        type: "OSS.PreSignedURL",
        param: {
          method: "PUT",
          url: `http://127.0.0.1:${stub.address().port}/oss-upload`,
          headers: { "X-bailian-extra": "local-extra", "Content-Type": "application/pdf" },
        },
      }));
    }
    if (req.method === "PUT" && url.pathname === "/oss-upload") {
      assert.ok(pdfs.some((pdf) => raw.equals(pdf)));
      assert.equal(req.headers["x-bailian-extra"], "local-extra");
      assert.equal(req.headers["content-type"], "application/pdf");
      assert.equal(req.headers["content-length"], String(raw.length));
      return json(res, {});
    }
    if (req.method === "PUT" && url.pathname === "/ws-test/datacenter/file") {
      const body = form(raw);
      assert.equal(body.LeaseId, "lease-test");
      assert.equal(body.Parser, "DASHSCOPE_DOCMIND");
      assert.equal(body.CategoryId, "default");
      const fileId = `file-test-${++fileSequence}`;
      return json(res, cloudBody({ fileId, parser: "DASHSCOPE_DOCMIND" }));
    }
    const fileStatus = url.pathname.match(/^\/ws-test\/datacenter\/file\/([^/]+)\/$/);
    if (req.method === "GET" && fileStatus) {
      const fileId = decodeURIComponent(fileStatus[1]);
      parseAttempts += 1;
      if (failFirstParse && parseAttempts === 1)
        return json(res, cloudBody({ fileId, status: "PARSE_FAILED", parseErrorMessage: "本地模拟解析失败" }));
      return json(res, cloudBody({ fileId, status: "PARSE_SUCCESS", parser: "DASHSCOPE_DOCMIND" }));
    }
    if (req.method === "POST" && url.pathname === "/ws-test/index/create") {
      assert.equal(url.searchParams.get("StructureType"), "unstructured");
      assert.equal(url.searchParams.get("SourceType"), "DATA_CENTER_FILE");
      assert.equal(url.searchParams.get("SinkType"), "DEFAULT");
      const documentIds = JSON.parse(url.searchParams.get("DocumentIds"));
      assert.equal(documentIds.length, 1);
      const indexId = indexResponse === undefined
        ? `index-test-${++indexSequence}`
        : indexResponse.data?.id || indexResponse.Data?.Id || "index-test";
      indexFiles.set(indexId, new Set(documentIds));
      return json(res, indexResponse === undefined ? cloudBody({ id: indexId }) : indexResponse);
    }
    if (req.method === "POST" && url.pathname === "/ws-test/index/submit_index_job") {
      const indexId = url.searchParams.get("IndexId");
      assert.ok(indexFiles.has(indexId));
      const jobId = jobResponse === undefined
        ? `job-test-${++jobSequence}`
        : jobResponse.data?.id || jobResponse.Data?.Id || "";
      if (jobId) {
        jobFiles.set(jobId, [...indexFiles.get(indexId)][0]);
        jobIndexes.set(jobId, indexId);
      }
      return json(res, jobResponse === undefined ? cloudBody({ id: jobId, indexId }) : jobResponse);
    }
    if (req.method === "POST" && url.pathname === "/ws-test/index/add_documents_to_index") {
      const indexId = url.searchParams.get("IndexId");
      assert.equal(url.searchParams.get("SourceType"), "DATA_CENTER_FILE", "追加课件必须显式传递数据中心文件来源");
      if (missingIndexIds.has(indexId)) return json(res, {
        Code: "Index.IndexNotExist",
        Message: "The specified index does not exist.",
        RequestId: "missing-add-index-test",
        Status: "200",
      });
      assert.ok(indexFiles.has(indexId), "后续课件只能追加到本课程已经存在的知识库");
      const documentIds = JSON.parse(url.searchParams.get("DocumentIds"));
      assert.equal(documentIds.length, 1);
      for (const fileId of documentIds) indexFiles.get(indexId).add(fileId);
      const jobId = `job-test-${++jobSequence}`;
      jobFiles.set(jobId, documentIds[0]);
      jobIndexes.set(jobId, indexId);
      return json(res, cloudBody({ id: jobId, indexId }));
    }
    if (req.method === "GET" && url.pathname === "/ws-test/index/job/status") {
      const indexId = url.searchParams.get("IndexId");
      const jobId = url.searchParams.get("JobId");
      assert.equal(jobIndexes.get(jobId), indexId);
      jobQueries += 1;
      if (failFirstJobQuery && jobQueries === 1)
        return json(res, { Success: false, Code: "TemporaryFailure", Message: "temporary query failure", RequestId: "query-test" });
      return json(res, cloudBody({ jobId, status: "COMPLETED", documents: [{ docId: jobFiles.get(jobId), status: "FINISH" }] }));
    }
    if (req.method === "POST" && url.pathname === "/ws-test/index/retrieve") {
      const indexId = url.searchParams.get("IndexId");
      if (missingIndexIds.has(indexId)) return json(res, {
        Code: "Index.IndexNotExist",
        Message: "The specified index does not exist.",
        RequestId: "missing-index-test",
        Status: "200",
      });
      assert.ok(indexFiles.has(indexId));
      assert.equal(url.searchParams.get("EnableReranking"), "false");
      assert.equal(url.searchParams.get("SaveRetrieverHistory"), "false");
      const filters = JSON.parse(url.searchParams.get("SearchFilters") || "[]");
      const documentId = filters.find((filter) => filter.doc_id)?.doc_id || "";
      if (documentId) assert.ok(indexFiles.get(indexId).has(documentId), "单文档检索必须过滤到本课程知识库中的真实文件");
      const withDocument = (item) => documentId ? { ...item, metadata: { ...item.metadata, doc_id: documentId } } : item;
      const query = url.searchParams.get("Query") || "";
      if (retrieveHook) await retrieveHook({ indexId, query, documentId });
      if (homeMixed) {
        return json(res, cloudBody({
          nodes: [
            node("RC 电路课件给出电阻、电容、时间常数和初始条件的完整解释。", 7),
            node("一阶 RC 电路瞬态响应曲线：时间常数决定电阻与电容的充放电速度。", 8),
            node("电场能量示意图。", 9),
            {
              text: "",
              score: 0.86,
              metadata: {
                _id: "home-mixed-image-only",
                doc_name: "测试教材.pdf",
                pageNumber: 7,
                image_url: "https://signed.example.test/rc-figure.png",
              },
            },
            {
              text: "",
              score: 0.85,
              metadata: {
                _id: "home-mixed-image-time-constant",
                doc_name: "测试教材.pdf",
                pageNumber: 8,
                image_url: "https://signed.example.test/rc-time-constant.png",
              },
            },
            {
              text: "",
              score: 0.84,
              metadata: {
                _id: "home-mixed-image-energy",
                doc_name: "测试教材.pdf",
                pageNumber: 9,
                image_url: "https://signed.example.test/capacitor-energy.png",
              },
            },
          ].map(withDocument),
        }));
      }
      if (query.includes("目录、章节标题")) {
        return json(res, cloudBody({
          nodes: emptyOutline ? [] : [node("目录：第 1 章，第 2 章，第 3 章。", 2)].map(withDocument),
        }));
      }
      const unit = Number(query.match(/「第 (\d) 章」/)?.[1] || 1);
      return json(res, cloudBody({
        nodes: [node(
          `第 ${unit} 章的教材原文与适用条件。`,
          unit === 2 ? 0 : 10 + unit,
          unit === 3 ? "page_num" : "pageNumber",
        )].map(withDocument),
      }));
    }
    json(res, { error: "unexpected " + req.method + " " + url.pathname });
  });
  await new Promise((resolve) => stub.listen(0, "127.0.0.1", resolve));

  const deepseek = serve(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    deepseekCalls.push(body);
    if (homeMixed && body.tools?.some((tool) => tool.type === "deepseek_web_search")) {
      return json(res, {
        choices: [{ message: {
          content: "已核验 RC 电路网页资料，并与上传课件共同用于课程。",
          server_tool_calls: [{ calls: [{
            id: "home-search", type: "deepseek_web_search", status: "completed",
            action: { type: "search", queries: ["RC 电路 时间常数"] },
            sources: [{ title: "RC 电路教学指南", url: "https://example.edu/rc-guide", snippet: "RC 电路的电阻、电容、时间常数与初始条件" }],
          }] }],
        } }],
        usage: { server_tool_use: { tool_search: 1, tool_fetch: 0 } },
      });
    }
    if (homeMixed) {
      const course = {
        title: "RC 电路混合课程",
        description: "网页与课件共同支撑",
        units: [1, 2].map((number) => ({
          title: `RC 电路单元 ${number}`,
          sourceIds: ["S999"],
          lessons: number === 1 ? [
            {
              title: "一阶电路瞬态响应",
              slides: [{ title: "时间常数", bullets: ["电阻与电容共同决定充放电速度"], narration: "利用时间常数分析一阶 RC 电路的瞬态响应。" }],
              quiz: [],
            },
            {
              title: "电场能量计算",
              slides: [{ title: "储能公式", bullets: ["电容器中储存的能量"], narration: "根据电容电压计算电场能量，并比较不同电压下的储能。" }],
              quiz: [],
            },
          ] : [{
            title: `RC 电路第 ${number} 讲`,
            slides: [{ title: "时间常数", bullets: ["RC 电路机制"], narration: "结合网页与课件解释 RC 电路，模型给出的虚构来源编号必须被忽略。" }],
            quiz: [],
          }],
        })),
      };
      return json(res, { choices: [{ message: { content: JSON.stringify(course) } }] });
    }
    if (body.messages[0].content.includes("教材课程规划助手")) {
      const input = JSON.parse(body.messages[1].content);
      assert.ok(input.百炼原文切片[0].text.includes("目录：第 1 章"));
      const outline = {
        title: "PDF 测试课程",
        description: "仅依据教材",
        units: [1, 2, 3].map((n) => ({ title: `单元 ${n}`, chapter: `第 ${n} 章`, description: `掌握主题 ${n}` })),
      };
      return json(res, { choices: [{ message: { content: JSON.stringify(outline) } }] });
    }
    const input = JSON.parse(body.messages[1].content);
    const course = {
      title: input.课程骨架.title,
      description: input.课程骨架.description,
      units: input.课程骨架.units.map((unit, unitIndex) => ({
        title: unit.title,
        description: unit.description,
        sourceIds: crossUnit && unitIndex === 1
          ? [input.原文证据.find((item) => item.unitIndex === 0).id]
          : input.原文证据.filter((item) => item.unitIndex === unitIndex).map((item) => item.id),
        lessons: [{
          title: unit.title + "讲次",
          slides: [{ title: unit.title, bullets: ["依据 PDF 原文解释"], narration: "教材讲解", formula: "" }],
          quiz: Array.from({ length: 4 }, (_, index) => ({
            question: `题目 ${index}`,
            options: ["是", "否"],
            answer: 0,
            explanation: "依据原文解析",
          })),
        }],
      })),
    };
    json(res, { choices: [{ message: { content: JSON.stringify(course) } }] });
  });
  await new Promise((resolve) => deepseek.listen(0, "127.0.0.1", resolve));
  return { stub, deepseek, missingIndexIds };
}

function testEnvironment(stub, deepseek, extra = {}) {
  return {
    LLM_API_KEY: "deepseek-test-only",
    LLM_BASE_URL: `http://127.0.0.1:${deepseek.address().port}`,
    LLM_MODEL: "deepseek-test",
    ALIBABA_CLOUD_ACCESS_KEY_ID: "bailian-ak-test-only",
    ALIBABA_CLOUD_ACCESS_KEY_SECRET: "bailian-secret-test-only",
    WORKSPACE_ID: "ws-test",
    BAILIAN_ENDPOINT: `127.0.0.1:${stub.address().port}`,
    BAILIAN_PROTOCOL: "HTTP",
    BAILIAN_POLL_INTERVAL_MS: "5",
    ...extra,
  };
}

test("PDF streams through the Bailian workflow and saves a separate cited course version", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "rea-bailian-pdf-test-"));
  const calls = [];
  const deepseekCalls = [];
  let app;
  const { stub, deepseek } = await bailianStub({ calls, deepseekCalls });
  try {
    app = await start(data, testEnvironment(stub, deepseek, { BAILIAN_PDF_MAX_BYTES: "1024" }));
    const original = (await request("/courses")).data[0];
    const lesson = original.units[0].lessons[0];
    await request(`/courses/${original.id}/study`, "POST", { lesson: lesson.id, stage: "lecture", count: 2 });
    await request(`/courses/${original.id}/notes`, "POST", { lesson: lesson.id, text: "原课程笔记必须保留" });

    const noConsent = await upload(original.id, false);
    assert.equal(noConsent.status, 400);
    assert.match(noConsent.data.error, /确认/);
    const tooLarge = await upload(original.id, true, Buffer.alloc(1025, 1));
    assert.equal(tooLarge.status, 413);
    assert.equal(calls.length, 0);

    const created = await upload(original.id);
    assert.equal(created.status, 202);
    assert.equal(created.data.name, "测试教材.pdf");
    assert.equal(created.data.provider, "aliyun-bailian");
    const document = await waitFor(
      `/courses/${original.id}/pdf-documents`,
      (docs) => pdfTerminal(docs[0]),
    ).then((docs) => docs[0]);
    assert.equal(document.status, "ready", document.error);
    assert.equal(document.canRebuild, true);
    assert.equal(document.error, "");
    assert.equal(deepseekCalls.length, 0);
    assert.ok(calls.some((call) => call.path === "/oss-upload" && call.method === "PUT"));
    assert.ok(calls.some((call) => call.path === "/ws-test/index/create"));

    const started = await request(`/courses/${original.id}/pdf-rebuild`, "POST", {
      documentId: document.id,
      title: "不会覆盖原课程",
    });
    assert.equal(started.status, 202);
    const job = await waitFor(
      `/courses/${original.id}/pdf-jobs/${started.data.id}`,
      (item) => ["completed", "failed"].includes(item.status),
    );
    assert.equal(job.status, "completed", job.error);
    assert.equal(job.progress, 100);
    assert.ok(job.resultCourse);
    assert.notEqual(job.resultCourse, original.id);
    assert.equal(deepseekCalls.length, 2);
    assert.ok(deepseekCalls[1].messages[1].content.includes("第 1 章的教材原文与适用条件"));
    const indexedFileId = JSON.parse(calls.find((call) => call.path === "/ws-test/index/create").query.DocumentIds)[0];
    for (const call of calls.filter((item) => item.path === "/ws-test/index/retrieve")) {
      const filters = JSON.parse(call.query.SearchFilters || "[]");
      assert.ok(filters.some((filter) => filter.doc_id === indexedFileId), "单 PDF 重建与自动关联均按 doc_id 隔离资料");
    }

    const rebuilt = (await request(`/courses/${job.resultCourse}`)).data;
    const unchanged = (await request(`/courses/${original.id}`)).data;
    assert.equal(rebuilt.versionOf, original.id);
    assert.equal(rebuilt.title, "不会覆盖原课程");
    assert.equal(rebuilt.pdfSource.provider, "aliyun-bailian");
    assert.equal(rebuilt.pdfSource.sha256, document.sha256);
    assert.equal(rebuilt.research.kind, "aliyun-bailian-knowledge-base-pdf");
    assert.equal(rebuilt.research.retrievalVerified, true);
    assert.equal(rebuilt.research.semanticSupportVerified, false);
    assert.equal(rebuilt.research.outlineRetrievalNodes, 1);
    assert.equal(rebuilt.research.sources.length, 3);
    assert.equal(rebuilt.research.sources[0].pageNumber, 11);
    assert.equal(rebuilt.research.sources[1].pageNumber, null);
    assert.equal(rebuilt.research.sources[2].pageNumber, 13);
    assert.equal(rebuilt.research.sources[0].chapter, "第 1 章");
    assert.equal(rebuilt.research.sources[0].fileName, "测试教材.pdf");
    assert.deepEqual(rebuilt.research.sources[0].supportedClaims, []);
    assert.ok(rebuilt.units.every((unit) => unit.sourceIds.length === 1));
    assert.equal(unchanged.notes[lesson.id], "原课程笔记必须保留");
    assert.equal(unchanged.study[lesson.id].count, 2);
    assert.equal(unchanged.research?.kind || "disabled", "disabled");
    const status = (await request("/status")).data;
    assert.equal(status.pdfTextbook, "enabled");
    assert.equal(status.pdfProvider, "aliyun-bailian");
    assert.equal(status.bailianConfigured, true);
    assert.equal(Object.values(status).includes("bailian-ak-test-only"), false);
    assert.equal(Object.values(status).includes("bailian-secret-test-only"), false);
    assert.equal(Object.values(status).includes("ws-test"), false);
  } finally {
    if (app) await app.stop();
    await new Promise((resolve) => stub.close(resolve));
    await new Promise((resolve) => deepseek.close(resolve));
    await rm(data, { recursive: true, force: true });
  }
});

test("PDF rebuild stops before DeepSeek when Bailian returns no original evidence", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "rea-bailian-empty-test-"));
  const calls = [];
  const deepseekCalls = [];
  let app;
  const { stub, deepseek } = await bailianStub({ emptyOutline: true, calls, deepseekCalls });
  try {
    app = await start(data, testEnvironment(stub, deepseek));
    const original = (await request("/courses")).data[0];
    await upload(original.id);
    const document = await waitFor(
      `/courses/${original.id}/pdf-documents`,
      (docs) => pdfTerminal(docs[0]),
    ).then((docs) => docs[0]);
    assert.equal(document.status, "ready", document.error);
    const started = await request(`/courses/${original.id}/pdf-rebuild`, "POST", { documentId: document.id });
    const job = await waitFor(
      `/courses/${original.id}/pdf-jobs/${started.data.id}`,
      (item) => ["completed", "failed"].includes(item.status),
    );
    assert.equal(job.status, "failed");
    assert.match(job.error, /没有返回可核验的 PDF 原文切片/);
    assert.equal(deepseekCalls.length, 0);
    assert.equal((await request("/courses")).data.length, 3);
    assert.ok((await request(`/courses/${original.id}`)).data);
  } finally {
    if (app) await app.stop();
    await new Promise((resolve) => stub.close(resolve));
    await new Promise((resolve) => deepseek.close(resolve));
    await rm(data, { recursive: true, force: true });
  }
});

test("home draft cites every PDF and preserves lesson-specific visual candidates without exposing the draft", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "rea-home-mixed-test-"));
  const changed = Buffer.from(PDF.toString() + "\n% second home PDF\n");
  const calls = [], deepseekCalls = [];
  const { stub, deepseek } = await bailianStub({ homeMixed: true, calls, deepseekCalls, pdfs: [PDF, changed] });
  let app;
  try {
    app = await start(data, testEnvironment(stub, deepseek), { nativeDeepSeek: true });
    assert.equal((await request("/courses")).data.length, 3);
    const draftResponse = await request("/course-drafts", "POST", { title: "RC 电路首页草稿" });
    assert.equal(draftResponse.status, 201);
    const draftId = draftResponse.data.id;
    await upload(draftId);
    const document = await waitFor(
      `/courses/${draftId}/pdf-documents`,
      (rows) => pdfTerminal(rows[0]),
    ).then((rows) => rows[0]);
    assert.equal(document.status, "ready", document.error);
    const secondUpload = await upload(draftId, true, changed);
    await waitFor(`/courses/${draftId}/pdf-documents`, (rows) => rows.some((row) => row.id === secondUpload.data.id && pdfWorkflowFinished(row)));
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/create").length, 1);
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/add_documents_to_index").length, 1);
    assert.equal((await request("/courses")).data.length, 3, "首页课件草稿不得出现在课程列表");

    const response = await request("/courses", "POST", {
      title: "RC 电路",
      draftId,
      progressId: "home-mixed-progress",
    });
    assert.equal(response.status, 201, response.data.error);
    const course = response.data;
    assert.equal(course.id, draftId, "生成后复用草稿 ID，而不是留下重复课程");
    assert.equal(course.draft, undefined);
    assert.equal(course.research.kind, "mixed-web-and-courseware-research");
    assert.ok(course.research.sources.some((source) => source.kind === "web" && source.id === "S1"));
    assert.ok(course.research.sources.some((source) => source.kind === "pdf" && source.text));
    const imageOnly = course.research.sources.find((source) => source.kind === "pdf" && source.imageOnly);
    assert.ok(imageOnly, "独立视觉检索必须保留纯图片切片");
    assert.ok(imageOnly.imageUrls.length);
    assert.ok(imageOnly.visualContext.includes("RC 电路课件"), "纯图片切片必须绑定真实文字上下文");
    assert.ok(imageOnly.retrievalRoles.includes("visual"));
    const lessonEnergy = course.research.sources.filter((source) => source.chunkId === "home-mixed-image-energy");
    assert.equal(lessonEnergy.length, 2, "两份课件各自的讲次专属视觉候选都应保留");
    assert.ok(lessonEnergy.every((source) => source.visualContext.includes("电场能量")), "储能图必须使用同页真实文字作为视觉上下文");
    assert.equal(course.units[0].lessons.length, 2);
    assert.ok(
      lessonEnergy.some((source) => course.units[0].sourceIds.includes(source.id)),
      "单元级前两名之外、但与第二讲正相关的储能图必须进入候选池",
    );
    for (const unit of course.units) {
      assert.ok(unit.sourceIds.includes("S1"), "每单元保留网页参考");
      assert.ok(unit.sourceIds.some((id) => id.startsWith("M")), "每单元保留课件参考");
      assert.ok(!unit.sourceIds.includes("S999"), "模型虚构编号不得进入最终课程");
    }
    const cited = new Set(course.units.flatMap((unit) => unit.sourceIds));
    const citedProseDocuments = new Set(course.research.sources
      .filter((source) => source.kind === "pdf" && cited.has(source.id) && source.text)
      .map((source) => source.documentId));
    assert.deepEqual(citedProseDocuments, new Set([document.id, secondUpload.data.id]), "两份 PDF 都必须有文字证据实际进入讲次，而不是只被检索");
    assert.match(deepseekCalls[1].messages[0].content, /有多份课件时/);
    assert.equal(deepseekCalls.length, 2);
    assert.ok(calls.filter((call) => call.path === "/ws-test/index/retrieve").length >= 2, "文字与视觉证据使用独立检索通道");
    assert.equal((await request("/courses")).data.length, 4);
  } finally {
    if (app) await app.stop();
    await new Promise((resolve) => stub.close(resolve));
    await new Promise((resolve) => deepseek.close(resolve));
    await rm(data, { recursive: true, force: true });
  }
});

test("PDF rebuild ignores a model citation borrowed from another unit", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "rea-bailian-cross-unit-test-"));
  const calls = [];
  const deepseekCalls = [];
  let app;
  const { stub, deepseek } = await bailianStub({ crossUnit: true, calls, deepseekCalls });
  try {
    app = await start(data, testEnvironment(stub, deepseek));
    const original = (await request("/courses")).data[0];
    await upload(original.id);
    const document = await waitFor(
      `/courses/${original.id}/pdf-documents`,
      (docs) => pdfTerminal(docs[0]),
    ).then((docs) => docs[0]);
    assert.equal(document.status, "ready", document.error);
    const started = await request(`/courses/${original.id}/pdf-rebuild`, "POST", { documentId: document.id });
    const job = await waitFor(
      `/courses/${original.id}/pdf-jobs/${started.data.id}`,
      (item) => ["completed", "failed"].includes(item.status),
    );
    assert.equal(job.status, "completed", job.error);
    assert.equal(deepseekCalls.length, 2);
    assert.equal((await request("/courses")).data.length, 4);
    assert.ok((await request(`/courses/${original.id}`)).data);
    const rebuilt = (await request(`/courses/${job.resultCourse}`)).data;
    for (const [unitIndex, unit] of rebuilt.units.entries()) {
      const expected = rebuilt.research.sources.filter((source) => source.unitIndex === unitIndex).map((source) => source.id);
      assert.deepEqual(unit.sourceIds, expected, "跨单元模型引用不得覆盖后端证据绑定");
    }
  } finally {
    if (app) await app.stop();
    await new Promise((resolve) => stub.close(resolve));
    await new Promise((resolve) => deepseek.close(resolve));
    await rm(data, { recursive: true, force: true });
  }
});

test("PDF duplicates reuse matching content by accessible course and preserve existing files", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "rea-bailian-duplicate-test-"));
  const calls = [], deepseekCalls = [];
  const { stub, deepseek } = await bailianStub({ calls, deepseekCalls });
  let app;
  try {
    app = await start(data, testEnvironment(stub, deepseek));
    const courses = (await request("/courses")).data;
    const course = courses[0];
    const first = await upload(course.id);
    await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => pdfWorkflowFinished(rows[0]));
    const callsBefore = calls.length;
    const duplicate = await upload(course.id, true, PDF, "改名教材.pdf");
    assert.equal(duplicate.status, 202);
    assert.equal(duplicate.data.id, first.data.id);
    assert.equal(duplicate.data.duplicate, true);
    assert.match(duplicate.data.message, /已创建索引/);
    assert.equal((await request(`/courses/${course.id}/pdf-documents`)).data.length, 1);
    assert.equal(calls.length, callsBefore);
    const retainedFiles = await readdir(path.join(data, "pdf-uploads"));
    assert.equal(retainedFiles.length, 1, "默认保留已索引课件，供永久视觉资产与后续裁剪使用");
    assert.ok(retainedFiles[0].endsWith(".pdf"));

    const db = new DatabaseSync(path.join(data, "app.sqlite"));
    for (const status of ["indexing", "failed"]) {
      db.prepare("UPDATE pdf_documents SET status=?,localPath='existing-file-marker' WHERE id=?").run(status, first.data.id);
      const result = await upload(course.id);
      assert.equal(result.data.id, first.data.id);
      assert.equal(result.data.status, status);
      assert.match(result.data.message, status === "failed" ? /失败.*未重新上传或重试/ : /正在解析或建立索引/);
      assert.doesNotMatch(result.data.message, /已创建索引/);
      assert.equal(db.prepare("SELECT localPath FROM pdf_documents WHERE id=?").get(first.data.id).localPath, "existing-file-marker");
      assert.deepEqual(await readdir(path.join(data, "pdf-uploads")), retainedFiles, "重复上传不得删除已有视觉源文件");
    }
    db.prepare("UPDATE pdf_documents SET status='ready',localPath='' WHERE id=?").run(first.data.id);
    const linkedCourse = JSON.parse(db.prepare("SELECT body FROM courses WHERE id=?").get(courses[1].id).body);
    linkedCourse.pdfSource = { documentId: first.data.id };
    db.prepare("UPDATE courses SET body=? WHERE id=?").run(JSON.stringify(linkedCourse), linkedCourse.id);
    const inherited = await upload(linkedCourse.id);
    assert.equal(inherited.data.id, first.data.id);
    assert.equal(inherited.data.duplicate, true);
    assert.equal(calls.length, callsBefore);
    db.close();

    const separate = await upload(courses[2].id);
    assert.notEqual(separate.data.id, first.data.id);
    assert.notEqual(separate.data.duplicate, true);
    await waitFor(`/courses/${courses[2].id}/pdf-documents`, (rows) => pdfWorkflowFinished(rows[0]));
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/create").length, 2);
  } finally {
    if (app) await app.stop();
    await new Promise((resolve) => stub.close(resolve));
    await new Promise((resolve) => deepseek.close(resolve));
    await rm(data, { recursive: true, force: true });
  }
});

test("PDF deduplication prefers ready history and ignores legacy providers", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "rea-bailian-history-duplicate-test-"));
  const calls = [], deepseekCalls = [];
  const { stub, deepseek } = await bailianStub({ calls, deepseekCalls });
  let app;
  try {
    app = await start(data, testEnvironment(stub, deepseek));
    const course = (await request("/courses")).data[0];
    const first = await upload(course.id);
    await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => pdfWorkflowFinished(rows[0]));
    const db = new DatabaseSync(path.join(data, "app.sqlite"));
    const original = db.prepare("SELECT * FROM pdf_documents WHERE id=?").get(first.data.id);
    const columns = Object.keys(original);
    const insert = db.prepare(`INSERT INTO pdf_documents(${columns.join(",")}) VALUES(${columns.map(() => "?").join(",")})`);
    const failed = { ...original, id: "historical-failure", status: "failed", indexId: "", created: "2099-01-01" };
    insert.run(...columns.map((key) => failed[key]));
    const result = await upload(course.id);
    assert.equal(result.data.id, first.data.id);
    assert.match(result.data.message, /已创建索引/);
    db.prepare("UPDATE pdf_documents SET provider='legacy-gemini'").run();
    db.close();
    const fresh = await upload(course.id);
    assert.notEqual(fresh.data.duplicate, true);
    assert.notEqual(fresh.data.id, first.data.id);
    await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => rows.some((row) => row.id === fresh.data.id && row.status === "ready"));
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/create").length, 1, "同一课程换用新文档记录也复用已有知识库");
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/add_documents_to_index").length, 1);
  } finally {
    if (app) await app.stop();
    await new Promise((resolve) => stub.close(resolve));
    await new Promise((resolve) => deepseek.close(resolve));
    await rm(data, { recursive: true, force: true });
  }
});

test("Concurrent matching uploads create one document while same-name different content is accepted", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "rea-bailian-concurrent-test-"));
  const changed = Buffer.from(PDF.toString() + "\n% changed content\n");
  const calls = [], deepseekCalls = [];
  const { stub, deepseek } = await bailianStub({ calls, deepseekCalls, pdfs: [PDF, changed] });
  let app;
  try {
    app = await start(data, testEnvironment(stub, deepseek));
    const course = (await request("/courses")).data[0];
    const uploads = await Promise.all([upload(course.id), upload(course.id)]);
    assert.equal(uploads[0].data.id, uploads[1].data.id);
    assert.equal(uploads.filter((result) => result.data.duplicate).length, 1);
    await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => rows.length === 1 && pdfWorkflowFinished(rows[0]));
    const retainedFiles = await readdir(path.join(data, "pdf-uploads"));
    assert.equal(retainedFiles.length, 1, "并发重复上传只保留一份本地视觉源文件");
    const other = await upload(course.id, true, changed);
    assert.notEqual(other.data.id, uploads[0].data.id);
    assert.notEqual(other.data.duplicate, true);
    await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => rows.length === 2 && rows.every(pdfWorkflowFinished));
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/create").length, 1, "同课程第二份不同课件只能追加，不能再建库");
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/add_documents_to_index").length, 1);
    assert.equal(deepseekCalls.length, 0);
  } finally {
    if (app) await app.stop();
    await new Promise((resolve) => stub.close(resolve));
    await new Promise((resolve) => deepseek.close(resolve));
    await rm(data, { recursive: true, force: true });
  }
});

test("A ready PDF releases the index lane while evidence retrieval and visual postprocessing remain serial", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "rea-bailian-postprocess-queue-test-"));
  const secondPdf = Buffer.from(PDF.toString() + "\n% second independent upload\n");
  const calls = [], deepseekCalls = [];
  let releaseFirstRetrieve;
  const firstRetrieveGate = new Promise((resolve) => { releaseFirstRetrieve = resolve; });
  let retrieveCalls = 0, activeRetrieves = 0, maxActiveRetrieves = 0;
  const retrieveHook = async () => {
    retrieveCalls++;
    activeRetrieves++;
    maxActiveRetrieves = Math.max(maxActiveRetrieves, activeRetrieves);
    try {
      if (retrieveCalls === 1) await firstRetrieveGate;
    } finally {
      activeRetrieves--;
    }
  };
  const { stub, deepseek } = await bailianStub({ calls, deepseekCalls, pdfs: [PDF, secondPdf], retrieveHook });
  let app;
  try {
    app = await start(data, testEnvironment(stub, deepseek));
    const course = (await request("/courses")).data[0];
    const first = await upload(course.id, true, PDF);
    const firstReady = await waitFor(
      `/courses/${course.id}/pdf-documents`,
      (rows) => rows.some((row) => row.id === first.data.id && row.status === "ready") && retrieveCalls === 1,
    ).then((rows) => rows.find((row) => row.id === first.data.id));
    assert.match(firstReady.stage, /检索/);

    const second = await upload(course.id, true, secondPdf);
    assert.notEqual(second.data.id, first.data.id);
    const secondReady = await waitFor(
      `/courses/${course.id}/pdf-documents`,
      (rows) => rows.some((row) => row.id === second.data.id && row.status === "ready"),
    ).then((rows) => rows.find((row) => row.id === second.data.id));
    assert.equal(secondReady.status, "ready", "前一份后台检索尚未释放时，第二份也必须已经完成百炼索引");
    assert.equal(retrieveCalls, 1, "第二份的证据后处理应在同课程后台队列等待，而非并发覆盖课程");
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/create").length, 1);
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/add_documents_to_index").length, 1);

    releaseFirstRetrieve();
    await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => rows.length === 2 && rows.every(pdfWorkflowFinished));
    assert.equal(maxActiveRetrieves, 1, "索引可继续前行，但同课程后处理本身仍必须串行");
    assert.equal(deepseekCalls.length, 0);
  } finally {
    releaseFirstRetrieve();
    if (app) await app.stop();
    await new Promise((resolve) => stub.close(resolve));
    await new Promise((resolve) => deepseek.close(resolve));
    await rm(data, { recursive: true, force: true });
  }
});

test("Course versions share one index and concurrent distinct uploads cannot create duplicate indexes", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "rea-bailian-shared-index-test-"));
  const changed = Buffer.from(PDF.toString() + "\n% version upload\n");
  const concurrentA = Buffer.from(PDF.toString() + "\n% concurrent A\n");
  const concurrentB = Buffer.from(PDF.toString() + "\n% concurrent B\n");
  const calls = [], deepseekCalls = [];
  const { stub, deepseek } = await bailianStub({ calls, deepseekCalls, pdfs: [PDF, changed, concurrentA, concurrentB] });
  let app;
  try {
    app = await start(data, testEnvironment(stub, deepseek));
    const courses = (await request("/courses")).data;
    const original = courses[0];
    await upload(original.id);
    const document = await waitFor(`/courses/${original.id}/pdf-documents`, (rows) => pdfWorkflowFinished(rows[0])).then((rows) => rows[0]);
    const started = await request(`/courses/${original.id}/pdf-rebuild`, "POST", { documentId: document.id, title: "共享知识库新版本" });
    const job = await waitFor(`/courses/${original.id}/pdf-jobs/${started.data.id}`, (item) => ["completed", "failed"].includes(item.status));
    assert.equal(job.status, "completed", job.error);

    const versionUpload = await upload(job.resultCourse, true, changed);
    await waitFor(`/courses/${job.resultCourse}/pdf-documents`, (rows) => rows.some((row) => row.id === versionUpload.data.id && pdfWorkflowFinished(row)));
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/create").length, 1, "版本链上的新课程不得重复建库");
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/add_documents_to_index").length, 1, "新版本课件追加到根课程知识库");

    const concurrent = courses[1];
    await Promise.all([
      upload(concurrent.id, true, concurrentA),
      upload(concurrent.id, true, concurrentB),
    ]);
    await waitFor(`/courses/${concurrent.id}/pdf-documents`, (rows) => rows.length === 2 && rows.every(pdfWorkflowFinished));
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/create").length, 2, "两个不同课程各自只建一个知识库");
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/add_documents_to_index").length, 2, "版本上传与并发第二份课件各追加一次");

    const db = new DatabaseSync(path.join(data, "app.sqlite"));
    const indexes = db.prepare("SELECT courseKey,indexId FROM pdf_course_indexes ORDER BY courseKey").all();
    const operations = db.prepare("SELECT courseKey,indexOperation FROM pdf_documents WHERE provider='aliyun-bailian' ORDER BY created,id").all();
    db.close();
    assert.equal(indexes.length, 2);
    assert.deepEqual(new Set(indexes.map((row) => row.courseKey)), new Set([original.id, concurrent.id]));
    assert.equal(operations.filter((row) => row.indexOperation === "create").length, 2);
    assert.equal(operations.filter((row) => row.indexOperation === "add").length, 2);
    assert.ok(operations.every((row) => row.courseKey === original.id || row.courseKey === concurrent.id));
  } finally {
    if (app) await app.stop();
    await new Promise((resolve) => stub.close(resolve));
    await new Promise((resolve) => deepseek.close(resolve));
    await rm(data, { recursive: true, force: true });
  }
});

test("Failed PDFs can be deleted locally with ownership, reference and path protections", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "rea-pdf-delete-test-"));
  let app, db;
  try {
    app = await start(data);
    const courses = (await request("/courses")).data;
    const owner = courses[0], other = courses[1];
    db = new DatabaseSync(path.join(data, "app.sqlite"));
    const add = (id, status = "failed", localPath = "") => db.prepare(
      "INSERT INTO pdf_documents(id,course,name,bytes,sha256,provider,status,stage,localPath,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
    ).run(id, owner.id, id + ".pdf", PDF.length, id, "aliyun-bailian", status, "test", localPath, "now", "now");
    const endpoint = (id, course = owner) => `/courses/${course.id}/pdf-documents/${id}`;
    const file = path.join(data, "pdf-uploads", "deletable.pdf");
    await writeFile(file, PDF);
    add("deletable", "failed", file);
    assert.equal((await request(endpoint("deletable", other), "DELETE")).status, 403);
    assert.equal((await request(endpoint("deletable") + "/extra", "DELETE")).status, 405);
    const before = (await request(`/courses/${owner.id}`)).data;
    assert.equal((await request(endpoint("deletable"), "DELETE")).status, 200);
    await assert.rejects(access(file));
    assert.equal(db.prepare("SELECT id FROM pdf_documents WHERE id='deletable'").get(), undefined);
    assert.equal((await request(endpoint("deletable"), "DELETE")).status, 404);
    assert.deepEqual((await request(`/courses/${owner.id}`)).data, before);
    for (const status of ["uploaded", "indexing", "ready"]) {
      add(status, status);
      assert.equal((await request(endpoint(status), "DELETE")).status, 409);
    }
    add("referenced");
    const linked = { ...other, pdfSource: { documentId: "referenced" } };
    db.prepare("UPDATE courses SET body=? WHERE id=?").run(JSON.stringify(linked), other.id);
    assert.equal((await request(endpoint("referenced", other), "DELETE")).status, 403);
    assert.equal((await request(endpoint("referenced"), "DELETE")).status, 409);
    db.prepare("UPDATE courses SET body=? WHERE id=?").run(JSON.stringify(other), other.id);
    for (const status of ["queued", "running", "saving", "failed", "completed"]) {
      const id = "job-" + status;
      add(id);
      db.prepare("INSERT INTO pdf_jobs(id,course,documentId,status,stage,progress,created,updated) VALUES(?,?,?,?,?,?,?,?)").run(id, owner.id, id, status, "test", 0, "now", "now");
      assert.equal((await request(endpoint(id), "DELETE")).status, 409);
    }
    const outside = path.join(data, "do-not-delete.pdf");
    await writeFile(outside, PDF);
    add("unsafe", "failed", outside);
    assert.equal((await request(endpoint("unsafe"), "DELETE")).status, 409);
    await access(outside);
    const wrongName = path.join(data, "pdf-uploads", "different.pdf");
    await writeFile(wrongName, PDF);
    add("wrong-name", "failed", wrongName);
    assert.equal((await request(endpoint("wrong-name"), "DELETE")).status, 409);
    await access(wrongName);
    const link = path.join(data, "pdf-uploads", "symlink.pdf");
    try {
      await symlink(outside, link, "file");
      add("symlink", "failed", link);
      assert.equal((await request(endpoint("symlink"), "DELETE")).status, 409);
      await access(outside);
    } catch (error) {
      if (!["EPERM", "EACCES"].includes(error.code)) throw error;
    }
    add("missing-file", "failed", path.join(data, "pdf-uploads", "missing-file.pdf"));
    assert.equal((await request(endpoint("missing-file"), "DELETE")).status, 200);
    assert.equal((await request(`/courses/${owner.id}/pdf-documents`)).data.some((doc) => doc.id === "deletable"), false);
  } finally {
    db?.close();
    if (app) await app.stop();
    await rm(data, { recursive: true, force: true });
  }
});

test("Bailian camelCase creation responses retain IDs before SDK casting", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "rea-bailian-case-test-"));
  const calls = [], deepseekCalls = [];
  const { stub, deepseek } = await bailianStub({ calls, deepseekCalls,
    indexResponse: { success: true, requestId: "case-index", data: { id: "index-test" } },
    jobResponse: { success: true, requestId: "case-job", data: { id: "job-test", indexId: "index-test" } },
  });
  let app;
  try {
    app = await start(data, testEnvironment(stub, deepseek));
    const course = (await request("/courses")).data[0];
    await upload(course.id);
    const docs = await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => ["ready", "failed"].includes(rows[0]?.status));
    assert.equal(docs[0].status, "ready", docs[0].error);
    assert.equal(deepseekCalls.length, 0);
  } finally {
    if (app) await app.stop();
    await new Promise((resolve) => stub.close(resolve));
    await new Promise((resolve) => deepseek.close(resolve));
    await rm(data, { recursive: true, force: true });
  }
});

for (const scenario of [
  { name: "business failure", business: true, response: { Success: false, Code: "Forbidden", Message: "accessKeySecret=secret-test https://example.invalid/private bailian-secret-test-only deepseek-test-only", RequestId: "request-test" }, match: /Forbidden/ },
  { name: "missing success", response: { Code: "Unexpected", RequestId: "request-test", Data: { Id: "index-test" } }, match: /明确成功状态/ },
  { name: "missing data", response: { Success: true, RequestId: "request-test" }, match: /数据不完整/ },
  { name: "array data", response: { Success: true, Data: [], RequestId: "request-test" }, match: /数据不完整/ },
  { name: "string false", business: true, response: { Success: "false", Code: "Denied", Message: "denied", RequestId: "request-test" }, match: /denied/ },
  { name: "empty ID", response: cloudBody({ id: " " }), match: /有效 ID/ },
  { name: "missing ID", response: cloudBody({ other: "not-an-id" }), match: /有效 ID/ },
  { name: "object ID", response: cloudBody({ id: { secret: "secret-test" } }), match: /有效 ID/ },
  { name: "job missing ID", job: true, response: cloudBody({ indexId: "index-test" }), match: /有效 ID/ },
]) test(`Bailian ${scenario.name} is diagnosed without repeating uncertain creation`, async () => {
  const data = await mkdtemp(path.join(tmpdir(), "rea-bailian-response-test-"));
  const calls = [], deepseekCalls = [];
  const { stub, deepseek } = await bailianStub({ calls, deepseekCalls, [scenario.job ? "jobResponse" : "indexResponse"]: scenario.response });
  let app;
  try {
    app = await start(data, testEnvironment(stub, deepseek));
    const course = (await request("/courses")).data[0];
    await upload(course.id);
    const document = (await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => rows[0]?.status === "failed"))[0];
    assert.match(document.error, scenario.match);
    assert.match(document.error, /RequestId=/);
    if (scenario.business) assert.doesNotMatch(document.error, /结果待核对/);
    else assert.match(document.error, /结果待核对/);
    assert.doesNotMatch(document.error, /secret-test|deepseek-test-only|https:\/\/example/);
    const counts = calls.filter((call) => call.path.includes("/index/")).length;
    if (scenario.business) {
      const retry = await request(`/courses/${course.id}/pdf-documents/${document.id}/retry`, "POST", {});
      assert.equal(retry.status, 202, "云端明确拒绝可以安全重试，不应被误报为结果未知");
      await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => rows[0]?.status === "failed");
      assert.ok(calls.filter((call) => call.path.includes("/index/")).length > counts);
    } else {
      for (let i = 0; i < 2; i++) {
        const retry = await request(`/courses/${course.id}/pdf-documents/${document.id}/retry`, "POST", {});
        assert.equal(retry.status, 409);
      }
      await app.stop();
      app = null;
      const db = new DatabaseSync(path.join(data, "app.sqlite"));
      db.prepare("UPDATE pdf_documents SET status='indexing' WHERE id=?").run(document.id);
      db.close();
      app = await start(data, testEnvironment(stub, deepseek));
      await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => rows[0]?.status === "failed");
      assert.equal(calls.filter((call) => call.path.includes("/index/")).length, counts);
    }
    assert.equal((await request(`/courses/${course.id}`)).data.title, course.title);
    assert.equal(deepseekCalls.length, 0);
  } finally {
    if (app) await app.stop();
    await new Promise((resolve) => stub.close(resolve));
    await new Promise((resolve) => deepseek.close(resolve));
    await rm(data, { recursive: true, force: true });
  }
});

test("Bailian retries a failed status query without recreating the index or job", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "rea-bailian-continue-test-"));
  const calls = [], deepseekCalls = [];
  const { stub, deepseek } = await bailianStub({ calls, deepseekCalls, failFirstJobQuery: true });
  let app;
  try {
    app = await start(data, testEnvironment(stub, deepseek));
    const course = (await request("/courses")).data[0];
    await upload(course.id);
    const document = (await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => rows[0]?.status === "failed"))[0];
    assert.match(document.error, /temporary query failure/);
    assert.equal((await request(`/courses/${course.id}/pdf-documents/${document.id}/retry`, "POST", {})).status, 202);
    await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => pdfWorkflowFinished(rows[0]));
    assert.equal(calls.filter((call) => call.path === "/oss-upload").length, 1);
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/create").length, 1);
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/submit_index_job").length, 1);
  } finally {
    if (app) await app.stop();
    await new Promise((resolve) => stub.close(resolve));
    await new Promise((resolve) => deepseek.close(resolve));
    await rm(data, { recursive: true, force: true });
  }
});

test("Durable create/add operations resume after restart without duplicate cloud submissions", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "rea-bailian-restart-operations-test-"));
  const changed = Buffer.from(PDF.toString() + "\n% restart add\n");
  const calls = [], deepseekCalls = [];
  const { stub, deepseek } = await bailianStub({ calls, deepseekCalls, pdfs: [PDF, changed] });
  let app;
  try {
    app = await start(data, testEnvironment(stub, deepseek));
    const course = (await request("/courses")).data[0];
    await upload(course.id);
    await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => rows.length === 1 && pdfWorkflowFinished(rows[0]));
    await upload(course.id, true, changed);
    await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => rows.length === 2 && rows.every(pdfWorkflowFinished));
    await app.stop();
    app = null;

    let db = new DatabaseSync(path.join(data, "app.sqlite"));
    assert.deepEqual(db.prepare("SELECT indexOperation FROM pdf_documents ORDER BY created,id").all().map((row) => row.indexOperation), ["create", "add"]);
    db.prepare("UPDATE pdf_documents SET status='indexing',stage='模拟服务重启前正在等待索引状态'").run();
    db.close();

    app = await start(data, testEnvironment(stub, deepseek));
    await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => rows.length === 2 && rows.every(pdfWorkflowFinished));
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/create").length, 1);
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/submit_index_job").length, 1);
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/add_documents_to_index").length, 1);
    assert.equal(calls.filter((call) => call.path === "/oss-upload").length, 2, "恢复状态查询不应重新上传课件");
    db = new DatabaseSync(path.join(data, "app.sqlite"));
    assert.deepEqual(db.prepare("SELECT indexOperation FROM pdf_documents ORDER BY created,id").all().map((row) => row.indexOperation), ["create", "add"]);
    db.close();

    // Simulate a restart after the shared index was assigned but before the add job
    // returned an ID. The durable add operation must select AddDocuments, not CreateIndex.
    await app.stop();
    app = null;
    db = new DatabaseSync(path.join(data, "app.sqlite"));
    db.prepare("UPDATE pdf_documents SET status='indexing',indexStep='shared',indexJobId='' WHERE indexOperation='add'").run();
    db.close();
    app = await start(data, testEnvironment(stub, deepseek));
    await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => rows.length === 2 && rows.every(pdfWorkflowFinished));
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/create").length, 1);
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/submit_index_job").length, 1);
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/add_documents_to_index").length, 2);
    assert.equal(calls.filter((call) => call.path === "/oss-upload").length, 2);
    assert.equal(deepseekCalls.length, 0);
  } finally {
    if (app) await app.stop();
    await new Promise((resolve) => stub.close(resolve));
    await new Promise((resolve) => deepseek.close(resolve));
    await rm(data, { recursive: true, force: true });
  }
});

test("IndexNotExist is diagnosed before generation and explicit retry rebuilds one shared index", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "rea-bailian-missing-index-test-"));
  const calls = [], deepseekCalls = [];
  const { stub, deepseek, missingIndexIds } = await bailianStub({ calls, deepseekCalls });
  let app;
  try {
    app = await start(data, testEnvironment(stub, deepseek));
    const course = (await request("/courses")).data[0];
    await upload(course.id);
    const document = await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => pdfWorkflowFinished(rows[0])).then((rows) => rows[0]);
    let db = new DatabaseSync(path.join(data, "app.sqlite"));
    const oldIndexId = db.prepare("SELECT indexId FROM pdf_documents WHERE id=?").get(document.id).indexId;
    db.close();
    missingIndexIds.add(oldIndexId);

    const started = await request(`/courses/${course.id}/pdf-rebuild`, "POST", { documentId: document.id, title: "不应生成" });
    const job = await waitFor(`/courses/${course.id}/pdf-jobs/${started.data.id}`, (item) => ["completed", "failed"].includes(item.status));
    assert.equal(job.status, "failed");
    assert.match(job.error, /Index\.IndexNotExist/);
    assert.equal(deepseekCalls.length, 0, "失效知识库必须在调用生成模型前失败");
    const missing = (await request(`/courses/${course.id}/pdf-documents`)).data[0];
    assert.equal(missing.status, "failed");
    assert.match(missing.stage, /重试索引/);
    assert.match(missing.error, /不会自动删除或合并/);

    const retry = await request(`/courses/${course.id}/pdf-documents/${document.id}/retry`, "POST", {});
    assert.equal(retry.status, 202);
    await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => rows.length === 1 && pdfWorkflowFinished(rows[0]));
    db = new DatabaseSync(path.join(data, "app.sqlite"));
    const repaired = db.prepare("SELECT courseKey,indexId,indexOperation FROM pdf_documents WHERE id=?").get(document.id);
    const mapping = db.prepare("SELECT indexId FROM pdf_course_indexes WHERE courseKey=?").get(course.id);
    db.close();
    assert.equal(repaired.courseKey, course.id);
    assert.equal(repaired.indexOperation, "create");
    assert.notEqual(repaired.indexId, oldIndexId);
    assert.equal(mapping.indexId, repaired.indexId);
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/create").length, 2, "只有显式恢复才创建一个替代知识库");
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/add_documents_to_index").length, 0);
    assert.equal(calls.filter((call) => /delete/i.test(call.path)).length, 0, "恢复不得删除旧云端资源");
    assert.equal(deepseekCalls.length, 0);
  } finally {
    if (app) await app.stop();
    await new Promise((resolve) => stub.close(resolve));
    await new Promise((resolve) => deepseek.close(resolve));
    await rm(data, { recursive: true, force: true });
  }
});

test("IndexNotExist during AddDocuments repairs every retained PDF into one replacement index", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "rea-bailian-missing-add-index-test-"));
  const changed = Buffer.from(PDF.toString() + "\n% missing shared index\n");
  const calls = [], deepseekCalls = [];
  const { stub, deepseek, missingIndexIds } = await bailianStub({ calls, deepseekCalls, pdfs: [PDF, changed] });
  let app;
  try {
    app = await start(data, testEnvironment(stub, deepseek));
    const course = (await request("/courses")).data[0];
    await upload(course.id);
    await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => rows.length === 1 && pdfWorkflowFinished(rows[0]));
    let db = new DatabaseSync(path.join(data, "app.sqlite"));
    const oldIndexId = db.prepare("SELECT indexId FROM pdf_documents").get().indexId;
    db.close();
    missingIndexIds.add(oldIndexId);

    const second = await upload(course.id, true, changed);
    await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => rows.length === 2 && rows.every((row) => row.status === "failed"));
    const failed = (await request(`/courses/${course.id}/pdf-documents`)).data;
    assert.ok(failed.every((row) => /Index\.IndexNotExist/.test(row.error)));
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/create").length, 1, "追加失败不能自动另建知识库");

    const retry = await request(`/courses/${course.id}/pdf-documents/${second.data.id}/retry`, "POST", {});
    assert.equal(retry.status, 202);
    await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => rows.length === 2 && rows.every(pdfWorkflowFinished));
    db = new DatabaseSync(path.join(data, "app.sqlite"));
    const repaired = db.prepare("SELECT indexId,indexOperation FROM pdf_documents ORDER BY created,id").all();
    const mappings = db.prepare("SELECT indexId FROM pdf_course_indexes WHERE courseKey=?").all(course.id);
    db.close();
    assert.deepEqual(repaired.map((row) => row.indexOperation), ["create", "add"]);
    assert.equal(new Set(repaired.map((row) => row.indexId)).size, 1, "恢复后所有课件仍共用一个知识库");
    assert.notEqual(repaired[0].indexId, oldIndexId);
    assert.equal(mappings.length, 1);
    assert.equal(mappings[0].indexId, repaired[0].indexId);
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/create").length, 2);
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/add_documents_to_index").length, 2, "一次失效追加和一次显式恢复追加");
    assert.equal(deepseekCalls.length, 0);
  } finally {
    if (app) await app.stop();
    await new Promise((resolve) => stub.close(resolve));
    await new Promise((resolve) => deepseek.close(resolve));
    await rm(data, { recursive: true, force: true });
  }
});

test("A failed Bailian parse can be retried with a fresh lease without course changes", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "rea-bailian-retry-test-"));
  const calls = [];
  const deepseekCalls = [];
  let app;
  const { stub, deepseek } = await bailianStub({ failFirstParse: true, calls, deepseekCalls });
  try {
    app = await start(data, testEnvironment(stub, deepseek));
    const original = (await request("/courses")).data[0];
    await upload(original.id);
    let document = await waitFor(
      `/courses/${original.id}/pdf-documents`,
      (docs) => pdfTerminal(docs[0]),
    ).then((docs) => docs[0]);
    assert.equal(document.status, "failed");
    assert.match(document.error, /本地模拟解析失败/);
    const retried = await request(`/courses/${original.id}/pdf-documents/${document.id}/retry`, "POST", {});
    assert.equal(retried.status, 202);
    document = await waitFor(
      `/courses/${original.id}/pdf-documents`,
      (docs) => pdfWorkflowFinished(docs[0]),
    ).then((docs) => docs[0]);
    assert.equal(document.canRebuild, true);
    assert.equal(calls.filter((call) => call.path === "/oss-upload").length, 2);
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/create").length, 1);
    assert.equal(deepseekCalls.length, 0);
    assert.equal((await request("/courses")).data.length, 3);
  } finally {
    if (app) await app.stop();
    await new Promise((resolve) => stub.close(resolve));
    await new Promise((resolve) => deepseek.close(resolve));
    await rm(data, { recursive: true, force: true });
  }
});
