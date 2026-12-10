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

async function start(data, overrides = {}) {
  const child = spawn(process.execPath, ["server.mjs"], {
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

async function bailianStub({ emptyOutline = false, crossUnit = false, failFirstParse = false, indexResponse, jobResponse, failFirstJobQuery = false, pdfs = [PDF], calls, deepseekCalls }) {
  let parseAttempts = 0;
  let jobQueries = 0;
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
      return json(res, cloudBody({ fileId: "file-test", parser: "DASHSCOPE_DOCMIND" }));
    }
    if (req.method === "GET" && url.pathname === "/ws-test/datacenter/file/file-test/") {
      parseAttempts += 1;
      if (failFirstParse && parseAttempts === 1)
        return json(res, cloudBody({ fileId: "file-test", status: "PARSE_FAILED", parseErrorMessage: "本地模拟解析失败" }));
      return json(res, cloudBody({ fileId: "file-test", status: "PARSE_SUCCESS", parser: "DASHSCOPE_DOCMIND" }));
    }
    if (req.method === "POST" && url.pathname === "/ws-test/index/create") {
      assert.equal(url.searchParams.get("StructureType"), "unstructured");
      assert.equal(url.searchParams.get("SourceType"), "DATA_CENTER_FILE");
      assert.equal(url.searchParams.get("SinkType"), "DEFAULT");
      assert.deepEqual(JSON.parse(url.searchParams.get("DocumentIds")), ["file-test"]);
      return json(res, indexResponse === undefined ? cloudBody({ id: "index-test" }) : indexResponse);
    }
    if (req.method === "POST" && url.pathname === "/ws-test/index/submit_index_job") {
      assert.equal(url.searchParams.get("IndexId"), "index-test");
      return json(res, jobResponse === undefined ? cloudBody({ id: "job-test", indexId: "index-test" }) : jobResponse);
    }
    if (req.method === "GET" && url.pathname === "/ws-test/index/job/status") {
      assert.equal(url.searchParams.get("IndexId"), "index-test");
      assert.equal(url.searchParams.get("JobId"), "job-test");
      jobQueries += 1;
      if (failFirstJobQuery && jobQueries === 1)
        return json(res, { Success: false, Code: "TemporaryFailure", Message: "temporary query failure", RequestId: "query-test" });
      return json(res, cloudBody({ jobId: "job-test", status: "COMPLETED", documents: [{ docId: "file-test", status: "FINISH" }] }));
    }
    if (req.method === "POST" && url.pathname === "/ws-test/index/retrieve") {
      assert.equal(url.searchParams.get("IndexId"), "index-test");
      assert.equal(url.searchParams.get("EnableReranking"), "false");
      assert.equal(url.searchParams.get("SaveRetrieverHistory"), "false");
      const query = url.searchParams.get("Query") || "";
      if (query.includes("目录、章节标题")) {
        return json(res, cloudBody({
          nodes: emptyOutline ? [] : [node("目录：第 1 章，第 2 章，第 3 章。", 2)],
        }));
      }
      const unit = Number(query.match(/「第 (\d) 章」/)?.[1] || 1);
      return json(res, cloudBody({
        nodes: [node(
          `第 ${unit} 章的教材原文与适用条件。`,
          unit === 2 ? 0 : 10 + unit,
          unit === 3 ? "page_num" : "pageNumber",
        )],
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
  return { stub, deepseek };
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
      (docs) => ["ready", "failed"].includes(docs[0]?.status),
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
      (docs) => ["ready", "failed"].includes(docs[0]?.status),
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

test("PDF rebuild rejects a model citation borrowed from another unit", async () => {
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
      (docs) => ["ready", "failed"].includes(docs[0]?.status),
    ).then((docs) => docs[0]);
    assert.equal(document.status, "ready", document.error);
    const started = await request(`/courses/${original.id}/pdf-rebuild`, "POST", { documentId: document.id });
    const job = await waitFor(
      `/courses/${original.id}/pdf-jobs/${started.data.id}`,
      (item) => ["completed", "failed"].includes(item.status),
    );
    assert.equal(job.status, "failed");
    assert.match(job.error, /引用了其他单元的 PDF 证据/);
    assert.equal(deepseekCalls.length, 2);
    assert.equal((await request("/courses")).data.length, 3);
    assert.ok((await request(`/courses/${original.id}`)).data);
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
    await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => rows[0]?.status === "ready");
    const callsBefore = calls.length;
    const duplicate = await upload(course.id, true, PDF, "改名教材.pdf");
    assert.equal(duplicate.status, 202);
    assert.equal(duplicate.data.id, first.data.id);
    assert.equal(duplicate.data.duplicate, true);
    assert.match(duplicate.data.message, /已创建索引/);
    assert.equal((await request(`/courses/${course.id}/pdf-documents`)).data.length, 1);
    assert.equal(calls.length, callsBefore);
    assert.deepEqual(await readdir(path.join(data, "pdf-uploads")), []);

    const db = new DatabaseSync(path.join(data, "app.sqlite"));
    for (const status of ["indexing", "failed"]) {
      db.prepare("UPDATE pdf_documents SET status=?,localPath='existing-file-marker' WHERE id=?").run(status, first.data.id);
      const result = await upload(course.id);
      assert.equal(result.data.id, first.data.id);
      assert.equal(result.data.status, status);
      assert.match(result.data.message, status === "failed" ? /失败.*未重新上传或重试/ : /正在解析或建立索引/);
      assert.doesNotMatch(result.data.message, /已创建索引/);
      assert.equal(db.prepare("SELECT localPath FROM pdf_documents WHERE id=?").get(first.data.id).localPath, "existing-file-marker");
      assert.deepEqual(await readdir(path.join(data, "pdf-uploads")), []);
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
    await waitFor(`/courses/${courses[2].id}/pdf-documents`, (rows) => rows[0]?.status === "ready");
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
    await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => rows[0]?.status === "ready");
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
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/create").length, 2);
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
    await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => rows.length === 1 && rows[0].status === "ready");
    assert.deepEqual(await readdir(path.join(data, "pdf-uploads")), []);
    const other = await upload(course.id, true, changed);
    assert.notEqual(other.data.id, uploads[0].data.id);
    assert.notEqual(other.data.duplicate, true);
    await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => rows.length === 2 && rows.every((row) => row.status === "ready"));
    assert.equal(calls.filter((call) => call.path === "/ws-test/index/create").length, 2);
    assert.equal(deepseekCalls.length, 0);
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
  { name: "business failure", response: { Success: false, Code: "Forbidden", Message: "accessKeySecret=secret-test https://example.invalid/private bailian-secret-test-only deepseek-test-only", RequestId: "request-test" }, match: /Forbidden/ },
  { name: "missing success", response: { Code: "Unexpected", RequestId: "request-test", Data: { Id: "index-test" } }, match: /明确成功状态/ },
  { name: "missing data", response: { Success: true, RequestId: "request-test" }, match: /数据不完整/ },
  { name: "array data", response: { Success: true, Data: [], RequestId: "request-test" }, match: /数据不完整/ },
  { name: "string false", response: { Success: "false", Code: "Denied", Message: "denied", RequestId: "request-test" }, match: /denied/ },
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
    assert.match(document.error, /结果待核对/);
    assert.doesNotMatch(document.error, /secret-test|deepseek-test-only|https:\/\/example/);
    const counts = calls.filter((call) => call.path.includes("/index/")).length;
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
    await waitFor(`/courses/${course.id}/pdf-documents`, (rows) => rows[0]?.status === "ready");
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
      (docs) => ["ready", "failed"].includes(docs[0]?.status),
    ).then((docs) => docs[0]);
    assert.equal(document.status, "failed");
    assert.match(document.error, /本地模拟解析失败/);
    const retried = await request(`/courses/${original.id}/pdf-documents/${document.id}/retry`, "POST", {});
    assert.equal(retried.status, 202);
    document = await waitFor(
      `/courses/${original.id}/pdf-documents`,
      (docs) => docs[0]?.status === "ready",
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
