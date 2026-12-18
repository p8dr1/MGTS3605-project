import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import vm from "node:vm";
import { validatePractice, generatePractice } from "./practice.mjs";
import { reaAction } from "./rea.mjs";

test("课件练习渲染旧公式、标准 LaTeX 和小问，保留输入与非数学文本", async()=>{
  const context=vm.createContext({katex:(await import("katex")).default,
    escapeHTML:v=>String(v).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")});
  vm.runInContext(await readFile(new URL("./public/math-utils.js",import.meta.url),"utf8"),context);
  const source=await readFile(new URL("./public/integration.js",import.meta.url),"utf8");
  vm.runInContext(source.slice(source.indexOf("function quizTextHtml("),source.indexOf("function latestPracticeAttempt(")),context);
  const render=context.quizTextHtml;
  const html=render("劳动供给关系为 (N_a-N_b)/N=[(w_a-w_b)-(r_a-r_b)+(A_a-A_b)]/E。若两城市工资相同");
  assert.equal((html.match(/class="mfrac"/g)||[]).length,2);
  assert.match(html,/quiz-equation/);
  assert.match(html,/<msub>/);
  assert.match(html,/。<\/span>若两城市/);
  assert.match(render("N_a < N_b"),/quiz-inline/);
  assert.match(render("x_i=0.52"),/x_i=0\.52<\/annotation>/);
  for(const value of ["$N_a$","$$x^2$$","\\(x^2\\)","\\[\\frac{1}{2}\\]","\\frac{1}{2}"])
    assert.match(render(value),/class="katex"/);
  assert.equal(render("完成分析。（1）计算。（2）解释。"),"完成分析。<br>（1）计算。<br>（2）解释。");
  for (const value of ["le09.pdf","a_b.pdf","code_name","$10 到 $20","2023 年","$\\invalidcommand{x}$"])
    assert.equal(render(value),value);
  assert.doesNotMatch(render("<script>alert(1)</script> $x^2$"),/<script>/);
});

const questions = () => Array.from({ length: 10 }, (_, i) => i < 8
  ? { type: "choice", question: `选择题${i + 1}：什么是纳什均衡？`, options: ["任何一方单独偏离都不能获益", "收益总和最大", "人人合作", "收益相等"], answer: 0, explanation: "第一步：固定其他人的策略。第二步：比较单方偏离收益；没有获利偏离才是纳什均衡。其余选项均不是定义。", sourceIds: ["P1"], origin: "adapted" }
  : { type: "written", question: `解答题${i + 1}：解释为什么不能把纳什均衡等同于社会最优。`, referenceAnswer: "纳什均衡要求没有有利的单方偏离，社会最优比较整体结果。两者标准不同。", explanation: "第一步列出均衡的单方偏离条件；第二步区分社会福利比较，不可把两者等同。", rubric: ["指出单方偏离条件", "区分社会整体最优"], sourceIds: ["P1"], origin: "adapted" });
const source = { id: "P1", documentId: "doc-ready", fileName: "第二讲.pdf", pageNumber: 2, text: "纳什均衡：固定其他人的策略，任何一方单独改变策略都不能增加收益。纳什均衡并不保证社会最优。" };

test("Practice validates exactly 8 choices and 2 written questions with traceable sources", () => {
  assert.equal(validatePractice({ questions: questions() }, [source]).length, 10);
  for (const mutate of [
    (v) => v.questions.pop(),
    (v) => { v.questions[8].type = "choice"; },
    (v) => { v.questions[0].sourceIds = ["made-up"]; },
    (v) => { v.questions[0].explanation = ""; },
    (v) => { v.questions[8].rubric = []; },
    (v) => { v.questions[0].answer = 5; },
    (v) => { v.questions[0].origin = "original"; v.questions[0].originalQuote = source.text; },
  ]) { const v = { questions: questions() }; mutate(v); assert.throws(() => validatePractice(v, [source])); }
  const original = { questions: questions() };
  original.questions[0] = { ...original.questions[0], question: source.text, originalQuote: source.text, origin: "original" };
  assert.equal(validatePractice(original, [source])[0].origin, "original");
});

test("Insufficient retrieval or invalid generation retains the previous practice", async () => {
  const c = { id: "c", title: "课程", units: [{ title: "本讲", lessons: [{ id: "l", title: "本讲", slides: [], practice: { id: "old" } }] }] };
  let saved = false, modelCalled = false;
  const base = { course: c, lessonId: "l", documentId: "doc", get: () => c, save: () => { saved = true; }, event() {} };
  await assert.rejects(generatePractice({ ...base, retrieve: async () => ({ sources: [] }), llm: async () => { modelCalled = true; } }), /原文/);
  assert.equal(modelCalled, false);
  await assert.rejects(generatePractice({ ...base, retrieve: async () => ({ name: "课件", sources: [source] }), llm: async () => ({ insufficient: true }) }), /不足/);
  assert.equal(c.units[0].lessons[0].practice.id, "old");
  assert.equal(saved, false);
});

test("Multi-document practice carries the lesson chapter and preserves all selected sources", async () => {
  const course = { id: "multi", structureVersion: 2, title: "课程", units: [{ id: "chapter", title: "第二章", lessons: [{ id: "lesson", title: "知识点", slides: [] }] }] };
  let args, saved;
  const result = await generatePractice({ course, lessonId: "lesson", documentIds: ["doc-a", "doc-b"],
    retrieve: async (...value) => { args = value; return { name: "w2.pdf、补充.pdf", sources: [{ ...source, id: "P1", documentId: "doc-a" }, { ...source, id: "P2", documentId: "doc-b" }] }; },
    llm: async () => ({ questions: questions().map((question, index) => ({ ...question, sourceIds: [index % 2 ? "P2" : "P1"] })) }), get: () => structuredClone(course), save: (value) => { saved = value; }, event() {},
  });
  assert.deepEqual(args[1], ["doc-a", "doc-b"]);
  assert.equal(args[3], "chapter");
  assert.deepEqual(result.documentIds, ["doc-a", "doc-b"]);
  assert.equal(saved.units[0].lessons[0].practice.sources.length, 2);
});

test("Background generation preserves concurrent study and notes, but rejects changed lesson content", async () => {
  for (const kind of ["practice", "deepen"]) {
    for (const changed of [false, true]) {
      const course = { id: "background", title: "课程", units: [{ title: "单元", lessons: [{ id: "lesson", title: "讲次", slides: [{ title: "原始内容", bullets: [] }] }] }] };
      let latest = structuredClone(course), saved = false, release, started;
      const ready = new Promise((resolve) => { started = resolve; });
      const llm = () => { started(); return new Promise((resolve) => { release = resolve; }); };
      const deps = { llm, get: () => structuredClone(latest), save: (value) => { latest = value; saved = true; }, event() {} };
      const work = kind === "practice"
        ? generatePractice({ ...deps, course, lessonId: "lesson", documentId: "doc", retrieve: async () => ({ name: "课件", sources: [{ ...source, documentId: "doc" }] }) })
        : reaAction({ ...deps, action: "deepen", c: course, b: { lesson: "lesson" } });
      await ready;
      latest.notes = { lesson: "等待期间的新笔记" };
      latest.study = { lesson: { stage: "test", count: 1, stages: { lecture: true } } };
      if (changed) latest.units[0].lessons[0].slides[0].title = "新版内容";
      const rejected = changed ? assert.rejects(work, (error) => error.status === 409 && /内容已变化/.test(error.message)) : null;
      release(kind === "practice" ? { questions: questions() } : { slides: [{ title: "深入讲解", bullets: [] }] });
      if (changed) { await rejected; assert.equal(saved, false); }
      else {
        await work;
        assert.equal(saved, true);
        assert.equal(latest.notes.lesson, "等待期间的新笔记");
        assert.equal(latest.study.lesson.stage, "test");
        assert.equal(latest.study.lesson.stages.lecture, true);
      }
    }
  }
});

const json = (res, value) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(value)); };

