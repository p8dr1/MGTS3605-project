import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { createCoursewareVisuals } from "./courseware-visuals.mjs";
import { coursewareAccept, coursewareKind, needsTextNormalization } from "./courseware-formats.mjs";
import { COURSEWARE_FIGURE_MARKER, cleanEvidenceText, figureSourceLabel, validIntegratedNarration, hasUnanchoredFigureReference, coursewareSourcePointer, anchorFigureReferences } from "./narrative-utils.mjs";

function listen(server) {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

function writeTwoPageTextPdf(filePath, firstText, secondText) {
  const escape = (value) => value.replace(/([\\()])/g, "\\$1");
  const stream = (value) => {
    const lines = [];
    let line = "";
    for (const word of value.split(" ")) {
      if (line && `${line} ${word}`.length > 58) { lines.push(line); line = word; }
      else line = line ? `${line} ${word}` : word;
    }
    if (line) lines.push(line);
    return `BT\n/F1 12 Tf\n72 720 Td\n16 TL\n${lines.map((item) => `(${escape(item)}) Tj\nT*`).join("\n")}\nET`;
  };
  const firstStream = stream(firstText);
  const secondStream = stream(secondText);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 7 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 7 0 R >> >> /Contents 6 0 R >>",
    `<< /Length ${Buffer.byteLength(firstStream)} >>\nstream\n${firstStream}\nendstream`,
    `<< /Length ${Buffer.byteLength(secondStream)} >>\nstream\n${secondStream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  fs.writeFileSync(filePath, pdf, "latin1");
}

function cropReview(context, overrides = {}) {
  const primary = context.textEvidence.find((item) => item.role === "primary") || context.textEvidence[0];
  return {
    identityMatch: true,
    visibleCaption: context.expectedCaption || "课件原图",
    mismatchReason: "",
    visibleObservations: ["最终裁剪中可见 R1 与 C1 及其连接路径"],
    visualReasoning: "根据最终裁剪中的连线和元件相对位置核对连接结构。",
    evidenceConnections: ["当前页资料用于核对分析对象，其他资料只补充适用条件。"],
    knowledgeIntegration: "基于通用电路知识解释连接结构，不把该解释冒充资料原话。",
    explanation: "根据最终裁剪的可见连接路径讲解电路结构，具体参数仍由文字资料给出。",
    uncertainties: ["不能仅凭示意图确定元件数值"],
    lecturePoints: ["先核对图号，再辨认连接路径"],
    sourceTextIds: primary ? [primary.id] : [],
    question: "最终裁剪中的元件如何连接？",
    ...overrides,
  };
}

function fixture(data) {
  fs.mkdirSync(data, { recursive: true });
  const db = new DatabaseSync(path.join(data, "test.sqlite"));
  db.exec(`CREATE TABLE pdf_documents(
    id TEXT PRIMARY KEY,course TEXT,courseKey TEXT,name TEXT,bytes INTEGER,sha256 TEXT,md5 TEXT,
    provider TEXT,status TEXT,stage TEXT,localPath TEXT,sourceFormat TEXT,renderPath TEXT,
    indexPath TEXT,indexName TEXT,indexBytes INTEGER,indexMd5 TEXT,created TEXT,updated TEXT
  )`);
  const canvas = createCanvas(1200, 900);
  const context = canvas.getContext("2d");
  context.fillStyle = "#ffffff"; context.fillRect(0, 0, 1200, 900);
  context.strokeStyle = "#165dff"; context.lineWidth = 12;
  context.strokeRect(120, 100, 560, 350);
  context.fillStyle = "#111827"; context.font = "32px sans-serif";
  context.fillText("R1       C1", 260, 290);
  const image = path.join(data, "电路图.png");
  fs.writeFileSync(image, canvas.toBuffer("image/png"));
  db.prepare("INSERT INTO pdf_documents(id,course,courseKey,name,bytes,sha256,md5,provider,status,stage,localPath,sourceFormat,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run("doc-image", "course-1", "course-1", "电路图.png", fs.statSync(image).size, "image-sha", "image-md5", "aliyun-bailian", "ready", "就绪", image, "png", new Date().toISOString());
  const course = {
    id: "course-1", title: "电路基础", units: [{ title: "单元", sourceIds: ["P1"], lessons: [{
      id: "l0_0", title: "电阻与电容", slides: [{ title: "RC 结构", bullets: ["识别连接关系"], narration: "观察电路" }], quiz: [],
    }] }],
    research: { sources: [{ id: "P1", kind: "pdf", documentId: "doc-image", fileName: "电路图.png", pageNumber: 1, unitIndex: 0, text: "图 1 展示电阻与电容的连接关系。" }] },
  };
  const courses = new Map([["course-1", course]]);
  return {
    db, courses, image,
    get: (id) => courses.get(id),
    save: (value) => courses.set(value.id, value),
    event: () => {},
  };
}

test("courseware router accepts documents, images, code and unknown text candidates but blocks executables and archives", () => {
  for (const name of ["课件.pdf", "幻灯片.pptx", "表格.xlsx", "照片.webp", "笔记.md", "程序.py", "自定义.logic"])
    assert.ok(coursewareAccept(name), name);
  assert.equal(coursewareKind("照片.webp"), "image");
  assert.equal(coursewareKind("程序.py"), "text");
  assert.equal(needsTextNormalization("自定义.logic"), true);
  assert.equal(needsTextNormalization("笔记.md"), false);
  for (const name of ["病毒.exe", "压缩包.zip", "安装包.msi"]) assert.equal(coursewareAccept(name), false);
});

test("vision harness selects and crops a useful figure, filters invented citations and can explicitly skip images", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "hk-visual-test-"));
  const previous = {};
  const env = {
    VISION_API_KEY: "local-test",
    VISION_MODEL: "vision-mock",
    COURSEWARE_VISUALS_AUTO: "true",
    VISION_MAX_PAGES_PER_LESSON: "2",
  };
  for (const [key, value] of Object.entries(env)) { previous[key] = process.env[key]; process.env[key] = value; }
  const state = fixture(data);
  const noisy = "========== C3743 C3744 C3745\nFigure 3. Memory module.# 图像内容分析\n## 可能原因\n- 短路";
  assert.equal(cleanEvidenceText(noisy), "Figure 3. Memory module.");
  assert.equal(figureSourceLabel({ fileName: "维修.pdf", pageNumber: 13, caption: "图 9 烧毁板", evidence: [{ text: "正文没有这张图号" }] }), "《维修.pdf》第 13 页图片");
  assert.equal(figureSourceLabel({ fileName: "维修.pdf", pageNumber: 13, caption: "Figure 3. Memory module", evidence: [{ text: "Figure 3. Memory module." }] }), "《维修.pdf》中的原图 3");
  const componentNarration = `R1 与 C1 的连接需要放在完整电路中判断，先识别节点和电流路径，再结合初始条件分析响应，不能脱离教材条件只看元件名称。\n\n${COURSEWARE_FIGURE_MARKER}\n\n这幅课件原图帮助核对元件位置与连接关系，后续计算仍需使用教材给出的参数，并区分图中能够直接观察的结构与需要推导的电路性质。`;
  assert.equal(validIntegratedNarration(componentNarration), componentNarration, "R1 电阻编号不得被误判为研究来源");
  assert.equal(validIntegratedNarration(componentNarration.replace("R1 与 C1", "[R1] 与 C1")), "", "明确的 [R1] 来源引用仍应被拒绝");
  assert.equal(validIntegratedNarration(componentNarration.replace("R1 与 C1", "R1 认为 C1")), "", "R1 认为等来源句式仍应被拒绝");
  let calls = 0;
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    calls++;
    const text = body.messages[1].content[0].text;
    const context = JSON.parse(text);
    if (!context.cropVerification) {
      assert.equal(context.courseTitle, "电路基础");
      assert.ok(context.visualPolicy);
      assert.match(body.messages[0].content, /跨学科示例，不是类型白名单/);
      if (context.visualPolicy === "courseware-required") assert.match(body.messages[0].content, /必须至少返回一张最佳图片/);
    }
    assert.match(body.messages[1].content[1].image_url.url, /^data:image\/png;base64,/);
    const skip = context.lesson.title.includes("纯文字");
    const result = context.cropVerification
      ? cropReview(context, { sourceTextIds: ["P1", "P999"] })
      : skip ? { insert: false, reason: "文字已足够", figures: [] } : {
      insert: true,
      figures: [{
        caption: "图 1 RC 连接关系", bbox: [100, 100, 850, 800], kind: "diagram", targetSlideIndex: 0,
        teachingRelevance: "把抽象连接关系与板书对应", visibleObservations: ["图中有一个矩形电路框"],
        explanation: "结合 P1，本图用于辨认电阻与电容的连接关系。",
        uncertainties: ["不能仅凭示意图确定元件数值"], lecturePoints: ["先识别节点，再判断连接关系"],
        sourceTextIds: ["P1", "P999"], question: "两个元件之间是什么连接关系？",
      }],
    };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }));
  });
  await listen(server);
  process.env.VISION_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`;
  try {
    const narrativeLlm = async (messages) => {
      if (messages[0].content.includes("工具调度器")) return { useVisual: true };
      return { narration: `先建立电阻与电容连接关系的整体框架，再把电路符号和电流路径放在同一分析过程中。这样，图像不是孤立的元件照片，而是理解电路结构的证据。\n\n${COURSEWARE_FIGURE_MARKER}\n\n这幅课件原图用于核对元件及其连接关系，随后仍需结合教材条件分析时间常数。示意图不能直接给出元件数值，因此后续计算必须保留对参数和初始条件的说明。` };
    };
    // Production pdf_documents uses `course`, not the visual prototype's legacy courseKey.
    // Exercise filename/root-course fallback when older evidence has no documentId.
    delete state.get("course-1").research.sources[0].documentId;
    state.db.prepare("UPDATE pdf_documents SET courseKey=NULL WHERE id='doc-image'").run();
    const visual = createCoursewareVisuals({ ...state, data, config: {}, llm: narrativeLlm, narrativeLlm });
    const result = await visual.enrichCourse("course-1");
    assert.equal(result.inserted, 1);
    const course = state.get("course-1");
    const figure = course.units[0].lessons[0].slides[0].pdfFigure;
    assert.ok(figure);
    assert.equal(figure.fileName, "电路图.png");
    assert.equal(figure.pageNumber, 1);
    assert.equal(figure.sourceLabel, "《电路图.png》中的原图 1");
    assert.equal(figure.identityVerified, true);
    assert.equal(visual.asset(figure.assetId).mime, "image/png");
    assert.ok(visual.asset(figure.assetId).filePath.endsWith(".png"));
    assert.equal(course.units[0].lessons[0].slides[0].narrativeIntegrated, true);
    assert.match(course.units[0].lessons[0].slides[0].narration, /^\S[\s\S]*\[\[COURSEWARE_FIGURE\]\][\s\S]*$/);
    assert.doesNotMatch(course.units[0].lessons[0].slides[0].narration, /P1|图像内容分析/);
    assert.deepEqual(figure.sourceTextIds, ["P1"], "模型虚构的 P999 必须被过滤");
    assert.ok(fs.existsSync(visual.asset(figure.assetId).filePath));
    assert.ok(visual.asset(figure.assetId).bytes > 1000);

    const session = {
      question: "这两个元件怎样连接？", answer: "需要结合电路结构判断。",
      evidence: [{ id: "P1", kind: "pdf", documentId: "doc-image", fileName: "电路图.png", pageNumber: 1, text: "连接关系" }],
      research: { operations: [] },
    };
    const extra = await visual.illustrateResearch({ course, lessonId: "l0_0", session });
    assert.ok(extra);
    assert.equal(extra.mode, "question");
    assert.match(session.visualNarrative, /\[\[COURSEWARE_FIGURE\]\]/);
    assert.doesNotMatch(session.answer, /\[\[COURSEWARE_FIGURE\]\]/);
    assert.match(session.answer, /这幅课件原图/);
    assert.equal(session.research.operations.at(-1).type, "visual");

    const plain = structuredClone(course);
    plain.units[0].lessons[0].id = "plain";
    plain.units[0].lessons[0].title = "纯文字定义";
    plain.units[0].lessons[0].slides[0].pdfFigure = undefined;
    plain.units[0].lessons[0].visualFigures = [];
    state.courses.set("plain", plain);
    const skipped = await visual.enrichCourse("plain", { lessonId: "plain", policy: "courseware-required", force: true });
    assert.equal(skipped.inserted, 0);
    assert.match(skipped.warnings.join("\n"), /必须插入上传课件图片/);
    assert.match(skipped.warnings.join("\n"), /不会用 WebSearch 图片链接代替/);
    const requiredState = state.get("plain");
    assert.equal(requiredState.units[0].lessons[0].visualPolicy, "courseware-required");
    assert.equal(requiredState.units[0].lessons[0].slides[0].pdfFigure, undefined);
    assert.ok(requiredState.units[0].lessons[0].visualDecisions.some((item) => item.status === "failed" && item.sourceLabel === "必须插入上传课件图片"));
    assert.ok(calls >= 3);
  } finally {
    await close(server);
    state.db.close();
    for (const key of Object.keys(env)) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
    delete process.env.VISION_BASE_URL;
    fs.rmSync(data, { recursive: true, force: true });
  }
});


