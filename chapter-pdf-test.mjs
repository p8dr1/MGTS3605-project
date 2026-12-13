import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import { mkdtemp, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { createHash } from "node:crypto";
import { createPdfWorkflow } from "./bailian-pdf.mjs";

// No app server, fixed port, .env, real data directory, or real cloud/model calls.
const PDF = Buffer.from("%PDF-1.4\n% chapter local test\n%%EOF\n");
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const course = (id = "current", extra = {}) => ({
  id, title: "课程原名", created: "2026-01-01", structureVersion: 2, version: 2,
  units: [{ id: "a", title: "第一章", lessons: [{ id: "old-lesson", title: "旧知识点", sourceIds: ["P1"] }], sourceIds: ["P1"] },
    { id: "b", title: "第二章", lessons: [], sourceIds: [] }],
  research: { kind: "existing", sources: [{ id: "P1", documentId: "old-doc", text: "旧证据", unitIndex: 0 }] },
  notes: { "old-lesson": "保留笔记" }, study: { "old-lesson": { count: 7 } }, progress: { "old-lesson": true },
  ...extra,
});

function validate(fragment, sources) {
  const ids = new Set(sources.map((source) => source.id));
  assert.ok(fragment.units.length >= 1);
  for (const unit of fragment.units) {
    assert.ok(unit.sourceIds.every((id) => ids.has(id)));
    unit.id = "u0";
    for (const [index, lesson] of unit.lessons.entries()) {
      if (!lesson.slides?.length || !lesson.quiz?.every((item) => Array.isArray(item.options) && Number.isInteger(item.answer) && item.answer < item.options.length))
        throw new Error("invalid fragment");
      lesson.id = `l0_${index}`;
      delete lesson.sourceIds; // Match the real server's legacy sanitizer.
    }
  }
  return fragment;
}

async function fixture(t, options = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), "chapter-pdf-local-"));
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE courses(id TEXT PRIMARY KEY,body TEXT,created TEXT)");
  const calls = [], modelCalls = [], events = [], visualCalls = [];
  const state = { nodes: null, beforeModel: null, invalidModel: null, failSave: false };
  const save = (value) => {
    if (state.failSave) throw new Error("模拟保存失败");
    db.prepare("INSERT INTO courses VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body").run(value.id, JSON.stringify(value), value.created);
  };
  const get = (id) => {
    const row = db.prepare("SELECT body FROM courses WHERE id=?").get(id);
    if (!row) throw Object.assign(new Error("课程不存在"), { status: 404 });
    return JSON.parse(row.body);
  };
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      let raw = "";
      for await (const chunk of req) raw += chunk;
      calls.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), raw });
      if (url.pathname.endsWith("/index/retrieve")) {
        const indexId = url.searchParams.get("IndexId");
        const query = url.searchParams.get("Query");
        const nodes = state.nodes ? state.nodes(indexId, query) : [
          { Text: `本地 ${indexId} 的定义、条件、推导和例题。`, Score: 0.9, Metadata: { _id: "shared-chunk", doc_name: `${indexId}.pdf`, pageNumber: 4 } },
          { Text: `本地 ${indexId} 的定义、条件、推导和例题。`, Score: 0.9, Metadata: { _id: "shared-chunk", pageNumber: 4 } },
        ];
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ Success: true, Data: { Nodes: nodes }, RequestId: "local-only" }));
      } else {
        // New upload indexing fails locally and is awaited before fixture cleanup.
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ Success: false, Message: "local mock indexing stopped", RequestId: "local-only" }));
      }
    } catch (error) {
      res.writeHead(500);
      res.end(String(error));
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const values = {
    ALIBABA_CLOUD_ACCESS_KEY_ID: "local-only", ALIBABA_CLOUD_ACCESS_KEY_SECRET: "local-only",
    WORKSPACE_ID: "local-workspace", BAILIAN_ENDPOINT: `127.0.0.1:${server.address().port}`,
    BAILIAN_PROTOCOL: "HTTP", BAILIAN_POLL_INTERVAL_MS: "5",
  };
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  Object.assign(process.env, values);
  const llm = async (messages) => {
    modelCalls.push(messages);
    const input = JSON.parse(messages[1].content);
    if (state.beforeModel) await state.beforeModel(input);
    if (state.invalidModel) return state.invalidModel(input);
    if (messages[0].content.includes("教材课程规划助手")) return {
      title: "旧版重建名", description: "说明", units: [1, 2, 3].map((n) => ({ title: `单元${n}`, chapter: `第${n}章`, description: "目标" })),
    };
    if (input.课程骨架) return {
      ...input.课程骨架, units: input.课程骨架.units.map((unit, index) => ({ ...unit,
        sourceIds: input.原文证据.filter((source) => source.unitIndex === index).map((source) => source.id),
        lessons: [{ title: "旧版讲次", slides: [{ title: "定义", bullets: ["依据原文"] }], quiz: [] }],
      })),
    };
    const generatedTitle = input.章节?.existingLessonTitles?.includes("新增知识点") ? "新增知识点（后续应用）" : "新增知识点";
    return { lessons: [{ title: generatedTitle, slides: [{ title: "定义", bullets: ["依据原文"], narration: "讲解", formula: "" }],
      quiz: [{ question: "问题", options: ["是", "否"], answer: 0, explanation: "原文解释" }],
      sourceIds: input.原文证据.map((source) => source.id) }] };
  };
  const workflow = createPdfWorkflow({ db, data: directory, config: { key: "local-model", model: "local-model" },
    llm, validate, save, get, event: (...args) => events.push(args), schemas: "本地旧结构",
    ...(options.enrichCourse ? { enrichCourse: async (...args) => { visualCalls.push(args); return options.enrichCourse(...args); } } : {}) });
  const addDocument = (id, owner = "current", extra = {}) => {
    const row = { id, course: owner, name: `${id}.pdf`, bytes: PDF.length,
      sha256: createHash("sha256").update(PDF).digest("hex"), md5: createHash("md5").update(PDF).digest("hex"),
      provider: "aliyun-bailian", status: "ready", stage: "ready", indexId: `index-${id}`, created: "2026-01-01", updated: "2026-01-01", ...extra };
    db.prepare(`INSERT INTO pdf_documents(${Object.keys(row).join(",")}) VALUES(${Object.keys(row).map(() => "?").join(",")})`).run(...Object.values(row));
    return row;
  };
  const bind = (unitId, ids, value = get("current")) => workflow.associateDocuments(value, unitId, ids);
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    await rm(directory, { recursive: true, force: true });
  });
  if (options.seed !== false) save(course());
  return { db, directory, workflow, save, get, calls, modelCalls, state, addDocument, bind, events, visualCalls };
}

