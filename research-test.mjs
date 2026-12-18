import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import {
  answerLearningQuestion,
  makeResearchPlan,
  recordResearchSession,
  reviewEvidence,
  runPlannedCourseResearch,
} from "./research-agent.mjs";

function fixtureCourse() {
  return {
    id: "course-original",
    title: "经济学基础",
    version: 1,
    created: new Date().toISOString(),
    units: [{
      id: "u0",
      title: "边际效用",
      sourceIds: [],
      lessons: [{
        id: "l0",
        title: "边际效用与适用条件",
        slides: [{ title: "边际效用", bullets: ["边际效用描述新增一单位消费带来的效用变化。"], narration: "需要区分一般规律与具体适用条件。", formula: "" }],
        quiz: [],
      }],
    }],
    research: { kind: "disabled", sources: [] },
    progress: {},
    notes: { l0: "原课程笔记" },
  };
}

function crowdedResearchCourse() {
  const course = fixtureCourse();
  const sources = Array.from({ length: 13 }, (_, index) => ({
    id: `P${index + 1}`,
    kind: "pdf",
    title: `旧课件切片 ${index + 1}`,
    fileName: "旧课件.pdf",
    text: "只包含传统理论，没有用户询问的最新研究。",
    chunkId: `old-${index + 1}`,
  }));
  course.structureVersion = 2;
  course.units[0].sourceIds = sources.map((item) => item.id);
  course.units[0].lessons[0].sourceIds = sources.map((item) => item.id);
  course.research.sources = sources;
  return course;
}

const latestWebResult = [{
  title: "2026 年最新研究原文",
  url: "https://example.edu/latest-2026",
  snippet: "2026 年最新研究的方法、实验和结论。",
}];

function latestWebRead() {
  return "2026 年最新研究原文，包含新的方法、实验结果、适用条件与局限。";
}

const searchConfig = {
  enabled: true,
  maxResults: 5,
  maxSources: 6,
  excerptChars: 6000,
};

function planner(messages, json) {
  assert.equal(json, true);
  if (messages[0].content.includes("检索决策器")) {
    return { useWeb: true, reason: "现有证据没有直接覆盖所有关键问题", coverage: "partial", sourceMatch: "indirect" };
  }
  return {
    objective: "核验问题",
    steps: [
      { goal: "直接证据", query: "边际效用 适用条件", category: "direct" },
      { goal: "教材证据", query: "边际效用 教材", category: "conditions" },
      { goal: "相反证据", query: "边际效用 反例", category: "counterpoint" },
    ],
  };
}

function sufficientPlanner(messages, json) {
  if (messages[0].content.includes("检索决策器")) {
    assert.equal(json, true);
    return { useWeb: false, reason: "现有原文直接覆盖全部关键事实", coverage: "sufficient", sourceMatch: "direct" };
  }
  return planner(messages, json);
}

function groundedWriter(messages) {
  assert.match(messages[0].content, /完整教学讲解/);
  assert.match(messages[0].content, /claims 只提炼/);
  const input = JSON.parse(messages.at(-1).content);
  const last = input.evidence.at(-1);
  return {
    answer: `先直接回答：边际效用需要结合适用条件理解 [${last.id}]。\n\n进一步解释：应区分一般规律、具体情境与证据能够支持的结论，不能只保留一句观点摘要。\n\n教学例子：比较新增一单位消费前后的变化，同时检查资料是否真正支持这个解释。`,
    claims: [{ text: "关键结论有资料支持", status: "supported", evidenceIds: [last.id] }],
    gaps: [],
  };
}

test("Chapter research restricts adopted sources and PDF retrieval to the selected knowledge chapter", async () => {
  const course = fixtureCourse();
  course.structureVersion = 2;
  course.units[0].lessons[0].sourceIds = ["P1"];
  course.units[0].sourceIds = ["P1"];
  course.units.push({ id: "other", title: "另一章", sourceIds: ["P2"], lessons: [] });
  course.research.sources = [
    { id: "P1", kind: "pdf", documentId: "doc-one", fileName: "w2.pdf", text: "边际效用需要在条件下分析。" },
    { id: "P2", kind: "pdf", documentId: "doc-two", fileName: "w3.pdf", text: "另一章不应被检索" },
  ];
  let selected;
  const session = await answerLearningQuestion({
    course, lesson: "l0", question: "边际效用条件？", scope: "textbook", config: {}, searchConfig,
    llm: { planner, writer: groundedWriter },
    pdfRetrieve: async (_course, _query, _topK, unitId) => { selected = unitId; return { items: [], warnings: [] }; },
  });
  assert.equal(selected, "u0");
  assert.ok(session.evidence.some((item) => item.documentId === "doc-one"));
  assert.ok(!session.evidence.some((item) => item.documentId === "doc-two"));
});