test("missing cloud page numbers recover from unique local text, standalone images and never ambiguous guesses", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "hk-page-recovery-test-"));
  const previous = {};
  const env = {
    VISION_API_KEY: "local-test",
    VISION_MODEL: "vision-page-recovery-mock",
    COURSEWARE_VISUALS_AUTO: "true",
    VISION_MAX_PAGES_PER_LESSON: "2",
    WEB_SEARCH_IMAGES: "false",
  };
  for (const [key, value] of Object.entries(env)) { previous[key] = process.env[key]; process.env[key] = value; }
  previous.VISION_BASE_URL = process.env.VISION_BASE_URL;
  const state = fixture(data);
  const pdfPath = path.join(data, "两页课件.pdf");
  const sharedText = "Shared circuit evidence for both pages.";
  const uniqueText = "Unique second page evidence explains capacitor charging and energy storage in detail.";
  writeTwoPageTextPdf(pdfPath, `${sharedText} Cover and introduction.`, `${sharedText} ${uniqueText}`);
  state.db.prepare("INSERT INTO pdf_documents(id,course,courseKey,name,bytes,sha256,md5,provider,status,stage,localPath,sourceFormat,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run("doc-two-pages", "missing-page-pdf", "missing-page-pdf", "两页课件.pdf", fs.statSync(pdfPath).size, "pdf-sha", "pdf-md5", "aliyun-bailian", "ready", "就绪", pdfPath, "pdf", new Date().toISOString());

  const pdfCourse = structuredClone(state.get("course-1"));
  pdfCourse.id = "missing-page-pdf";
  pdfCourse.units[0].sourceIds = ["P2"];
  pdfCourse.units[0].lessons[0].id = "missing-page-pdf-lesson";
  pdfCourse.research.sources = [{ id: "P2", kind: "pdf", documentId: "doc-two-pages", fileName: "两页课件.pdf", pageNumber: null, unitIndex: 0, text: uniqueText }];
  state.courses.set(pdfCourse.id, pdfCourse);

  const imageCourse = structuredClone(state.get("course-1"));
  imageCourse.id = "missing-page-image";
  imageCourse.units[0].lessons[0].id = "missing-page-image-lesson";
  imageCourse.research.sources[0].pageNumber = null;
  state.courses.set(imageCourse.id, imageCourse);

  const ambiguousCourse = structuredClone(pdfCourse);
  ambiguousCourse.id = "ambiguous-page-pdf";
  ambiguousCourse.units[0].sourceIds = ["P3"];
  ambiguousCourse.units[0].lessons[0].id = "ambiguous-page-pdf-lesson";
  ambiguousCourse.research.sources = [{ ...pdfCourse.research.sources[0], id: "P3", text: sharedText }];
  state.courses.set(ambiguousCourse.id, ambiguousCourse);

  const seenPages = [];
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    const context = JSON.parse(body.messages[1].content[0].text);
    seenPages.push(context.pdfPage);
    const primary = context.textEvidence.find((item) => item.role === "primary");
    assert.equal(primary.pageNumber, context.pdfPage, "恢复后的页码必须同时进入视觉证据上下文");
    const result = context.cropVerification ? cropReview(context) : {
      insert: true,
      figures: [{
        caption: "RC 连接结构", bbox: [100, 100, 850, 800], kind: "diagram", targetSlideIndex: 0,
        teachingRelevance: "核对元件连接结构", visibleObservations: ["图中可见 R1 与 C1"],
        visualReasoning: "模型根据图中连线辨认连接路径。", evidenceConnections: ["与当前页文字证据相互核对。"],
        knowledgeIntegration: "基于通用电路知识解释连接结构。", explanation: "结合当前页资料与可见结构讲解连接关系。",
        uncertainties: [], lecturePoints: ["先辨认连接路径"], sourceTextIds: [primary.id], question: "元件如何连接？",
      }],
    };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }));
  });
  await listen(server);
  process.env.VISION_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`;
  try {
    const narrativeLlm = async () => ({
      narration: `先根据当前页文字资料建立电路结构分析框架，再核对元件标注及其连接路径。图片与文字共同用于辨认分析对象，而不是替代后续参数计算。\n\n${COURSEWARE_FIGURE_MARKER}\n\n这幅课件原图帮助核对 R1 与 C1 的连接关系。基于通用电路知识，可以把辨认后的结构用于后续分析，但具体元件参数仍需由资料另行给出。`,
    });
    const visual = createCoursewareVisuals({ ...state, data, config: {}, llm: narrativeLlm, narrativeLlm });

    const recoveredPdf = await visual.enrichCourse(pdfCourse.id, { lessonId: "missing-page-pdf-lesson", policy: "courseware-required", force: true });
    assert.equal(recoveredPdf.inserted, 1, recoveredPdf.warnings.join("\n"));
    const pdfFigure = state.get(pdfCourse.id).units[0].lessons[0].slides[0].pdfFigure;
    assert.equal(pdfFigure.pageNumber, 2);
    assert.equal(pdfFigure.fileName, "两页课件.pdf");
    assert.ok(visual.asset(pdfFigure.assetId).bytes > 1000);

    const recoveredImage = await visual.enrichCourse(imageCourse.id, { lessonId: "missing-page-image-lesson", policy: "courseware-required", force: true });
    assert.equal(recoveredImage.inserted, 1);
    assert.equal(state.get(imageCourse.id).units[0].lessons[0].slides[0].pdfFigure.pageNumber, 1);
    assert.deepEqual(seenPages, [2, 2, 1, 1], "整页选图与最终裁剪复核必须使用同一物理页");

    const ambiguous = await visual.enrichCourse(ambiguousCourse.id, { lessonId: "ambiguous-page-pdf-lesson", policy: "courseware-required", force: true });
    assert.equal(ambiguous.inserted, 0);
    assert.match(ambiguous.warnings.join("\n"), /同时匹配第 1、2 页，已停止猜测页码/);
    assert.match(ambiguous.warnings.join("\n"), /本地唯一恢复失败/);
    assert.equal(seenPages.length, 4, "页码不唯一时不得再调用视觉模型猜页");
    const decisions = state.get(ambiguousCourse.id).units[0].lessons[0].visualDecisions;
    assert.ok(decisions.some((item) => item.status === "failed" && /页码恢复失败/.test(item.reason)));
  } finally {
    await close(server);
    state.db.close();
    for (const key of Object.keys(env)) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
    if (previous.VISION_BASE_URL === undefined) delete process.env.VISION_BASE_URL; else process.env.VISION_BASE_URL = previous.VISION_BASE_URL;
    fs.rmSync(data, { recursive: true, force: true });
  }
});


test("page recovery handles table reflow, OCR wording variation and out-of-range cloud page metadata", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "hk-page-features-test-"));
  const state = fixture(data);
  const pdf = path.join(data, "复杂版面.pdf");
  writeTwoPageTextPdf(
    pdf,
    "TABLE 1 Characteristics of U.S. State Residents in Low Medium and High Mobilization Rate States Alpha 10 Beta 20 Gamma 30 Delta 40 unique mobilization table values.",
    "Figure 3. Memory module showing severe delamination and warping at the flex cable entry. Unique connector inspection caption.",
  );
  state.db.prepare("INSERT INTO pdf_documents(id,course,courseKey,name,bytes,sha256,md5,provider,status,stage,localPath,sourceFormat,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run("doc-reflow", "course-1", "course-1", "复杂版面.pdf", fs.statSync(pdf).size, "reflow-sha", "reflow-md5", "aliyun-bailian", "ready", "就绪", pdf, "pdf", new Date().toISOString());
  try {
    const visual = createCoursewareVisuals({ ...state, data, config: {}, llm: async () => ({}), narrativeLlm: async () => ({}) });
    const row = state.db.prepare("SELECT * FROM pdf_documents WHERE id='doc-reflow'").get();
    const reordered = "Gamma 30 Delta 40 Beta 20 Alpha 10 TABLE 1 Characteristics of U.S. State Residents in Low Medium and High Mobilization Rate States unique mobilization table values.";
    assert.equal(await visual.resolveSourcePage(row, { pageNumber: null, text: reordered }), 1, "表格换序后仍应由短片段和稀有词唯一定位");
    const ocrVariation = "Memory module shows severe delamination and warping near the flex cable entry. Unique connector inspection caption.";
    assert.equal(await visual.resolveSourcePage(row, { pageNumber: null, text: ocrVariation }), 2, "少量 OCR 措辞差异不得直接导致无页可分析");
    assert.equal(await visual.resolveSourcePage(row, { pageNumber: null, text: "Figure 3. ### unreadable OCR pixels 0O0Il1 ###" }), 2, "唯一图表编号不得被其他 OCR 噪声淹没");
    assert.equal(await visual.resolveSourcePage(row, { pageNumber: null, text: "Figure 3" }), 2, "简短但唯一的图表编号可以独立定位");
    await assert.rejects(visual.resolveSourcePage(row, { pageNumber: null, text: "Table 1 and Figure 3" }), /不能唯一确定/, "指向不同页的多个图表编号不得强行合并");
    await assert.rejects(visual.resolveSourcePage(row, { pageNumber: null, text: "short" }), /太短/, "普通短证据仍不得猜页");
    assert.equal(await visual.resolveSourcePage(row, { pageNumber: 999, text: "Figure 3. Memory module showing severe delamination and warping at the flex cable entry. Unique connector inspection caption." }), 2, "超出总页数的云端页码必须进入本地恢复");
    assert.equal(await visual.resolveSourcePage(row, { pageNumber: 1, text: "valid metadata remains authoritative" }), 1);
  } finally {
    state.db.close();
    fs.rmSync(data, { recursive: true, force: true });
  }
});

test("cross-page and final-crop Table 2 versus Table 8 mismatches are rejected without assets", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "hk-visual-identity-test-"));
  const previous = {};
  const env = {
    VISION_API_KEY: "local-test",
    VISION_MODEL: "vision-identity-mock",
    COURSEWARE_VISUALS_AUTO: "true",
    VISION_MAX_PAGES_PER_LESSON: "1",
    WEB_SEARCH_IMAGES: "false",
  };
  for (const [key, value] of Object.entries(env)) { previous[key] = process.env[key]; process.env[key] = value; }
  previous.VISION_BASE_URL = process.env.VISION_BASE_URL;
  const state = fixture(data);
  const pdf = path.join(data, "跨页表格.pdf");
  writeTwoPageTextPdf(
    pdf,
    "Table 8. Placebo estimates with unrelated standard errors and a different sample specification.",
    "Table 2. Mobilization Effect Estimates by Period and Specification with coefficients and standard errors.",
  );
  state.db.prepare("INSERT INTO pdf_documents(id,course,courseKey,name,bytes,sha256,md5,provider,status,stage,localPath,sourceFormat,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run("doc-table-pages", "course-1", "course-1", "跨页表格.pdf", fs.statSync(pdf).size, "table-pages-sha", "table-pages-md5", "aliyun-bailian", "ready", "就绪", pdf, "pdf", new Date().toISOString());
  const pageCourse = structuredClone(state.get("course-1"));
  pageCourse.id = "wrong-table-page";
  pageCourse.units[0].sourceIds = ["P8"];
  pageCourse.units[0].lessons[0].id = "wrong-table-page-lesson";
  pageCourse.units[0].lessons[0].title = "跨页表格身份";
  pageCourse.research.sources = [{ id: "P8", kind: "pdf", documentId: "doc-table-pages", fileName: "跨页表格.pdf", pageNumber: 1, unitIndex: 0, text: "Table 8. Placebo estimates." }];
  state.courses.set(pageCourse.id, pageCourse);
  const cropCourse = structuredClone(state.get("course-1"));
  cropCourse.id = "wrong-table-crop";
  cropCourse.units[0].lessons[0].id = "wrong-table-crop-lesson";
  cropCourse.units[0].lessons[0].title = "同页串表身份";
  state.courses.set(cropCourse.id, cropCourse);
  let cropReviews = 0;
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    const context = JSON.parse(body.messages[1].content[0].text);
    const result = context.cropVerification ? {
      identityMatch: false,
      visibleCaption: "Table 8. Placebo estimates",
      mismatchReason: "预期 Table 2，但最终裁剪实际为 Table 8",
      visibleObservations: [], explanation: "", sourceTextIds: [],
    } : {
      insert: true,
      figures: [{
        caption: "Table 2. Mobilization Effect Estimates by Period and Specification",
        bbox: [100, 100, 850, 800], kind: "table", targetSlideIndex: 0,
        teachingRelevance: "核对表格身份", visibleObservations: [], explanation: "候选解释",
        sourceTextIds: [context.textEvidence[0].id],
      }],
    };
    if (context.cropVerification) cropReviews++;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }));
  });
  await listen(server);
  process.env.VISION_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`;
  try {
    const narrativeLlm = async () => { throw new Error("身份不匹配时不得进入正文融合"); };
    const visual = createCoursewareVisuals({ ...state, data, config: {}, llm: narrativeLlm, narrativeLlm });
    const pageResult = await visual.enrichCourse(pageCourse.id, { lessonId: "wrong-table-page-lesson", policy: "courseware-required", force: true });
    assert.equal(pageResult.inserted, 0);
    assert.match(pageResult.warnings.join("\n"), /Table 2/);
    assert.match(pageResult.warnings.join("\n"), /只在 PDF 第 2 页找到/);
    assert.match(pageResult.warnings.join("\n"), /已拒绝跨页错图/);
    assert.equal(cropReviews, 0, "页码与表号不一致时不得继续裁剪复核");
    const cropResult = await visual.enrichCourse(cropCourse.id, { lessonId: "wrong-table-crop-lesson", policy: "courseware-required", force: true });
    assert.equal(cropResult.inserted, 0);
    assert.equal(cropReviews, 1);
    assert.match(cropResult.warnings.join("\n"), /最终裁剪身份复核未通过/);
    assert.match(cropResult.warnings.join("\n"), /实际为 Table 8/);
    assert.equal(state.db.prepare("SELECT COUNT(*) AS count FROM visual_assets").get().count, 0, "身份不匹配时不得留下本地图片资产");
    assert.equal(state.get(pageCourse.id).units[0].lessons[0].slides[0].pdfFigure, undefined);
    assert.equal(state.get(cropCourse.id).units[0].lessons[0].slides[0].pdfFigure, undefined);
  } finally {
    await close(server);
    state.db.close();
    for (const key of Object.keys(env)) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
    if (previous.VISION_BASE_URL === undefined) delete process.env.VISION_BASE_URL; else process.env.VISION_BASE_URL = previous.VISION_BASE_URL;
    fs.rmSync(data, { recursive: true, force: true });
  }
});

