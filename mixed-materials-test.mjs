import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createPdfWorkflow } from "./bailian-pdf.mjs";
import { generatePractice } from "./practice.mjs";
import { answerLearningQuestion, recordResearchSession, reviewEvidence } from "./research-agent.mjs";

// Entirely local: temporary SQLite/files, ephemeral mock cloud, injected Canvas read.
async function fixture(t, { cloud = false } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "mixed-materials-"));
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE courses(id TEXT PRIMARY KEY,body TEXT)");
  const save = (c) => db.prepare("INSERT INTO courses VALUES(?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body").run(c.id, JSON.stringify(c));
  const get = (id) => JSON.parse(db.prepare("SELECT body FROM courses WHERE id=?").get(id).body);
  save({ id: "course", title: "课程", structureVersion: 2, canvas: { courseId: "remote" },
    units: [{ id: "a", title: "第一章", lessons: [{ id: "l", title: "旧知识点", slides: [], sourceIds: ["old"] }], sourceIds: ["old"] }, { id: "b", title: "第二章", lessons: [] }],
    research: { sources: [{ id: "old", kind: "web", url: "https://example.org", text: "原证据", unitId: "a" }] },
    notes: { l: "原笔记" }, study: { l: { count: 1 } }, attempts: [{ id: "old-attempt" }], progress: { l: true } });
  const versions = [{ versionId: "v1", fileId: "f1", name: "Canvas.pdf", unitIds: ["a"], sha256: "sha1", current: true, stale: false, available: true },
    { versionId: "v2", fileId: "f2", name: "另一章.pdf", unitIds: ["b"], sha256: "sha2", current: true, stale: false, available: true }];
  const reads = [], models = [], requests = [];
  const state = { beforeModel: null, failSave: false };
  const canvasMaterials = { list: (_course, unitId) => versions.filter((v) => !unitId || v.unitIds.includes(unitId)).map((v) => structuredClone(v)),
    read: async (c, id, query) => { reads.push({ course: c.id, id, query }); return [{ text: `版本${id}的定义、条件与推导。`, pageNumber: 2, chunkId: "same", url: "https://untrusted.example/ignore" }]; } };
  const names = ["ALIBABA_CLOUD_ACCESS_KEY_ID", "ALIBABA_CLOUD_ACCESS_KEY_SECRET", "WORKSPACE_ID", "BAILIAN_WORKSPACE_ID", "BAILIAN_ENDPOINT", "BAILIAN_PROTOCOL"];
  const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  for (const name of names) delete process.env[name];
  let server;
  if (cloud) {
    server = http.createServer((req, res) => {
      requests.push(req.url);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ Success: true, Data: { Nodes: [{ Text: "百炼定义、条件与推导。", Metadata: { _id: "same", pageNumber: 3 } }] } }));
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    Object.assign(process.env, { ALIBABA_CLOUD_ACCESS_KEY_ID: "mock", ALIBABA_CLOUD_ACCESS_KEY_SECRET: "mock", WORKSPACE_ID: "local", BAILIAN_ENDPOINT: `127.0.0.1:${server.address().port}`, BAILIAN_PROTOCOL: "HTTP" });
  }
  const config = { key: "mock-model" };
  const workflow = createPdfWorkflow({ db, data: dir, config, canvasMaterials, get,
    save: (c) => { if (state.failSave) throw new Error("save failed"); save(c); }, event() {}, schemas: "",
    validate: (fragment) => fragment,
    llm: async (messages) => {
      models.push(messages);
      const input = JSON.parse(messages[1].content);
      await state.beforeModel?.();
      return { lessons: [{ title: "新增知识点", slides: [{ title: "定义", bullets: ["有依据"] }], quiz: [], sourceIds: input.原文证据.map((v) => v.id) }] };
    } });
  db.prepare("INSERT INTO pdf_documents(id,course,name,bytes,sha256,provider,status,stage,indexId,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
    .run("pdf", "course", "百炼.pdf", 1, "pdfsha", "aliyun-bailian", "ready", "ready", "index", "now", "now");
  workflow.associateDocuments(get("course"), "a", ["pdf"]);
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    db.close();
    await rm(dir, { recursive: true, force: true });
    for (const [name, value] of Object.entries(previous)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  });
  const wait = async (id) => {
    for (let i = 0; i < 400; i++) {
      const job = workflow.getJob(get("course"), id);
      if (["completed", "failed"].includes(job.status)) return job;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error("mock job timed out");
  };
  return { db, workflow, config, get, save, versions, reads, models, requests, state, wait };
}
const body = (requestKey = "one") => ({ versionIds: ["v1"], consentCanvas: true, requestKey });