test("course-only research does not call textbook or web retrieval", async () => {
  let localCalls = 0;
  let pdfCalls = 0;
  let webCalls = 0;
  const session = await answerLearningQuestion({
    course: fixtureCourse(),
    lesson: "l0",
    question: "边际效用是什么？",
    scope: "course",
    action: "ask",
    config: {},
    searchConfig,
    llm: { planner, writer: groundedWriter },
    localRetrieve: () => { localCalls++; return []; },
    pdfRetrieve: () => { pdfCalls++; return { items: [], warnings: [] }; },
    search: () => { webCalls++; return []; },
  });
  assert.equal(localCalls, 0);
  assert.equal(pdfCalls, 0);
  assert.equal(webCalls, 0);
  assert.equal(session.research.usedWeb, false);
  assert.equal(session.claims[0].status, "supported");
  assert.ok(session.research.operations.some((item) => item.type === "retrieve-course"));
});

test("Bailian PDF evidence can satisfy a question without local materials or unnecessary web access", async () => {
  let webCalls = 0;
  let localCalls = 0;
  const session = await answerLearningQuestion({
    course: fixtureCourse(),
    lesson: "l0",
    question: "边际效用",
    scope: "web",
    action: "ask",
    config: {},
    searchConfig,
    llm: { planner: sufficientPlanner, writer: groundedWriter },
    localRetrieve: () => { localCalls++; return [{ id: "local-1", name: "讲义.txt", text: "不应再读取的本地资料" }]; },
    pdfRetrieve: () => ({
      items: [
        { title: "教材.pdf", fileName: "教材.pdf", pageNumber: 12, text: "边际效用的定义与适用条件。", chunkId: "p1" },
        { title: "教材.pdf", fileName: "教材.pdf", pageNumber: 13, text: "边际效用递减成立时需要结合偏好、消费情境与其他条件分析。", chunkId: "p2" },
      ],
      warnings: [],
    }),
    search: () => { webCalls++; return []; },
  });
  assert.equal(webCalls, 0);
  assert.equal(localCalls, 0, "教材范围不得再读取本地课堂资料");
  assert.equal(session.research.usedWeb, false);
  assert.ok(session.evidence.some((item) => item.kind === "pdf"));
  assert.ok(!session.evidence.some((item) => item.kind === "local"));
  assert.ok(!session.research.operations.some((item) => item.type === "retrieve-local"));
  assert.ok(session.research.operations.some((item) => item.detail.includes("证据已足够")));
});

test("source-specific Chinese materials question triggers web search even when related excerpts exist", async () => {
  let webCalls = 0;
  const session = await answerLearningQuestion({
    course: fixtureCourse(),
    lesson: "l0",
    question: "有什么中国的资料，有关737 MAX的local limited master FCC参数？",
    scope: "web",
    action: "ask",
    config: {},
    searchConfig,
    llm: {
      planner: (messages) => messages[0].content.includes("检索决策器")
        ? { useWeb: true, reason: "用户限定来源类型，现有证据仅为间接资料", coverage: "partial", sourceMatch: "indirect" }
        : {
          objective: "寻找中国来源的直接资料",
          steps: [{ goal: "查找中国民航局资料", query: "中国民航局 737 MAX local limited master FCC", category: "direct" }],
        },
      writer: groundedWriter,
    },
    pdfRetrieve: () => ({
      items: [
        { title: "美国说明.pdf", text: "737 MAX local limited master FCC 的相关背景，但不是中国来源。", chunkId: "us-1" },
        { title: "课程资料.pdf", text: "master FCC 的现有课程资料，不能替代中国文件。", chunkId: "us-2" },
      ],
      warnings: [],
    }),
    search: async () => {
      webCalls++;
      return [{ title: "中国民航局公开文件", url: "https://www.caac.gov.cn/example", snippet: "中国民航局公开资料检索结果" }];
    },
    read: async () => "中国民航局公开文件正文，用于核对问题指定的来源范围。",
  });
  assert.ok(webCalls > 0);
  assert.equal(session.research.usedWeb, true);
  assert.equal(session.research.searchExecuted, true);
  assert.ok(session.evidence.some((item) => item.kind === "web" && item.url.includes("caac.gov.cn")));
});

test("evidence-router failure fails open to web search instead of silently skipping it", async () => {
  let webCalls = 0;
  const session = await answerLearningQuestion({
    course: fixtureCourse(),
    lesson: "l0",
    question: "某项临床试验的主要终点是否达到？",
    scope: "web",
    action: "ask",
    config: {},
    searchConfig,
    llm: {
      planner: (messages, json) => {
        if (messages[0].content.includes("检索决策器")) throw new Error("模拟决策器故障");
        return planner(messages, json);
      },
      writer: groundedWriter,
    },
    pdfRetrieve: () => ({ items: [{ title: "背景资料", text: "只介绍临床试验设计，没有结果。", chunkId: "p1" }], warnings: [] }),
    search: async () => {
      webCalls++;
      return [{ title: "试验结果原文", url: "https://example.edu/trial-result", snippet: "主要终点和结果" }];
    },
    read: async () => "试验结果原文，列出主要终点、效应值和统计区间。",
  });
  assert.ok(webCalls > 0);
  assert.equal(session.research.usedWeb, true);
  assert.ok(session.research.operations.some((item) => item.status === "partial" && item.detail.includes("避免漏搜")));
});

