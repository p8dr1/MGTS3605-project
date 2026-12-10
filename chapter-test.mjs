import test from "node:test";
import assert from "node:assert/strict";
import { blankCourse, initializeChapters, addChapter, chapterUnit } from "./chapters.mjs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";

test("Chapter HTTP setup persists empty structures and migrates historical material links without model calls", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "rea-chapter-http-"));
  const child = spawn(process.execPath, ["server.mjs"], { cwd: import.meta.dirname, env: { ...process.env, PORT: "18794", DATA_DIR: dir, LLM_API_KEY: "", ALIBABA_CLOUD_ACCESS_KEY_ID: "", ALIBABA_CLOUD_ACCESS_KEY_SECRET: "", WORKSPACE_ID: "", BAILIAN_WORKSPACE_ID: "" }, stdio: ["ignore", "pipe", "pipe"] });
  let output = "", db;
  child.stderr.on("data", (chunk) => { output += chunk; });
  const call = async (pathname, method = "GET", body) => {
    const response = await fetch(`http://127.0.0.1:18794/api${pathname}`, { method, headers: { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  };
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(output || "server timeout")), 10000);
      child.once("exit", () => { clearTimeout(timer); reject(new Error(output)); });
      child.stdout.on("data", (chunk) => { if (String(chunk).includes("HyperLearn local:")) { clearTimeout(timer); resolve(); } });
    });
    const blank = await call("/courses/blank", "POST", { title: "手工课程" });
    assert.equal(blank.status, 201);
    assert.deepEqual(blank.body.units, []);
    const id = blank.body.id;
    const added = await call(`/courses/${id}/units`, "POST", { title: "第一章" });
    assert.equal(added.status, 201);
    const unitId = added.body.units[0].id;
    assert.equal((await call(`/courses/${id}/units/${unitId}`, "PATCH", { title: "改名后的章" })).body.units[0].title, "改名后的章");
    assert.deepEqual((await call(`/courses/${id}/pdf-documents?unitId=${unitId}`)).body, []);
    assert.equal((await call(`/courses/${id}/units/${unitId}/documents`, "POST", { documentIds: ["unknown"] })).status, 403);
    db = new DatabaseSync(path.join(dir, "app.sqlite"));
    const old = fixture();
    const parent = { ...fixture(), id: "parent" };
    old.versionOf = "parent";
    for (const course of [parent, old, { ...fixture(), id: "canvas-protected", canvas: { id: "61", files: [] } }])
      db.prepare("INSERT INTO courses(id,body,created) VALUES(?,?,?)").run(course.id, JSON.stringify(course), new Date().toISOString());
    db.prepare("INSERT INTO pdf_documents(id,course,name,bytes,sha256,provider,status,stage,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run("old-w2", "parent", "w2.pdf", 10, "hash", "aliyun-bailian", "failed", "历史失败", "2026-01-01", "2026-01-01");
    const before = db.prepare("SELECT body FROM courses WHERE id='old'").get().body;
    await call("/courses/old");
    assert.equal(db.prepare("SELECT body FROM courses WHERE id='old'").get().body, before, "GET must not migrate");
    const initialized = await call("/courses/old/chapter-mode/init", "POST", {});
    assert.equal(initialized.status, 200, JSON.stringify(initialized.body));
    assert.equal(initialized.body.units.length, 1);
    assert.deepEqual(initialized.body.notes, old.notes);
    const docs = (await call("/courses/old/pdf-documents")).body;
    assert.ok(docs.some((doc) => doc.id === "old-w2"));
    const again = await call("/courses/old/chapter-mode/init", "POST", {});
    assert.deepEqual(again.body, initialized.body);
    const canvas = await call("/courses/canvas-protected/chapter-mode/init", "POST", {});
    assert.equal(canvas.status, 200, JSON.stringify(canvas.body));
    assert.equal(canvas.body.structureVersion, 2);
    assert.equal(canvas.body.canvasLearningSnapshot.units.length, 2);
    assert.deepEqual(canvas.body.notes, old.notes);
    const snapshot = await call("/courses/canvas-protected?view=canvas-snapshot");
    assert.equal(snapshot.body.readOnlySnapshot, true);
    assert.equal(snapshot.body.units.length, 2);
    assert.equal((await call("/courses/canvas-protected")).body.units.length, 1);
    assert.deepEqual((await call(`/courses/${id}`)).body.units[0].lessons, []);
  } finally {
    db?.close();
    if (child.exitCode === null) { const exited = once(child, "exit"); child.kill(); await exited; }
    await rm(dir, { recursive: true, force: true });
  }
});

const fixture = () => ({ id: "old", created: "2026-01-01", title: "旧课程", units: [
  { id: "u1", title: "原单元一", sourceIds: ["P1"], lessons: [{ id: "l1", title: "知识点一", slides: [] }] },
  { id: "u2", title: "原单元二", sourceIds: ["P2"], lessons: [{ id: "l2", title: "知识点二", slides: [] }] },
], notes: { l1: "笔记" }, study: { l2: { stage: "practice" } }, progress: { l1: { done: true } }, conversations: { l1: [{ content: "问答" }] }, attempts: [{ lesson: "l2" }], lastLesson: "l2", research: { sources: [{ id: "P2", unitIndex: 1 }] }, researchSessions: [{ lesson: "l2", evidence: [{ unitIndex: 1 }] }] });

test("Chapter initialization groups existing knowledge without changing lesson identities or learning state", () => {
  const course = fixture();
  const before = structuredClone(course);
  initializeChapters(course);
  assert.equal(course.structureVersion, 2);
  assert.equal(course.units.length, 1);
  assert.equal(course.units[0].title, "已有内容");
  assert.deepEqual(course.units[0].lessons.map((lesson) => lesson.id), ["l1", "l2"]);
  assert.deepEqual(course.units[0].lessons.map((lesson) => lesson.sourceIds), [["P1"], ["P2"]]);
  for (const key of ["notes", "study", "progress", "conversations", "attempts", "lastLesson"]) assert.deepEqual(course[key], before[key]);
  assert.equal(course.research.sources[0].unitIndex, 0);
  assert.equal(course.research.sources[0].previousUnitIndex, 1);
  const after = structuredClone(course);
  initializeChapters(course);
  assert.deepEqual(course, after);
});

test("Blank courses and named empty chapters do not require model content; Canvas preserves a separate snapshot", () => {
  const course = blankCourse("  博弈论  ");
  assert.equal(course.title, "博弈论");
  assert.deepEqual(course.units, []);
  addChapter(course, "第二章");
  addChapter(course, "第三章");
  assert.notEqual(course.units[0].id, course.units[1].id);
  assert.deepEqual(course.units[0].lessons, []);
  assert.equal(chapterUnit(course, course.units[0].id).title, "第二章");
  for (const title of ["", "  ", "x\n", "x".repeat(161)]) assert.throws(() => blankCourse(title));
  assert.throws(() => chapterUnit(course, "foreign"), (error) => error.status === 404);
  const canvas = { ...fixture(), canvas: { id: "61", files: [] } };
  initializeChapters(canvas);
  addChapter(canvas, "可手工追加");
  assert.equal(canvas.units.length, 2);
  assert.equal(canvas.canvasLearningSnapshot.units.length, 2);
  assert.deepEqual(canvas.notes, { l1: "笔记" });
});