test("Canvas-only chapter works without Bailian, consent/key contracts and idempotency preserve data", async (t) => {
  const f = await fixture(t);
  const before = f.get("course");
  f.config.key = "";
  assert.throws(() => f.workflow.generateChapter(before, "a", body("no-key")), /模型/);
  f.config.key = "mock-model";
  assert.throws(() => f.workflow.generateChapter(before, "a", { versionIds: ["v1"], requestKey: "no-consent" }), /consentCanvas/);
  assert.throws(() => f.workflow.generateChapter(before, "a", { ...body(), documentIds: Array.from({ length: 8 }, (_, i) => `pdf${i}`) }), /1\.\.8/);
  assert.throws(() => f.workflow.generateChapter(before, "a", { ...body(), versionIds: ["v2"] }), (e) => e.status === 403);
  const job = f.workflow.generateChapter(before, "a", body());
  assert.deepEqual(job.versionIds, ["v1"]);
  assert.deepEqual(job.documentIds, []);
  assert.equal((await f.wait(job.id)).status, "completed");
  assert.equal(f.workflow.generateChapter(before, "a", body()).id, job.id);
  assert.throws(() => f.workflow.generateChapter(before, "a", { ...body(), versionIds: ["v2"] }), (e) => e.status === 409);
  const saved = f.get("course"), evidence = saved.research.sources.at(-1);
  assert.equal(evidence.kind, "canvas"); assert.equal(evidence.provider, "canvas");
  assert.equal(evidence.versionId, "v1"); assert.equal(evidence.pageNumber, 2);
  assert.equal(evidence.url, "/api/courses/course/canvas-materials/v1/file");
  assert.deepEqual(saved.units[0].lessons[0], before.units[0].lessons[0]);
  for (const field of ["notes", "study", "attempts", "progress", "canvas"]) assert.deepEqual(saved[field], before[field]);
  assert.equal(f.models.length, 1); assert.equal(f.requests.length, 0);
});

test("Mixed PDF/Canvas evidence remains distinct and chapter-scoped in generation, practice and learning", async (t) => {
  const f = await fixture(t, { cloud: true });
  const c = f.get("course");
  const job = f.workflow.generateChapter(c, "a", { ...body(), documentIds: ["pdf"] });
  const done = await f.wait(job.id); assert.equal(done.status, "completed", done.error);
  assert.deepEqual(new Set(f.get("course").research.sources.slice(1).map((v) => v.kind)), new Set(["canvas", "pdf"]));
  const p = await f.workflow.retrieveForPractice(c, { documentIds: ["pdf"], versionIds: ["v1"] }, "定义", "a");
  assert.equal(p.sources.length, 2);
  assert.deepEqual(new Set(p.sources.map((v) => v.kind)), new Set(["canvas", "pdf"]));
  await assert.rejects(f.workflow.retrieveForPractice(c, { versionIds: ["v2"] }, "定义", "a"), (e) => e.status === 403);
  await assert.rejects(f.workflow.retrieveForLearning(c, "定义", 6, "a"), /consentCanvas/);
  const learning = await f.workflow.retrieveForLearning(c, "定义", 6, "a", true);
  assert.deepEqual(new Set(learning.items.map((v) => v.kind)), new Set(["canvas", "pdf"]));
  assert.equal(learning.items.some((v) => v.versionId === "v2"), false);
});

for (const change of ["binding", "sha256", "stale", "available", "chapter", "atomic"]) test(`Canvas ${change} change fails closed before append`, async (t) => {
  const f = await fixture(t);
  const before = f.get("course");
  if (change === "atomic") f.db.exec("CREATE TRIGGER fail_completion BEFORE UPDATE ON pdf_jobs WHEN NEW.status='saving' AND NEW.progress=92 BEGIN SELECT RAISE(ABORT,'local atomic error'); END");
  f.state.beforeModel = () => {
    if (change === "binding") f.versions[0].unitIds = ["b"];
    if (change === "sha256") f.versions[0].sha256 = "changed";
    if (change === "stale") f.versions[0].stale = true;
    if (change === "available") f.versions[0].available = false;
    if (change === "chapter") { const c = f.get("course"); c.units[0].title = "新版章名"; f.save(c); }
  };
  const job = f.workflow.generateChapter(before, "a", body(change));
  assert.equal((await f.wait(job.id)).status, "failed");
  const saved = f.get("course");
  assert.equal(saved.units[0].lessons.length, 1);
  assert.deepEqual(saved.research, before.research);
  assert.deepEqual(saved.notes, before.notes);
});