test("forced web scope bypasses the automatic evidence-sufficiency decision", async () => {
  let webCalls = 0;
  let routerCalls = 0;
  const session = await answerLearningQuestion({
    course: fixtureCourse(),
    lesson: "l0",
    question: "请再核对这个定义。",
    scope: "web_force",
    action: "ask",
    config: {},
    searchConfig,
    llm: {
      planner: (messages, json) => {
        if (messages[0].content.includes("检索决策器")) routerCalls++;
        return planner(messages, json);
      },
      writer: groundedWriter,
    },
    pdfRetrieve: () => ({ items: [{ title: "教材", text: "已有定义与完整解释。", chunkId: "p1" }], warnings: [] }),
    search: async () => {
      webCalls++;
      return [{ title: "独立参考来源", url: "https://publisher.example/reference", snippet: "独立定义与解释" }];
    },
    read: async () => "独立来源的定义、解释和适用条件。",
  });
  assert.equal(routerCalls, 0);
  assert.ok(webCalls > 0);
  assert.equal(session.research.usedWeb, true);
  assert.equal(session.scope, "web_force");
  assert.ok(session.research.operations.some((item) => item.detail?.includes("用户选择始终联网核查")));
});

test("an unresolved first answer triggers one web fallback and is composed again", async () => {
  let webCalls = 0;
  let writerCalls = 0;
  const session = await answerLearningQuestion({
    course: fixtureCourse(),
    lesson: "l0",
    question: "边际效用的定义是什么？",
    scope: "web",
    action: "ask",
    config: {},
    searchConfig,
    llm: {
      planner: sufficientPlanner,
      writer: (messages) => {
        writerCalls++;
        if (writerCalls === 1) return {
          answer: "现有资料不足，无法确认完整定义。",
          claims: [{ text: "完整定义尚未查清", status: "insufficient", evidenceIds: [] }],
          gaps: ["需要查找直接定义"],
        };
        return groundedWriter(messages);
      },
    },
    pdfRetrieve: () => ({
      items: [
        { title: "教材一.pdf", text: "边际效用描述新增一单位消费带来的效用变化。", chunkId: "p1" },
        { title: "教材二.pdf", text: "边际效用的定义需要结合具体适用条件理解。", chunkId: "p2" },
      ],
      warnings: [],
    }),
    search: async () => {
      webCalls++;
      return [{ title: "经济学教材定义", url: "https://publisher.example/definition", snippet: "边际效用的直接定义与解释" }];
    },
    read: async () => "边际效用的直接定义、适用条件与教学例子。",
  });
  assert.ok(webCalls > 0);
  assert.equal(writerCalls, 2);
  assert.equal(session.research.usedWeb, true);
  assert.equal(session.research.searchExecuted, true);
  assert.match(session.answer, /先直接回答/);
  assert.ok(session.research.operations.some((item) => item.detail?.includes("自动执行一轮联网补搜")));
});

test("fresh web evidence survives a full old-evidence budget in forced web research", async () => {
  const course = crowdedResearchCourse();
  let writerInput;
  const session = await answerLearningQuestion({
    course,
    lesson: "l0",
    question: "2026 年有哪些最新研究？",
    scope: "web_force",
    action: "ask",
    config: {},
    searchConfig,
    llm: {
      planner,
      writer: (messages) => {
        writerInput = JSON.parse(messages.at(-1).content);
        const web = writerInput.evidence.find((item) => item.title === "2026 年最新研究原文");
        assert.ok(web, "本次新网页必须进入写作输入");
        assert.deepEqual(writerInput.retrieval.freshWebEvidenceIds, [web.id]);
        assert.equal(writerInput.retrieval.webSearchExecuted, true);
        return {
          answer: `本次新网页给出了最新方法、实验和适用边界 [${web.id}]。\n\n旧课件只作为理论背景，不能替代最新研究。`,
          claims: [{ text: "最新研究有本次网页支持", status: "supported", evidenceIds: [web.id] }],
          gaps: [],
        };
      },
    },
    pdfRetrieve: () => ({ items: [], warnings: [] }),
    search: async () => latestWebResult,
    read: latestWebRead,
  });
  assert.equal(session.evidence.length, 14);
  assert.equal(session.research.searchExecuted, true);
  assert.equal(session.research.webSearchAttempted, true);
  assert.equal(session.research.webEvidenceIncluded, true);
  assert.equal(session.research.freshWebEvidenceCount, 1);
  assert.equal(session.research.usedWeb, true);
  assert.ok(session.evidence.some((item) => item.title === "2026 年最新研究原文" && item.status === "pending"));
  assert.ok(session.research.operations.some((item) => item.type === "compose" && item.freshWebEvidence === 1));
  recordResearchSession(course, session);
  assert.ok(course.evidenceCenter.some((item) => item.title === "2026 年最新研究原文" && item.status === "pending"));
});