test("bottom-of-page PDF crops preserve their vertical region and use verified lossless PNG assets", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "hk-visual-bottom-png-test-"));
  const previous = {};
  const env = {
    VISION_API_KEY: "local-test",
    VISION_MODEL: "vision-bottom-png-mock",
    VISION_RENDER_SCALE: "2",
    COURSEWARE_VISUALS_AUTO: "true",
    VISION_MAX_PAGES_PER_LESSON: "1",
    WEB_SEARCH_IMAGES: "false",
  };
  for (const [key, value] of Object.entries(env)) { previous[key] = process.env[key]; process.env[key] = value; }
  previous.VISION_BASE_URL = process.env.VISION_BASE_URL;
  const state = fixture(data);
  const pdf = path.join(data, "页面下部图.pdf");
  writeTwoPageTextPdf(pdf, "Introduction without a figure.", "Figure 10. Bottom chart with visible labels and a caption on the second physical page.");
  state.db.prepare("INSERT INTO pdf_documents(id,course,courseKey,name,bytes,sha256,md5,provider,status,stage,localPath,sourceFormat,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run("doc-bottom", "course-1", "course-1", "页面下部图.pdf", fs.statSync(pdf).size, "bottom-sha", "bottom-md5", "aliyun-bailian", "ready", "就绪", pdf, "pdf", new Date().toISOString());
  const course = structuredClone(state.get("course-1"));
  course.id = "bottom-png";
  course.units[0].sourceIds = ["P10"];
  course.units[0].lessons[0].id = "bottom-png-lesson";
  course.research.sources = [{ id: "P10", kind: "pdf", documentId: "doc-bottom", fileName: "页面下部图.pdf", pageNumber: 2, unitIndex: 0, text: "Figure 10. Bottom chart with visible labels." }];
  state.courses.set(course.id, course);
  let reviewedDimensions = null;
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    const context = JSON.parse(body.messages[1].content[0].text);
    let result;
    if (context.cropVerification) {
      const url = body.messages[1].content[1].image_url.url;
      assert.match(url, /^data:image\/png;base64,/);
      const image = await loadImage(Buffer.from(url.split(",")[1], "base64"));
      reviewedDimensions = [image.width, image.height];
      result = cropReview(context, {
        visibleObservations: ["最终裁剪中可见图 10 的横轴、纵轴与曲线"],
        visualReasoning: "只根据最终裁剪中的坐标轴和曲线走势分析。",
        explanation: "最终裁剪只支持讨论图 10 当前可见的坐标与曲线，不引入其他表数值。",
      });
    } else {
      assert.match(body.messages[1].content[1].image_url.url, /^data:image\/png;base64,/);
      result = { insert: true, figures: [{
        caption: "图 10. Bottom chart", bbox: [100, 850, 900, 980], kind: "chart", targetSlideIndex: 0,
        teachingRelevance: "核对页面下部图形", visibleObservations: ["整页阶段误写 Table 8 standard error 0.01"], explanation: "整页阶段的未核实解释必须被替换", sourceTextIds: ["P10"],
      }] };
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }));
  });
  await listen(server);
  process.env.VISION_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`;
  try {
    const narrativeLlm = async () => ({ narration: `先核对页面下部的图表身份，再根据可见标签说明分析对象，避免把相邻区域误认为目标图。\n\n${COURSEWARE_FIGURE_MARKER}\n\n这幅课件原图已经通过最终裁剪复核，后续解释只使用当前图可见内容，并把其他资料作为独立限制条件。` });
    const visual = createCoursewareVisuals({ ...state, data, config: {}, llm: narrativeLlm, narrativeLlm });
    const result = await visual.enrichCourse(course.id, { lessonId: "bottom-png-lesson", policy: "courseware-required", force: true });
    assert.equal(result.inserted, 1, result.warnings.join("\n"));
    assert.deepEqual(reviewedDimensions, [1004, 231], "页面下部裁剪不得被页面宽度错误截断");
    const figure = state.get(course.id).units[0].lessons[0].slides[0].pdfFigure;
    assert.equal(figure.pageNumber, 2);
    assert.equal(figure.identityVerified, true);
    assert.match(figure.visibleObservations.join("\n"), /图 10/);
    assert.doesNotMatch(`${figure.visibleObservations.join("\n")}\n${figure.explanation}`, /Table 8|0\.01|未核实解释/, "最终正文分析必须来自裁剪复核，不能保留整页阶段的串表数值");
    const asset = visual.asset(figure.assetId);
    assert.equal(asset.mime, "image/png");
    assert.ok(asset.filePath.endsWith(".png"));
    const buffer = fs.readFileSync(asset.filePath);
    assert.equal(buffer.subarray(1, 4).toString("ascii"), "PNG");
    const saved = await loadImage(buffer);
    assert.deepEqual([saved.width, saved.height], reviewedDimensions);
  } finally {
    await close(server);
    state.db.close();
    for (const key of Object.keys(env)) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
    if (previous.VISION_BASE_URL === undefined) delete process.env.VISION_BASE_URL; else process.env.VISION_BASE_URL = previous.VISION_BASE_URL;
    fs.rmSync(data, { recursive: true, force: true });
  }
});

test("web research figures keep vision analysis but persist only original links with natural source attribution", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "hk-web-visual-test-"));
  const previous = {};
  const env = {
    VISION_API_KEY: "local-test",
    VISION_MODEL: "vision-web-mock",
    COURSEWARE_VISUALS_AUTO: "true",
    VISION_MAX_PAGES_PER_LESSON: "3",
    WEB_SEARCH_IMAGES: "true",
    WEB_IMAGE_CANDIDATES_PER_SOURCE: "3",
    WEB_IMAGE_QUALITY_CHECK: "true",
    SEARCH_ALLOW_PRIVATE_URLS: "true",
  };
  for (const [key, value] of Object.entries(env)) { previous[key] = process.env[key]; process.env[key] = value; }
  previous.VISION_BASE_URL = process.env.VISION_BASE_URL;
  const state = fixture(data);
  const course = state.get("course-1");
  const source = {
    id: "S1", kind: "web", title: "RC 电路结构指南", siteName: "开放电路研究中心",
    url: "", content: "开放电路研究中心在本文中指出，RC 电路的时间常数由电阻和电容共同决定。",
    snippet: "RC 电路结构、时间常数与初始条件。", verification: "full-text",
  };
  course.units[0].sourceIds = ["S1"];
  course.research.sources = [source];
  let narrativeCalls = 0;
  const tinyPng = createCanvas(120, 90).toBuffer("image/png");
  const server = http.createServer(async (req, res) => {
    if (req.url === "/tiny-article") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<html><head><title>RC 电路结构指南</title></head><body><figure><img src="/tiny-figure.png" alt="RC 电路结构"><figcaption>低分辨率 RC 结构</figcaption></figure></body></html>`);
      return;
    }
    if (req.url === "/tiny-figure.png") {
      res.writeHead(200, { "Content-Type": "image/png", "Content-Length": tinyPng.length });
      res.end(tinyPng);
      return;
    }
    if (req.url === "/article") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<html><head><title>RC 电路结构指南</title></head><body><figure><img src="/web-figure.png" alt="RC 电路结构"><figcaption>电阻与电容的串联结构</figcaption></figure><img src="/logo.png" alt="logo"></body></html>`);
      return;
    }
    if (req.url === "/web-figure.png") {
      const buffer = fs.readFileSync(state.image);
      res.writeHead(200, { "Content-Type": "image/png", "Content-Length": buffer.length });
      res.end(buffer);
      return;
    }
    if (req.url === "/v1/chat/completions") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      const context = JSON.parse(body.messages[1].content[0].text);
      assert.equal(context.sourceType, "web");
      assert.equal(context.webSource.title, "RC 电路结构指南");
      assert.match(context.textEvidence[0].text, /开放电路研究中心/);
      const result = context.lesson.title.includes("纯文字") ? { insert: false, reason: "纯文字已足够", figures: [] } : {
        insert: true,
        figures: [{
          caption: "RC 串联结构", bbox: [], kind: "diagram", targetSlideIndex: 0,
          teachingRelevance: "把网页中的时间常数解释与具体电路结构对应",
          visibleObservations: ["图中标有 R1 与 C1，并显示二者的连接路径"],
          explanation: "结合网页关于时间常数的说明，该图用于识别 R 与 C 所对应的实际连接结构。",
          uncertainties: ["不能仅凭示意图确定元件数值"], lecturePoints: ["先识别 R 与 C，再分析时间常数"],
          sourceTextIds: [context.textEvidence[0].id, "S999"], question: "图中哪个路径决定充放电过程？",
        }],
      };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }));
      return;
    }
    res.writeHead(404); res.end();
  });
  await listen(server);
  const base = `http://127.0.0.1:${server.address().port}`;
  source.url = `${base}/article`;
  process.env.VISION_BASE_URL = `${base}/v1`;
  try {
    const narrativeLlm = async (messages) => {
      if (messages[0].content.includes("工具调度器")) return { useVisual: true };
      narrativeCalls++;
      const context = JSON.parse(messages[1].content);
      assert.equal(context.figure.sourceType, "web");
      assert.equal(context.figure.sourceTitle, "RC 电路结构指南");
      assert.ok(context.sources.some((item) => item.title === "RC 电路结构指南" && /开放电路研究中心/.test(item.text)));
      return { narration: `开放电路研究中心在《RC 电路结构指南》中指出，时间常数由电阻和电容共同决定。理解这一关系时，需要先识别节点、连接路径和初始条件，而不是只记忆公式。\n\n${COURSEWARE_FIGURE_MARKER}\n\n这幅网页资料原图呈现了电阻与电容的连接结构，使网页中的时间常数解释有了具体对象。读图时仍要区分可见连接关系与未知参数，后续计算必须回到初始条件和实际数值。` };
    };
    const visual = createCoursewareVisuals({ ...state, data, config: {}, llm: narrativeLlm, narrativeLlm });
    const result = await visual.enrichCourse("course-1");
    assert.equal(result.inserted, 1);
    const saved = state.get("course-1");
    const slide = saved.units[0].lessons[0].slides[0];
    const figure = slide.pdfFigure;
    assert.equal(figure.type, "web-figure");
    assert.equal(figure.sourceType, "web");
    assert.equal(figure.pageNumber, null);
    assert.deepEqual(figure.bbox, []);
    assert.equal(figure.sourceLabel, "《RC 电路结构指南》中的网页图片");
    assert.equal(figure.sourceUrl, source.url);
    assert.equal(figure.imageSourceUrl, `${base}/web-figure.png`);
    assert.equal(figure.assetId, undefined);
    assert.equal(figure.assetUrl, undefined);
    assert.equal(state.db.prepare("SELECT COUNT(*) AS count FROM visual_assets WHERE lesson=?").get(saved.units[0].lessons[0].id).count, 0);
    assert.deepEqual(figure.sourceTextIds, ["S1"]);
    assert.match(slide.narration, /开放电路研究中心在《RC 电路结构指南》中指出/);
    assert.doesNotMatch(slide.narration, /S1|S999/);
    assert.equal(slide.narrativeIntegrated, true);

    const session = {
      question: "RC 结构怎样影响时间常数？", answer: "需要同时识别电路结构与元件参数。",
      evidence: [{ id: "E1", kind: "web", title: source.title, url: source.url, text: source.content }],
      research: { operations: [] },
    };
    const extra = await visual.illustrateResearch({ course: saved, lessonId: "l0_0", session });
    assert.equal(extra.sourceType, "web");
    assert.equal(extra.mode, "question");
    assert.equal(extra.imageSourceUrl, `${base}/web-figure.png`);
    assert.equal(extra.assetId, undefined);
    assert.equal(extra.assetUrl, undefined);
    assert.deepEqual(extra.sourceTextIds, ["E1"]);
    assert.match(session.visualNarrative, /\[\[COURSEWARE_FIGURE\]\]/);
    assert.doesNotMatch(session.answer, /\[\[COURSEWARE_FIGURE\]\]/);
    assert.match(session.answer, /这幅网页资料原图/);
    assert.ok(narrativeCalls >= 2);

    const forced = structuredClone(saved);
    forced.id = "web-forced";
    forced.units[0].lessons[0].id = "web-forced-lesson";
    forced.units[0].lessons[0].title = "强制 WebSearch 图片分析";
    forced.units[0].lessons[0].slides = [{ title: "网页结构", bullets: ["识别连接关系"], narration: "结合网页资料分析 RC 结构。" }];
    forced.units[0].lessons[0].visualFigures = [];
    forced.units[0].lessons[0].visualDecisions = [];
    state.courses.set(forced.id, forced);
    const forcedResult = await visual.enrichCourse(forced.id, { lessonId: "web-forced-lesson", policy: "web-required", force: true });
    assert.equal(forcedResult.webAnalyzed, 1);
    assert.equal(forcedResult.inserted, 1);
    const forcedLesson = state.get(forced.id).units[0].lessons[0];
    assert.equal(forcedLesson.visualPolicy, "web-required");
    assert.equal(forcedLesson.slides[0].pdfFigure.imageSourceUrl, `${base}/web-figure.png`);
    assert.equal(forcedLesson.slides[0].pdfFigure.assetId, undefined);
    assert.equal(state.db.prepare("SELECT COUNT(*) AS count FROM visual_assets WHERE lesson=?").get(forcedLesson.id).count, 0);
    assert.ok(forcedLesson.visualDecisions.every((item) => item.sourceType !== "courseware"));
    assert.ok(forcedLesson.visualDecisions.some((item) => item.analysisCompleted && /保存原图链接/.test(item.reason)));

    const tiny = structuredClone(forced);
    tiny.id = "web-tiny";
    tiny.units[0].lessons[0].id = "web-tiny-lesson";
    tiny.units[0].lessons[0].title = "低清网页图片开关";
    tiny.units[0].lessons[0].slides = [{ title: "网页结构", bullets: ["识别连接关系"], narration: "结合网页资料分析 RC 结构。" }];
    tiny.units[0].lessons[0].visualFigures = [];
    tiny.units[0].lessons[0].visualDecisions = [];
    tiny.research.sources[0].url = `${base}/tiny-article`;
    state.courses.set(tiny.id, tiny);
    const rejectedTiny = await visual.enrichCourse(tiny.id, { lessonId: tiny.units[0].lessons[0].id, policy: "web-required", force: true });
    assert.equal(rejectedTiny.webAnalyzed, 0);
    assert.match(rejectedTiny.warnings.join("\n"), /清晰度不足/);
    process.env.WEB_IMAGE_QUALITY_CHECK = "false";
    const permissiveVisual = createCoursewareVisuals({ ...state, data, config: {}, llm: narrativeLlm, narrativeLlm });
    const allowedTiny = await permissiveVisual.enrichCourse(tiny.id, { lessonId: tiny.units[0].lessons[0].id, policy: "web-required", force: true });
    assert.equal(allowedTiny.webAnalyzed, 1);
    assert.equal(allowedTiny.inserted, 1);
    assert.equal(state.get(tiny.id).units[0].lessons[0].slides[0].pdfFigure.imageSourceUrl, `${base}/tiny-figure.png`);
    assert.doesNotMatch(allowedTiny.warnings.join("\n"), /清晰度不足/);

    const plain = structuredClone(saved);
    plain.id = "web-plain";
    plain.units[0].lessons[0].id = "web-plain-lesson";
    plain.units[0].lessons[0].title = "纯文字定义";
    plain.units[0].lessons[0].slides = [{ title: "定义", bullets: ["文字足够"], narration: "纯文字定义" }];
    plain.units[0].lessons[0].visualFigures = [];
    state.courses.set(plain.id, plain);
    const analyzedButSkipped = await visual.enrichCourse(plain.id, { lessonId: "web-plain-lesson", policy: "web-required", force: true });
    assert.equal(analyzedButSkipped.inserted, 0);
    assert.equal(analyzedButSkipped.webAnalyzed, 1);
    assert.doesNotMatch(analyzedButSkipped.warnings.join("\n"), /没有网页候选完成视觉分析/);
    const plainLesson = state.get(plain.id).units[0].lessons[0];
    assert.equal(plainLesson.slides[0].pdfFigure, undefined);
    assert.ok(plainLesson.visualDecisions.some((item) => item.analysisCompleted && item.status === "skipped" && /已完成 WebSearch 图片视觉分析/.test(item.reason)));

    const broken = structuredClone(plain);
    broken.id = "web-broken";
    broken.units[0].lessons[0].id = "web-broken-lesson";
    broken.units[0].lessons[0].title = "网页下载失败";
    broken.research.sources[0].url = `${base}/missing`;
    state.courses.set(broken.id, broken);
    const degraded = await visual.enrichCourse(broken.id, { lessonId: "web-broken-lesson", policy: "web-required", force: true });
    assert.equal(degraded.inserted, 0);
    assert.equal(degraded.webAnalyzed, 0);
    assert.match(degraded.warnings.join("\n"), /必须分析 WebSearch 图片/);
    const brokenLesson = state.get(broken.id).units[0].lessons[0];
    assert.ok(brokenLesson.visualDecisions.some((item) => item.status === "failed" && item.sourceLabel === "必须分析 WebSearch 图片"));
    assert.equal(brokenLesson.slides[0].narration, "纯文字定义");

    const noCourseware = structuredClone(broken);
    noCourseware.id = "required-no-courseware";
    noCourseware.units[0].lessons[0].id = "required-no-courseware-lesson";
    state.courses.set(noCourseware.id, noCourseware);
    const diagnosed = await visual.enrichCourse(noCourseware.id, { lessonId: "required-no-courseware-lesson", policy: "required", force: true });
    const diagnosedCourse = state.get(noCourseware.id);
    assert.equal(diagnosedCourse.visualStatus.examined, 0);
    assert.match(diagnosed.warnings.join("\n"), /新上传课件会在索引后自动关联已有讲次/);
    assert.ok(diagnosedCourse.units[0].lessons[0].visualDecisions.some((item) => item.sourceLabel === "课件证据检查" && item.status === "failed"));
  } finally {
    await close(server);
    state.db.close();
    for (const key of Object.keys(env)) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
    if (previous.VISION_BASE_URL === undefined) delete process.env.VISION_BASE_URL; else process.env.VISION_BASE_URL = previous.VISION_BASE_URL;
    fs.rmSync(data, { recursive: true, force: true });
  }
});


