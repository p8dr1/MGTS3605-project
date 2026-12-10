import { randomUUID } from "node:crypto";

const invalid = (message, status = 400) => Object.assign(new Error(message), { status });
export function chapterTitle(value) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 160 || /[\u0000-\u001f\u007f]/.test(value))
    throw invalid("请填写1至160字的名称，不能包含控制字符");
  return value.trim();
}
export function requireChapterCourse(course) {
  if (!course || !Array.isArray(course.units) || course.units.some(unit => !unit || !Array.isArray(unit.lessons)))
    throw invalid("课程结构无效", 409);
}
export function canvasLearningUnits(course) {
  return course.canvasLearningSnapshot?.units || (course.structureVersion === 2 ? [] : course.units || []);
}
export function snapshotCanvasLearning(course) {
  if (course.canvas && !course.canvasLearningSnapshot && course.structureVersion !== 2) {
    course.canvasLearningSnapshot = structuredClone({ version: 1, units: course.units,
      unavailable: course.canvasLearning?.unavailable || [] });
  }
  return course.canvasLearningSnapshot;
}
export function chapterUnit(course, unitId) {
  requireChapterCourse(course);
  if (course.structureVersion !== 2) throw invalid("请先启用章节组织", 409);
  const unit = course.units.find((item) => item.id === unitId);
  if (!unit) throw invalid("章节不存在", 404);
  return unit;
}
export function blankCourse(title) {
  return { id: randomUUID(), title: chapterTitle(title), description: "手工组织的章节课程", structureVersion: 2, created: new Date().toISOString(), units: [], notes: {}, progress: {}, study: {}, conversations: {}, attempts: [] };
}
export function initializeChapters(course) {
  requireChapterCourse(course);
  if (course.structureVersion === 2) return course;
  snapshotCanvasLearning(course);
  const oldUnits = course.units;
  const lessons = oldUnits.flatMap((unit, index) => unit.lessons.map((lesson) => ({
    ...lesson,
    ...(unit.sourceFileId && !lesson.sourceFileId ? { sourceFileId: unit.sourceFileId } : {}),
    ...(unit.sourceKey && !lesson.sourceKey ? { sourceKey: unit.sourceKey } : {}),
    sourceIds: [...new Set([...(lesson.sourceIds || []), ...(unit.sourceIds || []), ...(course.research?.sources || []).filter((source) => source.unitIndex === index).map((source) => source.id)])],
    previousUnit: { id: unit.id, title: unit.title, index },
  })));
  const unit = { id: randomUUID(), title: "已有内容", description: "原有知识点与资料，学习记录保持不变", lessons, sourceIds: [...new Set(lessons.flatMap((lesson) => lesson.sourceIds || []))] };
  course.previousUnits = oldUnits.map(({ lessons, ...item }) => ({ ...item, lessonIds: lessons.map((lesson) => lesson.id) }));
  course.units = [unit];
  course.structureVersion = 2;
  for (const source of course.research?.sources || []) {
    if (Number.isInteger(source.unitIndex)) source.previousUnitIndex = source.unitIndex;
    source.unitIndex = 0;
  }
  for (const session of course.researchSessions || []) {
    for (const source of session.evidence || []) {
      if (Number.isInteger(source.unitIndex)) source.previousUnitIndex = source.unitIndex;
      source.unitIndex = 0;
    }
  }
  return course;
}
export function addChapter(course, title) {
  requireChapterCourse(course);
  if (course.structureVersion !== 2) throw invalid("请先启用章节组织", 409);
  if (course.units.length >= 100) throw invalid("一门课程最多100章");
  course.units.push({ id: randomUUID(), title: chapterTitle(title), lessons: [], sourceIds: [] });
  return course;
}