test("automatic web fallback includes fresh web evidence in the second writer call", async () => {
  let writerCalls = 0;
  let secondInput;
  const session = await answerLearningQuestion({
    course: crowdedResearchCourse(),
    lesson: "l0",
    question: "2026 年有哪些最新研究？",
    scope: "web",
    action: "ask",
    config: {},
    searchConfig,
    llm: {
      planner: sufficientPlanner,
      writer: (messages) => {
        writerCalls++;
        if (writerCalls === 1) return {
          answer: "现有资料不足，无法确认最新研究。",
          claims: [{ text: "最新研究尚未覆盖", status: "insufficient", evidenceIds: [] }],
          gaps: ["需要查找最新研究原文"],
        };
        secondInput = JSON.parse(messages.at(-1).content);
        const web = secondInput.evidence.find((item) => item.title === "2026 年最新研究原文");
        assert.ok(web, "自动补搜后的第二次写作必须看到新网页");
        assert.deepEqual(secondInput.retrieval.freshWebEvidenceIds, [web.id]);
        return {
          answer: `补搜原文已经提供了最新研究结论 [${web.id}]。\n\n需要区分这一新证据与旧课件的背景说明。`,
          claims: [{ text: "补搜网页覆盖最新研究", status: "supported", evidenceIds: [web.id] }],
          gaps: [],
        };
      },
    },
    pdfRetrieve: () => ({ items: [], warnings: [] }),
    search: async () => latestWebResult,
    read: latestWebRead,
  });
  assert.equal(writerCalls, 2);
  assert.ok(secondInput.evidence.some((item) => item.kind === "web"));
  assert.equal(session.research.webEvidenceIncluded, true);
  assert.equal(session.research.freshWebEvidenceCount, 1);
  assert.match(session.answer, /补搜原文/);
});

test("fresh textbook evidence is prioritized without invoking an unused web planner", async () => {
  let writerInput;
  const session = await answerLearningQuestion({
    course: crowdedResearchCourse(),
    lesson: "l0",
    question: "新上传课件如何解释这个概念？",
    scope: "textbook",
    action: "ask",
    config: {},
    searchConfig,
    llm: {
      planner: () => { throw new Error("非联网范围不应调用调研规划模型"); },
      writer: (messages) => {
        writerInput = JSON.parse(messages.at(-1).content);
        const pdf = writerInput.evidence.find((item) => item.title === "本次新课件切片");
        assert.ok(pdf, "本次新读取的课件不得被旧来源挤出回答预算");
        return {
          answer: `本次新课件直接解释了问题 [${pdf.id}]。\n\n旧资料只用于补充背景。`,
          claims: [{ text: "新课件提供直接解释", status: "supported", evidenceIds: [pdf.id] }],
          gaps: [],
        };
      },
    },
    pdfRetrieve: () => ({
      items: [{ title: "本次新课件切片", fileName: "新课件.pdf", text: "对问题的直接解释。", chunkId: "fresh-pdf" }],
      warnings: [],
    }),
  });
  assert.ok(writerInput.evidence.some((item) => item.title === "本次新课件切片"));
  assert.equal(session.research.webSearchAttempted, false);
  assert.equal(session.research.webEvidenceIncluded, false);
  assert.equal(session.research.usedWeb, false);
});

test("an attempted search without usable web evidence is not reported as web-grounded", async () => {
  const session = await answerLearningQuestion({
    course: crowdedResearchCourse(),
    lesson: "l0",
    question: "有没有最新研究？",
    scope: "web_force",
    action: "ask",
    config: {},
    searchConfig,
    llm: { planner, writer: groundedWriter },
    pdfRetrieve: () => ({ items: [], warnings: [] }),
    search: async () => [],
  });
  assert.equal(session.research.searchExecuted, true);
  assert.equal(session.research.webSearchAttempted, true);
  assert.equal(session.research.webEvidenceIncluded, false);
  assert.equal(session.research.freshWebEvidenceCount, 0);
  assert.equal(session.research.usedWeb, false);
});

test("research planning falls back and malformed writer JSON gets one bounded retry", async () => {
  let writerCalls = 0;
  const session = await answerLearningQuestion({
    course: fixtureCourse(),
    lesson: "l0",
    question: "请补充最新资料。",
    scope: "web_force",
    action: "ask",
    config: {},
    searchConfig,
    llm: {
      planner: (messages) => {
        if (messages[0].content.includes("调研规划员")) throw new Error("模型未返回有效 JSON，请重试");
        return { useWeb: true, reason: "需要新资料", coverage: "unknown", sourceMatch: "unknown" };
      },
      writer: (messages) => {
        writerCalls++;
        if (writerCalls === 1) throw new Error("模型未返回有效 JSON，请重试或更换支持 JSON 输出的模型");
        return groundedWriter(messages);
      },
    },
    pdfRetrieve: () => ({ items: [], warnings: [] }),
    search: async () => latestWebResult,
    read: latestWebRead,
  });
  assert.equal(writerCalls, 2);
  assert.ok(session.research.operations.some((item) => item.type === "plan" && item.status === "partial"));
  assert.ok(session.research.operations.some((item) => item.type === "compose" && item.status === "partial" && item.detail.includes("重试一次")));
  assert.equal(session.research.webEvidenceIncluded, true);
  assert.match(session.answer, /先直接回答/);
});