test("bound images, local courseware pages and web candidates have independent analysis budgets", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "hk-visual-independent-budget-test-"));
  const previous = {};
  const env = {
    VISION_API_KEY: "local-test",
    VISION_MODEL: "vision-budget-mock",
    COURSEWARE_VISUALS_AUTO: "true",
    VISION_MAX_PAGES_PER_LESSON: "1",
    VISION_MAX_FIGURES_PER_LESSON: "2",
    VISION_MAX_PAGES_PER_COURSE: "10",
    WEB_SEARCH_IMAGES: "true",
    WEB_IMAGE_CANDIDATES_PER_SOURCE: "1",
    SEARCH_ALLOW_PRIVATE_URLS: "true",
  };
  for (const [key, value] of Object.entries(env)) { previous[key] = process.env[key]; process.env[key] = value; }
  previous.VISION_BASE_URL = process.env.VISION_BASE_URL;
  const state = fixture(data);
  state.db.prepare("INSERT INTO pdf_documents(id,course,courseKey,name,bytes,sha256,md5,provider,status,stage,localPath,sourceFormat,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run("doc-local", "course-1", "course-1", "本地电路图.png", fs.statSync(state.image).size, "local-sha", "local-md5", "aliyun-bailian", "ready", "就绪", state.image, "png", new Date().toISOString());
  const course = state.get("course-1");
  course.units[0].sourceIds = ["M-bound", "M-local", "S1"];
  course.research.sources = [
    { id: "M-bound", kind: "pdf", documentId: "doc-image", fileName: "电路图.png", pageNumber: 1, unitIndex: 0, text: "百炼切片绑定一张 RC 结构图。", imageUrls: [], imageBinding: "bailian.metadata.image_url" },
    { id: "M-local", kind: "pdf", documentId: "doc-local", fileName: "本地电路图.png", pageNumber: 1, unitIndex: 0, text: "本地课件页也包含另一种 RC 结构。", imageUrls: [] },
    { id: "S1", kind: "web", title: "RC 网页图解", url: "", unitIndex: 0, text: "网页提供 RC 电路的另一种结构说明。", snippet: "RC 网页图解" },
  ];
  const analyzedTypes = [];
  const server = http.createServer(async (req, res) => {
    if (["/bound.png", "/web.png"].includes(req.url)) {
      const buffer = fs.readFileSync(state.image);
      res.writeHead(200, { "Content-Type": "image/png", "Content-Length": buffer.length });
      res.end(buffer);
      return;
    }
    if (req.url === "/article") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end('<html><head><title>RC 网页图解</title></head><body><figure><img src="/web.png" alt="RC 结构"><figcaption>RC 网页结构</figcaption></figure></body></html>');
      return;
    }
    if (req.url === "/v1/chat/completions") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      const context = JSON.parse(body.messages[1].content[0].text);
      analyzedTypes.push(context.sourceType);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ insert: false, reason: "本测试只验证分析机会，不插图", figures: [] }) } }] }));
      return;
    }
    res.writeHead(404); res.end();
  });
  await listen(server);
  const base = `http://127.0.0.1:${server.address().port}`;
  course.research.sources[0].imageUrls = [`${base}/bound.png`];
  course.research.sources[2].url = `${base}/article`;
  process.env.VISION_BASE_URL = `${base}/v1`;
  try {
    const visual = createCoursewareVisuals({ ...state, data, config: {}, llm: async () => ({ useVisual: true }), narrativeLlm: async () => ({}) });
    const result = await visual.enrichCourse("course-1");
    assert.equal(result.inserted, 0);
    assert.equal(result.boundExamined, 1, "百炼绑定图获得一次分析机会");
    assert.equal(result.coursewareExamined, 1, "绑定图达到页数预算后，本地页面仍获得一次分析机会");
    assert.equal(result.webExamined, 1, "课件达到页数预算后，网页候选仍获得一次分析机会");
    assert.equal(result.webAnalyzed, 1);
    assert.equal(result.examined, 3);
    assert.deepEqual(new Set(analyzedTypes), new Set(["bailian-courseware", "courseware", "web"]));
    const saved = state.get("course-1");
    assert.equal(saved.visualStatus.boundExamined, 1);
    assert.equal(saved.visualStatus.coursewareExamined, 1);
    assert.equal(saved.visualStatus.webExamined, 1);
    assert.ok(saved.units[0].lessons[0].visualDecisions.filter((item) => item.status === "skipped").length >= 3);
  } finally {
    await close(server);
    state.db.close();
    for (const key of Object.keys(env)) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
    if (previous.VISION_BASE_URL === undefined) delete process.env.VISION_BASE_URL; else process.env.VISION_BASE_URL = previous.VISION_BASE_URL;
    fs.rmSync(data, { recursive: true, force: true });
  }
});