async function waitJob(f, id) {
  for (let i = 0; i < 400; i++) {
    const job = f.workflow.getJob(f.get("current"), id);
    if (["completed", "failed"].includes(job.status)) return job;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("local job timeout");
}
const status = (code) => (error) => error.status === code;
function uploadRequest(unitId, bytes = PDF) {
  const req = Readable.from([bytes]);
  req.headers = { "x-pdf-consent": "aliyun-bailian-knowledge-base-v1", "x-file-name": "local.pdf", ...(unitId === undefined ? {} : { "x-unit-id": unitId }) };
  return req;
}

test("chapter documents initialize inside caller transaction; ancestry excludes siblings and descendants", async (t) => {
  const f = await fixture(t);
  f.save(course("ancestor", { version: 1, versionOf: undefined }));
  f.save(course("current", { versionOf: "ancestor", pdfSource: { documentId: "explicit" } }));
  f.save(course("sibling", { versionOf: "ancestor" }));
  f.save(course("child", { versionOf: "current" }));
  for (const [id, owner] of [["own", "current"], ["inherited", "ancestor"], ["sibling-doc", "sibling"], ["child-doc", "child"], ["explicit", "unrelated"]]) f.addDocument(id, owner);
  f.db.exec("BEGIN");
  const docs = f.workflow.initializeChapterDocuments(f.get("current"), "a");
  assert.deepEqual(new Set(docs.map((doc) => doc.id)), new Set(["own", "inherited", "explicit"]));
  assert.equal(docs.find((doc) => doc.id === "inherited").originVersion, 1);
  assert.deepEqual(docs[0].unitIds, ["a"]);
  f.db.exec("ROLLBACK");
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM pdf_unit_documents").get().n, 0);
  assert.equal(f.bind("a", ["inherited"]).length, 1);
  assert.throws(() => f.bind("a", ["own", "sibling-doc"]), status(403));
  assert.deepEqual(f.workflow.listDocuments(f.get("current"), "a").map((row) => row.id), ["inherited"]);
  assert.throws(() => f.bind("b", ["child-doc"]), status(403));
  const ancestor = f.get("ancestor");
  ancestor.versionOf = "current";
  f.save(ancestor);
  assert.throws(() => f.workflow.listDocuments(f.get("current")), /循环/);
  delete ancestor.versionOf;
  f.save(ancestor);
  f.db.prepare("DELETE FROM courses WHERE id='ancestor'").run();
  assert.throws(() => f.workflow.listDocuments(f.get("current")), /断开/);
});

test("chapter upload requires a valid chapter and deduplicates only authorized ancestry, binding the hit", async (t) => {
  const f = await fixture(t);
  f.save(course("ancestor", { version: 1 }));
  f.save(course("current", { versionOf: "ancestor", pdfSource: { documentId: "explicit" } }));
  f.addDocument("ancestral-upload", "ancestor");
  const inherited = await f.workflow.upload(uploadRequest("a"), f.get("current"));
  assert.equal(inherited.id, "ancestral-upload");
  assert.equal(inherited.duplicate, true);
  assert.deepEqual(inherited.unitIds, ["a"]);
  f.db.prepare("DELETE FROM pdf_unit_documents").run();
  f.db.prepare("DELETE FROM pdf_documents WHERE id='ancestral-upload'").run();
  f.save(course());
  f.addDocument("matching");
  await assert.rejects(f.workflow.upload(uploadRequest(), f.get("current")), status(400));
  await assert.rejects(f.workflow.upload(uploadRequest("missing"), f.get("current")), status(404));
  assert.equal(f.calls.length, 0);
  const doc = await f.workflow.upload(uploadRequest("b"), f.get("current"));
  assert.equal(doc.id, "matching");
  assert.equal(doc.duplicate, true);
  assert.deepEqual(doc.unitIds, ["b"]);
  assert.equal(f.calls.length, 0);
  assert.deepEqual(await readdir(path.join(f.directory, "pdf-uploads")), []);
  f.db.prepare("UPDATE pdf_documents SET course='sibling'").run();
  const separate = await f.workflow.upload(uploadRequest("a"), f.get("current"));
  assert.notEqual(separate.id, "matching");
  assert.deepEqual(separate.unitIds, ["a"]);
  for (let i = 0; i < 400; i++) {
    if (f.workflow.listDocuments(f.get("current"), "a")[0]?.status === "failed") break;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.equal(f.workflow.listDocuments(f.get("current"), "a")[0].status, "failed");
});

test("joint chapter generation appends only, preserves concurrent records and namespaced per-document evidence", async (t) => {
  const f = await fixture(t);
  f.addDocument("one"); f.addDocument("two");
  f.bind("a", ["one", "two"]);
  const before = f.get("current");
  f.state.beforeModel = () => {
    const latest = f.get("current");
    latest.notes["old-lesson"] = "生成中新增笔记";
    latest.study["old-lesson"].count = 9;
    latest.units[1].lessons.push({ id: "concurrent", title: "另一章并发新增" });
    f.save(latest);
  };
  const job = f.workflow.generateChapter(before, "a", { documentIds: ["two", "one"], requestKey: "first" });
  assert.equal(job.kind, "chapter");
  assert.equal(job.documentId, "one");
  assert.equal(job.unitId, "a");
  assert.deepEqual(job.documentIds, ["one", "two"]);
  assert.equal(f.workflow.generateChapter(before, "a", { documentIds: ["one", "two"], requestKey: "first" }).id, job.id);
  assert.throws(() => f.workflow.generateChapter(before, "a", { documentIds: ["one"], requestKey: "first" }), status(409));
  assert.throws(() => f.workflow.generateChapter(before, "b", { documentIds: ["one", "two"], requestKey: "first" }), status(409));
  assert.throws(() => f.workflow.generateChapter(before, "a", { documentIds: ["one"], requestKey: "other" }), status(409));
  const completed = await waitJob(f, job.id);
  assert.equal(completed.status, "completed", completed.error);
  assert.equal(completed.resultCourse, "current");
  assert.equal(completed.result.addedLessons, 1);
  const saved = f.get("current"), lesson = saved.units[0].lessons[1];
  assert.match(lesson.id, uuid);
  assert.equal(saved.id, before.id);
  assert.equal(saved.title, before.title);
  assert.equal(saved.version, before.version);
  assert.deepEqual(saved.units[0].lessons[0], before.units[0].lessons[0]);
  assert.equal(saved.notes["old-lesson"], "生成中新增笔记");
  assert.equal(saved.study["old-lesson"].count, 9);
  assert.equal(saved.units[1].lessons[0].id, "concurrent");
  assert.deepEqual(saved.research.sources[0], before.research.sources[0]);
  const added = saved.research.sources.slice(1);
  assert.equal(added.length, 2); // identical chunk IDs from different documents must not collapse.
  assert.ok(added.every((source) => source.id.startsWith(`MC-${job.id}-`) && source.unitId === "a" && source.unitIndex === 0 && source.jobId === job.id));
  assert.deepEqual(new Set(added.map((item) => item.documentId)), new Set(["one", "two"]));
  assert.deepEqual(lesson.sourceIds, added.map((source) => source.id));
  assert.deepEqual(saved.units[0].sourceIds, ["P1", ...lesson.sourceIds]);
  assert.deepEqual(completed.result.lessonIds, [lesson.id]);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM courses").get().n, 1);
  assert.equal(f.calls.filter((call) => call.path.endsWith("/index/retrieve")).length, 4, "每份 PDF 都有独立文字与视觉检索");
  assert.equal(f.modelCalls.length, 1);
  f.state.beforeModel = null;
  const again = f.workflow.generateChapter(saved, "a", { documentIds: ["one"], requestKey: "second" });
  assert.equal((await waitJob(f, again.id)).status, "completed");
  assert.notEqual(f.get("current").units[0].lessons[2].id, lesson.id);
  assert.equal(new Set(f.get("current").research.sources.map((source) => source.id)).size, 4);
});

test("chapter generation rejects invalid selections and unbound/nonready documents before calling a model", async (t) => {
  const f = await fixture(t);
  f.addDocument("ready"); f.addDocument("not-ready", "current", { status: "failed" });
  f.bind("a", ["ready", "not-ready"]);
  for (const documentIds of [[], Array(9).fill("ready"), ["ready", "ready"], [null]])
    assert.throws(() => f.workflow.generateChapter(f.get("current"), "a", { documentIds, requestKey: "bad" }), status(400));
  assert.throws(() => f.workflow.generateChapter(f.get("current"), "a", { documentIds: ["ready"], requestKey: " " }), status(400));
  assert.throws(() => f.workflow.generateChapter(f.get("current"), "a", { documentIds: ["not-ready"], requestKey: "bad" }), status(409));
  assert.throws(() => f.workflow.generateChapter(f.get("current"), "b", { documentIds: ["ready"], requestKey: "bad" }), status(403));
  assert.equal(f.modelCalls.length, 0);
});

for (const change of ["binding", "chapter", "source", "save"]) test(`chapter ${change} changes abort without saving generated content`, async (t) => {
  const f = await fixture(t);
  f.addDocument("one"); f.bind("a", ["one"]);
  f.state.beforeModel = () => {
    if (change === "binding") f.db.prepare("DELETE FROM pdf_unit_documents").run();
    if (change === "source") f.db.prepare("UPDATE pdf_documents SET indexId='changed'").run();
    if (change === "chapter") {
      const latest = f.get("current"); latest.units.shift(); f.save(latest);
    }
    if (change === "save") f.state.failSave = true;
  };
  const job = f.workflow.generateChapter(f.get("current"), "a", { documentIds: ["one"], requestKey: change });
  const failed = await waitJob(f, job.id);
  assert.equal(failed.status, "failed");
  assert.equal(failed.resultCourse, "");
  assert.equal(failed.result, null);
  assert.equal(f.get("current").research.sources.length, 1);
  assert.equal(f.get("current").units.flatMap((unit) => unit.lessons).some((lesson) => lesson.title === "新增知识点"), false);
});

test("course append and durable saving state roll back together if their transaction write fails", async (t) => {
  const f = await fixture(t);
  f.addDocument("one"); f.bind("a", ["one"]);
  const before = f.get("current");
  f.db.exec(`CREATE TRIGGER fail_completion BEFORE UPDATE ON pdf_jobs
    WHEN NEW.kind='chapter' AND NEW.status='saving' AND NEW.progress=92
    BEGIN SELECT RAISE(ABORT,'local saving-state failure'); END`);
  const job = f.workflow.generateChapter(before, "a", { documentIds: ["one"], requestKey: "atomic" });
  assert.equal((await waitJob(f, job.id)).status, "failed");
  assert.deepEqual(f.get("current"), before);
});

test("different chapters may generate concurrently without replacing each other's lessons or sources", async (t) => {
  const f = await fixture(t);
  f.addDocument("one"); f.addDocument("two");
  f.bind("a", ["one"]); f.bind("b", ["two"]);
  const a = f.workflow.generateChapter(f.get("current"), "a", { documentIds: ["one"], requestKey: "parallel-a" });
  const b = f.workflow.generateChapter(f.get("current"), "b", { documentIds: ["two"], requestKey: "parallel-b" });
  assert.equal((await waitJob(f, a.id)).status, "completed");
  assert.equal((await waitJob(f, b.id)).status, "completed");
  const saved = f.get("current");
  assert.equal(saved.units[0].lessons.length, 2);
  assert.equal(saved.units[1].lessons.length, 1);
  assert.equal(saved.research.sources.length, 3);
  for (const [index, unit] of saved.units.entries())
    for (const id of unit.lessons.at(-1).sourceIds) {
      const source = saved.research.sources.find((item) => item.id === id);
      assert.equal(source.unitId, unit.id);
      assert.equal(source.unitIndex, index);
    }
});

for (const scenario of ["foreign-citation", "empty-evidence", "large-node", "total-budget"]) test(`chapter ${scenario} fails closed with explicit error`, async (t) => {
  const f = await fixture(t);
  f.addDocument("one");
  const ids = scenario === "total-budget" ? ["one", "two", "three"] : ["one"];
  for (const id of ids.slice(1)) f.addDocument(id);
  f.bind("a", ids);
  if (scenario === "foreign-citation") f.state.invalidModel = () => ({ lessons: [{ title: "bad", slides: [{ title: "x", bullets: [] }], quiz: [], sourceIds: ["P1"] }] });
  if (scenario === "empty-evidence") f.state.nodes = () => [];
  if (scenario === "large-node") f.state.nodes = () => [{ Text: "x".repeat(6001), Metadata: { _id: "huge" } }];
  if (scenario === "total-budget") f.state.nodes = () => Array.from({ length: 6 }, (_, i) => ({ Text: "x".repeat(6000), Metadata: { _id: String(i) } }));
  const before = f.get("current");
  const job = f.workflow.generateChapter(before, "a", { documentIds: ids, requestKey: scenario });
  const failed = await waitJob(f, job.id);
  assert.equal(failed.status, "failed");
  assert.match(failed.error, scenario === "foreign-citation" ? /sourceIds/ : scenario === "empty-evidence" ? /原文/ : /预算/);
  assert.deepEqual(f.get("current"), before);
  if (scenario !== "foreign-citation") assert.equal(f.modelCalls.length, 0);
});

test("chapter generation rejects duplicate lesson titles instead of accepting relabelled repetition", async (t) => {
  const f = await fixture(t);
  f.addDocument("one"); f.bind("a", ["one"]);
  f.state.invalidModel = (input) => ({ lessons: ["重复知识点", " 重复知识点 "].map((title) => ({
    title,
    slides: [{ title: "定义", bullets: ["依据原文"], narration: "同一内容的重复讲解" }],
    quiz: [{ question: "问题", options: ["是", "否"], answer: 0, explanation: "解析" }],
    sourceIds: input.原文证据.map((source) => source.id),
  })) });
  const job = f.workflow.generateChapter(f.get("current"), "a", { documentIds: ["one"], requestKey: "duplicate-titles" });
  const failed = await waitJob(f, job.id);
  assert.equal(failed.status, "failed");
  assert.match(failed.error, /不得在同一章内完全重复/);
  assert.equal(f.get("current").units[0].lessons.length, 1);
});

test("practice arrays and learning are chapter scoped and preserve document+chunk identity", async (t) => {
  const f = await fixture(t);
  for (const id of ["one", "two", "three", "four", "other"]) f.addDocument(id);
  f.bind("a", ["one", "two", "three", "four"]); f.bind("b", ["other"]);
  const current = f.get("current");
  const practice = await f.workflow.retrieveForPractice(current, ["one", "two"], "当前知识点", "a");
  assert.equal(practice.sources.length, 2);
  assert.deepEqual(new Set(practice.sources.map((source) => source.documentId)), new Set(["one", "two"]));
  await assert.rejects(f.workflow.retrieveForPractice(current, "other", "当前知识点", "a"), status(403));
  const learning = await f.workflow.retrieveForLearning(current, "定义", 6, "a");
  assert.equal(new Set(learning.items.map((item) => item.documentId)).size, 4);
  assert.equal(learning.items.some((item) => item.documentId === "other"), false);
  assert.equal((await f.workflow.retrieveForLearning(current, "定义", 6, "b")).items.every((item) => item.documentId === "other"), true);
});

test("ordinary failed upload can be deleted but shared, generated, ready and non-first job documents remain protected", async (t) => {
  const f = await fixture(t);
  for (const id of ["plain", "shared", "cited", "job-second", "ready"])
    f.addDocument(id, "current", { status: id === "ready" ? "ready" : "failed" });
  f.bind("a", ["plain", "shared", "cited", "job-second", "ready"]); f.bind("b", ["shared"]);
  assert.deepEqual(f.workflow.removeFailedDocument(f.get("current"), "plain"), { ok: true });
  assert.equal(f.db.prepare("SELECT 1 FROM pdf_unit_documents WHERE documentId='plain'").get(), undefined);
  assert.throws(() => f.workflow.removeFailedDocument(f.get("current"), "shared"), status(409));
  assert.throws(() => f.workflow.removeFailedDocument(f.get("current"), "ready"), status(409));
  const current = f.get("current"); current.research.sources.push({ id: "generated", documentId: "cited" }); f.save(current);
  assert.throws(() => f.workflow.removeFailedDocument(current, "cited"), status(409));
  f.db.prepare("INSERT INTO pdf_jobs(id,course,documentId,documentIds,status,stage,progress,created,updated) VALUES(?,?,?,?,?,?,?,?,?)")
    .run("job", "current", "first", JSON.stringify(["first", "job-second"]), "failed", "local", 0, "now", "now");
  assert.throws(() => f.workflow.removeFailedDocument(current, "job-second"), status(409));
});

test("restart never retries chapter billing and does not mistake saving chapter for a saved legacy version", async (t) => {
  const f = await fixture(t);
  for (const [id, kind, state] of [["chapter-queued", "chapter", "queued"], ["chapter-saving", "chapter", "saving"], ["legacy", null, "saving"]])
    f.db.prepare("INSERT INTO pdf_jobs(id,course,documentId,kind,unitId,requestKey,documentIds,status,stage,progress,resultCourse,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, "current", "one", kind, id, id, '["one"]', state, "local", 0, "current", "now", "now");
  f.workflow.resume();
  for (const id of ["chapter-queued", "chapter-saving"]) {
    const job = f.workflow.getJob(f.get("current"), id);
    assert.equal(job.status, "failed");
    assert.match(job.stage, /不会自动重试计费/);
  }
  assert.equal(f.workflow.getJob(f.get("current"), "legacy").status, "completed");
  assert.equal(f.calls.length, 0);
  assert.equal(f.modelCalls.length, 0);
});

test("legacy pdf-rebuild still produces a separate course version using local mocks", async (t) => {
  const f = await fixture(t);
  const legacy = f.get("current"); delete legacy.structureVersion; f.save(legacy);
  f.addDocument("legacy-doc");
  const before = f.get("current");
  const job = f.workflow.rebuild(before, { documentId: "legacy-doc", title: "旧模式另存" });
  assert.equal(job.kind, "rebuild");
  assert.deepEqual(job.documentIds, ["legacy-doc"]);
  const completed = await waitJob(f, job.id);
  assert.equal(completed.status, "completed", completed.error);
  assert.notEqual(completed.resultCourse, "current");
  assert.equal(f.get(completed.resultCourse).versionOf, "current");
  assert.equal(f.get(completed.resultCourse).title, "旧模式另存");
  assert.deepEqual(f.get("current"), before);
  assert.equal(f.modelCalls.length, 2);
});


test("manual chapter generation runs automatic visual enrichment after saving lessons", async (t) => {
  const f = await fixture(t, { enrichCourse: async () => ({ inserted: 0, reconciled: 0, warnings: [] }) });
  f.addDocument("one"); f.bind("a", ["one"]);
  const job = f.workflow.generateChapter(f.get("current"), "a", { documentIds: ["one"], requestKey: "auto-visual" });
  const completed = await waitJob(f, job.id);
  assert.equal(completed.status, "completed", completed.error);
  assert.equal(f.visualCalls.length, 1);
  assert.equal(f.visualCalls[0][0], "current");
  assert.equal(completed.result.visual.inserted, 0);
  assert.equal(f.get("current").units[0].lessons.length, 2);
});

test("manual chapter visual failure degrades without rolling back saved text lessons", async (t) => {
  const f = await fixture(t, { enrichCourse: async () => { throw new Error("local vision unavailable"); } });
  f.addDocument("one"); f.bind("a", ["one"]);
  const job = f.workflow.generateChapter(f.get("current"), "a", { documentIds: ["one"], requestKey: "visual-degraded" });
  const completed = await waitJob(f, job.id);
  assert.equal(completed.status, "completed", completed.error);
  assert.equal(completed.result.visual.degraded, true);
  assert.equal(f.get("current").units[0].lessons.length, 2);
  assert.match(completed.stage, /降级/);
});

test("manual chapter rejects prose citations that omit one selected PDF", async (t) => {
  const f = await fixture(t);
  f.addDocument("one"); f.addDocument("two"); f.bind("a", ["one", "two"]);
  f.state.invalidModel = (input) => ({ lessons: [{ title: "只用第一份", slides: [{ title: "定义", bullets: ["依据原文"], narration: "讲解" }],
    quiz: [{ question: "问题", options: ["是", "否"], answer: 0, explanation: "解析" }],
    sourceIds: [input.原文证据.find((source) => source.documentId === "one").id] }] });
  const before = f.get("current");
  const job = f.workflow.generateChapter(before, "a", { documentIds: ["one", "two"], requestKey: "coverage-required" });
  const failed = await waitJob(f, job.id);
  assert.equal(failed.status, "failed");
  assert.match(failed.error, /全部所选资料/);
  assert.deepEqual(f.get("current"), before);
});

test("manual chapter keeps image evidence in the unit pool without binding every image to every lesson", async (t) => {
  const f = await fixture(t, { enrichCourse: async () => ({ inserted: 0, warnings: [] }) });
  f.addDocument("one"); f.bind("a", ["one"]);
  f.state.nodes = (_indexId, query) => [
    { Text: "本讲定义、条件与例题完整段落。", Score: 0.9, Metadata: { _id: "text-chunk", pageNumber: 3 } },
    ...(query.includes("同时检索") ? [{ Text: "", Score: 0.8, Metadata: { _id: "image-chunk", pageNumber: 3, image_url: "https://images.example.test/chapter.png" } }] : []),
  ];
  const job = f.workflow.generateChapter(f.get("current"), "a", { documentIds: ["one"], requestKey: "image-evidence" });
  const completed = await waitJob(f, job.id);
  assert.equal(completed.status, "completed", completed.error);
  const saved = f.get("current");
  const image = saved.research.sources.find((source) => source.imageUrls?.length);
  assert.ok(image);
  assert.equal(image.imageBinding, "bailian.metadata.image_url");
  assert.equal(image.unitId, "a");
  assert.equal(image.unitIndex, 0);
  assert.ok(image.id.startsWith("MC-"));
  assert.ok(image.visualContext.includes("完整段落"));
  assert.equal(image.unitIndex, 0, "视觉链路仍可通过章级证据池发现该图片");
  assert.equal(saved.units[0].sourceIds.includes(image.id), false, "图片不再无差别写入章的文字引用列表");
  const added = saved.units[0].lessons.at(-1);
  assert.equal(added.sourceIds.includes(image.id), false, "未用于写作的图片不得伪装成每个知识点的文字引用");
  assert.equal(added.visualEvidenceJobId, job.id);
  assert.deepEqual(f.visualCalls[0][2], { lessonIds: completed.result.lessonIds });
  const writerInput = JSON.parse(f.modelCalls.at(-1)[1].content);
  const writerInstruction = f.modelCalls.at(-1)[0].content;
  assert.match(writerInstruction, /MECE/);
  assert.match(writerInstruction, /唯一、可区分的中心问题/);
  assert.match(writerInstruction, /不得只是更换标题而重复/);
  assert.match(writerInstruction, /可以共享部分证据/);
  assert.equal(writerInput.原文证据.some((source) => source.chunkId === "image-chunk"), false);
  assert.doesNotMatch(JSON.stringify(writerInput.原文证据), /chapter\.png/);
});


test("legacy course jointly appends multiple PDFs as a new chapter without chapter-mode migration", async (t) => {
  const f = await fixture(t, { enrichCourse: async () => ({ inserted: 0, warnings: [] }) });
  const legacy = f.get("current");
  delete legacy.structureVersion;
  f.save(legacy);
  f.addDocument("one"); f.addDocument("two");
  const before = f.get("current");
  const job = f.workflow.appendChapter(before, { documentIds: ["two", "one"], title: "联合补充章", requestKey: "legacy-append" });
  assert.equal(job.kind, "append");
  assert.deepEqual(job.documentIds, ["one", "two"]);
  assert.equal(f.workflow.appendChapter(before, { documentIds: ["one", "two"], title: "联合补充章", requestKey: "legacy-append" }).id, job.id);
  const completed = await waitJob(f, job.id);
  assert.equal(completed.status, "completed", completed.error);
  const saved = f.get("current");
  assert.equal(saved.structureVersion, undefined);
  assert.equal(saved.units.length, before.units.length + 1);
  assert.deepEqual(saved.units.slice(0, before.units.length), before.units);
  assert.deepEqual(saved.notes, before.notes);
  assert.deepEqual(saved.study, before.study);
  const added = saved.units.at(-1);
  assert.equal(added.id, job.unitId);
  assert.equal(added.title, "联合补充章");
  assert.equal(added.lessons.length, 1);
  assert.equal(added.lessons[0].visualEvidenceJobId, job.id);
  assert.equal(new Set(added.lessons[0].sourceIds.map((id) => saved.research.sources.find((source) => source.id === id)?.documentId)).size, 2);
  assert.ok(saved.research.sources.filter((source) => source.jobId === job.id).every((source) => source.unitIndex === before.units.length));
  assert.equal(f.visualCalls.length, 1);
  assert.deepEqual(f.visualCalls[0][2], { lessonIds: completed.result.lessonIds });
  assert.equal(f.calls.filter((call) => call.path.endsWith("/index/retrieve")).length, 4);
});

test("legacy append validates title and ready PDFs before creating a billable job", async (t) => {
  const f = await fixture(t);
  const legacy = f.get("current"); delete legacy.structureVersion; f.save(legacy);
  f.addDocument("ready"); f.addDocument("failed", "current", { status: "failed" });
  assert.throws(() => f.workflow.appendChapter(legacy, { documentIds: ["ready"], title: "", requestKey: "bad-title" }), status(400));
  assert.throws(() => f.workflow.appendChapter(legacy, { documentIds: ["failed"], title: "新章", requestKey: "not-ready" }), status(409));
  assert.throws(() => f.workflow.appendChapter(legacy, { documentIds: ["ready"], title: "新章", requestKey: " " }), status(400));
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM pdf_jobs WHERE kind='append'").get().n, 0);
  assert.equal(f.modelCalls.length, 0);
});