test("web research sends only queries, ignores local materials, stores pending evidence, and adoption creates a separate version", async () => {
  const queries = [];
  let localCalls = 0;
  const course = fixtureCourse();
  const session = await answerLearningQuestion({
    course,
    lesson: "l0",
    question: "边际效用有哪些反例？",
    scope: "web",
    action: "counterexample",
    context: "私有板书全文不应直接发送给搜索服务",
    history: [{ role: "user", content: "私有学习对话不应直接发送给搜索服务" }],
    config: {},
    searchConfig,
    llm: { planner, writer: groundedWriter },
    localRetrieve: () => { localCalls++; return [{ id: "private", name: "私有讲义.txt", text: "私有教材全文：边际效用反例。" }]; },
    pdfRetrieve: () => ({ items: [], warnings: [] }),
    search: async (query) => {
      queries.push(query);
      return [
        { title: "大学课程资料", url: "https://example.edu/utility", snippet: "边际效用反例与边界" },
        { title: "教材补充", url: "https://publisher.example/utility", snippet: "边际效用适用条件" },
        { title: "相反观点", url: "https://example.org/counterpoint", snippet: "不同研究观点" },
      ];
    },
    read: async (source) => `公开网页正文：${source.title}，讨论边际效用的反例、条件与不同解释。`,
  });
  assert.ok(queries.length >= 3);
  for (const query of queries) {
    assert.ok(!query.includes("私有板书"));
    assert.ok(!query.includes("私有教材全文"));
    assert.ok(!query.includes("私有学习对话"));
  }
  assert.equal(localCalls, 0, "联网研究也不得先读取本地课堂资料");
  assert.equal(session.research.searchExecuted, true);
  assert.ok(!session.evidence.some((item) => item.kind === "local"));
  assert.ok(session.evidence.some((item) => item.kind === "web" && item.status === "pending"));
  recordResearchSession(course, session);
  const center = course.evidenceCenter.find((item) => item.status === "pending");
  assert.ok(center);
  const saved = [];
  const events = [];
  const result = reviewEvidence(course, center.id, "adopt", (value) => saved.push(value), (...args) => events.push(args));
  assert.notEqual(result.course.id, course.id);
  assert.equal(course.units[0].lessons[0].slides.length, 1);
  assert.equal(course.evidenceCenter.find((item) => item.id === center.id).status, "pending");
  assert.equal(result.course.units[0].lessons[0].slides.length, 2);
  const supplement = result.course.units[0].lessons[0].slides[1];
  const adoptedEvidence = session.evidence.find((item) => item.centerId === center.id);
  const expectedBoardAnswer = session.answer.split(`[${adoptedEvidence.id}]`).join("[R1]");
  assert.equal(supplement.narration, expectedBoardAnswer, "研究补充板书必须保留完整教学讲解");
  assert.ok(supplement.narration.includes("[R1]"), "被采用证据的 E 引用应转换为课程永久 R 编号");
  assert.ok(!supplement.narration.includes(`[${adoptedEvidence.id}]`));
  assert.ok(supplement.narration.includes("\n\n"), "完整讲解的段落不能被观点摘要替换");
  assert.equal(supplement.bullets.length, 1, "观点摘要单独保留，用于证据对应");
  assert.equal(supplement.claims[0].evidenceIds[0], "R1");
  assert.equal(result.course.units[0].sourceIds[0], "R1");
  assert.equal(result.course.evidenceCenter.find((item) => item.id === center.id).status, "adopted");
  assert.equal(result.course.notes.l0, "原课程笔记");
  assert.equal(saved.length, 1);
  assert.equal(events.length, 2);
});

test("fabricated evidence ids are rejected instead of being displayed as citations", async () => {
  await assert.rejects(() => answerLearningQuestion({
    course: fixtureCourse(),
    lesson: "l0",
    question: "边际效用是什么？",
    scope: "course",
    action: "verify",
    config: {},
    searchConfig,
    llm: {
      planner,
      writer: () => ({ answer: "虚构回答 [E999]", claims: [{ text: "虚构观点", status: "supported", evidenceIds: ["E999"] }], gaps: [] }),
    },
    localRetrieve: () => [],
  }), /不存在的证据 E999/);
});