test("vision independently interprets pixels with other courseware passages and Web Search evidence", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "hk-visual-cross-source-test-"));
  const previous = {};
  const env = {
    VISION_API_KEY: "local-test",
    VISION_MODEL: "vision-cross-source-mock",
    COURSEWARE_VISUALS_AUTO: "true",
    VISION_MAX_PAGES_PER_LESSON: "1",
    WEB_SEARCH_IMAGES: "false",
  };
  for (const [key, value] of Object.entries(env)) { previous[key] = process.env[key]; process.env[key] = value; }
  previous.VISION_BASE_URL = process.env.VISION_BASE_URL;
  const state = fixture(data);
  const course = state.get("course-1");
  course.units[0].sourceIds = ["P1", "P2", "S1"];
  course.research.sources.push(
    { id: "P2", kind: "pdf", documentId: "doc-image", fileName: "电路图.png", pageNumber: 2, unitIndex: 0, text: "教材另一页说明：时间常数还需要结合初始条件和元件参数分析。" },
    { id: "S1", kind: "web", title: "RC 电路补充资料", url: "https://example.edu/rc", unitIndex: 0, content: "Web Search 资料指出，识别节点和连接路径是分析换路过程的前提。" },
  );
  let sawCrossSourceContext = false;
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    const context = JSON.parse(body.messages[1].content[0].text);
    const roles = new Map(context.textEvidence.map((item) => [item.id, item.role]));
    assert.equal(roles.get("P1"), "primary");
    assert.equal(roles.get("P2"), "related");
    assert.equal(roles.get("S1"), "related");
    assert.ok(context.textEvidence.some((item) => item.id === "P2" && /初始条件/.test(item.text)));
    assert.ok(context.textEvidence.some((item) => item.id === "S1" && /Web Search/.test(item.text)));
    if (!context.cropVerification) {
      assert.match(body.messages[0].content, /不能只是复述图注/);
      assert.match(body.messages[0].content, /模型已有的通用学科知识/);
    } else {
      assert.match(body.messages[0].content, /不得从 textEvidence、讲次或其他表搬入任何标准误/);
    }
    sawCrossSourceContext = true;
    const result = context.cropVerification ? cropReview(context, {
      visualReasoning: "从最终裁剪的连线和元件相对位置辨认连接路径，而不是只复述图注。",
      evidenceConnections: ["教材另一页关于初始条件的说明限制了仅凭结构图能够得出的结论。", "Web Search 资料关于节点识别的说明与图中可见路径相互补充。"],
      knowledgeIntegration: "基于通用电路知识解释连接结构，这是模型分析而非资料原话。",
      sourceTextIds: ["P1", "P2", "S1"],
    }) : {
      insert: true,
      figures: [{
        caption: "RC 连接结构", bbox: [100, 100, 850, 800], kind: "diagram", targetSlideIndex: 0,
        teachingRelevance: "把直接读图与电路分析条件相连",
        visibleObservations: ["R1 与 C1 标注位于同一连线框内"],
        visualReasoning: "从图中连线和元件相对位置可辨认分析对象及其连接路径，而不是只复述图注。",
        evidenceConnections: ["教材另一页关于初始条件的说明限制了仅凭结构图能够得出的结论。", "Web Search 资料关于节点识别的说明与图中可见路径相互补充。"],
        knowledgeIntegration: "基于通用电路知识，可把该连接结构作为后续列写换路方程的对象；这是模型分析，不是资料原话。",
        explanation: "综合可见连接路径、教材条件和网页说明，先确定电路结构，再讨论参数及初始条件。",
        uncertainties: ["不能仅凭图片确认元件数值"], lecturePoints: ["先读连接路径，再结合资料条件"],
        sourceTextIds: ["P1", "P2", "S1"], question: "哪些条件不能由结构图直接给出？",
      }],
    };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }));
  });
  await listen(server);
  process.env.VISION_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`;
  try {
    const narrativeLlm = async (messages) => {
      const context = JSON.parse(messages[1].content);
      assert.match(context.figure.modelVisualReasoning, /连线/);
      assert.equal(context.figure.crossSourceConnections.length, 2);
      assert.match(context.figure.generalKnowledgeIntegration, /通用电路知识/);
      return { narration: `先从图中的元件标注和连接路径确定分析对象，再把这一直接观察同教材对初始条件的限制结合起来。网页资料对节点识别的说明进一步解释了为什么读图是后续分析的起点。\n\n${COURSEWARE_FIGURE_MARKER}\n\n这幅课件原图不仅用于复述资料图注，也用于核对模型辨认出的连接关系。基于通用电路知识，可以把辨认后的结构作为列写换路方程的对象，但元件数值和初始状态仍须由资料另行给出。` };
    };
    const visual = createCoursewareVisuals({ ...state, data, config: {}, llm: narrativeLlm, narrativeLlm });
    const result = await visual.enrichCourse(course.id);
    assert.equal(result.inserted, 1);
    assert.equal(sawCrossSourceContext, true);
    const saved = state.get(course.id);
    const figure = saved.units[0].lessons[0].slides[0].pdfFigure;
    assert.match(figure.visualReasoning, /不是只复述图注/);
    assert.equal(figure.evidenceConnections.length, 2);
    assert.match(figure.knowledgeIntegration, /模型分析/);
    assert.deepEqual(figure.sourceTextIds, ["P1", "P2", "S1"]);
    assert.equal(figure.sourceExcerpts.length, 3);
  } finally {
    await close(server);
    state.db.close();
    for (const key of Object.keys(env)) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
    if (previous.VISION_BASE_URL === undefined) delete process.env.VISION_BASE_URL; else process.env.VISION_BASE_URL = previous.VISION_BASE_URL;
    fs.rmSync(data, { recursive: true, force: true });
  }
});

test("a selected figure remains attached when narrative fusion fails and invalid crops are diagnosed", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "hk-visual-attachment-test-"));
  const previous = {};
  const env = {
    VISION_API_KEY: "local-test",
    VISION_MODEL: "vision-attachment-mock",
    COURSEWARE_VISUALS_AUTO: "true",
    VISION_MAX_PAGES_PER_LESSON: "1",
    WEB_SEARCH_IMAGES: "false",
  };
  for (const [key, value] of Object.entries(env)) { previous[key] = process.env[key]; process.env[key] = value; }
  previous.VISION_BASE_URL = process.env.VISION_BASE_URL;
  const state = fixture(data);
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    const context = JSON.parse(body.messages[1].content[0].text);
    const invalid = context.lesson.title.includes("无效裁剪");
    const result = context.cropVerification ? cropReview(context) : {
      insert: true,
      figures: [{
        caption: "RC 结构", bbox: invalid ? [0, 0, 1000, 1000] : [100, 100, 850, 800],
        kind: "diagram", targetSlideIndex: 0, teachingRelevance: "核对连接结构",
        visibleObservations: ["可见 R1 与 C1"], visualReasoning: "模型根据可见连线核对结构。",
        evidenceConnections: ["与教材连接关系说明相互核对。"], knowledgeIntegration: "通用电路知识用于解释分析对象。",
        explanation: "结合教材原文与图中结构辨认连接关系。", uncertainties: [], lecturePoints: [],
        sourceTextIds: ["P1"], question: "连接关系是什么？",
      }],
    };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }));
  });
  await listen(server);
  process.env.VISION_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`;
  try {
    const narrativeLlm = async () => { throw new Error("本地模拟写作服务失败"); };
    const visual = createCoursewareVisuals({ ...state, data, config: {}, llm: narrativeLlm, narrativeLlm });
    const result = await visual.enrichCourse("course-1");
    assert.equal(result.inserted, 1);
    const saved = state.get("course-1");
    const slide = saved.units[0].lessons[0].slides[0];
    assert.ok(slide.pdfFigure, "写作失败不得删除已经裁剪并入库的原图");
    assert.match(slide.pdfFigure.assetUrl, /^\/api\/visual-assets\//);
    assert.ok(visual.asset(slide.pdfFigure.assetId).bytes > 1000);
    assert.notEqual(slide.narrativeIntegrated, true);
    assert.equal(saved.visualStatus.state, "partial");
    assert.match(saved.visualStatus.warnings.join("\n"), /图文融合降级/);
    const repeated = await visual.enrichCourse("course-1");
    assert.equal(repeated.inserted, 0, "手动重新检查时已有讲次不得重复插图");
    assert.equal(state.get("course-1").units[0].lessons[0].visualFigures.length, 1);

    const broken = structuredClone(state.get("course-1"));
    broken.id = "broken";
    broken.units[0].lessons[0].id = "broken-lesson";
    broken.units[0].lessons[0].title = "无效裁剪诊断";
    broken.units[0].lessons[0].slides[0].pdfFigure = undefined;
    broken.units[0].lessons[0].slides[0].narrativeIntegrated = false;
    broken.units[0].lessons[0].visualFigures = [];
    state.courses.set("broken", broken);
    const degraded = await visual.enrichCourse("broken");
    assert.equal(degraded.inserted, 0);
    assert.equal(state.get("broken").visualStatus.state, "partial");
    assert.match(state.get("broken").visualStatus.warnings.join("\n"), /裁剪框无效/);
  } finally {
    await close(server);
    state.db.close();
    for (const key of Object.keys(env)) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
    if (previous.VISION_BASE_URL === undefined) delete process.env.VISION_BASE_URL; else process.env.VISION_BASE_URL = previous.VISION_BASE_URL;
    fs.rmSync(data, { recursive: true, force: true });
  }
});


