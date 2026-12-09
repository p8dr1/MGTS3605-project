/* Keep the supplied visual renderers; replace demo controllers with server workflows. */
const el = (id) => document.getElementById(id);
const escapeHTML = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
let savedCourses = [],
  activeCourse = null,
  serverMode = null,
  loadingCourse = false,
  quizAnswers = [],
  pendingRequest = false,
  viewVersion = 0;
let studyQueue = Promise.resolve();
async function request(path, method = "GET", data) {
  const r = await fetch("/api" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
  const x = await r.json();
  if (!r.ok) throw Object.assign(new Error(x.error || "请求失败"), {code:x.code});
  return x;
}
const endpoint = (action) => "/courses/" + activeCourse.id + "/" + action;
let courseGenerationPollTimer = null;
let activeCourseGenerationId = "";
let lastCourseGenerationStep = 1;
function renderCourseGeneration(progress) {
  const panel = el("courseGenerationProgress");
  if (!panel) return;
  const step = Math.max(1, Math.min(5, Number(progress.step) || 1));
  const status = progress.status || "running";
  lastCourseGenerationStep = step;
  panel.hidden = false;
  panel.dataset.status = status;
  el("courseGenerationStage").textContent = progress.stage || "正在生成课程";
  el("courseGenerationStep").textContent = status === "completed" ? "已完成" : status === "failed" ? "未完成" : `阶段 ${step}/5`;
  el("courseGenerationDetail").textContent = progress.detail || "正在等待后端返回实际执行进度。";
  panel.querySelectorAll("[data-course-generation-step]").forEach((item) => {
    const itemStep = Number(item.dataset.courseGenerationStep);
    const state = status === "completed" || itemStep < step
      ? "completed"
      : itemStep === step
        ? status === "failed" ? "failed" : "active"
        : "pending";
    item.dataset.state = state;
    const marker = item.querySelector("span");
    marker.textContent = state === "completed" ? "✓" : state === "failed" ? "!" : String(itemStep);
  });
}
function stopCourseGenerationPolling() {
  clearTimeout(courseGenerationPollTimer);
  courseGenerationPollTimer = null;
  activeCourseGenerationId = "";
}
async function pollCourseGeneration(id) {
  if (activeCourseGenerationId !== id) return;
  try {
    const progress = await request("/course-generation/" + id);
    if (activeCourseGenerationId !== id) return;
    renderCourseGeneration(progress);
    if (progress.status === "running")
      courseGenerationPollTimer = setTimeout(() => pollCourseGeneration(id), 500);
  } catch {
    if (activeCourseGenerationId === id && pendingRequest)
      courseGenerationPollTimer = setTimeout(() => pollCourseGeneration(id), 700);
  }
}
function beginCourseGenerationProgress(id) {
  stopCourseGenerationPolling();
  activeCourseGenerationId = id;
  renderCourseGeneration({ status: "running", step: 1, stage: "正在提交课程生成任务", detail: "正在连接后端，随后会显示实际检索与生成阶段。" });
  courseGenerationPollTimer = setTimeout(() => pollCourseGeneration(id), 200);
}
function currentLesson() {
  return activeCourse?.units
    .flatMap((u) => u.lessons)
    .find((l) => l.id === appState.activeUnitId);
}
function safeExternalUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return ["http:", "https:"].includes(url.protocol) ? url.toString() : "";
  } catch {
    return "";
  }
}
function researchSources() {
  return (Array.isArray(activeCourse?.research?.sources)
    ? activeCourse.research.sources
    : []
  ).filter(
    (source) =>
      safeExternalUrl(source?.url) ||
      (source?.kind === "pdf" && String(source?.text || "").trim()),
  );
}
function researchSourceKind(source) {
  if (source?.kind === "pdf") return "PDF 教材原文";
  const text = [source.title, source.snippet, ...(source.queries || [])].join(" ");
  if (/syllabus|课程大纲|教学大纲|course outline|opencourseware/i.test(text))
    return "课程大纲";
  if (/table of contents|书籍目录|教材目录|图书目录|textbook|目录/i.test(text))
    return "书籍目录";
  return "网页资料";
}
function researchSourceHost(source) {
  if (source?.kind === "pdf") return String(source.fileName || source.title || "PDF 教材");
  try {
    return new URL(safeExternalUrl(source.url)).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}
function unitSourceLink(source) {
  const id = String(source.id || "来源");
  const title = String(source.title || researchSourceHost(source) || id);
  if (source.kind === "pdf")
    return (
      '<button type="button" class="unit-source-link" data-pdf-source="' +
      escapeHTML(id) +
      '" title="查看 ' +
      escapeHTML(id + "：" + title) +
      ' 的原文证据" aria-label="查看 ' +
      escapeHTML(id + "：" + title) +
      ' 的原文证据"><span>' +
      escapeHTML(id) +
      '</span><i data-lucide="file-search" class="w-3 h-3"></i></button>'
    );
  return (
    '<a class="unit-source-link" href="' +
    escapeHTML(safeExternalUrl(source.url)) +
    '" target="_blank" rel="noopener noreferrer" title="' +
    escapeHTML(title) +
    '" aria-label="在新标签页打开 ' +
    escapeHTML(id + "：" + title) +
    '"><span>' +
    escapeHTML(id) +
    '</span><i data-lucide="external-link" class="w-3 h-3"></i></a>'
  );
}
function renderResearchSourceUI() {
  const sources = researchSources();
  el("researchSourceCount").textContent = sources.length
    ? "(" + sources.length + ")"
    : "(0)";
  const unitIndex = activeCourse.units.findIndex((unit) =>
    unit.lessons.some((lesson) => lesson.id === appState.activeUnitId),
  );
  const unit = activeCourse.units[unitIndex];
  const card = el("courseOutlineContainer").children[unitIndex];
  if (!unit || !card || !Array.isArray(unit.sourceIds)) return;
  const byId = new Map(sources.map((source) => [source.id, source]));
  const citedSources = unit.sourceIds.map((id) => byId.get(id)).filter(Boolean);
  if (!citedSources.length) return;
  const links = document.createElement("div");
  links.className = "unit-source-links";
  links.innerHTML =
    "<span>本单元参考</span>" + citedSources.map(unitSourceLink).join("");
  links.querySelectorAll("[data-pdf-source]").forEach((button) =>
    button.addEventListener("click", () => openPdfEvidence(button.dataset.pdfSource)),
  );
  card.appendChild(links);
  lucide.createIcons();
}
function pdfPageLabel(source) {
  return Number.isInteger(source?.pageNumber) && source.pageNumber > 0
    ? "第 " + source.pageNumber + " 页"
    : "页码未返回";
}
function pdfSourceProvider(source) {
  if (source?.provider) return source.provider;
  if (activeCourse?.research?.provider) return activeCourse.research.provider;
  return activeCourse?.research?.kind === "gemini-file-search-pdf" ? "gemini" : "";
}
function pdfProvenanceText(source) {
  const provider = pdfSourceProvider(source);
  if (provider === "aliyun-bailian")
    return "原文由阿里云百炼 Retrieve 实际返回；页码只读取节点 metadata 中明确存在的页码字段，未返回时标为“页码未返回”，不会推测或补写。";
  if (provider === "gemini")
    return "这是旧版 Gemini 课程证据；页码仅采用当时 grounding metadata 实际返回的 pageNumber，未返回时不会推测。";
  return "原文与页码按课程保存的真实检索记录展示；没有返回页码时不会推测或补写。";
}
function pdfSupportingClaims(source) {
  const claims = Array.isArray(source?.supportedClaims)
    ? source.supportedClaims.filter(Boolean)
    : [];
  if (!claims.length) return "";
  const label = pdfSourceProvider(source) === "gemini"
    ? "旧版 Gemini groundingSupports 对应段落"
    : "检索服务返回的对应支持段落";
  return '<div class="mt-3"><p class="text-xs font-semibold text-slate-700">' +
    label +
    "</p>" +
    claims
      .map(
        (claim) =>
          '<p class="research-source-snippet whitespace-pre-wrap">' +
          escapeHTML(claim) +
          "</p>",
      )
      .join("") +
    "</div>";
}
function openPdfEvidence(id) {
  const source = researchSources().find(
    (item) => item.kind === "pdf" && String(item.id) === String(id),
  );
  if (!source) return showToast("没有找到这条 PDF 证据");
  dialog(
    '<button type="button" onclick="openResearchSources()" class="text-xs text-indigo-600 min-h-11">‹ 返回全部参考资料</button><h3 class="font-bold mb-2">' +
      escapeHTML(source.id + " · " + (source.title || source.fileName || "PDF 教材")) +
      '</h3><p class="research-source-intro">' +
      escapeHTML(pdfProvenanceText(source)) +
      '</p><div class="research-source-meta"><span>' +
      escapeHTML(source.fileName || source.title || "PDF 教材") +
      "</span><span>" +
      escapeHTML(source.chapter || "章节未标注") +
      "</span><span>" +
      escapeHTML(pdfPageLabel(source)) +
      '</span></div><p class="research-source-snippet"><strong>用途：</strong>' +
      escapeHTML(source.usage || "用于生成对应单元的课程内容") +
      '</p><h4 class="text-sm font-semibold mt-5 mb-2">PDF 原文证据</h4><p class="research-source-evidence">' +
      escapeHTML(source.text) +
      '</p><h4 class="text-sm font-semibold mt-5 mb-2">检索说明</h4><p class="research-source-snippet whitespace-pre-wrap">' +
      escapeHTML(source.purpose || "检索服务未返回额外说明") +
      "</p>" +
      pdfSupportingClaims(source),
  );
}
function openResearchSources() {
  if (!activeCourse) return;
  const sources = researchSources();
  if (!sources.length) {
    dialog(
      '<h3 class="font-bold mb-3">参考资料</h3><p class="research-source-intro">这门课程没有可显示的网络检索来源或 PDF 原文证据。内置示范课、未启用检索时创建的课程或旧版课程可能没有来源记录。</p>',
    );
    return;
  }
  const items = sources
    .map((source, index) => {
      const id = String(source.id || (source.kind === "pdf" ? "P" : "S") + (index + 1));
      const title = String(source.title || researchSourceHost(source) || id);
      if (source.kind === "pdf")
        return (
          '<article class="research-source-item"><div><div class="research-source-meta"><span class="research-source-id">' +
          escapeHTML(id) +
          "</span><span>PDF 教材原文</span><span>" +
          escapeHTML(source.chapter || "章节未标注") +
          "</span><span>" +
          escapeHTML(pdfPageLabel(source)) +
          '</span></div><h4 class="research-source-title">' +
          escapeHTML(title) +
          '</h4><p class="research-source-host">' +
          escapeHTML(source.fileName || title) +
          '</p><p class="research-source-snippet"><strong>用途：</strong>' +
          escapeHTML(source.usage || "用于生成对应单元的课程内容") +
          '</p><details class="mt-2"><summary class="cursor-pointer min-h-11 flex items-center text-xs font-semibold text-indigo-700">展开原文证据</summary><p class="research-source-evidence">' +
          escapeHTML(source.text) +
          "</p>" +
          pdfSupportingClaims(source) +
          '</details></div><button type="button" class="research-source-link" data-open-pdf="' +
          escapeHTML(id) +
          '" aria-label="单独查看 ' +
          escapeHTML(id + "：" + title) +
          '"><i data-lucide="file-search" class="w-4 h-4"></i><span>查看详情</span></button></article>'
        );
      const site = [source.siteName, researchSourceHost(source)]
        .filter(Boolean)
        .join(" · ");
      return (
        '<article class="research-source-item"><div><div class="research-source-meta"><span class="research-source-id">' +
        escapeHTML(id) +
        "</span><span>" +
        researchSourceKind(source) +
        "</span></div><h4 class=\"research-source-title\">" +
        escapeHTML(title) +
        '</h4><p class="research-source-host">' +
        escapeHTML(site) +
        '</p><p class="research-source-snippet">' +
        escapeHTML(source.snippet || "该来源没有返回摘要，请打开原网页查看。") +
        '</p></div><a class="research-source-link" href="' +
        escapeHTML(safeExternalUrl(source.url)) +
        '" target="_blank" rel="noopener noreferrer" aria-label="在新标签页打开 ' +
        escapeHTML(id + "：" + title) +
        '"><i data-lucide="external-link" class="w-4 h-4"></i><span>访问来源</span></a></article>'
      );
    })
    .join("");
  dialog(
    '<h3 class="font-bold mb-2">参考资料 <span class="text-sm text-slate-500">' +
      sources.length +
      ' 项</span></h3><p class="research-source-intro">S 编号为网络资料，点击可访问原网站；P 编号为 PDF 原文证据，可核对文件名、章节、页码、用途和检索片段。原文按实际检索记录展示，页码只在服务明确返回时显示；最终课程的每项语义支持并未被独立证明，仍请结合教材核对。</p><div class="research-source-list">' +
      items +
      "</div>",
  );
  el("workModal").querySelectorAll("[data-open-pdf]").forEach((button) =>
    button.addEventListener("click", () => openPdfEvidence(button.dataset.openPdf)),
  );
  lucide.createIcons();
}
function error(e) {
  showToast(e.message || String(e));
}
function dialog(html) {
  const modal = el("workModal");
  modal.innerHTML =
    '<button type="button" aria-label="关闭对话框" onclick="document.getElementById(\'workModal\').close()" class="float-right min-w-11 min-h-11 text-slate-500">✕</button>' +
    html;
  if (!modal.open) modal.showModal();
}
el("workModal").addEventListener("close", () => {
  clearTimeout(pdfPollTimer);
  pdfPollTimer = null;
  pdfModalCourseId = "";
});
function button(text, onclick) {
  return (
    '<button class="px-3 py-2 rounded-xl bg-indigo-600 text-white text-xs mt-3" onclick="' +
    onclick +
    '">' +
    text +
    "</button>"
  );
}
function stopPlayback() {
  clearInterval(appState.playbackTimer);
  window.speechSynthesis?.cancel();
  appState.isPlaying = false;
  appState.isInterrupted = false;
  el("interruptBanner").classList.add("hidden");
  updatePlayPauseUI();
}
const originalFormat = formatInlineMarkdown;
formatInlineMarkdown = (text) => originalFormat(escapeHTML(text));
const originalAppend = appendChatMessage;
appendChatMessage = (role, text, loading = false) =>
  originalAppend(role, role === "user" ? escapeHTML(text) : text, loading);
const originalInsert = insertAdaptBoardBlock;
insertAdaptBoardBlock = (question, r) => {
  originalInsert(escapeHTML(question), {
    ...r,
    boardTitle: escapeHTML(r.boardTitle),
    formula: escapeHTML(REAMath.normalizeFormula(r.formula)),
  });
  const block = el("whiteboardContent").lastElementChild;
  if (r.sources?.length) {
    const sources = document.createElement("div");
    sources.className = "mt-3 text-xs text-slate-600";
    sources.innerHTML = r.sources
      .map(
        (s, i) =>
          '<details class="my-2"><summary class="cursor-pointer">[' +
          (i + 1) +
          "] " +
          escapeHTML(s.name) +
          " · 片段 " +
          s.chunk +
          '</summary><p class="p-2 whitespace-pre-wrap">' +
          escapeHTML(s.text) +
          "</p></details>",
      )
      .join("");
    block.appendChild(sources);
  }
};
typewriteText = (element, text, done) => {
  let i = 0;
  const tick = () => {
    if (!element.isConnected) return;
    const len = String(text || "").length;
    i = Math.min(len, i + 5);
    element.innerHTML = formatInlineMarkdown(String(text || "").slice(0, i));
    if (i < len) setTimeout(tick, 12);
    else done?.();
  };
  tick();
};
function canvasSourceHtml(source) {
  const canvas = activeCourse?.canvas;
  const file = canvas?.files.find(f => f.id === source?.fileId);
  if (!file) return "";
  const href = "/api/canvas/material/" + encodeURIComponent(canvas.id) + "/" + encodeURIComponent(file.id)
    + (Number.isInteger(source.page) ? "#page=" + source.page : "");
  return `<details class="mt-4 text-xs text-slate-600"><summary class="cursor-pointer font-semibold text-indigo-700">课件出处 · ${escapeHTML(source.locator)}</summary><p class="mt-2 whitespace-pre-wrap">${escapeHTML(source.excerpt)}</p><a class="text-indigo-700 underline" href="${href}" target="_blank" rel="noopener">查看课件 · ${escapeHTML(file.name)}</a></details>`;
}
function stepsFrom(slides) {
  const claimLabels = {
    supported: "已支持",
    partial: "部分支持",
    disputed: "存在争议",
    insufficient: "证据不足",
  };
  return slides.map((s, i) => {
    const bullets = Array.isArray(s.bullets) ? s.bullets : [];
    const isResearchSupplement = s.researchEvidence === true;
    const rawExplanation = String(s.narration || "").trim();
    // E ids belong to one research session; R ids remain available in the evidence disclosure.
    // Existing saved supplements pass through the same display cleanup, so no regeneration is needed.
    const fullExplanation = isResearchSupplement
      ? REAContent.cleanResearchNarration(rawExplanation)
      : rawExplanation;
    const claims = isResearchSupplement && Array.isArray(s.claims) ? s.claims : [];
    const researchEvidenceHtml = claims.length
      ? `<details class="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/60 p-3 text-xs text-slate-700"><summary class="cursor-pointer min-h-11 flex items-center font-semibold text-indigo-800">查看观点与证据（${claims.length}）</summary><div class="mt-2 space-y-2">${claims.map((claim) => {
          const status = claimLabels[claim.status] ? claim.status : "insufficient";
          const evidenceIds = Array.isArray(claim.evidenceIds) ? claim.evidenceIds : [];
          return `<p class="leading-relaxed"><span class="inline-block mr-2 px-2 py-0.5 rounded-full bg-white text-indigo-700 border border-indigo-100">${claimLabels[status]}</span>${escapeHTML(claim.text)} <span class="text-indigo-600">${evidenceIds.map((id) => `[${escapeHTML(id)}]`).join(" ")}</span></p>`;
        }).join("")}</div></details>`
      : "";
    return {
      stepNumber: i + 1,
      tag: "板书 " + String(i + 1).padStart(2, "0"),
      title: escapeHTML(s.title),
      narrative: isResearchSupplement && fullExplanation ? fullExplanation : bullets.join("\n\n"),
      speech: fullExplanation || bullets.join("。"),
      formula: escapeHTML(REAMath.normalizeFormula(s.formula)),
      visualType: s.formula ? "formula-callout" : "",
      calloutLabel: "本节核心关系",
      calloutText: fullExplanation || "结合例子理解公式的条件与含义。",
      researchEvidenceHtml: researchEvidenceHtml + canvasSourceHtml(s.canvasSource),
    };
  });
}
function syncView() {
  const c = activeCourse;
  UNIVERSAL_COURSES.connected = {
    title: escapeHTML(c.title),
    defaultUnitId: c.defaultUnitId,
    units: c.units.map((u) => {
      const l = u.lessons[0],
        s = c.study?.[l.id]?.stages || {};
      return {
        id: l.id,
        title: escapeHTML(u.title),
        stages: s,
        completed: !!(s.lecture && s.practice && s.test),
      };
    }),
    quickPrompts: [
      "能结合当前内容举一个具体例子吗？",
      "这个结论有哪些适用条件或常见误区？",
    ],
  };
  appState.currentCourseKey = "connected";
  renderCourseOutline();
  renderResearchSourceUI();
  updatePresetPillStyles(c.seedKey || "");
  renderQuickPrompts();
}
function latestCourseVersions(courses) {
  const list = (Array.isArray(courses) ? courses : []).filter((course) => course?.id);
  const byId = new Map(list.map((course) => [course.id, course]));
  function chainRoot(course) {
    const path = [];
    const positions = new Map();
    let current = course;
    while (current) {
      if (positions.has(current.id)) {
        return path.slice(positions.get(current.id)).sort()[0];
      }
      positions.set(current.id, path.length);
      path.push(current.id);
      const parent = byId.get(current.versionOf);
      if (!parent) return current.id;
      current = parent;
    }
    return course.id;
  }
  const groups = new Map();
  for (const course of list) {
    const root = chainRoot(course);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(course);
  }
  return [...groups.values()]
    .map((versions) => versions.slice().sort((a, b) =>
      (Number(b.version) || 1) - (Number(a.version) || 1) ||
      String(b.created || "").localeCompare(String(a.created || "")) ||
      String(a.id).localeCompare(String(b.id))
    )[0])
    .sort((a, b) => String(b.created || "").localeCompare(String(a.created || "")));
}
async function refreshCourseList() {
  savedCourses = latestCourseVersions(await request("/courses?view=cards"));
  el("savedCourses").innerHTML = savedCourses
    .map(
      (c) =>
        '<option value="' +
        c.id +
        '" ' +
        (c.id === activeCourse?.id ? "selected" : "") +
        ">" +
        escapeHTML(c.title) +
        "</option>",
    )
    .join("");
}
function persistStudy(complete = false) {
  if (!activeCourse || loadingCourse) return;
  const id = activeCourse.id,
    lesson = appState.activeUnitId,
    stage = appState.activeStage,
    count = appState.renderedStepCount;
  studyQueue = studyQueue
    .catch(() => {})
    .then(async () => {
      const x = await request("/courses/" + id + "/study", "POST", {
        lesson,
        stage,
        count,
        complete,
      });
      if (activeCourse?.id === id) {
        activeCourse.study ??= {};
        activeCourse.study[lesson] = x;
        syncView();
      }
    })
    .catch(error);
  return studyQueue;
}
async function loadSavedCourse(id, requestedLesson) {
  try {
    if (pendingRequest) throw Error("请等待当前生成或追问完成");
    await persistStudy();
    await studyQueue;
    stopPlayback();
    loadingCourse = true;
    const card = savedCourses.find(c => c.id === id);
    if (card?.canvas && !requestedLesson) {
      location.assign("/canvas.html?course=" + encodeURIComponent(card.canvas.id));
      return;
    }
    const course = await request("/courses/" + id);
    if (course.canvas && !course.units.some(u => u.id === requestedLesson)) {
      location.assign("/canvas.html?course=" + encodeURIComponent(course.canvas.id));
      return;
    }
    activeCourse = course;
    const directory = el("canvasLessonDirectory");
    directory.hidden = !course.canvas;
    if (course.canvas) directory.href = "/canvas.html?course=" + encodeURIComponent(course.canvas.id);
    setPageView("course");
    el("currentCourseName").textContent = activeCourse.title;
    el("topicInput").value = activeCourse.title;
    localStorage.setItem("rea_last_course", id);
    syncView();
    el("savedCourses").value = id;
    const unit =
      requestedLesson || activeCourse.lastLesson ||
      activeCourse.defaultUnitId ||
      activeCourse.units[0].lessons[0].id;
    loadingCourse = false;
    await selectUnit(unit, true);
  } catch (e) {
    loadingCourse = false;
    error(e);
  }
}
switchPresetCourse = async (key) => {
  const c = savedCourses.find((x) => x.seedKey === key);
  if (c) await loadSavedCourse(c.id);
};
selectUnit = async (id, restore = false) => {
  try {
    if (pendingRequest) throw Error("请等待当前请求完成");
    if (!restore) await persistStudy();
    stopPlayback();
    viewVersion++;
    appState.activeUnitId = id;
    const l = currentLesson();
    if (!l) throw Error("单元不存在");
    if (activeCourse.canvas) {
      history.replaceState(null, "", "/?" + new URLSearchParams({course:activeCourse.id,lesson:id}));
      restore = true;
    }
    el("lessonTitle").textContent = l.title;
    const state = activeCourse.study?.[id];
    appState.activeStage = restore ? state?.stage || "lecture" : "lecture";
    syncView();
    renderConversation();
    await showStage(appState.activeStage, restore ? state?.count : 0);
  } catch (e) {
    error(e);
  }
};
function renderConversation() {
  el("chatHistoryList").innerHTML =
    '<div class="p-3 rounded-xl bg-indigo-50 text-xs text-indigo-900">当前课程：' +
    escapeHTML(activeCourse.title) +
    "。可以结合当前板书和已上传资料追问。</div>";
  for (const m of activeCourse.conversations?.[appState.activeUnitId] || [])
    appendChatMessage(m.role, m.content);
}
async function showStage(stage, count = 0) {
  const l = currentLesson();
  appState.activeStage = stage;
  stopPlayback();
  const isQuiz = ["practice", "test"].includes(stage);
  el("whiteboardScrollArea").classList.toggle("hidden", isQuiz);
  el("whiteboardControls").classList.toggle("hidden", isQuiz);
  el("quizArea").classList.toggle("hidden", !isQuiz);
  el("stageBadge").textContent = {
    lecture: "LECTURE · 白板讲解",
    learn: "LEARN · 深度拆解",
    practice: "PRACTICE · 随堂练习",
    test: "TEST · 单元测评",
  }[stage];
  syncView();
  if (isQuiz) {
    if (stage === "practice") practiceDocumentCache.delete(activeCourse.id);
    renderQuiz();
    return;
  }
  if (stage === "learn" && !l.deepSlides && !l.pending) {
    pendingRequest = true;
    setREAState("reason");
    el("whiteboardContent").innerHTML =
      '<div class="p-5 bg-white rounded-xl text-sm">正在生成推导、反例与迁移应用，请稍候……</div>';
    try {
      l.deepSlides = await request(endpoint("deepen"), "POST", {
        lesson: l.id,
      });
    } catch (e) {
      el("whiteboardContent").innerHTML =
        '<div class="p-5 text-sm">' +
        escapeHTML(e.message) +
        button("重试深入讲解", "switchStage('learn')") +
        "</div>";
      throw e;
    } finally {
      pendingRequest = false;
    }
  }
  appState.steps =
    stage === "learn" && l.deepSlides
      ? stepsFrom(l.deepSlides)
      : l.originalSteps || stepsFrom(l.slides);
  appState.renderedStepCount = 0;
  el("whiteboardContent").innerHTML = "";
  el("interruptBanner").classList.add("hidden");
  setREAState("execute");
  if (count > 0) {
    for (let i = 0; i < Math.min(count, appState.steps.length); i++)
      renderNextBoardStep();
    updatePlayPauseUI();
    showToast("已恢复到上次板书位置，点击播放继续");
    for (const [i, m] of (activeCourse.conversations?.[l.id] || []).entries())
      if (m.board)
        insertAdaptBoardBlock(
          activeCourse.conversations[l.id][i - 1]?.content || "历史追问",
          { ...m.board, sources: m.sources },
        );
  } else startBoardPlayback();
}
switchStage = async (stage) => {
  try {
    if (pendingRequest) throw Error("请等待当前请求完成");
    await persistStudy();
    await showStage(
      stage,
      activeCourse.study?.[appState.activeUnitId]?.positions?.[stage] || 0,
    );
    await persistStudy();
  } catch (e) {
    error(e);
  }
};
const baseRenderStep = renderNextBoardStep;
renderNextBoardStep = () => {
  baseRenderStep();
  persistStudy();
};
markCurrentStageDone = () => {
  if (["lecture", "learn"].includes(appState.activeStage)) persistStudy(true);
};
replayBoard = () => {
  if (pendingRequest) return;
  showStage(appState.activeStage === "learn" ? "learn" : "lecture", 0).catch(
    error,
  );
};
handleCraftCourse = async () => {
  const title = el("topicInput").value.trim();
  if (!title || pendingRequest) return;
  pendingRequest = true;
  stopPlayback();
  setREAState("reason");
  el("craftBtn").disabled = true;
  el("craftBtn").querySelector("span").textContent = "正在生成完整课程…";
  showToast("正在生成课程、各单元板书和专属练习，可能需要一两分钟");
  try {
    const c = await request("/courses", "POST", { title });
    pendingRequest = false;
    await refreshCourseList();
    await loadSavedCourse(c.id);
  } catch (e) {
    error(e);
  } finally {
    pendingRequest = false;
    el("craftBtn").disabled = false;
    el("craftBtn").querySelector("span").textContent =
      "生成新课程路径 (Reason)";
    setREAState("execute");
  }
};
async function regenerateUnit() {
  if (pendingRequest) return;
  if (!confirm("将使用课程资料重新生成本单元，替换当前讲解和题目。继续吗？"))
    return;
  pendingRequest = true;
  stopPlayback();
  setREAState("reason");
  showToast("正在根据资料生成本单元……");
  try {
    activeCourse = await request(endpoint("regenerate"), "POST", {
      lesson: appState.activeUnitId,
    });
    pendingRequest = false;
    await selectUnit(appState.activeUnitId, true);
    showToast("讲解和专属题目已保存");
  } catch (e) {
    error(e);
  } finally {
    pendingRequest = false;
    setREAState("execute");
  }
}
handleInterruptSubmit = async (e) => {
  e?.preventDefault();
  const q = el("interruptInput").value.trim();
  if (!q || pendingRequest) return;
  if (["practice", "test"].includes(appState.activeStage))
    await showStage(
      "lecture",
      activeCourse.study?.[appState.activeUnitId]?.positions?.lecture || 0,
    );
  pendingRequest = true;
  const l = currentLesson();
  stopPlayback();
  appState.isInterrupted = true;
  el("interruptBanner").classList.remove("hidden");
  setREAState("adapt");
  el("interruptInput").value = "";
  appendChatMessage("user", q);
  const bubble = appendChatMessage("ai", "正在检索资料并组织补充板书……", true);
  try {
    const r = await request(endpoint("interrupt"), "POST", {
      lesson: l.id,
      question: q,
      count: appState.renderedStepCount,
      stage: appState.activeStage,
    });
    updateChatMessage(bubble, r.chatReply);
    insertAdaptBoardBlock(q, r);
    activeCourse.conversations ??= {};
    const h = (activeCourse.conversations[l.id] ??= []);
    h.push(
      { role: "user", content: q },
      { role: "assistant", content: r.chatReply, board: r, sources: r.sources },
    );
    if (appState.ttsEnabled) speakText(r.chatReply);
  } catch (e) {
    updateChatMessage(bubble, e.message + "。可重试或继续原讲解。");
  } finally {
    pendingRequest = false;
  }
};
const practiceDocumentCache = new Map();
let practiceDocumentLoading = "";
function practiceControls() {
  const docs = practiceDocumentCache.get(activeCourse.id);
  if (!docs) {
    const courseId = activeCourse.id;
    if (practiceDocumentLoading !== courseId) {
      practiceDocumentLoading = courseId;
      request(endpoint("pdf-documents")).then((items) => {
        practiceDocumentCache.set(courseId, items.filter((doc) => doc.canRebuild));
        if (activeCourse?.id === courseId && appState.activeStage === "practice" && el("practiceDocuments"))
          el("practiceDocuments").outerHTML = practiceControls();
      }).catch((e) => {
        if (el("practiceDocuments")) el("practiceDocuments").textContent = e.message;
      }).finally(() => { if (practiceDocumentLoading === courseId) practiceDocumentLoading = ""; });
    }
    return '<div id="practiceDocuments" class="practice-controls">正在读取可用课件…</div>';
  }
  return '<section class="practice-controls"><label for="practiceDocument">选择该讲课件</label><select id="practiceDocument" class="practice-select" ' + (!docs.length ? "disabled" : "") + '>' +
    (docs.length ? docs.map((doc) => '<option value="' + escapeHTML(doc.id) + '" ' + (currentLesson().practice?.documentId === doc.id ? "selected" : "") + '>' + escapeHTML(doc.name) + '</option>').join("") : '<option>暂无已索引课件</option>') +
    '</select><button type="button" class="pdf-action pdf-rebuild-primary practice-generate" onclick="generateLessonPractice(this)" ' + (!docs.length ? "disabled" : "") + '>生成本讲10题（8选择＋2解答）</button><p class="text-xs text-slate-500 mt-2">仅依据所选课件检索出题；解答题对照参考答案自评，不进行 AI 自动评分。' + (!docs.length ? '请先在「课程资料」上传并完成 PDF 索引。' : '') + '</p></section>';
}
async function generateLessonPractice(btn) {
  if (pendingRequest) return;
  const documentId = el("practiceDocument")?.value;
  if (!documentId) return showToast("请选择该讲课件");
  if (currentLesson().practice && !confirm("重新生成会替换本讲当前练习，历史作答保留。确定继续？")) return;
  const courseId = activeCourse.id, lessonId = currentLesson().id;
  pendingRequest = true;
  btn.disabled = true;
  btn.textContent = "正在检索课件并生成10题…";
  try {
    await request(endpoint("practice"), "POST", { lesson: lessonId, documentId });
    const latest = await request("/courses/" + courseId);
    if (activeCourse?.id === courseId) {
      activeCourse = latest;
      if (currentLesson().id === lessonId && appState.activeStage === "practice") renderQuiz();
    }
    showToast("本讲10题已生成，请核对题目与课件出处");
  } catch (e) { error(e); }
  finally {
    pendingRequest = false;
    if (btn.isConnected) { btn.disabled = false; btn.textContent = "生成本讲10题（8选择＋2解答）"; }
  }
}
function practiceSourcesHtml(question, practice) {
  return '<details class="practice-source"><summary>课件出处 · ' + (question.origin === "original" ? "课件原题" : "依据课件改编") + '</summary>' + question.sourceIds.map((id) => {
    const source = practice.sources.find((s) => s.id === id);
    return source ? '<p><strong>' + escapeHTML(source.id + " · " + source.fileName + " · " + (source.pageNumber ? "第" + source.pageNumber + "页" : "页码未返回")) + '</strong></p><p class="whitespace-pre-wrap">' + escapeHTML(source.text) + '</p>' : "";
  }).join("") + '</details>';
}
function latestPracticeAttempt(practice) {
  return [...(activeCourse.attempts || [])].reverse().find((a) => a.lesson === currentLesson().id && a.practiceId === practice.id);
}
function renderLessonPractice(practice, controls) {
  const attempt = latestPracticeAttempt(practice);
  quizAnswers = attempt ? attempt.results.map((r) => r.type === "choice" ? r.selectedIndex : r.selected) : [];
  el("quizBody").innerHTML = controls + '<p class="text-xs text-slate-500 my-3">课件：' + escapeHTML(practice.documentName) + ' · 完整10题 · 引用来自实际检索，内容仍需对照课件核验。</p>' + practice.questions.map((q, i) =>
    '<article class="practice-question"><h4>' + (i + 1) + '. ' + escapeHTML(q.question) + '</h4>' +
    (q.type === "choice" ? q.options.map((o, j) => '<button type="button" class="quiz-opt-' + i + ' practice-option ' + (quizAnswers[i] === j ? 'border-indigo-500 bg-indigo-50' : '') + '" onclick="chooseAnswer(' + i + ',' + j + ',this)">' + String.fromCharCode(65 + j) + '. ' + escapeHTML(o) + '</button>').join("") : '<label for="practiceWritten' + i + '" class="text-xs">你的解答</label><textarea id="practiceWritten' + i + '" class="practice-written" maxlength="10000" rows="5" placeholder="写出推理过程与结论">' + escapeHTML(typeof quizAnswers[i] === "string" ? quizAnswers[i] : "") + '</textarea>') + practiceSourcesHtml(q, practice) + '</article>'
  ).join("") + button("提交并查看详细解答", "submitLessonPractice(this)") + '<div id="practiceResult" class="mt-3"></div>';
  if (attempt) renderLessonPracticeResult(attempt, practice);
  renderMathInContainer(el("quizBody"));
}
function renderLessonPracticeResult(attempt, practice) {
  el("practiceResult").innerHTML = '<h4>选择题答对 ' + attempt.choiceCorrect + '/8</h4><p class="text-xs">解答题未自动评分，请逐项对照参考答案自评。</p>' + attempt.results.map((r, i) =>
    '<section class="practice-answer"><h4>' + (i + 1) + '. ' + escapeHTML(r.question) + '</h4>' +
    (r.type === "choice" ? '<p>' + (r.correct ? '✓ 正确' : '需要复习') + ' · 正确答案：' + escapeHTML(r.answer) + '</p>' : '<p class="whitespace-pre-wrap"><strong>参考答案：</strong>' + escapeHTML(r.referenceAnswer) + '</p>') +
    '<p class="whitespace-pre-wrap"><strong>详细解析：</strong>' + escapeHTML(r.explanation) + '</p>' +
    (r.type === "written" ? '<fieldset><legend>对照要点自评（不是自动评分）</legend>' + r.rubric.map((point, j) => '<label class="practice-rubric">' + escapeHTML(point) + '<select data-practice-assessment="' + i + '" data-point="' + j + '"><option value="">请选择</option><option value="met" ' + (r.selfAssessment?.[j] === "met" ? 'selected' : '') + '>已掌握</option><option value="review" ' + (r.selfAssessment?.[j] === "review" ? 'selected' : '') + '>需要复习</option></select></label>').join("") + '</fieldset>' : '') + '</section>'
  ).join("") + '<button type="button" class="pdf-action practice-save-assessment" onclick="savePracticeAssessment(this)">保存解答题自评</button><p class="text-xs">' + (attempt.completed ? '本次练习已完成自评。' : '两道解答题逐项自评后，本讲练习才标记完成。') + '</p>';
  renderMathInContainer(el("practiceResult"));
}
async function submitLessonPractice(btn) {
  const p = currentLesson().practice;
  const courseId = activeCourse.id, lessonId = currentLesson().id;
  const answers = p.questions.map((q, i) => q.type === "choice" ? quizAnswers[i] : el("practiceWritten" + i).value);
  btn.disabled = true;
  try {
    const x = await request(endpoint("attempt"), "POST", { lesson: lessonId, stage: "practice", practiceId: p.id, answers });
    if (activeCourse?.id !== courseId) return;
    activeCourse.attempts ??= [];
    activeCourse.attempts.push(x);
    activeCourse.study ??= {};
    activeCourse.study[lessonId] = x.study;
    if (currentLesson().id === lessonId && appState.activeStage === "practice" && currentLesson().practice?.id === p.id)
      renderLessonPracticeResult(x, p);
    syncView();
  } catch (e) { error(e); }
  finally { btn.disabled = false; }
}
async function savePracticeAssessment(btn) {
  const p = currentLesson().practice, attempt = latestPracticeAttempt(p);
  const courseId = activeCourse.id, lessonId = currentLesson().id;
  const assessments = attempt.results.map((r, i) => r.type === "written" ? Array.from(document.querySelectorAll('[data-practice-assessment="' + i + '"]')).map((node) => node.value) : null).filter(Boolean);
  btn.disabled = true;
  try {
    const x = await request(endpoint("practice-self-assessment"), "POST", { lesson: lessonId, practiceId: p.id, attemptId: attempt.id, assessments });
    if (activeCourse?.id !== courseId) return;
    const index = activeCourse.attempts.findIndex((a) => a.id === x.id);
    if (index >= 0) activeCourse.attempts[index] = x;
    activeCourse.study[lessonId] = x.study;
    if (currentLesson().id === lessonId && appState.activeStage === "practice" && currentLesson().practice?.id === p.id)
      renderLessonPracticeResult(x, p);
    syncView();
    showToast("自评已保存，练习阶段已完成");
  } catch (e) { error(e); }
  finally { if (btn.isConnected) btn.disabled = false; }
}
function quizItems() {
  return (currentLesson().quiz || []).filter(
    (_, i) => i % 2 === (appState.activeStage === "test" ? 1 : 0),
  );
}
renderQuiz = () => {
  quizAnswers = [];
  const controls = appState.activeStage === "practice" ? practiceControls() : "";
  if (appState.activeStage === "practice" && currentLesson().practice) {
    el("quizTag").textContent = "PRACTICE · 课件10题（8选择＋2解答）";
    renderLessonPractice(currentLesson().practice, controls);
    return;
  }
  const qs = quizItems();
  el("quizTag").textContent =
    appState.activeStage === "test"
      ? "TEST · 独立单元测评"
      : "PRACTICE · 随堂巩固";
  el("quizBody").innerHTML = controls + (appState.activeStage === "practice" && qs.length ? '<p class="text-xs text-slate-500 my-3">以下为原有随堂题；选择课件并生成后，将显示完整10题。</p>' : "") + (qs.length
    ? qs
        .map(
          (q, i) =>
            '<div class="p-4 mb-3 rounded-xl bg-slate-50 border border-slate-200"><p class="text-sm font-semibold">' +
            escapeHTML(q.question) +
            "</p>" +
            q.options
              .map(
                (o, j) =>
                  '<button class="quiz-opt-' +
                  i +
                  ' w-full text-left text-xs p-3 mt-2 border bg-white rounded-xl" onclick="chooseAnswer(' +
                  i +
                  "," +
                  j +
                  ',this)">' +
                  String.fromCharCode(65 + j) +
                  ". " +
                  escapeHTML(o) +
                  "</button>",
              )
              .join("") +
            "</div>",
        )
        .join("") +
      button("提交并查看解析", "submitQuiz(this)") +
      '<div id="attemptResult" class="mt-3 text-sm"></div>'
    : activeCourse?.canvas
      ? '<p class="text-sm">这份课件的正文不足以生成更多独立选择题。可在「深度拆解」中对照原文自测。</p>'
      : '<p class="text-sm">本单元尚无题目，请点击「重生成本单元」。</p>');
  renderMathInContainer(el("quizBody"));
};
function chooseAnswer(i, j, b) {
  quizAnswers[i] = j;
  document
    .querySelectorAll(".quiz-opt-" + i)
    .forEach((x) => x.classList.remove("border-indigo-500", "bg-indigo-50"));
  b.classList.add("border-indigo-500", "bg-indigo-50");
}
async function submitQuiz(btn) {
  btn.disabled = true;
  try {
    const x = await request(endpoint("attempt"), "POST", {
      lesson: appState.activeUnitId,
      stage: appState.activeStage,
      answers: quizAnswers,
    });
    activeCourse.study ??= {};
    activeCourse.study[appState.activeUnitId] = x.study;
    activeCourse.attempts ??= [];
    activeCourse.attempts.push(x);
    el("attemptResult").innerHTML =
      "<b>得分：" +
      x.score +
      " / 100</b>" +
      x.results
        .map(
          (r) =>
            '<div class="p-3 my-2 rounded-xl ' +
            (r.correct ? "bg-emerald-50" : "bg-amber-50") +
            '">' +
            (r.correct ? "✓ 正确" : "需要复习") +
            " · " +
            escapeHTML(r.question) +
            "<p>正确答案：" +
            escapeHTML(r.answer) +
            "</p><p>" +
            escapeHTML(r.explanation) +
            "</p></div>",
        )
        .join("");
    syncView();
    renderMathInContainer(el("attemptResult"));
  } catch (e) {
    error(e);
  } finally {
    btn.disabled = false;
  }
}
let pdfPollTimer = null;
let pdfModalCourseId = "";
let pdfActionPending = false;
let pendingPdfJob = null;
function formatPdfSize(bytes) {
  const size = Number(bytes) || 0;
  return size >= 1e6
    ? (size / 1e6).toFixed(1) + " MB"
    : Math.max(1, Math.round(size / 1000)) + " KB";
}
function pdfDocumentStatus(status) {
  return {
    uploaded: "等待索引",
    indexing: "索引中",
    ready: "可重建",
    failed: "索引失败",
  }[status] || status;
}
function pdfJobStatus(status) {
  return {
    queued: "排队中",
    running: "重建中",
    saving: "保存中",
    completed: "已完成",
    failed: "已失败",
  }[status] || status;
}
function pdfFailureExplanation(doc) {
  const detail = String(doc.error || "");
  const uncertain = /结果待核对|暂停自动重试/.test(detail + " " + (doc.stage || ""));
  let reason = "暂无法判断具体原因。";
  let suggestion = "展开技术详情，使用错误码和 RequestId 排查，或联系服务支持。";
  if (/OutOfCredit/i.test(detail)) {
    reason = "百炼知识库索引服务额度或余额不足。";
    suggestion = "请在阿里云百炼检查索引服务额度、账号欠费及服务开通状态；模型调用额度不一定适用于索引。";
  } else if (/InvalidAccessKey|SignatureDoesNotMatch|InvalidSecurityToken|AuthenticationFailed|Unauthorized|身份验证失败/i.test(detail)) {
    reason = "云端身份验证失败。";
    suggestion = "请在服务端核对 AccessKey 和凭据有效性，更新后重启服务；不要将密钥发送给他人。";
  } else if (/Forbidden|AccessDenied|NoPermission|权限不足/i.test(detail)) {
    reason = "当前账号或工作空间没有执行此操作的权限。";
    suggestion = "请检查 AccessKey 对应账号的百炼权限，以及 WORKSPACE_ID 是否属于当前账号和区域。";
  } else if (/本地.*(?:不存在|已清理)|缺少.*MD5/.test(detail)) {
    reason = "本地待处理文件缺失或记录不完整。";
    suggestion = "请先核对云端是否已有文件、知识库或任务，再处理此失败记录，不要直接重复建库。";
  } else if (/SAFE_CHECK_FAILED/i.test(detail)) {
    reason = "文档未通过云端安全检查。";
    suggestion = "请核对课件内容和百炼文档要求，查看技术详情中的具体检查结果。";
  } else if (/PARSE_FAILED|文档解析失败|没有有效的 PDF 文件头/i.test(detail)) {
    reason = "PDF 未能成功解析。";
    suggestion = "请检查 PDF 是否能正常打开、是否加密或损坏，并参考技术详情中的解析信息。";
  } else if (/ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|超时|timeout|network/i.test(detail)) {
    reason = "连接云端失败或等待响应超时。";
    suggestion = "请检查网络和云服务状态；超时不代表云端操作没有执行。";
  }
  if (uncertain) suggestion += " 云端操作结果仍待核对，请先在百炼控制台确认现有资源，不要盲目重试或重复上传。";
  return { reason, suggestion };
}

function renderPdfWorkflow(docs, jobs) {
  const list = el("pdfDocumentList");
  const jobList = el("pdfJobList");
  if (!list || !jobList) return;
  const enabled = serverMode?.pdfTextbook === "enabled";
  const renderDocument = (doc) => {
          const actions = [];
          if (doc.status === "failed")
            actions.push(
              '<button type="button" class="pdf-action px-3 rounded-xl border border-slate-300 text-xs text-slate-700 hover:bg-slate-100" data-pdf-retry="' +
                escapeHTML(doc.id) +
                '">重试索引</button>' +
              '<button type="button" class="pdf-action pdf-delete-action" data-pdf-delete="' + escapeHTML(doc.id) +
              '" aria-label="删除失败文档" title="删除本地失败记录"><i data-lucide="trash-2" aria-hidden="true" class="w-4 h-4"></i></button>',
            );
          if (doc.canRebuild)
            actions.push(
              '<button type="button" class="pdf-action pdf-rebuild-primary px-3 rounded-xl text-white text-xs font-semibold" data-pdf-rebuild="' +
                escapeHTML(doc.id) +
                '" ' +
                (enabled ? "" : "disabled") +
                ">依据此 PDF 创建课程新版本</button>",
            );
          const outline = doc.outline?.units?.length
            ? '<details class="mt-2"><summary class="cursor-pointer min-h-11 flex items-center text-xs font-semibold text-indigo-700">查看识别出的课程骨架</summary><ol class="list-decimal pl-5 text-xs leading-6 text-slate-600">' +
              doc.outline.units
                .map(
                  (unit) =>
                    "<li><strong>" +
                    escapeHTML(unit.title) +
                    "</strong> · " +
                    escapeHTML(unit.chapter || "章节未标注") +
                    "</li>",
                )
                .join("") +
              "</ol></details>"
            : "";
          const failure = doc.status === "failed" ? pdfFailureExplanation(doc) : null;
          return (
            '<article class="pdf-document-item"><div class="flex flex-wrap items-start justify-between gap-2"><div class="min-w-0"><p class="text-sm font-semibold break-words">' +
            escapeHTML(doc.name) +
            '</p><p class="text-xs text-slate-500 mt-1">' +
            escapeHTML(formatPdfSize(doc.bytes)) +
            " · " +
            escapeHTML(pdfDocumentStatus(doc.status)) +
            '</p></div><div class="flex flex-wrap gap-2">' +
            actions.join("") +
            '</div></div><p class="text-xs text-slate-600 mt-2">' +
            escapeHTML(doc.stage || "") +
            "</p>" +
            (failure
              ? '<div class="pdf-failure-hint"><p><strong>失败原因：</strong>' + escapeHTML(failure.reason) +
                '</p><p class="mt-1"><strong>建议处理：</strong>' + escapeHTML(failure.suggestion) + '</p></div>'
              : "") +
            (doc.error
              ? '<details class="pdf-error-details"><summary>技术详情</summary><p class="text-xs text-red-700 mt-2 whitespace-pre-wrap">' +
                escapeHTML(doc.error) +
                "</p></details>"
              : "") +
            outline +
            "</article>"
          );
  };
  const uploaded = docs.filter((doc) => doc.status !== "failed");
  const failed = docs.filter((doc) => doc.status === "failed");
  const group = (id, title, items, empty) =>
    '<section class="pdf-document-group" aria-labelledby="' + id + '"><h4 id="' + id +
    '" class="pdf-document-group-title">' + title + '（' + items.length + '）</h4>' +
    (items.length ? items.map(renderDocument).join("") : '<p class="pdf-document-empty">' + empty + '</p>') + '</section>';
  list.innerHTML = group("pdfUploadedTitle", "已上传文档", uploaded, "暂无已上传文档。") +
    group("pdfFailedTitle", "上传失败文档", failed, "暂无上传失败文档。");
  jobList.innerHTML = jobs.length
    ? '<h4 class="text-xs font-bold text-slate-700 mt-5 mb-1">重建任务</h4>' +
      jobs
        .map(
          (job) =>
            '<article class="pdf-job-item"><div class="flex flex-wrap justify-between gap-2 text-xs"><strong>' +
            escapeHTML(pdfJobStatus(job.status)) +
            " · " +
            (Number(job.progress) || 0) +
            "%</strong><span>" +
            escapeHTML(job.stage || "") +
            '</span></div><progress class="w-full h-2 mt-2 accent-indigo-600" max="100" value="' +
            Math.max(0, Math.min(100, Number(job.progress) || 0)) +
            '" aria-label="PDF 课程重建进度"></progress>' +
            (job.error
              ? '<p class="text-xs text-red-700 mt-2 whitespace-pre-wrap">' +
                escapeHTML(job.error) +
                "</p>"
              : "") +
            (job.status === "completed" && job.resultCourse
              ? '<button type="button" class="pdf-action mt-2 px-3 rounded-xl border border-indigo-300 text-xs text-indigo-700 hover:bg-indigo-50" data-pdf-open-course="' +
                escapeHTML(job.resultCourse) +
                '">打开新课程版本</button>'
              : "") +
            "</article>",
        )
        .join("")
    : "";
  list.querySelectorAll("[data-pdf-retry]").forEach((button) =>
    button.addEventListener("click", () => retryPdfIndex(button.dataset.pdfRetry, button)),
  );
  list.querySelectorAll("[data-pdf-delete]").forEach((button) =>
    button.addEventListener("click", () => deleteFailedPdf(button.dataset.pdfDelete, button)),
  );
  list.querySelectorAll("[data-pdf-rebuild]").forEach((button) =>
    button.addEventListener("click", () => startPdfRebuild(button.dataset.pdfRebuild, button)),
  );
  jobList.querySelectorAll("[data-pdf-open-course]").forEach((button) =>
    button.addEventListener("click", () => openRebuiltCourse(button.dataset.pdfOpenCourse)),
  );
  const live = el("pdfLiveStatus");
  if (live && !pdfActionPending) {
    const activeJob = jobs.find((job) => ["queued", "running", "saving"].includes(job.status));
    const activeDoc = docs.find((doc) => ["uploaded", "indexing"].includes(doc.status));
    if (activeJob) live.textContent = activeJob.stage + "（" + activeJob.progress + "%）";
    else if (activeDoc) live.textContent = activeDoc.stage;
    else if (docs.some((doc) => doc.status === "failed"))
      live.textContent = "有 PDF 处理失败，请在上传失败文档中查看原因，确认后再重试。";
    else if (docs.some((doc) => doc.status === "ready"))
      live.textContent = "PDF 已就绪，可创建课程新版本；原课程不会被覆盖。";
    else live.textContent = "尚无待处理 PDF，可选择教材上传。";
  }
  lucide.createIcons();
}
function pdfWorkflowActive(docs, jobs) {
  return [...docs, ...jobs].some((item) =>
    ["uploaded", "indexing", "queued", "running", "saving"].includes(item.status),
  );
}
function schedulePdfPoll(delay = 1200) {
  clearTimeout(pdfPollTimer);
  pdfPollTimer = setTimeout(pollPdfWorkflow, delay);
}
async function refreshPdfView() {
  const courseId = pdfModalCourseId;
  if (!courseId || !el("pdfDocumentList")) return null;
  const [docs, jobs] = await Promise.all([
    request("/courses/" + courseId + "/pdf-documents"),
    request("/courses/" + courseId + "/pdf-jobs"),
  ]);
  if (courseId !== pdfModalCourseId || !el("pdfDocumentList")) return null;
  renderPdfWorkflow(docs, jobs);
  return { docs, jobs };
}
async function pollPdfWorkflow() {
  const courseId = pdfModalCourseId;
  if (!courseId || !el("pdfDocumentList")) return;
  try {
    const state = await refreshPdfView();
    if (!state) return;
    const pending = pendingPdfJob?.courseId === courseId
      ? state.jobs.find((job) => job.id === pendingPdfJob.id)
      : null;
    if (pending?.status === "completed" && pending.resultCourse) {
      pendingPdfJob = null;
      await refreshCourseList();
      el("workModal").close();
      showToast("PDF 课程新版本已保存，原课程未修改");
      await loadSavedCourse(pending.resultCourse);
      return;
    }
    if (pending?.status === "failed") {
      pendingPdfJob = null;
      showToast("PDF 重建已停止，原课程未修改");
    }
    if (pdfWorkflowActive(state.docs, state.jobs) || pending) schedulePdfPoll();
  } catch (e) {
    error(e);
    schedulePdfPoll(3000);
  }
}
async function openMaterials() {
  if (activeCourse.canvas) {
    const {id,files} = activeCourse.canvas;
    dialog('<h3 class="font-bold mb-3">已导入课件</h3><ul class="space-y-2 text-sm">' +
      files.map(f => '<li><a class="text-indigo-700 underline" target="_blank" rel="noopener" href="/api/canvas/material/' +
        encodeURIComponent(id) + '/' + encodeURIComponent(f.id) + '">' + escapeHTML(f.name) + '</a></li>').join("") + '</ul>');
    return;
  }
  const courseId = activeCourse.id;
  clearTimeout(pdfPollTimer);
  pdfModalCourseId = courseId;
  try {
    const [pdfDocs, pdfJobs] = await Promise.all([
      request(endpoint("pdf-documents")),
      request(endpoint("pdf-jobs")),
    ]);
    if (activeCourse?.id !== courseId) return;
    const enabled = serverMode?.pdfTextbook === "enabled";
    const maxMb = Math.round((Number(serverMode?.pdfMaxBytes) || 100e6) / 1e6);
    const notice = enabled
      ? "阿里云百炼负责 PDF 解析、独立知识库索引和原文检索，DeepSeek 依据真实切片生成课程骨架及最终课程。检索不到可核验原文时会停止，不会按模型记忆补写。"
      : "PDF 教材模式尚未启用：请在服务端配置阿里云 AccessKey、WORKSPACE_ID 和 LLM_API_KEY，然后重启。配置完成后即可在下方上传并索引 PDF。";
    dialog(
      '<h3 class="font-bold mb-3">课程资料 · 百炼 PDF</h3><section class="pdf-workflow-section" aria-labelledby="pdfMaterialsTitle"><div class="flex flex-wrap items-center justify-between gap-2"><h4 id="pdfMaterialsTitle" class="text-sm font-bold">PDF 教材模式</h4><span class="text-xs ' +
        (enabled ? "text-emerald-700" : "text-slate-500") +
        '">' +
        (enabled ? "已配置" : "未配置") +
        '</span></div><p id="pdfConfigNotice" class="text-xs leading-6 text-slate-600 mt-2">' +
        notice +
        '</p><label for="pdfFile" class="block text-xs font-semibold mt-4 mb-2">选择 PDF 教材（最大 ' +
        maxMb +
        ' MB，原始文件流式上传，不转 Base64）</label><input id="pdfFile" type="file" accept="application/pdf,.pdf" class="text-xs w-full min-h-11" ' +
        (enabled ? "" : "disabled") +
        '><label class="flex items-start gap-2 text-xs leading-5 text-slate-700 mt-3 cursor-pointer"><input id="pdfConsent" type="checkbox" class="mt-1 w-4 h-4" ' +
        (enabled ? "" : "disabled") +
        '><span>我明确同意将此 PDF 发送至阿里云百炼进行解析、建立独立知识库索引并用于检索；文件名和课程内容将离开本机，云端资料需按自己的保留策略另行管理。</span></label><div class="flex flex-wrap items-center gap-3 mt-3"><button id="pdfUploadBtn" type="button" onclick="uploadPdfTextbook(this)" class="pdf-action pdf-upload-primary px-4 rounded-xl text-white text-xs font-semibold" ' +
        (enabled ? "" : "disabled") +
        '>上传并开始索引</button><span id="pdfLiveStatus" role="status" aria-live="polite" class="text-xs text-slate-500">索引期间可关闭弹窗，稍后回到本课程查看。</span></div><label for="pdfCourseTitle" class="block text-xs font-semibold mt-5 mb-2">新课程版本标题</label><input id="pdfCourseTitle" type="text" class="w-full min-h-11 border border-slate-300 rounded-xl px-3 text-sm" value="' +
        escapeHTML(activeCourse.title + " · PDF 版") +
        '" ' +
        (enabled ? "" : "disabled") +
        '><div id="pdfDocumentList" class="mt-3"></div><div id="pdfJobList"></div></section>',
    );
    renderPdfWorkflow(pdfDocs, pdfJobs);
    lucide.createIcons();
    if (pdfWorkflowActive(pdfDocs, pdfJobs) || pendingPdfJob?.courseId === courseId)
      schedulePdfPoll(300);
  } catch (e) {
    error(e);
  }
}
async function uploadPdfTextbook(btn) {
  if (pdfActionPending) return;
  const file = el("pdfFile").files[0];
  if (!file) return showToast("请先选择 PDF 教材");
  if (!el("pdfConsent").checked)
    return showToast("上传第三方服务前，请勾选明确同意");
  if (!/\.pdf$/i.test(file.name)) return showToast("PDF 教材模式只接受 .pdf 文件");
  const maxBytes = Number(serverMode?.pdfMaxBytes) || 100e6;
  if (file.size > maxBytes)
    return showToast("PDF 超过 " + Math.round(maxBytes / 1e6) + " MB 限制");
  pdfActionPending = true;
  btn.disabled = true;
  btn.textContent = "正在上传…";
  el("pdfLiveStatus").textContent = "正在流式上传 PDF，请勿重复提交。";
  try {
    const response = await fetch("/api" + endpoint("pdf-documents"), {
      method: "POST",
      headers: {
        "Content-Type": "application/pdf",
        "X-File-Name": encodeURIComponent(file.name),
        "X-PDF-Consent": "aliyun-bailian-knowledge-base-v1",
      },
      body: file,
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || "PDF 上传失败");
    el("pdfFile").value = "";
    el("pdfConsent").checked = false;
    const message = result.message || "PDF 已接收，阿里云百炼正在解析并建立索引";
    showToast(message);
    el("pdfLiveStatus").textContent = message;
    const state = await refreshPdfView();
    if (state && pdfWorkflowActive(state.docs, state.jobs)) schedulePdfPoll(300);
  } catch (e) {
    error(e);
    if (el("pdfLiveStatus")) el("pdfLiveStatus").textContent = e.message;
  } finally {
    pdfActionPending = false;
    if (btn.isConnected) {
      btn.disabled = false;
      btn.textContent = "上传并开始索引";
    }
  }
}
async function deleteFailedPdf(documentId, btn) {
  if (pdfActionPending) return;
  if (!confirm("仅删除本地失败记录及残留 PDF，不会删除百炼云端文件、知识库或课程。云端资源仍需在控制台处理，重新上传可能产生重复云资源。确定删除？")) return;
  pdfActionPending = true;
  btn.disabled = true;
  try {
    await request(endpoint("pdf-documents/" + documentId), "DELETE");
    showToast("本地失败记录已删除，云端资源未删除");
    pdfActionPending = false;
    const state = await refreshPdfView();
    if (state && pdfWorkflowActive(state.docs, state.jobs)) schedulePdfPoll(300);
  } catch (e) {
    error(e);
  } finally {
    pdfActionPending = false;
    if (btn.isConnected) btn.disabled = false;
  }
}

async function retryPdfIndex(documentId, btn) {
  if (pdfActionPending) return;
  pdfActionPending = true;
  btn.disabled = true;
  try {
    await request(endpoint("pdf-documents/" + documentId + "/retry"), "POST", {});
    showToast("已重新开始索引");
    const state = await refreshPdfView();
    if (state) schedulePdfPoll(300);
  } catch (e) {
    error(e);
  } finally {
    pdfActionPending = false;
    if (btn.isConnected) btn.disabled = false;
  }
}
async function startPdfRebuild(documentId, btn) {
  if (pdfActionPending) return;
  const title = el("pdfCourseTitle").value.trim();
  if (!title) return showToast("请填写新课程版本标题");
  pdfActionPending = true;
  btn.disabled = true;
  try {
    const job = await request(endpoint("pdf-rebuild"), "POST", { documentId, title });
    pendingPdfJob = { id: job.id, courseId: activeCourse.id };
    showToast("重建任务已开始；只有完整生成并校验后才会另存新版本");
    const state = await refreshPdfView();
    if (state) schedulePdfPoll(300);
  } catch (e) {
    error(e);
  } finally {
    pdfActionPending = false;
    if (btn.isConnected) btn.disabled = false;
  }
}
async function openRebuiltCourse(id) {
  try {
    el("workModal").close();
    await refreshCourseList();
    await loadSavedCourse(id);
  } catch (e) {
    error(e);
  }
}
function openNotes() {
  dialog(
    '<h3 class="font-bold mb-3">本单元笔记</h3><textarea id="noteEditor" class="border rounded-xl p-3 w-full text-sm" rows="10">' +
      escapeHTML(activeCourse.notes?.[appState.activeUnitId] || "") +
      "</textarea>" +
      button("保存笔记", "saveNote(this)"),
  );
}
async function saveNote(btn) {
  btn.disabled = true;
  try {
    const text = el("noteEditor").value;
    await request(endpoint("notes"), "POST", {
      lesson: appState.activeUnitId,
      text,
    });
    activeCourse.notes ??= {};
    activeCourse.notes[appState.activeUnitId] = text;
    showToast("笔记已保存");
    el("workModal").close();
  } catch (e) {
    error(e);
  } finally {
    btn.disabled = false;
  }
}
function openReview() {
  const wrong = (activeCourse.attempts || []).flatMap((a) =>
    a.results
      .filter((r) => r.correct === false)
      .map((r) => ({ ...r, title: a.title, created: a.created })),
  );
  dialog(
    '<h3 class="font-bold mb-3">错题记录</h3><div class="max-h-96 overflow-auto text-sm">' +
      (wrong.length
        ? wrong
            .map(
              (r) =>
                '<div class="p-3 border-b"><small>' +
                escapeHTML(r.title) +
                "</small><p>" +
                escapeHTML(r.question) +
                '</p><p class="text-amber-700">你的答案：' +
                escapeHTML(r.selected) +
                "</p><p>正确答案：" +
                escapeHTML(r.answer) +
                "</p><p>" +
                escapeHTML(r.explanation) +
                "</p></div>",
            )
            .join("")
        : "还没有错题，完成练习后会自动记录。") +
      "</div>",
  );
}
let settingsFormState = null;
let settingsFocusReturn = null;
let settingsOpenVersion = 0;
const settingsLabels = {
  LLM_API_KEY: "模型 API Key", DEEPSEEK_SEARCH_API_KEY: "DeepSeek 搜索 API Key",
  TAVILY_API_KEY: "Tavily API Key", BRAVE_SEARCH_API_KEY: "Brave API Key",
  ALIBABA_CLOUD_ACCESS_KEY_ID: "阿里云 AccessKey ID", ALIBABA_CLOUD_ACCESS_KEY_SECRET: "阿里云 AccessKey Secret",
};
function updateApiModeLabel() {
  el("apiModeLabel").textContent = (serverMode?.settingsRestartRequired ? "待重启 · " : "") +
    (serverMode?.mode === "live" ? "服务端模型 · " + serverMode.model : "未配置模型 · 示范课");
}
async function settingsRequest(method = "GET", payload) {
  const response = await fetch("/api/settings", {
    method, headers: { "X-HyperKnow-Settings": "1", ...(method === "POST" ? { "Content-Type": "application/json" } : {}) },
    ...(payload ? { body: JSON.stringify(payload) } : {}), cache: "no-store",
  });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || "配置操作失败");
  return value;
}
function settingsInput(key, label, value, hint = "") {
  return '<label class="settings-field" for="setting-' + key + '"><span>' + label + '</span><input id="setting-' + key + '" data-setting-value="' + key + '" value="' + escapeHTML(value) + '" maxlength="1000" autocomplete="off">' + (hint ? '<small>' + hint + '</small>' : '') + '</label>';
}
function settingsSecret(key, state) {
  return '<div class="settings-field"><label for="setting-' + key + '">' + settingsLabels[key] + '</label><input type="password" id="setting-' + key + '" data-setting-secret="' + key + '" maxlength="4000" autocomplete="off" placeholder="' + (state.secrets[key] ? '已配置，留空保留' : '未配置') + '"><label class="settings-check"><input type="checkbox" data-setting-clear="' + key + '">清除此凭据（重启后也不回退到 .env）</label></div>';
}
const protocolLabels = { 'chat-completions': 'OpenAI Chat Completions', responses: 'OpenAI Responses', 'anthropic-messages': 'Anthropic Messages' };
let providerEditingId = null;
function renderProviderManager(state) {
  const profiles = state.profiles || [];
  return '<fieldset class="settings-group"><legend>模型供应商</legend><p class="settings-help">当前运行：' + escapeHTML(state.runningProfile?.name || '现有配置') + '；下次启动：' + escapeHTML(profiles.find((p) => p.id === state.activeProfileId)?.name || '现有配置') + '。保存或切换后重启生效。</p><div class="provider-list">' + profiles.map((p) => '<article class="provider-card"><strong>' + escapeHTML(p.name) + '</strong><p>' + escapeHTML(protocolLabels[p.protocol] || p.protocol) + ' · ' + escapeHTML(p.model) + '</p><small>' + (p.hasKey ? '密钥已配置' : '未配置密钥') + (p.id === state.activeProfileId ? ' · 下次使用' : '') + '</small><div class="provider-actions"><button type="button" data-provider-edit="' + escapeHTML(p.id) + '">编辑</button><button type="button" data-provider-select="' + escapeHTML(p.id) + '" ' + (p.id === state.activeProfileId ? 'disabled' : '') + '>设为使用项</button><button type="button" data-provider-delete="' + escapeHTML(p.id) + '" ' + (p.id === state.activeProfileId || profiles.length < 2 ? 'disabled' : '') + '>删除</button></div></article>').join('') + '</div><button type="button" class="pdf-action" onclick="editModelProvider()">＋ 新增供应商</button><div id="providerEditor"></div><p id="providerMessage" role="status" class="settings-message"></p></fieldset>';
}
function bindProviderActions() {
  const form = el('settingsForm');
  form.querySelectorAll('[data-provider-edit]').forEach((b) => b.addEventListener('click', () => editModelProvider(b.dataset.providerEdit)));
  form.querySelectorAll('[data-provider-select]').forEach((b) => b.addEventListener('click', () => providerOperation({ action: 'select', id: b.dataset.providerSelect }, b)));
  form.querySelectorAll('[data-provider-delete]').forEach((b) => b.addEventListener('click', () => { if (confirm('删除此供应商的本地配置和密钥？当前运行进程在重启前仍使用启动配置。')) providerOperation({ action: 'delete', id: b.dataset.providerDelete }, b); }));
}
function providerInput(key, label, value = '', password = false) {
  return '<label class="settings-field" for="provider-' + key + '"><span>' + label + '</span><input id="provider-' + key + '" ' + (password ? 'type="password" placeholder="留空保留已有密钥"' : 'value="' + escapeHTML(value) + '"') + ' maxlength="' + (password ? '4000' : '1000') + '" autocomplete="off"></label>';
}
function editModelProvider(id) {
  const p = settingsFormState.profiles.find((item) => item.id === id);
  providerEditingId = p?.id || null;
  el('providerEditor').innerHTML = '<section class="provider-editor"><h4>' + (p ? '编辑供应商' : '新增供应商') + '</h4>' + providerInput('name', '名称', p?.name) + '<label class="settings-field" for="provider-protocol"><span>接口协议</span><select id="provider-protocol">' + Object.entries(protocolLabels).map(([key, label]) => '<option value="' + key + '" ' + (p?.protocol === key ? 'selected' : '') + '>' + label + '</option>').join('') + '</select></label>' + providerInput('baseURL', 'API 服务根地址', p?.baseURL || 'https://api.deepseek.com') + '<p class="settings-help">Chat/Responses 填服务商提供的根地址或 /v1；Messages 填根地址或 /v1。不要填 /chat/completions、/responses 或 /messages。供应商必须实际支持所选协议。</p>' + providerInput('model', '默认模型名称', p?.model || '') + providerInput('apiKey', p?.hasKey ? 'API Key（已配置，留空保留）' : 'API Key（未配置）', '', true) + '<label class="settings-check"><input id="provider-clear-key" type="checkbox">清除此供应商密钥</label><details><summary>高级：角色模型（留空继承默认模型）</summary>' + ['planner', 'writer', 'extractor'].map((role) => providerInput(role, { planner: '调研规划模型', writer: '研究回答模型', extractor: '内容提取模型' }[role], p?.models?.[role])).join('') + '</details><div class="settings-actions"><button type="button" onclick="cancelProviderEdit()">取消编辑</button><button type="button" class="pdf-action pdf-rebuild-primary" onclick="saveModelProvider(this)">保存供应商</button></div></section>';
  el('provider-name').focus();
}
function cancelProviderEdit() {
  if (el('provider-apiKey')) el('provider-apiKey').value = '';
  el('providerEditor').innerHTML = '';
  providerEditingId = null;
}
async function providerOperation(operation, button) {
  if (button) button.disabled = true;
  const version = settingsOpenVersion;
  try {
    const state = await settingsRequest('POST', { provider: operation });
    serverMode.settingsRestartRequired = state.restartRequired;
    updateApiModeLabel();
    if (version === settingsOpenVersion && !el('apiModal').classList.contains('hidden')) {
      renderSettingsForm(state);
      el('providerMessage').textContent = '供应商配置已保存，重启项目后生效；未进行云端验证。';
    }
  } catch (e) { if (el('providerMessage')) el('providerMessage').textContent = e.message; }
  finally { if (button?.isConnected) button.disabled = false; }
}
async function saveModelProvider(button) {
  const value = (key) => el('provider-' + key).value;
  const profile = { ...(providerEditingId ? { id: providerEditingId } : {}), name: value('name'), protocol: value('protocol'), baseURL: value('baseURL'), model: value('model'), apiKey: value('apiKey'), models: Object.fromEntries(['planner', 'writer', 'extractor'].map((role) => [role, value(role)])) };
  await providerOperation({ action: 'save', profile, clearKey: el('provider-clear-key').checked }, button);
}
function renderSettingsForm(state) {
  settingsFormState = state;
  const v = state.values;
  el("settingsForm").innerHTML = '<p class="settings-notice">本机共享配置，不是多用户独立账号。保存到本地 data/settings.json，优先于 .env，重启后生效。密钥以明文存储在本机文件，请保护电脑和备份。</p>' +
    '<p id="settingsRestartNotice" class="settings-notice" ' + (state.restartRequired ? '' : 'hidden') + '>配置已保存，请关闭启动窗口后重新运行 start.bat。当前请求仍使用原配置；保存不会验证密钥、额度或自动调用云端。</p>' +
    renderProviderManager(state) +
    '<details class="settings-group"><summary>搜索服务配置</summary><label class="settings-field" for="setting-SEARCH_PROVIDER"><span>搜索提供商</span><select id="setting-SEARCH_PROVIDER" data-setting-value="SEARCH_PROVIDER">' +
    [["auto", "自动选择"], ["deepseek", "DeepSeek"], ["tavily", "Tavily"], ["brave", "Brave"], ["duckduckgo", "DuckDuckGo"]].map(([key, label]) => '<option value="' + key + '" ' + (v.SEARCH_PROVIDER === key ? 'selected' : '') + '>' + label + '</option>').join('') + '</select></label>' +
    ['COURSE_SEARCH_ENABLED', 'SEARCH_FETCH_PAGES'].map((key) => '<label class="settings-check"><input type="checkbox" data-setting-boolean="' + key + '" ' + (v[key] ? 'checked' : '') + '>' + (key === 'COURSE_SEARCH_ENABLED' ? '启用课程联网检索' : '读取网页正文') + '</label>').join('') +
    '<p class="settings-help">DeepSeek 搜索仅在选中 Chat Completions 协议且主 API 地址为官方 DeepSeek 时复用主密钥；其它情况请填写独立搜索密钥。密钥只发送给对应服务商。</p>' +
    ['DEEPSEEK_SEARCH_API_KEY', 'TAVILY_API_KEY', 'BRAVE_SEARCH_API_KEY'].map((key) => settingsSecret(key, state)).join('') + '</details>' +
    '<details class="settings-group"><summary>百炼 PDF 配置</summary><p class="settings-help">用于文档解析、索引和原文检索，索引服务可能单独收费。已填写不代表权限或额度可用。</p>' +
    settingsSecret('ALIBABA_CLOUD_ACCESS_KEY_ID', state) + settingsSecret('ALIBABA_CLOUD_ACCESS_KEY_SECRET', state) +
    settingsInput('WORKSPACE_ID', '百炼业务空间 ID', v.WORKSPACE_ID) + '<label class="settings-field" for="setting-BAILIAN_ENDPOINT"><span>百炼区域</span><select id="setting-BAILIAN_ENDPOINT" data-setting-value="BAILIAN_ENDPOINT"><option value="bailian.cn-beijing.aliyuncs.com">北京（bailian.cn-beijing.aliyuncs.com）</option></select></label><p class="settings-help">页面首版仅支持北京区域，不接受自定义百炼地址，避免泄漏凭据。</p></details>' +
    '<p id="settingsMessage" role="status" class="settings-message"></p><div class="settings-actions"><button type="button" onclick="closeApiModal()" class="pdf-action">取消</button><button type="submit" id="saveSettingsBtn" class="pdf-action pdf-rebuild-primary">保存搜索与百炼（重启生效）</button></div>';
  bindProviderActions();
}
openApiModal = async () => {
  const version = ++settingsOpenVersion;
  settingsFocusReturn = document.activeElement;
  el("apiModal").classList.remove("hidden");
  el("apiModal").querySelector('.settings-close')?.focus();
  el("settingsForm").innerHTML = '<p role="status">正在读取配置…</p>';
  el("serverStatus").textContent = '当前运行：' + (serverMode?.mode === 'live' ? serverMode.model : '示范模式') + '；PDF：' + (serverMode?.pdfTextbook === 'enabled' ? '已启用' : '未启用');
  try { const state = await settingsRequest(); if (version === settingsOpenVersion && !el("apiModal").classList.contains("hidden")) renderSettingsForm(state); }
  catch (e) { if (version === settingsOpenVersion) el("settingsForm").textContent = e.message; }
};
function closeApiModal() {
  settingsOpenVersion += 1;
  el("settingsForm").querySelectorAll('input[type="password"]').forEach((input) => { input.value = ''; });
  el("apiModal").classList.add("hidden");
  settingsFormState = null;
  settingsFocusReturn?.focus();
}
window.addEventListener("keydown", (event) => {
  if (el("apiModal").classList.contains("hidden")) return;
  if (event.key === "Escape") { event.preventDefault(); closeApiModal(); }
  if (event.key !== "Tab") return;
  const controls = Array.from(el("apiModal").querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), summary')).filter((node) => node.getClientRects().length);
  const first = controls[0], last = controls[controls.length - 1];
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
});
async function saveServiceSettings(event) {
  event.preventDefault();
  const form = el("settingsForm"), button = el("saveSettingsBtn");
  if (!button || button.disabled || !settingsFormState) return;
  const values = {}, secrets = {}, clearSecrets = [];
  form.querySelectorAll('[data-setting-value]').forEach((input) => { values[input.dataset.settingValue] = input.value; });
  form.querySelectorAll('[data-setting-boolean]').forEach((input) => { values[input.dataset.settingBoolean] = input.checked; });
  form.querySelectorAll('[data-setting-secret]').forEach((input) => { if (input.value) secrets[input.dataset.settingSecret] = input.value; });
  form.querySelectorAll('[data-setting-clear]:checked').forEach((input) => clearSecrets.push(input.dataset.settingClear));
  button.disabled = true;
  try {
    const state = await settingsRequest('POST', { values, secrets, clearSecrets });
    serverMode.settingsRestartRequired = state.restartRequired;
    updateApiModeLabel();
    if (!el("apiModal").classList.contains("hidden")) {
      renderSettingsForm(state);
      el("settingsMessage").textContent = state.restartRequired ? '已保存。请重启项目后使用新配置，保存未进行云端验证。' : '配置已保存，与当前启动配置一致。';
    }
  } catch (e) { if (el("settingsMessage")) el("settingsMessage").textContent = e.message; }
  finally { if (button.isConnected) button.disabled = false; }
}
window.addEventListener("DOMContentLoaded", async () => {
  try {
    localStorage.removeItem("hyperknow_rea_api");
    serverMode = await request("/status");
    updateApiModeLabel();
    const params = new URLSearchParams(location.search);
    if (/^canvas-[1-9]\d{0,15}$/.test(params.get("course") || "") && params.has("lesson")) {
      await refreshCourseList();
      await loadSavedCourse(params.get("course"),params.get("lesson"));
    } else await showCourseHome();
    lucide.createIcons();
  } catch (e) {
    error(e);
  }
});

exportMarkdown = () => {
  const l = currentLesson();
  const blocks = Array.from(el("whiteboardContent").children)
    .map((x) => x.innerText)
    .join("\n\n");
  const text =
    "# " +
    l.title +
    "\n\n" +
    blocks +
    "\n\n## 课堂笔记\n" +
    (activeCourse.notes?.[l.id] || "");
  const a = document.createElement("a"),
    url = URL.createObjectURL(
      new Blob([text], { type: "text/markdown;charset=utf-8" }),
    );
  a.href = url;
  a.download = l.title.replace(/[<>:"/\\|?*]/g, "_") + ".md";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
function setPageView(view) {
  document.body.dataset.view = view;
  el("courseHome").hidden = view !== "home";
  el("courseWorkspace").hidden = view === "home";
}
async function showCourseHome() {
  try {
    if (pendingRequest) throw Error("请等待当前模型请求完成");
    if (activeCourse) {
      await persistStudy();
      await studyQueue;
    }
    stopPlayback();
    activeCourse = null;
    if (new URLSearchParams(location.search).has("lesson")) history.replaceState(null, "", "/");
    setPageView("home");
    await refreshCourseList();
    renderHomeCourses();
  } catch (e) {
    error(e);
  }
}
function renderHomeCourses() {
  el("homeCourseCount").textContent = "(" + savedCourses.length + ")";
  el("homeCourseGrid").innerHTML =
    savedCourses
      .map((c, i) => {
        const total = c.lessonCount * 4;
        const done = c.completedStages;
        const pct = Math.round((done / Math.max(total, 1)) * 100);
        return (
          '<button data-open-course="' +
          c.id +
          '" class="text-left bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm hover:border-indigo-300 hover:shadow-md transition-all flex flex-col"><div class="h-24 w-full bg-gradient-to-br ' +
          [
            "from-indigo-50 to-violet-100",
            "from-sky-50 to-indigo-100",
            "from-emerald-50 to-teal-100",
          ][i % 3] +
          ' p-5 flex items-center justify-between"><span class="text-3xl text-indigo-500">' +
          ["∑", "◇", "∫"][i % 3] +
          '</span><span class="text-xs bg-white/80 rounded-full px-3 py-1 text-slate-600">' +
          (c.canvas ? "Canvas 课程" : c.seedKey ? "内置示范课" : "我的课程") +
          '</span></div><div class="p-5 flex-1 w-full"><h3 class="font-bold text-base text-slate-900 mb-2">' +
          escapeHTML(c.title) +
          '</h3><p class="text-xs text-slate-500 mb-5 leading-relaxed">' +
          (c.canvas ? c.canvas.fileCount + " 份课件" + (c.unitCount ? " · " + c.unitCount + " 课" : "") : c.unitCount +
          " 个单元 · " +
          (c.description
            ? escapeHTML(c.description.slice(0, 90))
            : "讲解、练习与一对一追问")) +
          (c.canvas ? '</p><span class="text-xs text-indigo-600 font-semibold">选择课次 →</span></div></button>' :
          '</p><div class="h-1 bg-slate-100 rounded-full overflow-hidden"><div class="h-full bg-indigo-500" style="width:' +
          pct +
          '%"></div></div><div class="flex justify-between text-xs mt-3"><span class="text-slate-400">学习进度 ' +
          pct +
          '%</span><span class="text-indigo-600 font-semibold">' +
          (done ? "继续学习" : "进入课程") +
          "</span></div></div></button>")
        );
      })
      .join("") ||
    '<p class="text-slate-500">还没有课程，在上方创建你的第一门课程。</p>';
  el("homeCourseGrid")
    .querySelectorAll("[data-open-course]")
    .forEach((b) =>
      b.addEventListener("click", () => loadSavedCourse(b.dataset.openCourse)),
    );
}
async function createFromHome() {
  const topic = el("homeTopic").value.trim();
  if (!topic) {
    showToast("请输入课程主题与学习目标");
    el("homeTopic").focus();
    return;
  }
  if (pendingRequest) return;
  const btn = el("homeCreateBtn");
  btn.disabled = true;
  btn.textContent = "正在生成…";
  el("homeCreateStatus").textContent = "正在规划课程、编写讲解和练习，请稍候。";
  el("topicInput").value = topic;
  try {
    await handleCraftCourse();
    if (activeCourse) {
      el("homeTopic").value = "";
      el("homeCreateStatus").textContent = "课程已保存。";
    } else
      el("homeCreateStatus").textContent =
        "未能创建课程，请查看错误提示并重试。";
  } finally {
    btn.disabled = false;
    btn.textContent = "生成课程";
  }
}