test("planned course research fills evidence gaps with a second search round", async () => {
  const plan = await makeResearchPlan({ topic: "人脸伪造检测", mode: "course", llm: null });
  const queries = [];
  const research = await runPlannedCourseResearch({
    topic: "人脸伪造检测",
    plan,
    config: searchConfig,
    llm: async () => "仅依据真实来源形成的调研报告",
    search: async (query) => {
      queries.push(query);
      if (queries.length === 1) return [{ title: "University Syllabus", url: "https://example.edu/syllabus", snippet: "course syllabus" }];
      if (queries.length <= 3) return [];
      return [{ title: queries.length === 4 ? "Textbook Contents" : "Review", url: `https://publisher.example/${queries.length}`, snippet: "table of contents and chapters" }];
    },
    read: async (source) => `${source.title} 的正文，包含课程主题顺序、教材章节目录与学习目标。`,
  });
  assert.ok(queries.length >= 4);
  assert.equal(research.kind, "independent-planned-web-research");
  assert.equal(research.searchExecuted, true);
  assert.equal(research.sourceContentVerified, true);
  assert.ok(research.sources.some((source) => source.category === "direct"));
  assert.ok(research.sources.some((source) => source.category === "counterpoint"));
  assert.ok(!research.sources.some((source) => ["syllabus", "books"].includes(source.category)));
  assert.ok(research.operations.some((item) => item.detail?.includes("补充检索")));
  assert.equal(research.report, "仅依据真实来源形成的调研报告");
});

test("planned course research accepts general web evidence without syllabus or books", async () => {
  let searchCalls = 0;
  const research = await runPlannedCourseResearch({
    topic: "强化学习基础",
    plan: {
      objective: "依据核心概念、原理和案例建立课程",
      steps: [{ goal: "查找核心概念与应用", query: "强化学习 核心概念 原理 案例", category: "direct" }],
    },
    config: searchConfig,
    llm: null,
    search: async () => {
      searchCalls++;
      return [
        { title: "强化学习核心概念指南", url: "https://example.edu/rl-guide", snippet: "智能体、环境、奖励与策略的核心原理。" },
        { title: "强化学习应用案例", url: "https://example.org/rl-case", snippet: "通过具体案例解释试错学习和奖励设计。" },
        { title: "强化学习适用条件综述", url: "https://example.com/rl-review", snippet: "比较不同方法及其适用边界。" },
      ];
    },
    read: async (source) => `${source.title}的正文，包含核心概念、原理、案例与适用条件。`,
  });
  assert.equal(searchCalls, 1);
  assert.equal(research.plan.steps.length, 1);
  assert.equal(research.sources.length, 3);
  assert.ok(research.sources.every((source) => source.category === "direct"));
  assert.equal(research.sourceContentVerified, true);
  assert.equal(research.status, "completed");
});

test("course generation reports actual research, page-reading and report stages", async () => {
  const updates = [];
  const research = await runPlannedCourseResearch({
    topic: "进度验收",
    plan: { objective: "验证真实阶段", steps: [{ goal: "查找直接资料", query: "progress verification", category: "direct" }] },
    config: searchConfig,
    llm: async () => "真实来源调研报告",
    search: async () => [{ title: "公开资料", url: "https://example.edu/progress", snippet: "直接资料摘要" }],
    read: async () => "公开资料正文，包含课程主题的直接解释。",
    onProgress: (value) => updates.push(value),
  });
  assert.equal(research.status, "completed");
  assert.ok(updates.some((item) => item.phase === "research" && item.stage.includes("首轮网页调研")));
  assert.ok(updates.some((item) => item.stage.includes("正在读取网页原文") && item.detail.includes("1/1")));
  assert.ok(updates.some((item) => item.phase === "report" && item.stage.includes("整理调研报告")));
  assert.ok(updates.some((item) => item.detail.includes("1 个可用来源")));
});

test("learning research UI exposes skills, graph, scope, claim evidence and plan review", async () => {
  const html = await readFile(new URL("./public/index.html", import.meta.url), "utf8");
  const script = await readFile(new URL("./public/research-ui.js", import.meta.url), "utf8");
  for (const id of ["researchScope", "pendingEvidenceCount", "openSkill", "courseMapLink"])
    assert.ok(html.includes(`id="${id}"`));
  assert.ok(html.includes('value="web_force"'));
  assert.ok(script.includes("web_force"));
  assert.ok(script.includes("证据能否直接完整回答"));
  assert.ok(html.includes("查证这段内容"));
  assert.ok(html.includes("补充最新资料"));
  assert.ok(html.includes("寻找相反观点"));
  assert.ok(html.includes("research-ui.js"));
  for (const text of ["renderResearchDetails", "openEvidenceCenter", "采用并另存新版本", "openResearchPlanEditor", "createCourseWithConfirmedPlan", "只允许" ])
    if (text !== "只允许") assert.ok(script.includes(text), text);
  assert.ok(script.includes("target=\"_blank\" rel=\"noopener noreferrer\""));
  assert.ok(script.includes("请至少保留一个包含研究目标和检索式的调研方向"));
  assert.ok(script.includes("不强制要求课程大纲或教材目录"));
  assert.ok(!script.includes("请至少保留一个大学课程大纲和一个教材目录方向"));
});