test("unillustrated visual deixis is anchored to a real course page and human no-image policy is respected", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "hk-visual-consistency-test-"));
  const previous = {};
  for (const key of ["VISION_API_KEY", "DASHSCOPE_API_KEY", "COURSEWARE_VISUALS_AUTO"]) {
    previous[key] = process.env[key];
    delete process.env[key];
  }
  const state = fixture(data);
  const lesson = state.get("course-1").units[0].lessons[0];
  lesson.slides[0].narration = "图中横轴表示受伤概率，纵轴表示工资。如图 1 所示，工人在工资与风险之间作出选择。";
  try {
    const pointer = coursewareSourcePointer(state.get("course-1").research.sources);
    assert.equal(pointer, "课件《电路图.png》第 1 页（原文图 1）");
    assert.equal(hasUnanchoredFigureReference(lesson.slides[0].narration), true);
    assert.equal(hasUnanchoredFigureReference(anchorFigureReferences(lesson.slides[0].narration, pointer)), false);
    const visual = createCoursewareVisuals({ ...state, data, config: {}, llm: null, narrativeLlm: null });
    const repaired = await visual.enrichCourse("course-1");
    assert.equal(repaired.reconciled, 1);
    const text = state.get("course-1").units[0].lessons[0].slides[0].narration;
    assert.match(text, /课件《电路图\.png》第 1 页（原文图 1）/);
    assert.equal(hasUnanchoredFigureReference(text), false);

    const assetId = "11111111-1111-4111-8111-111111111111";
    lesson.slides[0].pdfFigure = { assetId, sourceType: "courseware" };
    lesson.slides[0].narration = `先说明连接关系。\n\n${COURSEWARE_FIGURE_MARKER}\n\n这幅课件原图帮助理解连接关系。`;
    lesson.visualFigures = [{ assetId }];
    const noImage = await visual.enrichCourse("course-1", { lessonId: lesson.id, policy: "none", force: true });
    assert.equal(noImage.inserted, 0);
    const saved = state.get("course-1").units[0].lessons[0];
    assert.equal(saved.visualPolicy, "none");
    assert.equal(saved.slides[0].pdfFigure, undefined);
    assert.equal(saved.slides[0].narration, "先说明连接关系。\n\n课件《电路图.png》第 1 页（原文图 1）帮助理解连接关系。");
    assert.equal(hasUnanchoredFigureReference(saved.slides[0].narration), false);
    assert.equal(saved.visualDecisions[0].sourceLabel, "本讲不插图");
  } finally {
    state.db.close();
    for (const key of Object.keys(previous)) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
    fs.rmSync(data, { recursive: true, force: true });
  }
});


