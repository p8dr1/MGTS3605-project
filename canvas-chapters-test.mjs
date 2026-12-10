import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import vm from "node:vm";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { createCanvasMaterials } from "./canvas/materials.mjs";
import { initializeChapters, addChapter } from "./chapters.mjs";
import { canvasRoutes } from "./canvas/routes.mjs";

const key = char => char.repeat(64) + ".txt";
function fixture() {
  return { id: "canvas-71", canvas: { id: "71", name: "Canvas", files: [{ id: "12", name: "lecture.txt", cacheKey: key("a") }] },
    title: "Canvas", units: [{ id: "material-12", title: "旧课次", sourceFileId: "12", sourceKey: key("a"), lessons: [
      { id: "material-12", title: "旧知识点", slides: [{ canvasSource: { fileId: "12", excerpt: "原文" } }], deepSlides: [], quiz: [] },
    ] }], notes: { "material-12": "笔记" }, study: { "material-12": { done: true } }, progress: { "material-12": 4 },
    conversations: { "material-12": [{ text: "对话" }] }, attempts: [{ lesson: "material-12", answer: 0 }], lastLesson: "material-12",
    canvasLearning: { version: 1, unavailable: [{ id: "13", reason: "无正文" }] } };
}
function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "canvas-chapters-"));
  fs.mkdirSync(path.join(dir, "canvas", "files"), { recursive: true });
  fs.writeFileSync(path.join(dir, "canvas", "files", key("a")), "旧版原文\n\n这是可信的离线文本正文，用来验证固定资料版本。");
  const db = new DatabaseSync(":memory:");
  const materials = createCanvasMaterials({ db, data: dir, get: () => {}, save: () => {} });
  return { dir, db, materials, cleanup() { db.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

test("Canvas initializes manual chapters without losing lesson IDs, source identity or learning records", () => {
  const course = fixture(), records = structuredClone({ notes: course.notes, study: course.study, progress: course.progress, conversations: course.conversations, attempts: course.attempts });
  initializeChapters(course);
  assert.equal(course.structureVersion, 2);
  assert.equal(course.units[0].lessons[0].id, "material-12");
  assert.equal(course.units[0].lessons[0].sourceFileId, "12");
  assert.equal(course.units[0].lessons[0].sourceKey, key("a"));
  assert.equal(course.canvasLearningSnapshot.units[0].id, "material-12");
  for (const [field, value] of Object.entries(records)) assert.deepEqual(course[field], value);
  const once = structuredClone(course);
  initializeChapters(course);
  assert.deepEqual(course, once);
  addChapter(course, "新章");
  assert.equal(course.units.length, 2);
  assert.equal(course.canvasLearningSnapshot.units.length, 1);
});

test("fixed versions register verified server files, migrate old citations, retain old associations and reject cross-course access", async () => {
  const context = setup();
  try {
    const { materials, dir } = context, course = fixture();
    const [old] = materials.register(course);
    assert.equal(old.sha256, createHash("sha256").update(fs.readFileSync(path.join(dir, "canvas", "files", key("a")))).digest("hex"));
    assert.equal(old.available, true);
    assert.equal(materials.register(course).length, 1);
    assert.equal(course.units[0].lessons[0].slides[0].canvasSource.versionId, old.id);
    initializeChapters(course);
    materials.associate(course, course.units[0].id, [old.id]);
    fs.writeFileSync(path.join(dir, "canvas", "files", key("b")), "更新版原文");
    course.canvas.files = [{ id: "12", name: "lecture.txt", cacheKey: key("b") }];
    const versions = materials.register(course), replacement = versions.find(v => v.id !== old.id);
    assert.ok(replacement.current);
    assert.ok(versions.find(v => v.id === old.id).stale);
    assert.equal(course.units[0].lessons[0].slides[0].canvasSource.versionId, old.id);
    assert.equal(course.units[0].lessons[0].slides[0].canvasSource.stale, true);
    materials.associate(course, course.units[0].id, [replacement.id]);
    assert.equal(materials.list(course, course.units[0].id).length, 2);
    const other = { ...course, id: "canvas-72" };
    assert.throws(() => materials.associate(other, course.units[0].id, [old.id]), { status: 403 });
    await assert.rejects(materials.read(other, old.id), { status: 404 });
    let status, body;
    await materials.serve({ method: "GET" }, { writeHead(code) { status = code; }, end(bytes) { body = bytes; } }, course, old.id);
    assert.equal(status, 200);
    assert.match(body.toString(), /旧版原文/);
    fs.writeFileSync(path.join(dir, "canvas", "files", key("a")), "恶意替换");
    assert.equal(materials.register(course).length, 2);
    assert.equal(materials.list(course).find(v => v.id === old.id).available, false);
    await assert.rejects(materials.serve({ method: "GET" }, {}, course, old.id), { status: 409 });
    assert.deepEqual(materials.list({ id: "normal", units: [] }), []);
  } finally { context.cleanup(); }
});

test("mixed generated and practice-only lessons keep content while source state follows every fixed version", () => {
  const context = setup();
  try {
    const { materials, dir } = context, course = fixture();
    const [old] = materials.register(course);
    initializeChapters(course);
    fs.writeFileSync(path.join(dir, "canvas", "files", key("b")), "当前新版原文");
    course.canvas.files.push({ id: "99", name: "new.txt", cacheKey: key("b") });
    const current = materials.register(course).find(row => row.fileId === "99");
    course.research = { sources: [
      { id: "old-evidence", kind: "canvas", versionId: old.id, text: "固定旧证据" },
      { id: "current-evidence", kind: "canvas", versionId: current.id, text: "固定新证据" },
      { id: "pdf-evidence", kind: "pdf", text: "PDF正文" },
    ] };
    const mixed = { id: "mixed", title: "混合知识点", slides: [{ narration: "不得改写的正文" }], sourceIds: ["old-evidence", "current-evidence", "pdf-evidence"] };
    const practiceOnly = { id: "practice-only", title: "独立练习来源", slides: [], practice: {
      versionIds: [old.id], sources: [{ id: "practice-evidence", kind: "canvas", versionId: old.id, text: "练习原文" }], questions: [{ question: "问题原文" }],
    } };
    const unknown = { id: "unknown", title: "失效版本", slides: [], practice: { versionIds: ["cross-course-or-unknown"] } };
    const fresh = { id: "fresh", title: "仅新版", slides: [], sourceIds: ["current-evidence"] };
    course.units[0].lessons.push(mixed, practiceOnly, unknown, fresh);
    materials.register(course);
    assert.equal(mixed.sourceStale, false);
    assert.equal(practiceOnly.sourceStale, false);
    assert.equal(unknown.sourceStale, true);
    course.canvas.files = course.canvas.files.filter(file => file.id !== "12");
    materials.register(course);
    assert.equal(mixed.sourceStale, true, "one stale source makes the mixed lesson stale even when another source is current");
    assert.equal(practiceOnly.sourceStale, true, "practice versionIds independently participate in staleness");
    assert.equal(fresh.sourceStale, false);
    assert.equal(course.research.sources[0].stale, true);
    assert.equal(course.research.sources[0].available, true, "outdated original remains readable");
    assert.equal(practiceOnly.practice.sources[0].stale, true);
    fs.unlinkSync(path.join(dir, "canvas", "files", key("a")));
    materials.register(course);
    assert.equal(course.research.sources[0].available, false);
    assert.equal(practiceOnly.practice.sources[0].available, false);
    assert.equal(course.research.sources[2].stale, undefined, "non-Canvas sources are untouched");
    assert.equal(mixed.slides[0].narration, "不得改写的正文");
    assert.equal(course.research.sources[0].text, "固定旧证据");
    assert.equal(practiceOnly.practice.questions[0].question, "问题原文");
  } finally { context.cleanup(); }
});

test("unconfirmed legacy citations and missing originals are not upgraded or fabricated", () => {
  const context = setup();
  try {
    const course = fixture();
    delete course.units[0].sourceKey;
    context.materials.register(course);
    const citation = course.units[0].lessons[0].slides[0].canvasSource;
    assert.equal(citation.versionId, undefined);
    assert.equal(citation.available, false);
    assert.match(citation.unavailableReason, /无法确认/);
    course.canvas.files.push({ id: "bad", name: "bad", cacheKey: "../outside" }, { id: "missing", name: "missing", cacheKey: key("c") });
    assert.equal(context.materials.register(course).length, 1);
  } finally { context.cleanup(); }
});

test("symlink cache paths cannot become fixed versions", t => {
  const context = setup();
  try {
    const course = fixture();
    try { fs.symlinkSync(path.join(context.dir, "canvas", "files", key("a")), path.join(context.dir, "canvas", "files", key("c"))); }
    catch (error) { if (["EPERM", "EACCES"].includes(error.code)) return t.skip("当前 Windows 用户无符号链接权限"); throw error; }
    course.canvas.files = [{ id: "13", name: "linked.txt", cacheKey: key("c") }];
    assert.deepEqual(context.materials.register(course), []);
  } finally { context.cleanup(); }
});

test("saveCanvasCourse keeps manual chapters and all records while refreshing automatic snapshot and staleness", () => {
  const context = setup();
  try {
    const { db, materials } = context;
    db.exec("CREATE TABLE courses(id TEXT PRIMARY KEY,body TEXT)");
    const course = fixture();
    materials.register(course);
    initializeChapters(course);
    addChapter(course, "手工章");
    db.prepare("INSERT INTO courses VALUES(?,?)").run(course.id, JSON.stringify(course));
    const original = structuredClone(course);
    const source = fs.readFileSync(new URL("./server.mjs", import.meta.url), "utf8");
    const start = source.indexOf("function saveCanvasCourse("), end = source.indexOf("const handleCanvas =", start);
    assert.ok(start > 0 && end > start);
    const calls = [];
    const fn = vm.runInNewContext(`(${source.slice(start, end).trim()})`, { db, canvasMaterials: materials, structuredClone,
      save(c) { db.prepare("UPDATE courses SET body=? WHERE id=?").run(JSON.stringify(c), c.id); },
      updateTracker: { record(...args) { calls.push(["record", ...args]); }, acknowledge(...args) { calls.push(["ack", ...args]); } } });
    const result = fn({ ...course.canvas, name: "同步课程", files: [] }, { units: [{ id: "new-auto", lessons: [] }], unavailable: [] }, { assignments: [] }, [], false, ["event"]);
    for (const field of ["notes", "study", "progress", "conversations", "attempts", "lastLesson"]) assert.deepEqual(structuredClone(result[field]), original[field]);
    assert.equal(JSON.stringify(result.units.map(u => ({ id: u.id, title: u.title, lessons: u.lessons.map(l => ({ id: l.id, title: l.title })) }))), JSON.stringify(original.units.map(u => ({ id: u.id, title: u.title, lessons: u.lessons.map(l => ({ id: l.id, title: l.title })) }))));
    assert.equal(result.canvasLearningSnapshot.units[0].id, "new-auto");
    assert.equal(result.units[0].lessons[0].slides[0].canvasSource.stale, true);
    assert.equal(calls[0][0], "record");
    assert.equal(calls[1][0], "ack");
  } finally { context.cleanup(); }
});

test("original Canvas directory reads the snapshot instead of manual chapter units", async () => {
  const course = fixture();
  initializeChapters(course);
  course.units[0].title = "手工已有内容";
  const tracker = { get() { return { pending: [] }; } };
  const routes = canvasRoutes({ data: os.tmpdir(), configured: () => false, body: async () => ({ courseId: "71" }),
    send(_res, status, data) { return { status, data }; }, getCourse: () => course, updateTracker: tracker,
    binding: {}, saveCanvasCourse() { throw Error("must not regenerate"); } });
  const result = await routes({ method: "POST", headers: { host: "localhost:12345", "content-type": "application/json" } }, {}, new URL("http://localhost/api/canvas/learning-course"), 12345);
  assert.equal(result.status, 200);
  assert.equal(result.data.units[0].title, "旧课次");
  assert.equal(result.data.units[0].lessonId, "material-12");
  assert.equal(result.data.structureVersion, 2);
  assert.equal(course.units[0].title, "手工已有内容");
});

test("offline materials bridge reads only authorized fixed cache bytes without binding or remote download", async () => {
  const context = setup();
  try {
    const course = fixture(), [version] = context.materials.register(course);
    const snippets = await context.materials.read(course, version.id, "离线正文");
    assert.ok(snippets.length > 0);
    assert.equal(snippets[0].versionId, version.id);
    assert.equal(snippets[0].kind, "canvas");
    assert.ok(snippets.every(entry => entry.url === version.url));
    assert.match(snippets.map(entry => entry.text).join("\n"), /旧版原文|可信的离线/);
    fs.writeFileSync(path.join(context.dir, "canvas", "files", key("b")), Array.from({ length: 20 }, (_, i) => `第${i}段` + "正文".repeat(4000)).join("\n\n"));
    course.canvas.files.push({ id: "99", name: "large.txt", cacheKey: key("b") });
    const large = context.materials.register(course).find(entry => entry.fileId === "99");
    const limited = await context.materials.read(course, large.id, "第19段");
    assert.equal(limited.length, 6);
    assert.ok(limited.every(entry => entry.text.length <= 6000));
    assert.match(limited[0].text, /第19段/);
  } finally { context.cleanup(); }
});