test("research supplement boards render the full answer and keep claims in a separate disclosure", async () => {
  const integration = await readFile(new URL("./public/integration.js", import.meta.url), "utf8");
  const original = await readFile(new URL("./public/original.js", import.meta.url), "utf8");
  assert.ok(integration.includes("const coherentNarration = fullExplanation || bullets.join"));
  assert.ok(integration.includes("查看观点与证据"));
  assert.ok(integration.includes("researchEvidenceHtml"));
  assert.ok(original.includes("${step.researchEvidenceHtml || \"\"}"));
  assert.ok(original.includes("whitespace-pre-wrap typing-cursor"), "多段完整讲解需要保留换行");
});

test("research supplement prose hides E and R markers while retaining traceable claim evidence", async () => {
  await import("./public/content-utils.js");
  const clean = globalThis.REAContent.cleanResearchNarration;
  const input = "第一段给出结论[E1]，随后解释原因[R16]。\n\n第二段保留完整讲解 [E9][R15]，不删除段落。";
  const output = clean(input);
  assert.equal(output, "第一段给出结论，随后解释原因。\n\n第二段保留完整讲解，不删除段落。");
  assert.ok(!/\[(?:E|R)\d+\]/i.test(output));
  assert.ok(output.includes("\n\n"));
  assert.equal(clean("普通板书保留 [公式索引] 与 R1 参数"), "普通板书保留 [公式索引] 与 R1 参数");

  const integration = await readFile(new URL("./public/integration.js", import.meta.url), "utf8");
  const html = await readFile(new URL("./public/index.html", import.meta.url), "utf8");
  assert.ok(integration.includes("REAContent.cleanResearchNarration(rawExplanation)"));
  assert.ok(integration.includes("evidenceIds.map((id) => `[${escapeHTML(id)}]`)"));
  assert.ok(html.indexOf("/content-utils.js") < html.indexOf("/integration.js"));
});

test("batch adoption creates one version, sequential R sources, merged claims and permanent citations", () => {
  const course = fixtureCourse();
  const session = {
    id: "research-batch",
    lesson: "l0",
    question: "比较两个来源",
    answer: "第一条来源支持共同观点 [E1]。\n\n第二条来源同时支持共同观点与补充条件 [E2]。",
    claims: [
      { text: "共同观点", status: "supported", evidenceIds: ["E1", "E2"] },
      { text: "补充条件", status: "partial", evidenceIds: ["E2"] },
    ],
    evidence: [
      { id: "E1", centerId: "", sourceKey: "source-1", kind: "web", title: "来源一", text: "原文一", url: "https://example.edu/1", status: "pending", verification: "full-text" },
      { id: "E2", centerId: "", sourceKey: "source-2", kind: "web", title: "来源二", text: "原文二", url: "https://example.edu/2", status: "pending", verification: "full-text" },
    ],
  };
  recordResearchSession(course, session);
  const ids = course.evidenceCenter.map((item) => item.id);
  const saved = [];
  const result = reviewEvidence(course, ids, "adopt", (value) => saved.push(value), () => {});
  assert.equal(saved.length, 1, "批量采用只能保存一个新版本");
  assert.equal(result.course.version, 2);
  assert.equal(result.course.versionOf, course.id);
  assert.deepEqual(result.course.research.sources.map((source) => source.id), ["R1", "R2"]);
  assert.equal(result.course.units[0].lessons[0].slides.length, 2, "同一研究回答只追加一个合并板书");
  const supplement = result.course.units[0].lessons[0].slides[1];
  assert.ok(supplement.narration.includes("[R1]"));
  assert.ok(supplement.narration.includes("[R2]"));
  assert.ok(!/\[E[12]\]/.test(supplement.narration));
  assert.deepEqual(supplement.claims.find((claim) => claim.text === "共同观点").evidenceIds, ["R1", "R2"]);
  const secondCenter = course.evidenceCenter.find((item) => item.sourceKey === "source-2");
  const secondSource = result.course.research.sources.find((source) => source.adoptedFrom === secondCenter.id).id;
  assert.deepEqual(supplement.claims.find((claim) => claim.text === "补充条件").evidenceIds, [secondSource]);
  assert.deepEqual([...result.course.units[0].sourceIds].sort(), ["R1", "R2"]);
  assert.ok(result.centers.every((center) => center.status === "adopted"));
  assert.ok(course.evidenceCenter.every((center) => center.status === "pending"), "原课程不得被批量采用修改");
});

test("batch rejection saves once and invalid mixed adoption does not partially save", () => {
  const course = fixtureCourse();
  const session = {
    id: "research-reject",
    lesson: "l0",
    question: "审核两条证据",
    answer: "回答 [E1] [E2]",
    claims: [
      { text: "可支持观点", status: "supported", evidenceIds: ["E1"] },
      { text: "证据不足", status: "insufficient", evidenceIds: ["E2"] },
    ],
    evidence: [
      { id: "E1", sourceKey: "reject-1", kind: "web", title: "可采用", text: "原文", status: "pending" },
      { id: "E2", sourceKey: "reject-2", kind: "web", title: "不可采用", text: "原文", status: "pending" },
    ],
  };
  recordResearchSession(course, session);
  const ids = course.evidenceCenter.map((item) => item.id);
  let saves = 0;
  assert.throws(() => reviewEvidence(course, ids, "adopt", () => { saves++; }, () => {}), /没有可支持观点/);
  assert.equal(saves, 0);
  assert.ok(course.evidenceCenter.every((item) => item.status === "pending"));
  const rejected = reviewEvidence(course, ids, "reject", () => { saves++; }, () => {});
  assert.equal(saves, 1);
  assert.equal(rejected.course.id, course.id);
  assert.ok(rejected.centers.every((item) => item.status === "rejected"));
});