test("Canvas practice requires consent, retains version binding, and rechecks stale before saving", async (t) => {
  const f = await fixture(t);
  const questions = Array.from({ length: 10 }, (_, i) => ({ type: i < 8 ? "choice" : "written", question: `问题${i}`, explanation: "依据定义推理", sourceIds: [], origin: "adapted", ...(i < 8 ? { options: ["一", "二", "三", "四"], answer: 0 } : { referenceAnswer: "参考答案", rubric: ["要点"] }) }));
  const model = async (messages) => {
    const input = JSON.parse(messages[1].content);
    return { questions: questions.map((question) => ({ ...question, sourceIds: [input.sources[0].id] })) };
  };
  const args = { course: f.get("course"), lessonId: "l", versionIds: ["v1"], retrieve: f.workflow.retrieveForPractice, get: f.get, save: f.save, event() {}, llm: model };
  await assert.rejects(generatePractice(args), /consentCanvas/); assert.equal(f.reads.length, 0);
  const result = await generatePractice({ ...args, consentCanvas: true });
  assert.deepEqual(result.versionIds, ["v1"]); assert.deepEqual(result.documentIds, []); assert.equal(result.unitId, "a");
  const old = structuredClone(result);
  await assert.rejects(generatePractice({ ...args, course: f.get("course"), consentCanvas: true, llm: async (messages) => { f.versions[0].stale = true; return model(messages); } }), /已变更/);
  assert.deepEqual(f.get("course").units[0].lessons[0].practice, old);
});

test("Canvas restart marks interruption without reread, model charge or duplicate append", async (t) => {
  const f = await fixture(t);
  f.db.prepare("INSERT INTO pdf_jobs(id,course,documentId,kind,unitId,documentIds,versionIds,requestKey,status,stage,progress,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run("interrupted", "course", "", "chapter", "a", "[]", '["v1"]', "restart", "saving", "saving", 90, "now", "now");
  f.workflow.resume();
  const job = f.workflow.generateChapter(f.get("course"), "a", body("restart"));
  assert.equal(job.status, "failed"); assert.match(job.stage, /不会自动重试计费/);
  assert.equal(f.reads.length, 0); assert.equal(f.models.length, 0);
});

test("Research keeps Canvas kind/version/local URL, filters foreign chapters, and preserves adopted metadata", async (t) => {
  const f = await fixture(t);
  const c = f.get("course");
  c.research.sources.push({ id: "foreign", kind: "canvas", versionId: "v2", unitId: "b", text: "另一章内容" });
  c.units[0].lessons[0].sourceIds.push("foreign");
  let wroteWithoutConsent = false;
  await assert.rejects(answerLearningQuestion({ course: c, lesson: "l", question: "解释定义", scope: "textbook",
    pdfRetrieve: f.workflow.retrieveForLearning, config: {}, searchConfig: { enabled: false },
    llm: { writer: async () => { wroteWithoutConsent = true; } } }), /consentCanvas/);
  assert.equal(wroteWithoutConsent, false);
  const session = await answerLearningQuestion({ course: c, lesson: "l", question: "解释定义", scope: "textbook", consentCanvas: true,
    pdfRetrieve: f.workflow.retrieveForLearning, config: {}, searchConfig: { enabled: false },
    llm: { writer: async (messages) => { const evidence = JSON.parse(messages.at(-1).content).evidence; const source = evidence.find((v) => v.kind === "canvas"); return { answer: `定义依据[${source.id}]`, claims: [{ text: "定义", status: "supported", evidenceIds: [source.id] }] }; } } });
  const canvas = session.evidence.find((v) => v.kind === "canvas");
  assert.equal(canvas.versionId, "v1"); assert.equal(canvas.provider, "canvas"); assert.equal(canvas.status, "pending");
  assert.equal(canvas.url, "/api/courses/course/canvas-materials/v1/file");
  assert.equal(session.evidence.some((v) => v.versionId === "v2"), false);
  recordResearchSession(c, session);
  const center = c.evidenceCenter.find((v) => v.kind === "canvas");
  assert.equal(center.versionId, "v1");
  const adopted = reviewEvidence(c, [center.id], "adopt", () => {}, () => {}).course;
  const source = adopted.research.sources.at(-1);
  assert.equal(source.versionId, "v1"); assert.equal(source.url, canvas.url); assert.equal(source.unitId, "a");
});