test("Selected PDF practice generation, attempts and self-assessment persist without changing old tests", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "rea-practice-"));
  const calls = [];
  let responseMode = "valid";
  const cloud = http.createServer(async (req, res) => {
    let text = ""; for await (const chunk of req) text += chunk;
    if (req.url.startsWith("/ws-practice/index/retrieve")) {
      calls.push({ kind: "retrieve", query: Object.fromEntries(new URLSearchParams(text)) });
      const parsed = Object.fromEntries(new URL(req.url, "http://localhost").searchParams);
      assert.equal(parsed.IndexId, "index-selected");
      return json(res, { Success: true, Data: { Nodes: responseMode === "empty" ? [] : [{ Text: source.text, Score: 0.9, Metadata: { _id: "chunk-1", pageNumber: 2 } }] } });
    }
    if (req.url === "/chat/completions") {
      const payload = JSON.parse(text);
      calls.push({ kind: "model", payload });
      assert.match(payload.messages[1].content, /当前|本讲|纳什|均衡/);
      const firstSourceId = JSON.parse(payload.messages[1].content).sources[0]?.id || "M1";
      const value = responseMode === "invalid" ? { questions: [] } : { questions: questions().map((question) => ({ ...question, sourceIds: [firstSourceId] })) };
      return json(res, { choices: [{ message: { content: JSON.stringify(value) } }] });
    }
    res.writeHead(404); res.end();
  });
  await new Promise((resolve) => cloud.listen(0, "127.0.0.1", resolve));
  const port = cloud.address().port;
  const child = spawn(process.execPath, ["server.mjs"], { cwd: import.meta.dirname, env: { ...process.env, DATA_DIR: dir, PORT: "18791", LLM_API_KEY: "local-practice-only", LLM_BASE_URL: `http://127.0.0.1:${port}`, ALIBABA_CLOUD_ACCESS_KEY_ID: "local-only", ALIBABA_CLOUD_ACCESS_KEY_SECRET: "local-only", WORKSPACE_ID: "ws-practice", BAILIAN_ENDPOINT: `127.0.0.1:${port}`, BAILIAN_PROTOCOL: "HTTP" }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let output = "";
  child.stderr.on("data", (x) => { output += x; });
  const request = async (url, method = "GET", data) => {
    const r = await fetch("http://127.0.0.1:18791/api" + url, { method, headers: { "Content-Type": "application/json" }, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
    return { status: r.status, data: await r.json() };
  };
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error(output)), 10000);
      child.stdout.on("data", (chunk) => { if (String(chunk).includes("HyperLearn local:")) { clearTimeout(timer); resolve(); } });
      child.once("exit", () => { clearTimeout(timer); reject(Error(output)); });
    });
    const courses = (await request("/courses")).data;
    const c = courses.find((item) => item.title.includes("博弈"));
    const other = courses.find((item) => item.id !== c.id);
    const l = c.units.flatMap((u) => u.lessons).find((item) => item.title.includes("纳什")) || c.units[0].lessons[0];
    const db = new DatabaseSync(path.join(dir, "app.sqlite"));
    try {
      const insert = db.prepare("INSERT INTO pdf_documents(id,course,name,bytes,sha256,provider,status,stage,indexId,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?)");
      for (const [id, owner, status] of [["doc-ready", c.id, "ready"], ["doc-failed", c.id, "failed"], ["doc-other", other.id, "ready"]]) insert.run(id, owner, "第二讲.pdf", 100, id, "aliyun-bailian", status, status, "index-selected", "now", "now");
    } finally { db.close(); }
    const route = `/courses/${c.id}/practice`;
    assert.equal((await request(route, "POST", { lesson: l.id, documentId: "doc-failed" })).status, 409);
    assert.equal((await request(route, "POST", { lesson: l.id, documentId: "doc-other" })).status, 403);
    const generated = await request(route, "POST", { lesson: l.id, documentId: "doc-ready" });
    assert.equal(generated.status, 200, JSON.stringify(generated.data));
    const p = generated.data;
    assert.equal(p.questions.length, 10);
    assert.equal(p.documentId, "doc-ready");
    assert.equal(p.sources[0].pageNumber, 2);
    assert.equal(calls.filter((x) => x.kind === "retrieve").length, 3, "每份 PDF 两次文字检索＋一次独立视觉检索");
    const answers = [...Array(8).fill(0), "我的解答一", "我的解答二"];
    const attemptRoute = `/courses/${c.id}/attempt`;
    assert.equal((await request(attemptRoute, "POST", { lesson: l.id, stage: "practice", practiceId: "stale", answers })).status, 409);
    assert.equal((await request(attemptRoute, "POST", { lesson: l.id, stage: "practice", practiceId: p.id, answers: [...Array(8).fill(0), "", ""] })).status, 400);
    const attempt = (await request(attemptRoute, "POST", { lesson: l.id, stage: "practice", practiceId: p.id, answers })).data;
    assert.equal(attempt.choiceCorrect, 8);
    assert.equal(attempt.score, undefined);
    assert.equal(attempt.results[8].correct, undefined);
    assert.equal(attempt.completed, false);
    assert.equal(attempt.study.stages.practice, false);
    const assessmentRoute = `/courses/${c.id}/practice-self-assessment`;
    assert.equal((await request(assessmentRoute, "POST", { lesson: l.id, practiceId: p.id, attemptId: attempt.id, assessments: [["met"], []] })).status, 400);
    const assessed = await request(assessmentRoute, "POST", { lesson: l.id, practiceId: p.id, attemptId: attempt.id, assessments: [["met", "review"], ["met", "met"]] });
    assert.equal(assessed.status, 200);
    assert.equal(assessed.data.study.stages.practice, true);
    const restored = (await request(`/courses/${c.id}`)).data;
    assert.equal(restored.units.flatMap((unit) => unit.lessons).find((lesson) => lesson.id === l.id).practice.id, p.id);
    assert.equal(restored.attempts.at(-1).results[8].selected, "我的解答一");
    assert.deepEqual(restored.attempts.at(-1).results[8].selfAssessment, ["met", "review"]);
    const testQs = l.quiz.filter((_, i) => i % 2 === 1);
    const tested = await request(attemptRoute, "POST", { lesson: l.id, stage: "test", answers: testQs.map((q) => q.answer) });
    assert.equal(tested.data.score, 100);
    responseMode = "invalid";
    assert.equal((await request(route, "POST", { lesson: l.id, documentId: "doc-ready" })).status, 400);
    assert.equal((await request(`/courses/${c.id}`)).data.units.flatMap((unit) => unit.lessons).find((lesson) => lesson.id === l.id).practice.id, p.id);
    responseMode = "empty";
    const count = calls.filter((x) => x.kind === "model").length;
    assert.equal((await request(route, "POST", { lesson: l.id, documentId: "doc-ready" })).status, 400);
    assert.equal(calls.filter((x) => x.kind === "model").length, count);
    responseMode = "valid";
    const newer = (await request(route, "POST", { lesson: l.id, documentId: "doc-ready" })).data;
    assert.notEqual(newer.id, p.id);
    assert.equal((await request(assessmentRoute, "POST", { lesson: l.id, practiceId: p.id, attemptId: attempt.id, assessments: [["met", "met"], ["met", "met"]] })).status, 409);
  } finally {
    const exited = once(child, "exit"); child.kill(); await exited;
    await new Promise((resolve) => cloud.close(resolve));
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test("Practice UI renders ten complete questions, escaped sources and self-assessment without premature answers", async () => {
  const script = await readFile(new URL("./public/integration.js", import.meta.url), "utf8");
  const practice = { id: "practice", documentName: "<课件>", sources: [{ ...source, text: "<script>not code</script>", visualContext: "邻近上下文 <b>不是 HTML</b>", imageUrls: ["https://images.example.test/figure.png?signature=local-only", "https://user:password@images.example.test/private.png"] }], questions: questions().map((q, i) => ({ ...q, id: `q${i + 1}`, question: `<题${i}>` })) };
  const nodes = { quizBody: { innerHTML: "" }, practiceResult: { innerHTML: "" } };
  const context = vm.createContext({ activeCourse: { attempts: [] }, quizAnswers: [], currentLesson: () => ({ id: "l" }), el: (id) => nodes[id], escapeHTML: (v) => String(v).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"), safeExternalUrl: (value) => { try { const url = new URL(value); return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.toString() : ""; } catch { return ""; } }, button: (label) => `<button>${label}</button>`, renderMathInContainer() {} });
  vm.runInContext(script.slice(script.indexOf("function isCanvasLocalSource("), script.indexOf("function researchSources(")), context);
  vm.runInContext(script.slice(script.indexOf("function practiceSourcesHtml("), script.indexOf("async function submitLessonPractice(")), context);
  context.renderLessonPractice(practice, "");
  assert.equal((nodes.quizBody.innerHTML.match(/<article/g) || []).length, 10);
  assert.equal((nodes.quizBody.innerHTML.match(/<textarea/g) || []).length, 2);
  assert.match(nodes.quizBody.innerHTML, /&lt;script&gt;/);
  assert.match(nodes.quizBody.innerHTML, /百炼 metadata.image_url 绑定图片/);
  assert.match(nodes.quizBody.innerHTML, /对应文字片段/);
  assert.match(nodes.quizBody.innerHTML, /同页／邻近文字上下文/);
  assert.equal((nodes.quizBody.innerHTML.match(/<img /g) || []).length, 10, "每道题只显示同一个无凭据 HTTPS 图片地址");
  assert.doesNotMatch(nodes.quizBody.innerHTML, /<script>|正确答案：|参考答案：|user:password/);
  const results = practice.questions.map((q, i) => ({ ...q, correct: i < 8 ? true : undefined, selected: "test", selfAssessment: null }));
  context.renderLessonPracticeResult({ choiceCorrect: 8, results, completed: false }, practice);
  assert.match(nodes.practiceResult.innerHTML, /选择题答对 8\/8/);
  assert.match(nodes.practiceResult.innerHTML, /参考答案/);
  assert.match(nodes.practiceResult.innerHTML, /未自动评分/);
  assert.equal((nodes.practiceResult.innerHTML.match(/data-practice-assessment=/g) || []).length, 4);
});


test("Practice removes legacy and new slice IDs from every user-facing question field", () => {
  const value = { questions: questions() };
  value.questions[0].question = "根据P1中Figure 13，哪项判断正确？";
  value.questions[0].options = ["P1中的定义", "收益总和最大", "人人合作", "收益相等"];
  value.questions[0].explanation = "依据P1，固定其他人的策略后比较偏离收益。";
  const result = validatePractice(value, [source]);
  assert.equal(result[0].question, "Figure 13，哪项判断正确？");
  assert.equal(result[0].options[0], "定义");
  for (const question of result) {
    for (const field of [question.question, question.explanation, question.referenceAnswer, ...(question.options || []), ...(question.rubric || [])]) {
      if (field) assert.doesNotMatch(field, /P1/);
    }
  }
  assert.deepEqual(result[0].sourceIds, ["P1"], "旧切片引用保留在 sourceIds，不能破坏证据关联");
});

test("Practice rejects generation that leaves any selected document uncited", async () => {
  const course = { id: "coverage", structureVersion: 2, title: "课程", units: [{ id: "unit", title: "单元", lessons: [{ id: "lesson", title: "讲次", slides: [], practice: { id: "old" } }] }] };
  let saved = false;
  await assert.rejects(generatePractice({
    course, lessonId: "lesson", documentIds: ["doc-a", "doc-b"],
    retrieve: async () => ({ name: "a.pdf、b.pdf", sources: [{ ...source, id: "M1", documentId: "doc-a" }, { ...source, id: "M2", documentId: "doc-b" }] }),
    llm: async () => ({ questions: questions().map((question) => ({ ...question, sourceIds: ["M1"] })) }),
    get: () => structuredClone(course), save: () => { saved = true; }, event() {},
  }), /全部所选资料/);
  assert.equal(saved, false);
  assert.equal(course.units[0].lessons[0].practice.id, "old");
});
