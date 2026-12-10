import { supplements } from "./supplements.mjs";
import fs from "node:fs";
const presets = JSON.parse(
  fs.readFileSync(new URL("./presets.json", import.meta.url), "utf8"),
);
export function sampleCourse(key = "economics") {
  const p = presets[key];
  if (!p) throw new Error("未配置模型，无法生成新主题；请先使用示范课程");
  const course = {
    title: p.title,
    description: "原始示范课，其他单元可按需生成。",
    seedKey: key,
    demo: true,
    defaultUnitId: p.defaultUnitId,
    progress: {},
    notes: {},
    study: {},
    conversations: {},
    attempts: [],
    units: p.units.map((u) => ({
      id: u.id,
      title: u.title,
      description: u.title,
      lessons: [
        {
          id: u.id,
          title: u.title,
          pending: u.id !== p.defaultUnitId,
          originalSteps: u.id === p.defaultUnitId ? p.steps : undefined,
          slides:
            u.id === p.defaultUnitId
              ? p.steps.map((s) => ({
                  title: s.title,
                  bullets: [s.narrative],
                  formula: s.formula || "",
                  narration: s.speech || s.narrative,
                }))
              : [
                  {
                    title: u.title,
                    bullets: [
                      "此单元尚未生成。点击「重生成本单元」，根据课程资料生成完整讲解与练习。",
                    ],
                    formula: "",
                    narration: "此单元尚未生成。",
                  },
                ],
          quiz:
            u.id === p.defaultUnitId
              ? p.quiz.map((q) => ({
                  question: q.q,
                  options: q.options,
                  answer: q.answer,
                  explanation: q.explanation,
                }))
              : [],
        },
      ],
    })),
  };
  for (const u of course.units) {
    const l = u.lessons[0],
      t = supplements[u.id];
    if (!t) continue;
    l.pending = false;
    l.slides = [
      { title: t[0], bullets: [t[1], t[2]], formula: t[10], narration: t[1] },
      { title: "例子与应用", bullets: [t[3]], formula: "", narration: t[3] },
    ];
    l.quiz = [
      { question: t[4], options: t[5], answer: t[6], explanation: t[1] },
      {
        question: t[7],
        options: t[8],
        answer: t[9],
        explanation: t[2] + " " + t[3],
      },
    ];
  }
  return course;
}