test("the generating job's bound image outranks historical lesson images and batch scope skips old lessons", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "hk-visual-job-priority-test-"));
  const previous = {};
  const env = {
    VISION_API_KEY: "local-test",
    VISION_MODEL: "vision-job-priority-mock",
    COURSEWARE_VISUALS_AUTO: "true",
    VISION_MAX_PAGES_PER_LESSON: "1",
    VISION_MAX_FIGURES_PER_LESSON: "1",
    VISION_MAX_PAGES_PER_COURSE: "10",
    WEB_SEARCH_IMAGES: "false",
    SEARCH_ALLOW_PRIVATE_URLS: "true",
  };
  for (const [key, value] of Object.entries(env)) { previous[key] = process.env[key]; process.env[key] = value; }
  previous.VISION_BASE_URL = process.env.VISION_BASE_URL;
  const state = fixture(data);
  state.db.exec("CREATE TABLE pdf_jobs(id TEXT PRIMARY KEY,course TEXT,kind TEXT,result TEXT,created TEXT)");
  state.db.prepare("INSERT INTO pdf_jobs VALUES(?,?,?,?,?)").run(
    "job-current", "course-1", "chapter", JSON.stringify({ lessonIds: ["l0_0"] }), "2026-12-12T00:00:00Z",
  );
  const course = state.get("course-1");
  const target = course.units[0].lessons[0];
  target.sourceIds = ["M-old"];
  course.units[0].sourceIds = ["M-old", "M-current"];
  course.units[0].lessons.push({ id: "old-lesson", title: "不应检查的旧讲次", sourceIds: ["M-old"], slides: [{ title: "旧板书", bullets: [], narration: "旧讲次保持原样" }], quiz: [] });
  course.research.sources = [
    { id: "M-old", kind: "pdf", documentId: "doc-image", fileName: "电路图.png", pageNumber: 1, unitIndex: 0, jobId: "job-old", text: "历史讲次图片。", imageUrls: [] },
    { id: "M-current", kind: "pdf", documentId: "doc-image", fileName: "电路图.png", pageNumber: 1, unitIndex: 0, jobId: "job-current", text: "本次生成任务绑定的正确图片。", imageUrls: [] },
  ];
  const primaryIds = [], lessonTitles = [];
  const server = http.createServer(async (req, res) => {
    if (["/old.png", "/current.png"].includes(req.url)) {
      const buffer = fs.readFileSync(state.image);
      res.writeHead(200, { "Content-Type": "image/png", "Content-Length": buffer.length });
      res.end(buffer); return;
    }
    if (req.url === "/v1/chat/completions") {
      let raw = ""; for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      const context = JSON.parse(body.messages[1].content[0].text);
      primaryIds.push(context.textEvidence.find((item) => item.role === "primary")?.id);
      lessonTitles.push(context.lesson.title);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ insert: false, reason: "只验证候选优先级与批量范围", figures: [] }) } }] }));
      return;
    }
    res.writeHead(404); res.end();
  });
  await listen(server);
  const base = `http://127.0.0.1:${server.address().port}`;
  course.research.sources[0].imageUrls = [`${base}/old.png`];
  course.research.sources[1].imageUrls = [`${base}/current.png`];
  process.env.VISION_BASE_URL = `${base}/v1`;
  try {
    const visual = createCoursewareVisuals({ ...state, data, config: {}, llm: async () => ({ useVisual: true }), narrativeLlm: async () => ({}) });
    const result = await visual.enrichCourse("course-1", { lessonIds: ["l0_0"] });
    assert.equal(result.boundExamined, 1);
    assert.deepEqual(primaryIds, ["M-current"], "当次任务图片必须先于历史图片消耗每讲一次的分析预算");
    assert.deepEqual(lessonTitles, ["电阻与电容"]);
    assert.equal(state.get("course-1").units[0].lessons[1].visualDecisions, undefined);
    assert.equal(state.get("course-1").units[0].lessons[1].slides[0].narration, "旧讲次保持原样");
  } finally {
    await close(server);
    state.db.close();
    for (const key of Object.keys(env)) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
    if (previous.VISION_BASE_URL === undefined) delete process.env.VISION_BASE_URL; else process.env.VISION_BASE_URL = previous.VISION_BASE_URL;
    fs.rmSync(data, { recursive: true, force: true });
  }
});