test("home courses collapse complete versionOf chains without relying on unchanged titles", async () => {
  const source = await readFile(new URL("./public/integration.js", import.meta.url), "utf8");
  const start = source.indexOf("function courseVersionGroups");
  const end = source.indexOf("async function refreshCourseList", start);
  const latestCourseVersions = new Function(`${source.slice(start, end)}; return latestCourseVersions;`)();
  const courses = [
    { id: "v3", title: "改名后的当前版本", version: 3, versionOf: "v2", created: "2026-01-03" },
    { id: "root", title: "原课程", version: 1, created: "2026-01-01" },
    { id: "v2", title: "中间版本", version: 2, versionOf: "root", created: "2026-01-02" },
    { id: "other", title: "另一门课程", version: 1, created: "2026-01-04" },
    { id: "orphan", title: "父版本已删除", version: 8, versionOf: "missing", created: "2026-01-05" },
  ];
  const visible = latestCourseVersions(courses);
  assert.deepEqual(visible.map((course) => course.id), ["orphan", "other", "v3"]);
  assert.ok(!visible.some((course) => ["root", "v2"].includes(course.id)));
  const branch = latestCourseVersions([
    { id: "root", version: 1, created: "1" },
    { id: "branch", version: 3, versionOf: "root", created: "3" },
    { id: "older-branch", version: 2, versionOf: "root", created: "4" },
  ]);
  assert.deepEqual(branch.map((course) => course.id), ["branch"], "同一课程的分支也只显示版本号最高的当前版本");
});

test("display patch keeps upload button visible and evidence selection accessible", async () => {
  const html = await readFile(new URL("./public/index.html", import.meta.url), "utf8");
  const integration = await readFile(new URL("./public/integration.js", import.meta.url), "utf8");
  const research = await readFile(new URL("./public/research-ui.js", import.meta.url), "utf8");
  const server = await readFile(new URL("./server.mjs", import.meta.url), "utf8");
  assert.ok(integration.includes("pdf-upload-primary"));
  assert.ok(html.includes(".pdf-upload-primary:hover:not(:disabled)"));
  assert.ok(html.includes(".pdf-upload-primary:disabled"));
  assert.ok(integration.includes("pdf-rebuild-primary"));
  assert.ok(html.includes("background-color: #4f46e5 !important"));
  for (const id of ["courseGenerationProgress", "courseGenerationStage", "courseGenerationStep", "courseGenerationDetail"])
    assert.ok(html.includes(`id="${id}"`));
  assert.equal((html.match(/data-course-generation-step=/g) || []).length, 5);
  for (const text of ["data-evidence-select", "evidenceSelectAll", "adoptSelectedEvidence", "rejectSelectedEvidence", "updateEvidenceSelectionUI", "centerIds: ids", "pollGenerationTask(task, progressId)", "progressId, draftId: draftId || undefined"])
    assert.ok(research.includes(text), text);
  assert.ok(integration.includes("pollCourseGeneration"));
  assert.ok(server.includes("courseGenerationProgress"));
  assert.ok(server.includes('parts[1] === "course-generation"'));
  assert.ok(server.includes("onProgress: (value) => updateCourseGeneration"));
  assert.ok(server.includes("b.centerIds.slice(0, 100)"));
});

test("research chat is escaped once and every formula entry normalizes outer delimiters", async () => {
  const research = await readFile(new URL("./public/research-ui.js", import.meta.url), "utf8");
  const integration = await readFile(new URL("./public/integration.js", import.meta.url), "utf8");
  const original = await readFile(new URL("./public/original.js", import.meta.url), "utf8");
  const math = await readFile(new URL("./public/math-utils.js", import.meta.url), "utf8");
  assert.ok(!research.includes("escapeHTML(session.answer)"), "研究回答不得在进入统一渲染器前重复转义");
  assert.ok(integration.includes("originalFormat(escapeHTML(text))"), "统一渲染器仍须保留 XSS 防护");
  assert.ok(original.includes("$$${REAMath.normalizeFormula(step.formula)}$$"));
  assert.ok(original.includes("$$${REAMath.normalizeFormula(replyObj.formula)}$$"));
  const context = {};
  vm.runInNewContext(math, context);
  for (const [input, expected] of [
    ["$$x < y & z$$", "x < y & z"],
    ["\\(a+b\\)", "a+b"],
    ["\\[c=d\\]", "c=d"],
    ["$e=f$", "e=f"],
    ["$$\\(g=h\\)$$", "g=h"],
  ]) assert.equal(context.REAMath.normalizeFormula(input), expected);
});
