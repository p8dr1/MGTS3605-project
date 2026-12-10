import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { canvasPython, utf8Args } from "./python.mjs";

const cachePattern = /^[a-f0-9]{64}\.[a-z0-9]{1,12}$/;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

export function createCanvasMaterials({ db, data, get, save }) {
  const root = path.resolve(data);
  db.exec(`CREATE TABLE IF NOT EXISTS canvas_material_versions (
    id TEXT PRIMARY KEY, course TEXT NOT NULL, file_id TEXT NOT NULL, cache_key TEXT NOT NULL,
    sha256 TEXT NOT NULL, name TEXT NOT NULL, bytes INTEGER NOT NULL, created TEXT NOT NULL,
    UNIQUE(course,file_id,cache_key,sha256));
    CREATE TABLE IF NOT EXISTS canvas_material_unit_associations (
    course TEXT NOT NULL, unit_id TEXT NOT NULL, version_id TEXT NOT NULL,
    PRIMARY KEY(course,unit_id,version_id));`);
  const rows = db.prepare("SELECT * FROM canvas_material_versions WHERE course=? ORDER BY created,id");
  const lookup = db.prepare("SELECT * FROM canvas_material_versions WHERE course=? AND id=?");
  const associations = db.prepare("SELECT unit_id,version_id FROM canvas_material_unit_associations WHERE course=?");
  const addAssociation = db.prepare("INSERT OR IGNORE INTO canvas_material_unit_associations(course,unit_id,version_id) VALUES(?,?,?)");
  const url = (course, id) => `/api/courses/${encodeURIComponent(course.id)}/canvas-materials/${encodeURIComponent(id)}/file`;
  function courseCheck(course) {
    if (!course || typeof course.id !== "string" || !course.canvas || !Array.isArray(course.canvas.files))
      throw fail("未找到 Canvas 课程", 404);
  }
  // Neither caller-provided paths nor symlinks are accepted. A cache key is not a content hash.
  function original(key, sha) {
    if (!cachePattern.test(key || "")) throw fail("资料缓存标识无效", 409);
    const canvas = path.join(root, "canvas"), directory = path.join(canvas, "files"), file = path.join(directory, key);
    for (const name of [canvas, directory, file]) {
      const st = fs.lstatSync(name);
      if (st.isSymbolicLink() || (name === file ? !st.isFile() : !st.isDirectory())) throw fail("资料路径不可用", 409);
    }
    const base = fs.realpathSync(root);
    if (fs.realpathSync(file) !== path.join(base, "canvas", "files", key)) throw fail("资料路径不可用", 409);
    const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    try {
      const st = fs.fstatSync(fd);
      if (!st.isFile() || st.size > 64 * 1024 ** 2) throw fail("资料超过读取上限", 409);
      const bytes = fs.readFileSync(fd), hash = digest(bytes);
      if (sha && hash !== sha) throw fail("固定版本的原件已改变，不能使用新文件代替", 409);
      return { bytes, sha256: hash, file };
    } finally { fs.closeSync(fd); }
  }
  function verified(row) {
    try { return original(row.cache_key, row.sha256); } catch { return null; }
  }
  function currentFile(course, row, available = Boolean(verified(row))) {
    return available && course.canvas.files.some(f => String(f.id) === row.file_id && f.cacheKey === row.cache_key);
  }
  function publicRow(course, row, links = associations.all(course.id)) {
    const available = Boolean(verified(row));
    const current = currentFile(course, row, available);
    return { id: row.id, versionId: row.id, fileId: row.file_id, name: row.name, fileName: row.name,
      sha256: row.sha256, bytes: row.bytes, created: row.created, kind: "canvas", url: url(course, row.id),
      unitIds: links.filter(link => link.version_id === row.id).map(link => link.unit_id),
      current, stale: !current, available, ...(!available ? { unavailableReason: "固定版本原件缺失或校验失败" } : {}) };
  }
  function register(course) {
    courseCheck(course);
    for (const f of course.canvas.files) {
      if (typeof f.id !== "string" && typeof f.id !== "number") continue;
      let raw;
      try { raw = original(f.cacheKey); } catch { continue; }
      // Never reinterpret an already registered cache slot as a newer fixed version.
      const same = rows.all(course.id).find(row => row.file_id === String(f.id) && row.cache_key === f.cacheKey);
      if (same && same.sha256 !== raw.sha256) continue;
      db.prepare("INSERT OR IGNORE INTO canvas_material_versions(id,course,file_id,cache_key,sha256,name,bytes,created) VALUES(?,?,?,?,?,?,?,?)")
        .run(randomUUID(), course.id, String(f.id), f.cacheKey, raw.sha256, String(f.name || "Canvas资料"), raw.bytes.length, new Date().toISOString());
    }
    const versions = rows.all(course.id);
    const versionMap = new Map(versions.map(row => [row.id, row]));
    const versionState = new Map(versions.map(row => {
      const available = Boolean(verified(row));
      return [row.id, { available, stale: !currentFile(course, row, available) }];
    }));
    const markSource = source => {
      const state = versionState.get(source.versionId) || { available: false, stale: true };
      Object.assign(source, state);
      if (!state.available) source.unavailableReason = "固定版本原件缺失、校验失败或不属于本课程";
      else delete source.unavailableReason;
    };
    const researchSources = new Map((course.research?.sources || []).map(source => [source.id, source]));
    for (const source of researchSources.values())
      if (source.kind === "canvas" || source.provider === "canvas" || source.versionId) markSource(source);
    const migrateUnit = (unit, associateUnit) => {
      for (const lesson of unit.lessons || []) {
        const key = lesson.sourceKey || unit.sourceKey || lesson.previousUnit?.sourceKey;
        const fileId = lesson.sourceFileId || unit.sourceFileId || lesson.previousUnit?.sourceFileId;
        const fixed = versions.find(v => v.cache_key === key && v.file_id === String(fileId));
        if (fixed && associateUnit) addAssociation.run(course.id, unit.id, fixed.id);
        const sources = [...(lesson.slides || []), ...(lesson.deepSlides || [])].map(slide => slide.canvasSource).filter(Boolean);
        for (const source of sources) {
          let row = source.versionId ? versions.find(v => v.id === source.versionId) : null;
          if (!source.versionId) {
            row = versions.find(v => v.file_id === String(source.fileId) && v.cache_key === (source.sourceKey || source.cacheKey || key));
            if (row && verified(row)) source.versionId = row.id;
          }
          const available = Boolean(row && verified(row));
          source.available = available;
          source.stale = !row || !currentFile(course, row);
          if (row) source.url = url(course, row.id);
          else delete source.url;
          if (!available) source.unavailableReason = "无法确认旧引用的固定版本，或原件已缺失；不会以当前文件替代";
          else delete source.unavailableReason;
        }
        const evidenceSources = (lesson.sourceIds || []).map(id => researchSources.get(id)).filter(source => source &&
          (source.kind === "canvas" || source.provider === "canvas" || source.versionId));
        const practiceSources = (lesson.practice?.sources || []).filter(source => source &&
          (source.kind === "canvas" || source.provider === "canvas" || source.versionId));
        for (const source of practiceSources) markSource(source);
        const referencedIds = new Set([
          ...(fixed ? [fixed.id] : []),
          ...sources.map(source => source.versionId).filter(Boolean),
          ...evidenceSources.map(source => source.versionId),
          ...practiceSources.map(source => source.versionId),
          ...(lesson.practice?.versionIds || []),
        ]);
        if (referencedIds.size || fileId || sources.length || evidenceSources.length || practiceSources.length) {
          lesson.sourceStale = [...referencedIds].some(id => !versionState.has(id) || versionState.get(id).stale) ||
            sources.some(source => source.stale) || evidenceSources.some(source => source.stale) || practiceSources.some(source => source.stale);
          if (!referencedIds.size) lesson.sourceStale = true;
          const relevant = [...referencedIds].map(id => versionMap.get(id)).filter(Boolean);
          if (relevant.length) lesson.canvasMaterialVersionId ??= relevant[0].id;
          if (associateUnit) for (const row of relevant) addAssociation.run(course.id, unit.id, row.id);
        }
      }
    };
    for (const unit of course.units || []) migrateUnit(unit, true);
    for (const unit of course.canvasLearningSnapshot?.units || []) migrateUnit(unit, false);
    return list(course);
  }
  function list(course, unitId) {
    if (!course?.canvas) return [];
    courseCheck(course);
    const links = associations.all(course.id);
    if (unitId !== undefined && !(course.units || []).some(u => u.id === unitId)) throw fail("章节不存在", 404);
    return rows.all(course.id).filter(row => unitId === undefined || links.some(link => link.unit_id === unitId && link.version_id === row.id))
      .map(row => publicRow(course, row, links));
  }
  function associate(course, unitId, versionIds) {
    courseCheck(course);
    if (course.structureVersion !== 2 || !(course.units || []).some(u => u.id === unitId)) throw fail("章节不存在", 404);
    if (!Array.isArray(versionIds) || versionIds.length > 500 || versionIds.some(id => typeof id !== "string" || !lookup.get(course.id, id)))
      throw fail("资料版本不属于本课程", 403);
    const transaction = "canvas_associate_" + randomUUID().replaceAll("-", "");
    db.exec(`SAVEPOINT ${transaction}`);
    try {
      for (const id of new Set(versionIds)) addAssociation.run(course.id, unitId, id);
      db.exec(`RELEASE ${transaction}`);
    } catch (error) { db.exec(`ROLLBACK TO ${transaction}; RELEASE ${transaction}`); throw error; }
    return list(course, unitId);
  }
  function required(course, versionId) {
    courseCheck(course);
    const row = typeof versionId === "string" && lookup.get(course.id, versionId);
    if (!row) throw fail("资料版本不属于本课程", 404);
    if (!verified(row)) throw fail("固定版本原件缺失或校验失败，资料不可用", 409);
    return row;
  }
  async function read(course, versionId, query = "") {
    const row = required(course, versionId);
    const interpreter = await canvasPython();
    const result = await new Promise((resolve, reject) => {
      const child = execFile(interpreter, [...utf8Args, path.join(import.meta.dirname, "source.py"), "read-material"], {
        windowsHide: true, env: { ...process.env, DATA_DIR: root, HYPERKNOW_CANVAS_SLOT: "" }, timeout: 125000, maxBuffer: 5e6,
      }, (error, stdout) => {
        if (error) return reject(fail("固定版本资料正文读取失败", 409));
        try { resolve(JSON.parse(stdout)); } catch { reject(fail("固定版本资料正文格式错误", 409)); }
      });
      child.stdin.on("error", () => {});
      child.stdin.end(JSON.stringify({ cacheKey: row.cache_key, sha256: row.sha256, query }));
    });
    // Recheck after the bridge: changed bytes must never become evidence for this version.
    required(course, versionId);
    if (!Array.isArray(result) || result.length > 6 || result.some(entry => !entry || typeof entry.text !== "string" || entry.text.length > 6000 || typeof entry.chunkId !== "string" ||
      (entry.pageNumber !== null && entry.pageNumber !== undefined && (!Number.isInteger(entry.pageNumber) || entry.pageNumber < 1))))
      throw fail("固定版本资料正文格式错误或超过读取预算", 409);
    return result.filter(entry => entry.text.trim()).map(entry => ({
      text: entry.text, pageNumber: entry.pageNumber ?? null, chunkId: `${versionId}:${entry.chunkId}`,
      versionId, fileName: row.name, kind: "canvas", url: url(course, versionId),
    }));
  }
  async function serve(req, res, course, versionId) {
    const row = required(course, versionId), raw = original(row.cache_key, row.sha256);
    const pdf = row.cache_key.endsWith(".pdf");
    res.writeHead(200, { "Content-Type": pdf ? "application/pdf" : "application/octet-stream", "Content-Length": raw.bytes.length,
      "Content-Disposition": `${pdf ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(row.name).replace(/'/g, "%27")}`,
      "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" });
    res.end(req.method === "HEAD" ? undefined : raw.bytes);
  }
  return { register, list, associate, read, serve };
}