test("lesson relevance outranks shared-job retrieval order and avoids deterministic cross-lesson repetition", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "hk-visual-relevance-test-"));
  const previous = {};
  const env = {
    VISION_API_KEY: "local-test",
    VISION_MODEL: "vision-relevance-mock",
    COURSEWARE_VISUALS_AUTO: "true",
    VISION_MAX_PAGES_PER_LESSON: "1",
    VISION_MAX_FIGURES_PER_LESSON: "1",
    VISION_MAX_PAGES_PER_COURSE: "10",
    WEB_SEARCH_IMAGES: "false",
    SEARCH_ALLOW_PRIVATE_URLS: "true",
  };
  for (const [key, value] of Object.entries(env)) { previous[key] = process.env[key]; process.env[key] = value; }
  previous.VISION_BASE_URL = process.env.VISION_BASE_URL;
  const state = fixture(data);
  const course = state.get("course-1");
  const first = course.units[0].lessons[0];
  first.title = "供给曲线移动";
  first.visualEvidenceJobId = "job-shared";
  first.sourceIds = [];
  first.slides = [{ title: "税收与供给曲线", bullets: ["区分沿线移动与整体位移"], narration: "分析税收如何使供给曲线发生整体位移。" }];
  course.units[0].lessons.push({
    id: "lesson-demand", title: "需求价格弹性", visualEvidenceJobId: "job-shared", sourceIds: [],
    slides: [{ title: "弹性系数", bullets: ["计算需求量变化率"], narration: "用需求价格弹性比较需求量对价格变化的敏感程度。" }], quiz: [],
  });
  course.units[0].sourceIds = ["M-supply", "M-demand"];
  course.research.sources = [
    { id: "M-supply", kind: "pdf", documentId: "doc-image", fileName: "共同课件.pdf", chunkId: "chunk-supply", pageNumber: 1, unitIndex: 0, jobId: "job-shared", text: "税收与供给曲线的整体位移，区别于沿同一条曲线的移动。", visualContext: "供给曲线移动图用于比较征税前后的供给位置。", imageUrls: [] },
    { id: "M-demand", kind: "pdf", documentId: "doc-image", fileName: "共同课件.pdf", chunkId: "chunk-demand", pageNumber: 2, unitIndex: 0, jobId: "job-shared", text: "需求价格弹性用需求量变化率除以价格变化率，衡量需求敏感程度。", visualContext: "弹性系数图用于比较不同斜率下的需求价格弹性。", imageUrls: [] },
  ];
  const primaryIds = [];
  const server = http.createServer(async (req, res) => {
    if (["/supply.png", "/demand.png"].includes(req.url)) {
      const buffer = fs.readFileSync(state.image);
      res.writeHead(200, { "Content-Type": "image/png", "Content-Length": buffer.length });
      res.end(buffer); return;
    }
    if (req.url === "/v1/chat/completions") {
      let raw = ""; for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      const context = JSON.parse(body.messages[1].content[0].text);
      primaryIds.push(context.textEvidence.find((item) => item.role === "primary")?.id);
      assert.deepEqual(context.previousUses, []);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ insert: false, reason: "只验证每讲候选排序", figures: [] }) } }] }));
      return;
    }
    res.writeHead(404); res.end();
  });
  await listen(server);
  const base = `http://127.0.0.1:${server.address().port}`;
  course.research.sources[0].imageUrls = [`${base}/supply.png`];
  course.research.sources[1].imageUrls = [`${base}/demand.png`];
  process.env.VISION_BASE_URL = `${base}/v1`;
  try {
    const visual = createCoursewareVisuals({ ...state, data, config: {}, llm: async () => ({}), narrativeLlm: async () => ({}) });
    const result = await visual.enrichCourse("course-1");
    assert.equal(result.boundExamined, 2);
    assert.deepEqual(primaryIds, ["M-supply", "M-demand"], "检索顺序相同且任务权重相同，也必须按讲次相关性分别选图");
  } finally {
    await close(server);
    state.db.close();
    for (const key of Object.keys(env)) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
    if (previous.VISION_BASE_URL === undefined) delete process.env.VISION_BASE_URL; else process.env.VISION_BASE_URL = previous.VISION_BASE_URL;
    fs.rmSync(data, { recursive: true, force: true });
  }
});


test("a previously used bound image can be reused only after the vision editor receives and accepts its new teaching purpose", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "hk-visual-pedagogical-reuse-test-"));
  const previous = {};
  const env = {
    VISION_API_KEY: "local-test",
    VISION_MODEL: "vision-pedagogical-reuse-mock",
    COURSEWARE_VISUALS_AUTO: "true",
    VISION_MAX_PAGES_PER_LESSON: "1",
    VISION_MAX_FIGURES_PER_LESSON: "1",
    VISION_MAX_PAGES_PER_COURSE: "10",
    WEB_SEARCH_IMAGES: "false",
    SEARCH_ALLOW_PRIVATE_URLS: "true",
  };
  for (const [key, value] of Object.entries(env)) { previous[key] = process.env[key]; process.env[key] = value; }
  previous.VISION_BASE_URL = process.env.VISION_BASE_URL;
  const state = fixture(data);
  const course = state.get("course-1");
  const first = course.units[0].lessons[0];
  first.title = "供给结构识别";
  first.sourceIds = [];
  course.units[0].lessons.push({
    id: "lesson-comparison", title: "弹性比较应用", sourceIds: [],
    slides: [{ title: "同一结构的新比较", bullets: ["比较不同情境"], narration: "把已经识别的结构用于新的弹性比较任务。" }], quiz: [],
  });
  course.units[0].sourceIds = ["M-shared"];
  course.research.sources = [{ id: "M-shared", kind: "pdf", documentId: "doc-image", fileName: "共同课件.pdf", chunkId: "chunk-shared", pageNumber: 1, unitIndex: 0, text: "同一幅结构图既可辨认组成，也可用于比较不同情境。", visualContext: "结构图为识别和比较提供共同对象。", imageUrls: [] }];
  const previousUseCounts = [];
  const server = http.createServer(async (req, res) => {
    if (req.url.startsWith("/shared.png")) {
      const buffer = fs.readFileSync(state.image);
      res.writeHead(200, { "Content-Type": "image/png", "Content-Length": buffer.length });
      res.end(buffer); return;
    }
    if (req.url === "/v1/chat/completions") {
      let raw = ""; for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      const context = JSON.parse(body.messages[1].content[0].text);
      previousUseCounts.push(context.previousUses.length);
      if (context.previousUses.length) {
        assert.equal(context.previousUses[0].lessonTitle, "供给结构识别");
        assert.match(body.messages[0].content, /复用不是绝对禁止/);
        assert.match(body.messages[0].content, /新的观察角度、比较关系、应用任务/);
      }
      const reused = context.previousUses.length > 0;
      const result = {
        insert: true,
        reason: reused ? "同一图片承担新的比较任务" : "首次用于结构识别",
        figures: [{
          caption: "共同结构图", bbox: [], kind: "diagram", targetSlideIndex: 0,
          teachingRelevance: reused ? "区别于既往结构识别，本次用于弹性比较应用" : "首次用于辨认结构组成",
          visibleObservations: ["图中可见组成及其连接"],
          visualReasoning: "依据可见结构支持当前讲次的观察任务。",
          evidenceConnections: ["当前讲次资料说明新的比较任务。"],
          knowledgeIntegration: "基于通用知识形成比较解释。",
          explanation: reused ? "这次不复述既往结构识别，而是用同一可见结构开展新的弹性比较。" : "首次依据可见结构讲解组成。",
          uncertainties: [], lecturePoints: ["明确本次不同的读图任务"], sourceTextIds: ["M-shared"], question: "本次观察与上一讲有何不同？",
        }],
      };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }));
      return;
    }
    res.writeHead(404); res.end();
  });
  await listen(server);
  const base = `http://127.0.0.1:${server.address().port}`;
  course.research.sources[0].imageUrls = [`${base}/shared.png?signature=temporary`];
  process.env.VISION_BASE_URL = `${base}/v1`;
  try {
    const narrativeLlm = async () => ({ narration: `先明确本讲独有的学习问题，再把共同结构作为当前分析对象，而不是重复另一讲的结论。\n\n${COURSEWARE_FIGURE_MARKER}\n\n这幅课件原图服务于本讲新的观察与比较任务，图中可见结构与文字证据共同支持当前解释，既往用途不会替代本次教学分析。` });
    const visual = createCoursewareVisuals({ ...state, data, config: {}, llm: narrativeLlm, narrativeLlm });
    const result = await visual.enrichCourse("course-1");
    assert.equal(result.inserted, 2, "有明确教学增量的复用不得被硬去重禁止");
    assert.deepEqual(previousUseCounts, [0, 1]);
    const lessons = state.get("course-1").units[0].lessons;
    const firstFigure = lessons[0].visualFigures[0];
    const secondFigure = lessons[1].visualFigures[0];
    assert.equal(firstFigure.visualIdentity, secondFigure.visualIdentity);
    assert.notEqual(firstFigure.assetId, secondFigure.assetId);
    assert.equal(lessons[1].visualDecisions.find((item) => item.status === "selected")?.pedagogicalReuse, true);
  } finally {
    await close(server);
    state.db.close();
    for (const key of Object.keys(env)) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
    if (previous.VISION_BASE_URL === undefined) delete process.env.VISION_BASE_URL; else process.env.VISION_BASE_URL = previous.VISION_BASE_URL;
    fs.rmSync(data, { recursive: true, force: true });
  }
});
