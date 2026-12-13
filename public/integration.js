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
const COURSEWARE_FIGURE_MARKER = "[[COURSEWARE_FIGURE]]";
function narrativeParagraphsHtml(text) {
  return String(text || "").trim().split(/\n{2,}/).filter(Boolean).map((paragraph) =>
    `<p class="my-3 whitespace-pre-wrap text-sm leading-7 text-slate-700">${formatInlineMarkdown(paragraph.trim()).replace(/\n/g, "<br>")}</p>`
  ).join("");
}
function pdfFigureHtml(figure, compact = false) {
  if (!figure) return "";
  const isWeb = figure.sourceType === "web" || figure.type === "web-figure";
  const external = isWeb ? safeExternalUrl(figure.sourceUrl) : "";
  const imageExternal = isWeb ? safeExternalUrl(figure.imageSourceUrl) : "";
  const assetId = /^[a-f0-9-]{36}$/i.test(String(figure.assetId || "")) ? figure.assetId : "";
  const assetUrl = /^\/api\/visual-assets\/[a-f0-9-]{36}$/i.test(String(figure.assetUrl || ""))
    ? figure.assetUrl
    : assetId ? `/api/visual-assets/${assetId}` : "";
  if (!isWeb && !assetUrl) return `<figure class="pdf-figure my-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"><strong>图片未能显示</strong><p class="mt-2 leading-6">这页板书包含图片分析，但缺少有效的本地图片资产地址。请重新生成课程图解；不要把它当作成功的图文板书。</p></figure>`;
  if (isWeb && !imageExternal && !external) return `<figure class="pdf-figure my-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"><strong>网页图片链接未能显示</strong><p class="mt-2 leading-6">这页板书包含视觉分析，但缺少有效的网页原图链接和来源页面。请重新检查本讲图解。</p></figure>`;
  const observations = (figure.visibleObservations || []).map((item) => `<li>${escapeHTML(item)}</li>`).join("");
  const uncertainties = (figure.uncertainties || []).map((item) => `<li>${escapeHTML(item)}</li>`).join("");
  const connections = (figure.evidenceConnections || []).map((item) => `<li>${escapeHTML(item)}</li>`).join("");
  const sources = (figure.sourceExcerpts || []).map((item) => `<details class="mt-2 rounded-lg border border-slate-200 bg-white p-3"><summary class="cursor-pointer min-h-11 font-semibold text-indigo-700">${escapeHTML(item.id)} · 对应原文</summary><p class="mt-2 whitespace-pre-wrap leading-6 text-slate-600">${escapeHTML(item.text)}</p></details>`).join("");
  const sourceLabel = figure.sourceLabel || (isWeb
    ? `《${figure.sourceTitle || figure.fileName || "网页资料"}》中的网页图片`
    : `《${figure.fileName || "课程资料"}》第 ${Number(figure.pageNumber) || 1} 页图片`);
  const sourceMeta = isWeb
    ? `${external ? `<a href="${escapeHTML(external)}" target="_blank" rel="noopener noreferrer" class="min-h-11 inline-flex items-center font-semibold text-indigo-700 underline">查看来源页面</a>` : "网页来源"}${figure.originalWidth ? `<span> · 原图 ${Number(figure.originalWidth)}×${Number(figure.originalHeight)}</span>` : ""}`
    : figure.imageBinding === "bailian.metadata.image_url"
      ? `<span>百炼切片直接绑定 · 已保存本地资产${figure.originalWidth ? ` · ${Number(figure.originalWidth)}×${Number(figure.originalHeight)}` : ""}</span>`
      : `<span>第 ${Number(figure.pageNumber)} 页 · 区域 ${escapeHTML((figure.bbox || []).join(" / "))}</span>`;
  const mediaHtml = isWeb
    ? `<div class="space-y-3 bg-white p-4"><p class="text-xs leading-6 text-slate-600">网页图片不直接嵌入板书；后端仍按原流程完成视觉分析。点击或复制以下原图链接查看。</p>${imageExternal ? `<a href="${escapeHTML(imageExternal)}" target="_blank" rel="noopener noreferrer" class="block min-h-11 break-all rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 font-mono text-xs leading-6 text-indigo-700 underline">${escapeHTML(imageExternal)}</a>` : `<p class="rounded-lg bg-amber-50 p-3 text-xs leading-6 text-amber-950">旧记录未保存图片直链，请通过上方“查看来源页面”查找原图。</p>`}</div>`
    : `<a href="${escapeHTML(assetUrl)}" target="_blank" rel="noopener" class="block bg-white p-3" title="打开课件原图"><img src="${escapeHTML(assetUrl)}" alt="${escapeHTML(figure.alt)}" loading="lazy" class="mx-auto max-h-[560px] w-auto max-w-full rounded-lg object-contain" onerror="this.style.display='none';this.parentElement.querySelector('.asset-load-error').classList.remove('hidden')"><div class="asset-load-error hidden rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">图片文件加载失败。正文中的读图分析不能替代原图，请检查本地资产或重新生成课程图解。</div></a>`;
  return `<figure class="pdf-figure my-4 overflow-hidden rounded-2xl border border-indigo-100 bg-indigo-50/40">
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 bg-white px-4 py-2 text-[11px] text-slate-600"><span class="font-semibold text-indigo-700">${isWeb ? "网页图片链接" : "课件原图"}</span>${sourceMeta}</div>
    ${mediaHtml}
    <figcaption class="space-y-2 p-4 text-xs leading-6 text-slate-700"><h4 class="text-sm font-bold text-slate-900">${escapeHTML(sourceLabel)}</h4>
      ${figure.title ? `<p class="font-medium text-slate-600">${escapeHTML(figure.title)}</p>` : ""}
      <details class="rounded-lg border border-slate-200 bg-white p-3"><summary class="cursor-pointer min-h-11 font-semibold text-indigo-700">图像观察与教材依据</summary><div class="mt-2 space-y-3">
        ${observations ? `<div><strong class="text-slate-900">图中直接可见</strong><ul class="ml-5 list-disc">${observations}</ul></div>` : ""}
        ${figure.visualReasoning ? `<div><strong class="text-slate-900">模型独立读图分析</strong><p class="mt-1 whitespace-pre-wrap">${escapeHTML(figure.visualReasoning)}</p></div>` : ""}
        ${connections ? `<div><strong class="text-slate-900">与教材其他段落及 Web Search 证据的联系</strong><ul class="ml-5 list-disc">${connections}</ul></div>` : ""}
        ${figure.knowledgeIntegration ? `<div><strong class="text-slate-900">结合模型通用知识的解释</strong><p class="mt-1 whitespace-pre-wrap">${escapeHTML(figure.knowledgeIntegration)}</p></div>` : ""}
        ${figure.explanation ? `<div><strong class="text-slate-900">综合教学解释</strong><p class="mt-1 whitespace-pre-wrap">${escapeHTML(figure.explanation)}</p></div>` : ""}
        ${figure.teachingRelevance ? `<p><strong class="text-slate-900">教学用途：</strong>${escapeHTML(figure.teachingRelevance)}</p>` : ""}
        ${uncertainties ? `<div class="rounded-lg bg-amber-50 p-3 text-amber-950"><strong>不能仅凭图片确认</strong><ul class="ml-5 list-disc">${uncertainties}</ul></div>` : ""}
        ${figure.question && !compact ? `<p><strong>观察问题：</strong>${escapeHTML(figure.question)}</p>` : ""}
        ${(figure.sourceTextIds?.length || sources) ? `<div class="text-slate-500">文本证据：${escapeHTML((figure.sourceTextIds || []).join("、") || "见下方")}${sources}</div>` : ""}
      </div></details>
    </figcaption></figure>`;
}
function renderNarrativeWithFigure(container, narration, figure) {
  if (!container) return;
  const parts = String(narration || "").split(COURSEWARE_FIGURE_MARKER);
  container.innerHTML = parts.length === 2
    ? narrativeParagraphsHtml(parts[0]) + pdfFigureHtml(figure) + narrativeParagraphsHtml(parts[1])
    : narrativeParagraphsHtml(narration) + pdfFigureHtml(figure);
  renderMathInContainer(container);
}

function insertPdfFigureAdaptBoard(question, figure) {
  if (!figure || !el("whiteboardContent")) return;
  const block = document.createElement("section");
  block.className = "board-block-enter rounded-2xl border-2 border-amber-300 bg-amber-50/60 p-4 shadow-sm";
  block.innerHTML = `<div class="mb-2 flex flex-wrap items-center justify-between gap-2"><span class="rounded-full bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-white">ADAPT · 代理补充图解</span><span class="text-[11px] text-amber-900">针对提问：${escapeHTML(question.slice(0, 40))}</span></div><div class="adapt-visual-narrative"></div><button type="button" onclick="resumeMainLecture()" class="mt-2 min-h-11 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700">继续原课程讲解</button>`;
  const narrative = figure.integratedNarration || "";
  if (narrative) renderNarrativeWithFigure(block.querySelector(".adapt-visual-narrative"), narrative, figure);
  else block.querySelector(".adapt-visual-narrative").innerHTML = pdfFigureHtml(figure, true);
  el("whiteboardContent").appendChild(block);
  lucide.createIcons();
  block.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

let savedCourses = [],
  allSavedCourses = [],
  activeCourse = null,
  serverMode = null,
  loadingCourse = false,
  quizAnswers = [],
  viewVersion = 0;
// Tasks live only in this page session. Locks protect targets, never navigation.
const frontendTasks = new Map();
const targetLocks = new Map();
let taskSequence = 0, modalVersion = 0, courseListVersion = 0;
function captureView() {
  return { version: viewVersion, courseId: activeCourse?.id, lessonId: appState.activeUnitId, chapterId: appState.currentChapterId, stage: appState.activeStage };
}
function isCurrentView(target) {
  return target.version === viewVersion && target.courseId === activeCourse?.id &&
    target.lessonId === appState.activeUnitId && target.stage === appState.activeStage;
}
function beginNavigation() {
  const version = ++viewVersion;
  loadingCourse = false;
  modalVersion++;
  if (el("workModal").open) el("workModal").close();
  return version;
}
function lessonLock(courseId, lessonId) { return `lesson:${courseId}:${lessonId}`; }
function runFrontendTask({ key, label, lock = key, target = captureView() }, work) {
  const existing = frontendTasks.get(key);
  if (existing?.status === "running") return existing.promise;
  if (targetLocks.has(lock)) {
    showToast("该目标已有任务执行中，请在任务状态中查看；仍可切换页面。");
    return Promise.resolve(null);
  }
  const task = { id: ++taskSequence, key, label, lock, target, status: "running", created: Date.now() };
  frontendTasks.set(key, task);
  targetLocks.set(lock, task);
  // Install the promise before work starts so repeated clicks share exactly one request.
  task.promise = Promise.resolve().then(() => work(task)).then((result) => {
    task.result = result;
    task.status = "completed";
    return result;
  }, (e) => {
    task.status = "failed";
    task.error = e.message || String(e);
    showToast(`${label}失败：${task.error}`);
    return null;
  }).finally(() => {
    if (targetLocks.get(lock) === task) targetLocks.delete(lock);
    renderTaskStatus();
  });
  renderTaskStatus();
  return task.promise;
}
function renderTaskStatus() {
  const count = [...frontendTasks.values()].filter(t => t.status === "running").length;
  if (el("taskStatusButton")) el("taskStatusButton").textContent = `任务状态${count ? `（${count} 进行中）` : ""}`;
  if (el("workModal").open && el("frontendTaskList")) renderTaskList();
}
function renderTaskList() {
  const list = el("frontendTaskList");
  if (!list) return;
  list.innerHTML = [...frontendTasks.values()].reverse().map(t => `<article class="border-b py-3"><strong>${escapeHTML(t.label)}</strong><p class="text-xs text-slate-500 mt-1">${escapeHTML(t.status === "running" ? t.progress?.stage || "进行中" : t.status === "failed" ? `失败：${t.error}` : "已完成")}</p>${t.plan ? `<button type="button" class="pdf-action" data-task-plan="${t.id}">重新打开调研计划</button>` : ""}${t.resultCourseId ? `<button type="button" class="pdf-action" data-task-course="${t.id}">打开已生成课程</button>` : t.status === "completed" && t.target.courseId ? `<button type="button" class="pdf-action" data-task-target="${t.id}">查看结果</button>` : ""}</article>`).join("") || '<p class="text-sm">当前页面会话暂无任务。</p>';
  list.querySelectorAll("[data-task-plan]").forEach(b => b.addEventListener("click", () => {
    const t = [...frontendTasks.values()].find(t => t.id === Number(b.dataset.taskPlan));
    if (t?.plan) openResearchPlanEditor(t.plan, t.title, t.provider);
  }));
  list.querySelectorAll("[data-task-target]").forEach(b => b.addEventListener("click", () => {
    const t = [...frontendTasks.values()].find(t => t.id === Number(b.dataset.taskTarget));
    if (t) openTaskTarget(t);
  }));
  list.querySelectorAll("[data-task-course]").forEach(b => b.addEventListener("click", () => {
    const t = [...frontendTasks.values()].find(t => t.id === Number(b.dataset.taskCourse));
    if (t?.resultCourseId) loadSavedCourse(t.resultCourseId);
  }));
}
async function openTaskTarget(task) {
  if (task.chapterId || task.target.chapterId && !task.target.lessonId) {
    const version = viewVersion + 2;
    await loadSavedCourse(task.target.courseId);
    if (viewVersion === version && activeCourse?.id === task.target.courseId && isChapterCourse()) await selectChapter(task.chapterId || task.target.chapterId);
    return;
  }
  // Opening a course advances once for the course and once for its restored lesson.
  const version = viewVersion + 2;
  await loadSavedCourse(task.target.courseId, task.target.lessonId);
  if (viewVersion !== version || activeCourse?.id !== task.target.courseId || appState.activeUnitId !== task.target.lessonId) return;
  // loadSavedCourse/selectUnit own their navigation generations; only proceed for this result.
  const stage = task.key.startsWith("deepen:") ? "learn" : task.key.startsWith("practice:") ? "practice" : task.target.stage;
  if (version === viewVersion && stage && appState.activeStage !== stage) await switchStage(stage);
}
function openTaskStatus() {
  dialog('<h3 class="font-bold mb-2">当前会话任务</h3><p class="text-xs text-slate-500">可自由切换课程、阶段和设置。刷新或离开整个页面后，不保证继续追踪；这里不是持久任务队列。</p><div id="frontendTaskList"></div>');
  renderTaskList();
}
window.addEventListener("beforeunload", (event) => {
  if (![...frontendTasks.values()].some(t => t.status === "running")) return;
  event.preventDefault();
  event.returnValue = "";
});
let studyQueue = Promise.resolve();
async function request(path, method = "GET", data) {
  if (activeCourse?.readOnlySnapshot && method !== "GET" && path.startsWith(`/courses/${activeCourse.id}/`)) throw Error("自动快照为只读，请在「我的章节」学习并保存进度。");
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
let homeCoursewareDraftId = "";
let homeCoursewareDocs = [];
let homeCoursewarePollTimer = null;
let homeCoursewareUploadPending = false;

function renderHomeCourseware() {
  const list = el("homeCoursewareList");
  if (!list) return;
  list.innerHTML = homeCoursewareDocs.map((doc) => {
    const active = ["uploaded", "indexing"].includes(doc.status);
    const failed = doc.status === "failed";
    return `<div class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-[11px]"><span class="min-w-0 flex-1 truncate font-medium text-slate-700" title="${escapeHTML(doc.name)}">${escapeHTML(doc.name)}</span><span class="${failed ? "text-rose-700" : doc.status === "ready" ? "text-emerald-700" : "text-indigo-700"}">${escapeHTML(doc.stage || doc.status)}</span>${failed ? `<button type="button" onclick="retryHomeCourseware('${escapeHTML(doc.id)}')" class="min-h-11 px-2 text-indigo-700 underline">重试</button>` : ""}${active ? '<span class="text-slate-400">索引中</span>' : ""}</div>`;
  }).join("");
}

async function ensureHomeCoursewareDraft() {
  if (homeCoursewareDraftId) return homeCoursewareDraftId;
  const draft = await request("/course-drafts", "POST", { title: el("homeTopic")?.value.trim() || "课程资料草稿" });
  homeCoursewareDraftId = draft.id;
  return draft.id;
}

async function refreshHomeCourseware() {
  if (!homeCoursewareDraftId) return [];
  homeCoursewareDocs = await request("/courses/" + homeCoursewareDraftId + "/pdf-documents");
  renderHomeCourseware();
  return homeCoursewareDocs;
}

async function pollHomeCourseware() {
  clearTimeout(homeCoursewarePollTimer);
  if (!homeCoursewareDraftId) return;
  try {
    const docs = await refreshHomeCourseware();
    if (docs.some((doc) => ["uploaded", "indexing"].includes(doc.status)))
      homeCoursewarePollTimer = setTimeout(pollHomeCourseware, 1200);
  } catch {
    homeCoursewarePollTimer = setTimeout(pollHomeCourseware, 2500);
  }
}

async function uploadHomeCourseware(input) {
  const files = [...(input?.files || [])];
  if (!files.length || homeCoursewareUploadPending) return;
  if (serverMode?.pdfTextbook !== "enabled") {
    showToast("请配置百炼 AccessKey 和 WORKSPACE_ID，并启用 Magpie 订阅或配置 API 模型");
    input.value = "";
    return;
  }
  if (!el("homeCoursewareConsent").checked) {
    showToast("上传课件前请先确认云端处理授权");
    input.value = "";
    return;
  }
  homeCoursewareUploadPending = true;
  try {
    const draftId = await ensureHomeCoursewareDraft();
    for (const file of files) {
      if (/\.(exe|dll|com|msi|dmg|pkg|app|so|dylib|bin|zip|rar|7z|gz|tar|iso|apk|ipa|jar)$/i.test(file.name))
        throw new Error(`${file.name} 属于可执行程序、安装包或压缩归档，请解压后上传其中的课件、文本或图片`);
      if (file.size > (Number(serverMode?.pdfMaxBytes) || 100e6)) throw new Error(`${file.name} 超过课件大小限制`);
      el("homeCreateStatus").textContent = `正在上传 ${file.name}…`;
      const response = await fetch(`/api/courses/${draftId}/pdf-documents`, {
        method: "POST",
        headers: {
          "Content-Type": file.type || "application/octet-stream",
          "X-File-Name": encodeURIComponent(file.name),
          "X-PDF-Consent": "aliyun-bailian-courseware-v2",
        },
        body: file,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `${file.name} 上传失败`);
      await refreshHomeCourseware();
    }
    input.value = "";
    el("homeCreateStatus").textContent = "课件已开始索引；可继续制定调研计划，全部就绪后即可生成课程。";
    pollHomeCourseware();
  } catch (e) {
    showToast(e.message);
    el("homeCreateStatus").textContent = e.message;
  } finally {
    homeCoursewareUploadPending = false;
  }
}

async function retryHomeCourseware(documentId) {
  if (!homeCoursewareDraftId) return;
  await request(`/courses/${homeCoursewareDraftId}/pdf-documents/${documentId}/retry`, "POST", {});
  await refreshHomeCourseware();
  pollHomeCourseware();
}

async function ensureHomeCoursewareReady() {
  if (!homeCoursewareDraftId) return "";
  while (true) {
    const docs = await refreshHomeCourseware();
    if (docs.some((doc) => doc.status === "failed")) throw new Error("有课件索引失败，请先在首页点击重试");
    if (!docs.some((doc) => ["uploaded", "indexing"].includes(doc.status))) return homeCoursewareDraftId;
    el("homeCreateStatus").textContent = "正在等待课件完成百炼解析与索引…";
    await new Promise((resolve) => setTimeout(resolve, 1200));
  }
}

function resetHomeCourseware() {
  clearTimeout(homeCoursewarePollTimer);
  homeCoursewareDraftId = "";
  homeCoursewareDocs = [];
  if (el("homeCoursewareFile")) el("homeCoursewareFile").value = "";
  if (el("homeCoursewareConsent")) el("homeCoursewareConsent").checked = false;
  renderHomeCourseware();
}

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
    if (activeCourseGenerationId === id)
      courseGenerationPollTimer = setTimeout(() => pollCourseGeneration(id), 700);
  }
}
function beginCourseGenerationProgress(id) {
  stopCourseGenerationPolling();
  activeCourseGenerationId = id;
  renderCourseGeneration({ status: "running", step: 1, stage: "正在提交课程生成任务", detail: "正在连接后端，随后会显示实际检索与生成阶段。" });
  courseGenerationPollTimer = setTimeout(() => pollCourseGeneration(id), 200);
}
function courseLessons(course = activeCourse) {
  return (course?.units || []).flatMap(unit => unit.lessons || []);
}
function currentLesson() {
  return courseLessons().find(lesson => lesson.id === appState.activeUnitId);
}
function isChapterCourse(course = activeCourse) {
  return !!course && Number(course.structureVersion) === 2;
}
function lessonChapter(lessonId = appState.activeUnitId, course = activeCourse) {
  return course?.units?.find(unit => (unit.lessons || []).some(lesson => lesson.id === lessonId));
}
function currentChapter() {
  return activeCourse?.units?.find(unit => unit.id === appState.currentChapterId);
}
function practiceCacheKey(course = activeCourse, lessonId = appState.activeUnitId) {
  return isChapterCourse(course) ? `${course.id}:${lessonChapter(lessonId, course)?.id || ""}` : course?.id;
}
function updateLessonAvailability() {
  const empty = !currentLesson();
  document.querySelectorAll('[data-requires-lesson]').forEach(node => { node.disabled = empty || !!activeCourse?.readOnlySnapshot; });
}
function showEmptyChapter() {
  stopPlayback();
  appState.activeUnitId = "";
  appState.steps = [];
  appState.renderedStepCount = 0;
  appState.activeStage = "lecture";
  const chapter = currentChapter();
  const available = chapter?.lessons?.length || 0;
  el("lessonTitle").textContent = chapter?.title || activeCourse.title;
  el("stageBadge").textContent = available ? "选择知识点开始学习" : chapter ? "尚无知识点" : "先建立章节";
  el("whiteboardScrollArea").classList.remove("hidden");
  el("whiteboardControls").classList.add("hidden");
  el("quizArea").classList.add("hidden");
  el("whiteboardContent").innerHTML = '<section class="chapter-empty"><h3>' + (available ? '本章知识点已就绪' : chapter ? '把课件加入这一章' : '从第一章开始') + '</h3><p>' + (available ? `本章已有 ${available} 个知识点。请从左侧选择知识点开始学习；你仍可继续管理课件、追加更多内容。` : chapter ? '本章尚无知识点。上传多份 PDF，索引完成后联合生成；已有内容和学习记录会保留。' : '先手工命名章节，再上传课件。每个知识点都有讲解、拆解、练习和测评。') + '</p>' + (chapter ? '<button type="button" class="pdf-action pdf-rebuild-primary" onclick="openMaterials()">管理本章课件</button>' : '<button type="button" class="pdf-action pdf-rebuild-primary" onclick="openChapterEditor()">创建第一章</button>') + '</section>';
  el("chatHistoryList").innerHTML = '<p class="p-3 text-xs text-slate-500">生成知识点后，可在这里结合当前内容提问。</p>';
  updateStepIndicator();
  syncView();
}
async function selectChapter(id) {
  if (!isChapterCourse() || !activeCourse.units.some(unit => unit.id === id)) return;
  const version = beginNavigation();
  await persistStudy();
  if (version !== viewVersion) return;
  stopPlayback();
  appState.currentChapterId = id;
  chapterCollapsed.delete(`${activeCourse.id}:${id}`);
  const chapter = currentChapter();
  const lesson = (chapter.lessons || []).find(item => item.id === appState.activeUnitId) || chapter.lessons?.[0];
  if (lesson) await selectUnit(lesson.id, true);
  else showEmptyChapter();
}
const chapterCollapsed = new Set();
function renderChapterOutline(course) {
  const container = el("courseOutlineContainer");
  const names = { lecture: "讲解", learn: "拆解", practice: "练习", test: "测评" };
  let total = 0, done = 0;
  container.innerHTML = (course.chapters || []).map(chapter => {
    const selected = chapter.id === appState.currentChapterId;
    const expanded = !chapterCollapsed.has(`${activeCourse.id}:${chapter.id}`);
    const lessons = chapter.lessons || [];
    return `<section class="chapter-card ${selected ? "chapter-selected" : ""}"><div class="chapter-heading"><button type="button" class="chapter-toggle" data-chapter-toggle="${escapeHTML(chapter.id)}" aria-expanded="${expanded}" aria-label="${expanded ? "折叠" : "展开"} ${escapeHTML(chapter.title)}">${expanded ? "▾" : "▸"}</button><button type="button" class="chapter-title" data-chapter-select="${escapeHTML(chapter.id)}" ${selected ? 'aria-current="true"' : ""}>${escapeHTML(chapter.title)}<small>${lessons.length} 个知识点</small></button><button type="button" class="chapter-edit" data-chapter-edit="${escapeHTML(chapter.id)}" aria-label="重命名 ${escapeHTML(chapter.title)}">改名</button></div><div ${expanded ? "" : "hidden"}>${lessons.map(lesson => {
      const active = lesson.id === appState.activeUnitId;
      const stages = lesson.stages || {};
      total += 4;
      done += Object.keys(names).filter(key => stages[key]).length;
      return `<article class="chapter-lesson ${active ? "chapter-lesson-active" : ""}"><button type="button" class="chapter-lesson-title" data-lesson-select="${escapeHTML(lesson.id)}" ${active ? 'aria-current="step"' : ""}>${escapeHTML(lesson.title)}</button>${lesson.sourceStale ? '<p class="text-xs text-amber-700 my-2" role="status">来源资料已有新版或已移除；当前知识点仍保留原版本，请核对后选择新版追加生成。</p>' : ""}<div class="chapter-stages">${Object.entries(names).map(([key, name]) => `<button type="button" data-lesson-stage="${key}" data-lesson-id="${escapeHTML(lesson.id)}" class="${active && appState.activeStage === key ? "stage-active" : ""}" aria-label="${escapeHTML(lesson.title)}：${name}${stages[key] ? "，已完成" : ""}">${name}${stages[key] ? " ✓" : ""}</button>`).join("")}</div></article>`;
    }).join("") || '<p class="chapter-no-lessons">还没有知识点，选择本章后添加课件。</p>'}<button type="button" class="chapter-materials" data-chapter-materials="${escapeHTML(chapter.id)}">管理本章课件</button></div></section>`;
  }).join("") || '<p class="chapter-no-lessons">暂无章节。点击「新增章节」，手工命名第一章。</p>';
  container.querySelectorAll('[data-chapter-toggle]').forEach(node => node.addEventListener("click", () => {
    const key = `${activeCourse.id}:${node.dataset.chapterToggle}`;
    if (chapterCollapsed.has(key)) chapterCollapsed.delete(key); else chapterCollapsed.add(key);
    renderCourseOutline();
  }));
  container.querySelectorAll('[data-chapter-select]').forEach(node => node.addEventListener("click", () => selectChapter(node.dataset.chapterSelect)));
  container.querySelectorAll('[data-chapter-edit]').forEach(node => node.addEventListener("click", () => openChapterEditor(node.dataset.chapterEdit)));
  container.querySelectorAll('[data-chapter-materials]').forEach(node => node.addEventListener("click", async () => {
    const courseId = activeCourse.id;
    await selectChapter(node.dataset.chapterMaterials);
    if (activeCourse?.id === courseId && appState.currentChapterId === node.dataset.chapterMaterials) openMaterials();
  }));
  container.querySelectorAll('[data-lesson-select]').forEach(node => node.addEventListener("click", () => selectUnit(node.dataset.lessonSelect)));
  container.querySelectorAll('[data-lesson-stage]').forEach(node => node.addEventListener("click", async () => {
    const courseId = activeCourse.id, lessonId = node.dataset.lessonId, stage = node.dataset.lessonStage;
    const expectedVersion = viewVersion + (appState.activeUnitId !== lessonId ? 1 : 0);
    if (appState.activeUnitId !== lessonId) await selectUnit(lessonId);
    if (viewVersion === expectedVersion && activeCourse?.id === courseId && appState.activeUnitId === lessonId) await switchStage(stage);
  }));
  const pct = Math.round(done / Math.max(total, 1) * 100);
  el("courseProgressText").textContent = `掌握度 ${pct}%`;
  el("courseProgressBar").style.width = `${pct}%`;
}
function openChapterEditor(unitId = "") {
  if (!isChapterCourse() || activeCourse.readOnlySnapshot) return showToast("请先启用章节模式；自动快照只读，请进入我的章节。");
  const courseId = activeCourse.id, chapter = activeCourse.units.find(unit => unit.id === unitId);
  dialog(`<h3 class="font-bold mb-3">${chapter ? "重命名章节" : "新增章节"}</h3><label for="chapterTitleInput" class="text-sm">章节名称</label><input id="chapterTitleInput" maxlength="180" class="chapter-input" value="${escapeHTML(chapter?.title || "")}" placeholder="例如：第一章 线性空间"><button type="button" id="saveChapterButton" class="pdf-action pdf-rebuild-primary">${chapter ? "保存名称" : "创建章节"}</button>`);
  const opening = modalVersion;
  el("chapterTitleInput").focus();
  el("saveChapterButton").addEventListener("click", () => saveChapter(courseId, unitId, opening));
}
async function saveChapter(courseId, unitId, opening) {
  const title = el("chapterTitleInput").value.trim();
  if (!title) return showToast("请填写章节名称");
  const target = captureView();
  return runFrontendTask({ key: `chapter-edit:${courseId}:${unitId}:${title}`, lock: `chapter-structure:${courseId}`, label: unitId ? "重命名章节" : "创建章节", target }, async () => {
    const course = await request(`/courses/${courseId}/units${unitId ? "/" + encodeURIComponent(unitId) : ""}`, unitId ? "PATCH" : "POST", { title });
    if (activeCourse?.id === courseId) {
      const existingIds = new Set(activeCourse.units.map(unit => unit.id));
      const added = course.units.find(unit => !existingIds.has(unit.id));
      if (unitId) {
        const current = activeCourse.units.find(unit => unit.id === unitId);
        if (current) current.title = course.units.find(unit => unit.id === unitId)?.title || title;
      } else if (added) activeCourse.units.push(added);
      if (isCurrentView(target) && opening === modalVersion) {
        el("workModal").close();
        if (added) await selectChapter(added.id); else syncView();
      } else if (isCurrentView(target)) syncView();
    }
    await refreshCourseList();
    showToast(unitId ? "章节名称已保存" : "章节已创建，可添加多份课件");
    return course;
  });
}
async function enableChapterMode() {
  if (!activeCourse || activeCourse.readOnlySnapshot) return false;
  if (isChapterCourse()) return true;
  if (!confirm("启用章节模式？现有知识点将合并到「已有内容」一章，知识点 ID、笔记和作答记录保留；Canvas 自动课次另保留为只读快照。之后可手工新增章节、选择 PDF 与 Canvas 固定版本联合生成。取消则继续使用原目录。")) return false;
  const courseId = activeCourse.id, target = captureView();
  const result = await runFrontendTask({ key: `chapter-init:${courseId}`, label: "启用章节模式", lock: `chapter-structure:${courseId}`, target }, () => request(`/courses/${courseId}/chapter-mode/init`, "POST", {}));
  if (!result || !isCurrentView(target)) return false;
  // Explicit user conversion only; never issue this request during GET/load. Canvas keeps its automatic snapshot.
  activeCourse.structureVersion = result.structureVersion;
  const lessons = new Map(courseLessons().map(lesson => [lesson.id, lesson]));
  activeCourse.units = result.units.map(unit => ({ ...unit, lessons: (unit.lessons || []).map(lesson => lessons.get(lesson.id) || lesson) }));
  appState.currentChapterId = lessonChapter()?.id || result.units[0]?.id || "";
  if (currentLesson()) syncView(); else showEmptyChapter();
  return true;
}
function safeExternalUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.toString() : "";
  } catch {
    return "";
  }
}
function isCanvasLocalSource(source) {
  return !!source && (source.kind === "canvas" || source.localSource === true || !!source.versionId || !!source.canvasVersionId);
}
function canvasFixedSourceUrl(source) {
  const versionId = source?.versionId || source?.canvasVersionId;
  if (!activeCourse?.id || typeof versionId !== "string" || !versionId.trim() || source.available === false) return "";
  // Never trust a supplied relative URL: resolve a version only inside the active course.
  return `/api/courses/${encodeURIComponent(activeCourse.id)}/canvas-materials/${encodeURIComponent(versionId)}/file`;
}
function researchSources() {
  return (Array.isArray(activeCourse?.research?.sources)
    ? activeCourse.research.sources
    : []
  ).filter(
    (source) =>
      isCanvasLocalSource(source) || safeExternalUrl(source?.url) ||
      (source?.kind === "pdf" && (String(source?.text || "").trim() || String(source?.visualContext || "").trim() || source?.imageUrls?.length)),
  );
}
function researchSourceKind(source) {
  if (isCanvasLocalSource(source)) return "Canvas 本地固定版本";
  if (source?.kind === "pdf") return source?.imageOnly ? "课件图片证据" : "PDF 教材原文";
  const kinds = { textbook:"教材", guideline:"官方指引", case:"行业案例", manual:"官方手册" };
  if (Object.hasOwn(kinds, source.materialType))
    return kinds[source.materialType] + (source.verification === "indexed-pdf" ? " · 已核对 PDF 版本" : " · 网页原文节选");
  if (source.verification === "snippet") return "检索摘要";
  const text = [source.title, source.snippet, ...(source.queries || [])].join(" ");
  if (/syllabus|课程大纲|教学大纲|course outline|opencourseware/i.test(text))
    return "课程大纲";
  if (/table of contents|书籍目录|教材目录|图书目录|textbook|目录/i.test(text))
    return "书籍目录";
  return "网页资料";
}
function researchSourceHost(source) {
  if (isCanvasLocalSource(source)) return String(source.fileName || source.name || source.title || "Canvas 本地资料");
  if (source?.kind === "pdf") return String(source.fileName || source.title || "PDF 教材");
  try {
    return new URL(safeExternalUrl(source.url)).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}
function sourcePageLinks(source) {
  if (source.verification !== "indexed-pdf" || !Array.isArray(source.pageNumbers)) return "";
  const url = safeExternalUrl(source.url);
  if (!url || url === "#") return "";
  return '<div class="flex flex-wrap gap-3 mt-2">' + source.pageNumbers
    .filter(n => Number.isSafeInteger(n) && n > 0).slice(0, 8)
    .map(n => '<a class="text-xs text-indigo-700 underline" target="_blank" rel="noopener noreferrer" href="' +
      escapeHTML(url.split("#")[0]) + '#page=' + n + '">PDF 第 ' + n + ' 页 ↗</a>').join("") + '</div>';
}
function unitSourceLink(source) {
  const id = String(source.id || "来源");
  const title = String(source.title || researchSourceHost(source) || id);
  if (isCanvasLocalSource(source)) {
    const href = canvasFixedSourceUrl(source);
    return href ? `<a class="unit-source-link" href="${href}" target="_blank" rel="noopener" title="Canvas 固定版本 · ${escapeHTML(title)}">${escapeHTML(id)}</a>` : `<span class="unit-source-link" title="历史版本不可用">${escapeHTML(id)} · 不可用</span>`;
  }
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
  if (isChapterCourse()) return;
  const unitIndex = activeCourse.units.findIndex((unit) =>
    (unit.lessons || []).some((lesson) => lesson.id === appState.activeUnitId),
  );
  const unit = activeCourse.units[unitIndex];
  const lessonIndex = courseLessons().findIndex(lesson => lesson.id === appState.activeUnitId);
  const card = el("courseOutlineContainer").children[lessonIndex];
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
      '</p><h4 class="text-sm font-semibold mt-5 mb-2">' + (source.imageOnly ? '课件图片的对应文字上下文' : 'PDF 原文证据') + '</h4><p class="research-source-evidence">' +
      escapeHTML(source.text || source.visualContext || "此切片仅包含图片；请在对应讲次查看已保存的本地原图与视觉分析。") +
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
      const id = String(source.id || (source.kind === "pdf" ? "M" : "S") + (index + 1));
      const title = String(source.title || researchSourceHost(source) || id);
      if (isCanvasLocalSource(source)) return `<article class="research-source-item"><div><div class="research-source-meta"><span>${escapeHTML(id)}</span><span>Canvas 本地固定版本</span></div><h4 class="research-source-title">${escapeHTML(title)}</h4>${canvasSourceHtml(source)}</div></article>`;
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
        '</p><p class="research-source-snippet whitespace-pre-wrap">' +
        escapeHTML(source.snippet || "该来源没有返回摘要，请打开原网页查看。") +
        '</p>' + sourcePageLinks(source) + '</div><a class="research-source-link" href="' +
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
      ' 项</span></h3>' +
      ((activeCourse.research?.summaryOnly || activeCourse.research?.lookup) && activeCourse.research.report
        ? '<h4 class="text-sm font-semibold mt-3">调研摘要</h4><p class="research-source-intro whitespace-pre-wrap">' +
          escapeHTML(activeCourse.research.report) + '</p><p class="text-xs text-slate-500 mb-3">' +
          (sources.some(s => s.verification === "indexed-pdf") ? "PDF 片段来自预先核对的页码索引。本次已下载原件并比对版本。 " : "") +
          '请打开原文核对关键结论。</p>'
        : '<p class="research-source-intro">S 编号为网络资料，点击可访问原网站；Canvas 本地资料仅通过本课程固定版本入口查看，可核对摘录和页码，历史不可用时不会替换为最新文件；M 编号为资料切片编号（不是页码），旧课程仍兼容 P 编号；可核对文件名、章节、独立页码、用途和检索片段。原文按实际检索记录展示，页码只在服务明确返回时显示；最终课程的每项语义支持并未被独立证明，仍请结合教材核对。</p>') +
      '<div class="research-source-list">' +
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
  modalVersion++;
  clearTimeout(pdfPollTimer);
  pdfModalCourseId = "";
  const modal = el("workModal");
  modal.innerHTML =
    '<button type="button" aria-label="关闭对话框" onclick="document.getElementById(\'workModal\').close()" class="float-right min-w-11 min-h-11 text-slate-500">✕</button>' +
    html;
  if (!modal.open) modal.showModal();
}
el("workModal").addEventListener("close", () => {
  modalVersion++;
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
  const versionId = source?.versionId || source?.canvasVersionId;
  if (isCanvasLocalSource(source)) {
    const href = canvasFixedSourceUrl(source);
    const page = Number(source.pageNumber || source.page);
    const pageLabel = Number.isInteger(page) && page > 0 ? `第 ${page} 页` : "页码未返回";
    return `<details class="mt-4 text-xs text-slate-600"><summary>Canvas 固定版本出处 · ${escapeHTML(source.locator || versionId || source.fileName || "版本未确认")} · ${pageLabel}</summary><p>${escapeHTML(source.fileName || source.name || source.title || "Canvas 本地资料")} · ${escapeHTML(versionId || "未记录固定版本")}</p><p class="whitespace-pre-wrap">${escapeHTML(source.excerpt || source.text || source.snippet || "未返回摘录")}</p>${href ? `<a class="underline" href="${href}${Number.isInteger(page) && page > 0 ? `#page=${page}` : ""}" target="_blank" rel="noopener">查看此固定版本</a>` : '<p>历史版本不可用，不替换为最新文件。</p>'}</details>`;
  }
  if (activeCourse?.canvas && (isChapterCourse() || activeCourse.readOnlySnapshot) && source?.fileId) return '<p class="text-xs">此旧引用无法确认历史文件版本，文件不可用；不会指向最新文件。</p>';
  const canvas = activeCourse?.canvas;
  const file = canvas?.files?.find(f => f.id === source?.fileId);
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
    const coherentNarration = fullExplanation || bullets.join("\n\n");
    const figureParts = s.pdfFigure ? coherentNarration.split(COURSEWARE_FIGURE_MARKER) : [coherentNarration];
    const hasInlineFigure = figureParts.length === 2;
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
      narrative: hasInlineFigure ? figureParts[0] : coherentNarration,
      trailingNarrative: hasInlineFigure ? figureParts[1] : "",
      speech: coherentNarration.split(COURSEWARE_FIGURE_MARKER).join(s.pdfFigure?.sourceType === "web" ? "网页资料原图" : "课件原图"),
      formula: escapeHTML(REAMath.normalizeFormula(s.formula)),
      visualType: s.pdfFigure ? "pdf-figure" : s.formula ? "formula-callout" : "",
      figureHtml: s.pdfFigure ? pdfFigureHtml(s.pdfFigure) : "",
      calloutLabel: "本节核心关系",
      calloutText: fullExplanation || "结合例子理解公式的条件与含义。",
      researchEvidenceHtml: researchEvidenceHtml + canvasSourceHtml(s.canvasSource),
    };
  });
}
function syncView() {
  const c = activeCourse;
  if (!c) return;
  const lessonCard = l => {
    const stages = c.study?.[l.id]?.stages || {};
    return { id: l.id, title: escapeHTML(l.title), sourceStale: !!l.sourceStale, stages, completed: ["lecture", "learn", "practice", "test"].every(key => stages[key]) };
  };
  UNIVERSAL_COURSES.connected = {
    title: escapeHTML(c.title),
    defaultUnitId: c.defaultUnitId,
    chapters: isChapterCourse(c) ? c.units.map(unit => ({ id: unit.id, title: unit.title, lessons: (unit.lessons || []).map(lesson => ({ ...lessonCard(lesson), title: lesson.title })) })) : null,
    // Keep every lesson navigable, including legacy units with more than one lesson.
    units: courseLessons(c).map(lessonCard),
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
  if (!currentLesson()) el("quickPromptsContainer").innerHTML = "";
  if (el("chapterToolbar")) el("chapterToolbar").hidden = !isChapterCourse(c) || !!c.readOnlySnapshot;
  if (el("enableChapterButton")) el("enableChapterButton").hidden = isChapterCourse(c) || !!c.readOnlySnapshot;
  if (el("snapshotNotice")) {
    el("snapshotNotice").hidden = !c.readOnlySnapshot;
    el("snapshotChaptersLink").href = "/?" + new URLSearchParams({ course: c.id, chapters: "1" });
  }
  if (el("chapterContext")) el("chapterContext").textContent = isChapterCourse(c) ? currentChapter()?.title || "尚未选择章节" : "";
  updateLessonAvailability();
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
  const version = ++courseListVersion;
  const courses = await request("/courses?view=cards");
  if (version !== courseListVersion) return;
  allSavedCourses = (Array.isArray(courses) ? courses : []).filter(course => course?.id);
  savedCourses = latestCourseVersions(allSavedCourses);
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
  if (!activeCourse || activeCourse.readOnlySnapshot || loadingCourse || !currentLesson()) return;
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
  const version = beginNavigation();
  try {
    await persistStudy();
    if (version !== viewVersion) return;
    await studyQueue;
    if (version !== viewVersion) return;
    stopPlayback();
    loadingCourse = true;
    const card = savedCourses.find(c => c.id === id);
    const snapshot = new URLSearchParams(location.search).get("canvasSnapshot") === "1";
    const chaptersEntry = new URLSearchParams(location.search).get("chapters") === "1";
    if (card?.canvas && Number(card.structureVersion) !== 2 && !requestedLesson && !snapshot && !chaptersEntry) {
      location.assign("/canvas.html?course=" + encodeURIComponent(card.canvas.id));
      return;
    }
    const course = await request("/courses/" + id + (snapshot ? "?view=canvas-snapshot" : ""));
    if (version !== viewVersion) return;
    if (course.canvas && !chaptersEntry && !isChapterCourse(course) && !course.readOnlySnapshot && !courseLessons(course).some(lesson => lesson.id === requestedLesson)) {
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
    const lessons = courseLessons(course);
    const unit = [requestedLesson, course.lastLesson, course.defaultUnitId].find(id => lessons.some(lesson => lesson.id === id)) || lessons[0]?.id;
    appState.currentChapterId = lessonChapter(unit, course)?.id || course.units[0]?.id || "";
    appState.activeUnitId = unit || "";
    loadingCourse = false;
    // 打开课程时始终从 Lecture 开始；仅恢复课程/课次本身，不沿用上次停留的 Test/Learn 阶段。
    if (unit) await selectUnit(unit, true, false);
    else { beginNavigation(); showEmptyChapter(); }
  } catch (e) {
    if (version !== viewVersion) return;
    loadingCourse = false;
    error(e);
  }
}
switchPresetCourse = async (key) => {
  const c = savedCourses.find((x) => x.seedKey === key);
  if (c) await loadSavedCourse(c.id);
};
selectUnit = async (id, restore = false, restoreStage = restore) => {
  const version = beginNavigation();
  try {
    if (!restore) await persistStudy();
    if (version !== viewVersion || !activeCourse) return;
    stopPlayback();
    appState.activeUnitId = id;
    const l = currentLesson();
    if (!l) throw Error("知识点不存在");
    appState.currentChapterId = lessonChapter(id)?.id || "";
    if (isChapterCourse()) chapterCollapsed.delete(`${activeCourse.id}:${appState.currentChapterId}`);
    if (activeCourse.canvas) {
      history.replaceState(null, "", "/?" + new URLSearchParams({course:activeCourse.id,lesson:id,...(activeCourse.readOnlySnapshot ? {canvasSnapshot:"1"} : {})}));
      restore = true;
    }
    el("lessonTitle").textContent = l.title;
    const state = activeCourse.study?.[id];
    appState.activeStage = restoreStage ? state?.stage || "lecture" : "lecture";
    syncView();
    renderConversation();
    await showStage(appState.activeStage, restoreStage ? state?.count : 0);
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
  if (!l) return;
  appState.activeStage = stage;
  const target = captureView();
  const course = activeCourse;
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
  if (course.readOnlySnapshot && stage !== "lecture") {
    el("whiteboardContent").innerHTML = '<p class="p-5">自动快照只提供讲解预览，不执行模型或作答操作。请进入「我的章节」学习并保存进度。</p>';
    el("whiteboardScrollArea").classList.remove("hidden");
    el("quizArea").classList.add("hidden");
    return;
  }
  if (isQuiz) {
    if (stage === "practice") practiceDocumentCache.delete(practiceCacheKey());
    renderQuiz();
    return;
  }
  if (stage === "learn" && !l.deepSlides && !l.pending) {
    setREAState("reason");
    el("whiteboardContent").innerHTML = '<div class="p-5 bg-white rounded-xl text-sm">正在生成推导、反例与迁移应用；可切换页面，在任务状态中查看结果。</div>';
    const slides = await runFrontendTask({ key: `deepen:${course.id}:${l.id}`, label: `深度拆解 · ${l.title}`, lock: lessonLock(course.id, l.id), target }, async () => {
      const result = await request(`/courses/${course.id}/deepen`, "POST", { lesson: l.id });
      l.deepSlides = result;
      if (activeCourse?.id === course.id) {
        const current = activeCourse.units.flatMap(u => u.lessons).find(item => item.id === l.id);
        if (current) current.deepSlides = result;
      }
      showToast("深度拆解已保存，可在任务状态查看结果");
      return result;
    });
    if (!isCurrentView(target)) return;
    if (!slides) {
      el("whiteboardContent").innerHTML = '<div class="p-5 text-sm">任务未完成，请在任务状态查看原因。' + button("重试深入讲解", "switchStage('learn')") + '</div>';
      setREAState("execute");
      return;
    }
    l.deepSlides = slides;
  }
  if (!isCurrentView(target)) return;
  appState.steps =
    stage === "learn" && l.deepSlides
      ? stepsFrom(l.deepSlides)
      : l.originalSteps || stepsFrom(l.slides);
  appState.renderedStepCount = 0;
  const visualStatus = activeCourse.visualStatus;
  const visualWarning = stage === "lecture" && visualStatus?.state === "partial"
    ? `<details class="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950"><summary class="cursor-pointer font-semibold">部分图片检查未满足要求：查看真实原因</summary><p class="mt-2">已检查 ${Number(visualStatus.examined) || 0} 个页面或网页候选，新增 ${Number(visualStatus.inserted) || 0} 个课件原图或 Web 链接，完成 ${Number(visualStatus.webAnalyzed) || 0} 项 WebSearch 图片视觉分析。</p><ul class="mt-2 ml-5 list-disc space-y-1">${(visualStatus.warnings || []).map((item) => `<li>${escapeHTML(item)}</li>`).join("")}</ul></details>`
    : "";
  const hasLessonFigure = l.slides?.some((slide) => slide.pdfFigure);
  const currentVisualPolicy = ["auto", "required", "courseware", "courseware-required", "web-required", "none"].includes(l.visualPolicy) ? l.visualPolicy : "auto";
  const visualDecisionHtml = (l.visualDecisions || []).slice(-6).map((decision) => {
    const status = { selected: "已选用", skipped: "不插入", failed: "未成功" }[decision.status] || "已检查";
    return `<li><strong>${status} · ${escapeHTML(decision.sourceLabel || "候选资料")}</strong>：${escapeHTML(decision.reason || "未记录理由")}</li>`;
  }).join("");
  const visualControls = stage === "lecture" && !course.readOnlySnapshot
    ? `<div class="mb-4 rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-xs text-indigo-950">
      <div class="flex flex-wrap items-center gap-3"><label for="lessonVisualPolicy" class="font-semibold">本讲插图</label><select id="lessonVisualPolicy" class="min-h-11 rounded-lg border border-indigo-300 bg-white px-3 text-slate-800">
        <option value="auto" ${currentVisualPolicy === "auto" ? "selected" : ""}>自动 · 课件图优先</option><option value="required" ${currentVisualPolicy === "required" ? "selected" : ""}>必须插图（课件或 Web 链接）</option><option value="courseware" ${currentVisualPolicy === "courseware" ? "selected" : ""}>仅使用课件图</option><option value="courseware-required" ${currentVisualPolicy === "courseware-required" ? "selected" : ""}>必须插入上传课件图片</option><option value="web-required" ${currentVisualPolicy === "web-required" ? "selected" : ""}>必须分析 WebSearch 图片</option><option value="none" ${currentVisualPolicy === "none" ? "selected" : ""}>本讲不插图</option>
      </select><button type="button" onclick="refreshLessonVisuals()" class="min-h-11 rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700">${hasLessonFigure ? "按设置重新选图" : "重新检查并插入图片"}</button></div>
      <p class="mt-2 leading-6">${hasLessonFigure ? "重新选图会替换本讲已绑定原图。" : "当前讲次没有已绑定原图；正文中的“图中”必须改成精确课件页码或纯文字讲解。"}未配置视觉模型时，仍可选择“本讲不插图”修正正文。</p>
      ${visualDecisionHtml ? `<details class="mt-2 rounded-lg bg-white p-3"><summary class="min-h-11 cursor-pointer font-semibold text-indigo-700">选图依据与未插入原因</summary><ul class="mt-2 ml-5 list-disc space-y-1 leading-6 text-slate-700">${visualDecisionHtml}</ul></details>` : ""}
    </div>` : "";
  el("whiteboardContent").innerHTML = visualWarning + visualControls;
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
refreshLessonVisuals = async () => {
  const course = activeCourse, lesson = currentLesson();
  if (!course || !lesson || course.readOnlySnapshot) return;
  const target = captureView(), courseId = course.id, lessonId = lesson.id;
  const policy = el("lessonVisualPolicy")?.value || lesson.visualPolicy || "auto";
  const key = `visuals:${courseId}:${lessonId}`;
  return runFrontendTask({ key, label: `课件图解 · ${lesson.title}`, lock: lessonLock(courseId, lessonId), target }, async () => {
    if (isCurrentView(target)) {
      setREAState("reason");
      showToast(policy === "none" ? "正在移除本讲原图并修正正文指代" : policy === "web-required" ? "正在下载网页候选并执行 WebSearch 图片视觉分析" : "正在按设置重新选图，并校验正文与图片是否一致");
    }
    const result = await request(`/courses/${courseId}/visuals/refresh`, "POST", { lessonId, policy, force: true });
    if (!result) throw new Error("图解任务未返回结果");
    if (activeCourse?.id === courseId) activeCourse = result.course;
    if (isCurrentView(target)) {
      syncView();
      await showStage("lecture");
      setREAState("execute");
    }
    showToast(result.result.webAnalyzed ? `已完成 ${result.result.webAnalyzed} 项 WebSearch 图片视觉分析，新增 ${result.result.inserted} 个原图链接` : result.result.inserted ? `已新插入 ${result.result.inserted} 张课件原图` : result.result.reconciled ? `未新增图片，已修正 ${result.result.reconciled} 处正文图片指代` : "本轮没有新增图片；请查看选图依据或失败原因");
    return result;
  });
};
switchStage = async (stage) => {
  const version = beginNavigation();
  try {
    await persistStudy();
    if (version !== viewVersion || !activeCourse) return;
    await showStage(
      stage,
      activeCourse.study?.[appState.activeUnitId]?.positions?.[stage] || 0,
    );
    if (version !== viewVersion) return;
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
  if (!currentLesson()) return;
  beginNavigation();
  showStage(appState.activeStage === "learn" ? "learn" : "lecture", 0).catch(
    error,
  );
};
// research-ui.js supplies the final course-plan and research controllers.
handleCraftCourse = async () => {};
async function regenerateUnit() {
  if (activeCourse?.readOnlySnapshot) return showToast("自动快照只读，请进入我的章节。");
  if (!currentLesson()) return showToast("请先选择一个知识点");
  const target = captureView(), courseId = activeCourse.id, lessonId = currentLesson().id;
  const key = `regenerate:${courseId}:${lessonId}`;
  if (frontendTasks.get(key)?.status === "running") return frontendTasks.get(key).promise;
  if (!confirm("将使用课程资料重新生成本单元，替换当前讲解和题目。继续吗？")) return;
  stopPlayback();
  return runFrontendTask({ key, label: `重生成 · ${currentLesson().title}`, lock: lessonLock(courseId, lessonId), target }, async () => {
    const course = await request(`/courses/${courseId}/regenerate`, "POST", { lesson: lessonId });
    if (isCurrentView(target)) {
      // Merge only generated content; preserve concurrent notes, study and attempts.
      const generated = course.units.flatMap(u => u.lessons).find(l => l.id === lessonId);
      Object.assign(currentLesson(), generated);
      await selectUnit(lessonId, true);
    }
    showToast("讲解和专属题目已保存；可重新进入该讲查看");
    return course;
  });
}
handleInterruptSubmit = async () => {};
const practiceDocumentCache = new Map();
const practiceDocumentLoading = new Set();
function practiceControls() {
  if (!currentLesson() || activeCourse.readOnlySnapshot) return "";
  const cacheKey = practiceCacheKey(), docs = practiceDocumentCache.get(cacheKey);
  const chapterMode = isChapterCourse(), canvasMode = Boolean(activeCourse.canvas), unitId = lessonChapter()?.id;
  if (!docs) {
    const courseId = activeCourse.id, target = captureView();
    if (!practiceDocumentLoading.has(cacheKey)) {
      practiceDocumentLoading.add(cacheKey);
      Promise.all([
        request(`/courses/${courseId}/pdf-documents${chapterMode ? "?unitId=" + encodeURIComponent(unitId) : ""}`),
        canvasMode ? request(`/courses/${courseId}/canvas-materials${chapterMode ? "?unitId=" + encodeURIComponent(unitId) : ""}`) : Promise.resolve([]),
      ]).then(([items, versions]) => {
        practiceDocumentCache.set(cacheKey, [...items.filter(chapterDocumentReady), ...versions.filter(item => item.available !== false).map(item => ({ ...item, id: canvasVersionId(item), canvasVersion: true }))]);
        if (isCurrentView(target) && appState.activeStage === "practice" && el("practiceDocuments"))
          el("practiceDocuments").outerHTML = practiceControls();
      }).catch((e) => {
        if (isCurrentView(target) && el("practiceDocuments")) el("practiceDocuments").textContent = e.message;
      }).finally(() => { practiceDocumentLoading.delete(cacheKey); });
    }
    return '<div id="practiceDocuments" class="practice-controls">正在读取可用课件…</div>';
  }
  const practice = currentLesson().practice;
  const selected = practice?.documentIds || (practice?.documentId ? [practice.documentId] : docs.filter(doc => !doc.canvasVersion).map(doc => doc.id));
  const selectedVersions = practice?.versionIds || [];
  const selector = '<fieldset class="chapter-pdf-selection"><legend>选择本讲资料（PDF / Canvas 均可多选）</legend>' + docs.map(doc => doc.canvasVersion
    ? canvasVersionHtml(doc, 'data-practice-version', selectedVersions.includes(doc.id))
    : `<label><input type="checkbox" data-practice-document value="${escapeHTML(doc.id)}" ${selected.includes(doc.id) ? "checked" : ""}>${escapeHTML(doc.name)}</label>`).join("") + (!docs.length ? `<p>${chapterMode ? "本章" : "本讲"}暂无已索引课件</p>` : '') + '</fieldset>';
  return '<section id="practiceDocuments" class="practice-controls">' + selector + (docs.some(doc => doc.canvasVersion) ? '<label class="settings-check"><input type="checkbox" id="practiceCanvasConsent">我明确同意将所选 Canvas 版本文本发送给已配置模型用于出题；未同意不会发送。</label>' : '') + '<button type="button" class="pdf-action pdf-rebuild-primary practice-generate" onclick="generateLessonPractice(this)" ' + (!docs.length ? "disabled" : "") + '>生成本讲10题（8选择＋2解答）</button><p class="text-xs text-slate-500 mt-2">仅依据所选课件检索出题；多选时10题整体必须实际引用每份资料。解答题对照参考答案自评，不进行 AI 自动评分。' + (!docs.length ? (canvasMode ? '请先完成 Canvas 课件导入。' : '请先在「课程资料」上传并完成 PDF 索引。') : '') + '</p></section>';
}
async function generateLessonPractice(btn) {
  if (activeCourse?.readOnlySnapshot) return showToast("自动快照只读，请进入我的章节。");
  if (!currentLesson()) return;
  const chapterMode = isChapterCourse();
  const documentIds = [...document.querySelectorAll('[data-practice-document]:checked')].map(node => node.value);
  const versionIds = [...document.querySelectorAll('[data-practice-version]:checked')].map(node => node.value);
  if (!documentIds.length && !versionIds.length) return showToast(`请选择${chapterMode ? "本章" : "本讲"}课件`);
  if (documentIds.length + versionIds.length > 8) return showToast("一次练习最多选择 8 份资料，请减少选择");
  if (versionIds.length && !el("practiceCanvasConsent")?.checked) return showToast("请明确同意将 Canvas 文本发送给已配置模型");
  if (versionIds.length && serverMode?.mode !== "live") return showToast("请先启用 Magpie 订阅或配置 API 模型");
  if (documentIds.length && serverMode?.pdfTextbook !== "enabled") return showToast("包含 PDF 时需先配置百炼");
  const courseId = activeCourse.id, lessonId = currentLesson().id, target = captureView();
  const key = `practice:${courseId}:${lessonId}:${documentIds.slice().sort().join(",")}:${versionIds.slice().sort().join(",")}`;
  if (frontendTasks.get(key)?.status === "running") return frontendTasks.get(key).promise;
  if (currentLesson().practice && !confirm("重新生成会替换本讲当前练习，历史作答保留。确定继续？")) return;
  return runFrontendTask({ key, label: `生成10题 · ${currentLesson().title}`, lock: lessonLock(courseId, lessonId), target }, async () => {
    btn.disabled = true;
    btn.textContent = "正在检索课件并生成10题…";
    try {
      await request(`/courses/${courseId}/practice`, "POST", { lesson: lessonId, documentIds, versionIds, ...(versionIds.length ? { consentCanvas: true } : {}) });
      const latest = await request("/courses/" + courseId);
      if (activeCourse?.id === courseId) {
        const lesson = courseLessons().find(item => item.id === lessonId);
        if (lesson) lesson.practice = courseLessons(latest).find(item => item.id === lessonId)?.practice;
      }
      if (isCurrentView(target) && appState.activeStage === "practice") renderQuiz();
      showToast("本讲10题已生成，可重新进入该讲查看");
      return latest;
    } finally {
      if (isCurrentView(target) && btn.isConnected) { btn.disabled = false; btn.textContent = "生成本讲10题（8选择＋2解答）"; }
    }
  });
}
function practiceSourcesHtml(question, practice) {
  return '<details class="practice-source"><summary>课件出处 · ' + (question.origin === "original" ? "课件原题" : "依据课件改编") + '</summary>' + question.sourceIds.map((id) => {
    const source = practice.sources.find((s) => s.id === id);
    if (isCanvasLocalSource(source)) return canvasSourceHtml(source);
    if (!source) return '<p class="text-xs text-rose-700">这条旧练习引用的资料切片已不可用，请重新生成练习。</p>';
    const imageUrls = [...new Set((Array.isArray(source.imageUrls) ? source.imageUrls : []).map(safeExternalUrl).filter(Boolean))].slice(0, 4);
    const images = imageUrls.map((url, index) => `<figure class="my-3 rounded-lg border border-indigo-100 bg-white p-2"><a href="${escapeHTML(url)}" target="_blank" rel="noopener noreferrer" class="block"><img src="${escapeHTML(url)}" alt="${escapeHTML(source.fileName || "课件")}的百炼绑定图片 ${index + 1}" loading="lazy" referrerpolicy="no-referrer" class="mx-auto max-h-[480px] max-w-full object-contain" onerror="this.style.display='none';this.parentElement.querySelector('.practice-image-error').classList.remove('hidden')"><span class="practice-image-error hidden mt-2 block text-xs text-rose-700">图片加载失败，可点击此链接打开原图；文字出处仍可核对。</span></a><figcaption class="mt-1 text-[11px] text-slate-500">百炼 metadata.image_url 绑定图片 ${index + 1}</figcaption></figure>`).join("");
    const page = Number.isInteger(source.pageNumber) && source.pageNumber > 0 ? `第 ${source.pageNumber} 页` : "页码未返回";
    const text = String(source.text || "").trim();
    const context = String(source.visualContext || "").trim();
    return `<section class="my-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-6 text-slate-700"><p><strong>资料切片 ${escapeHTML(source.id)}（编号不是页码） · ${escapeHTML(source.fileName || source.title || "课件")} · ${page}</strong></p>${images}${text ? `<p class="mt-2 font-semibold text-slate-800">对应文字片段</p><p class="whitespace-pre-wrap">${escapeHTML(text)}</p>` : ""}${context ? `<p class="mt-2 font-semibold text-slate-800">同页／邻近文字上下文（不是图片自身文字）</p><p class="whitespace-pre-wrap">${escapeHTML(context)}</p>` : ""}${!text && !context ? '<p class="mt-2 text-slate-500">此切片没有返回文字片段；请结合绑定图片和原课件核对。</p>' : ""}</section>`;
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
  const courseId = activeCourse.id, lessonId = currentLesson().id, target = captureView();
  const answers = p.questions.map((q, i) => q.type === "choice" ? quizAnswers[i] : el("practiceWritten" + i).value);
  btn.disabled = true;
  try {
    const x = await request(endpoint("attempt"), "POST", { lesson: lessonId, stage: "practice", practiceId: p.id, answers });
    if (!isCurrentView(target)) return;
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
  const courseId = activeCourse.id, lessonId = currentLesson().id, target = captureView();
  const assessments = attempt.results.map((r, i) => r.type === "written" ? Array.from(document.querySelectorAll('[data-practice-assessment="' + i + '"]')).map((node) => node.value) : null).filter(Boolean);
  btn.disabled = true;
  try {
    const x = await request(endpoint("practice-self-assessment"), "POST", { lesson: lessonId, practiceId: p.id, attemptId: attempt.id, assessments });
    if (!isCurrentView(target)) return;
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
  const target = captureView();
  btn.disabled = true;
  try {
    const x = await request(endpoint("attempt"), "POST", {
      lesson: appState.activeUnitId,
      stage: appState.activeStage,
      answers: [...quizAnswers],
    });
    if (!isCurrentView(target)) return;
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
const pdfAppendSelections = new Map();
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
  const selected = pdfAppendSelections.get(pdfModalCourseId) || new Set();
  pdfAppendSelections.set(pdfModalCourseId, selected);
  for (const id of selected) if (!docs.some((doc) => doc.id === id && doc.canRebuild)) selected.delete(id);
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
              '<label class="chapter-document-check"><input type="checkbox" data-pdf-append-document="' +
                escapeHTML(doc.id) +
                '" ' +
                (enabled ? "" : "disabled") +
                (selected.has(doc.id) ? " checked" : "") +
                '><span>用于联合追加</span></label>',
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
    ? '<h4 class="text-xs font-bold text-slate-700 mt-5 mb-1">资料生成任务</h4>' +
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
                '">' + (job.kind === "append" ? "打开更新后的原课程" : "打开新课程版本") + '</button>'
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
  const updateAppendButton = () => {
    const button = el("pdfAppendBtn");
    if (!button) return;
    const count = list.querySelectorAll("[data-pdf-append-document]:checked").length;
    button.disabled = !count || count > 8 || !enabled || pdfActionPending;
    button.textContent = count ? `联合生成并追加新章节（${count} 份 PDF）` : "选择多份 PDF 后联合追加章节";
  };
  list.querySelectorAll("[data-pdf-append-document]").forEach((input) =>
    input.addEventListener("change", () => {
      if (input.checked) selected.add(input.dataset.pdfAppendDocument);
      else selected.delete(input.dataset.pdfAppendDocument);
      updateAppendButton();
    }),
  );
  updateAppendButton();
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
      live.textContent = "PDF 已就绪，可多选联合追加新章节；原课程内容保留。";
    else live.textContent = "尚无待处理 PDF，可一次选择多份教材上传。";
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
      const appended = pending.kind === "append";
      pendingPdfJob = null;
      if (appended && activeCourse?.id === courseId) {
        activeCourse = await request(`/courses/${courseId}`);
        renderCourseOutline();
        syncView();
      }
      await refreshCourseList();
      if (courseId !== pdfModalCourseId) return;
      showToast(appended ? "多份 PDF 已联合生成新章节并追加到原课程；已有内容未修改" : "PDF 课程新版本已保存，可点击打开新课程版本；原课程未修改");
    }
    if (pending?.status === "failed") {
      const appended = pending.kind === "append";
      pendingPdfJob = null;
      showToast(appended ? "追加章节未保存，原课程内容未修改" : "PDF 重建已停止，原课程未修改");
    }
    if (pdfWorkflowActive(state.docs, state.jobs) || pending) schedulePdfPoll();
  } catch (e) {
    error(e);
    schedulePdfPoll(3000);
  }
}
function canvasVersionId(item) { return item.versionId || item.id; }
function canvasVersionReady(item) { return item.available === true; }
function canvasVersionLabel(item) { return `${item.name} · ${canvasVersionId(item)}${item.current ? " · 当前版本" : " · 历史版本"}${item.stale ? " · 已有知识点可能过时" : ""}${item.available === true ? "" : " · 历史文件不可用"}`; }
function canvasVersionHtml(item, attribute, selected = false) {
  const id = canvasVersionId(item);
  const href = `/api/courses/${encodeURIComponent(activeCourse.id)}/canvas-materials/${encodeURIComponent(id)}/file`;
  return `<article class="pdf-document-item"><label><input type="checkbox" ${attribute}="${escapeHTML(id)}" value="${escapeHTML(id)}" ${selected ? "checked" : ""} ${canvasVersionReady(item) ? "" : "disabled"}>${escapeHTML(canvasVersionLabel(item))}</label>${canvasVersionReady(item) ? `<a class="text-indigo-700 underline" href="${href}" target="_blank" rel="noopener">下载此固定版本</a>` : '<p>无法确认历史内容，不提供指向最新文件的替代链接。</p>'}${item.stale ? '<p class="text-amber-700">资料版本已变化，已有知识点可能过时；不会自动覆盖，请选择版本后追加生成。</p>' : ""}</article>`;
}
const chapterMaterialStates = new Map();
const chapterJobs = new Map();
let chapterMaterialModal = null;
function chapterMaterialsState(courseId, unitId) {
  const key = `${courseId}:${unitId}`;
  if (!chapterMaterialStates.has(key)) chapterMaterialStates.set(key, { selected: new Set(), selectedVersions: new Set(), versions: [], failures: [], docs: [], jobs: [], initialized: false });
  return chapterMaterialStates.get(key);
}
function chapterMaterialVisible(context) {
  return chapterMaterialModal === context && context.opening === modalVersion &&
    el("workModal").open && activeCourse?.id === context.courseId && !!el("chapterDocumentList");
}
function chapterDocumentReady(doc) { return doc.status === "ready" && doc.canRebuild !== false; }
function renderChapterMaterials(context) {
  if (!chapterMaterialVisible(context)) return;
  const state = chapterMaterialsState(context.courseId, context.unitId);
  const enabled = serverMode?.pdfTextbook === "enabled";
  const ready = state.docs.filter(chapterDocumentReady);
  for (const id of state.selected) if (!ready.some(doc => doc.id === id)) state.selected.delete(id);
  if (!state.initialized && ready.length) { ready.forEach(doc => state.selected.add(doc.id)); state.initialized = true; }
  function docHtml(doc) {
    const failure = doc.status === "failed" ? pdfFailureExplanation(doc) : null;
    return `<article class="pdf-document-item"><div class="chapter-doc-heading">${chapterDocumentReady(doc) ? `<label class="chapter-document-check"><input type="checkbox" data-chapter-document="${escapeHTML(doc.id)}" ${state.selected.has(doc.id) ? "checked" : ""}><span>${escapeHTML(doc.name)}</span></label>` : `<strong>${escapeHTML(doc.name)}</strong>`}<span>${escapeHTML(doc.status === "ready" ? "索引就绪" : pdfDocumentStatus(doc.status))}</span></div><p class="text-xs text-slate-500 chapter-document-meta">${escapeHTML(formatPdfSize(doc.bytes))}${doc.originVersion ? ` · 来源版本 ${escapeHTML(doc.originVersion)}` : ""}</p><p class="chapter-document-stage">${escapeHTML(chapterDocumentReady(doc) ? "百炼索引已完成，可勾选用于本章联合生成；不会替换已有内容。" : doc.stage || "")}</p>${failure ? `<div class="pdf-failure-hint"><p>${escapeHTML(failure.reason)}</p><p>${escapeHTML(failure.suggestion)}</p></div>` : ""}${doc.error ? `<details class="pdf-error-details"><summary>技术详情</summary><p class="whitespace-pre-wrap">${escapeHTML(doc.error)}</p></details>` : ""}${doc.status === "failed" ? `<button type="button" class="pdf-action" data-chapter-retry="${escapeHTML(doc.id)}">重试索引</button>` : ""}</article>`;
  }
  const success = state.docs.filter(doc => doc.status !== "failed"), failed = state.docs.filter(doc => doc.status === "failed");
  el("chapterDocumentList").innerHTML = `<h4 class="pdf-document-group-title">已上传文档（${success.length}）</h4>${success.map(docHtml).join("") || '<p class="pdf-document-empty">本章尚未上传课件。可一次选择多份 PDF。</p>'}<h4 class="pdf-document-group-title">失败记录（${failed.length + state.failures.length}）</h4>${failed.map(docHtml).join("")}${state.failures.map(item => `<article class="pdf-document-item"><strong>${escapeHTML(item.name)}</strong><p class="text-xs text-red-700">${escapeHTML(item.error)}</p><p class="text-xs text-slate-500">本次上传失败记录保留在当前页面会话；如服务端未接收文件，请重新选择该文件上传。</p></article>`).join("")}${!failed.length && !state.failures.length ? '<p class="pdf-document-empty">暂无失败记录。</p>' : ""}`;
  el("chapterDocumentList").querySelectorAll('[data-chapter-document]').forEach(node => node.addEventListener("change", () => {
    if (node.checked) state.selected.add(node.dataset.chapterDocument); else state.selected.delete(node.dataset.chapterDocument);
    updateChapterGenerateButton(context);
  }));
  el("chapterDocumentList").querySelectorAll('[data-chapter-retry]').forEach(node => node.addEventListener("click", () => retryChapterDocument(context, node.dataset.chapterRetry)));
  el("chapterJobList").innerHTML = state.jobs.filter(job => job.kind === "chapter" && job.unitId === context.unitId).map(job => `<article class="pdf-job-item"><strong>${escapeHTML(pdfJobStatus(job.status))} · ${Number(job.progress) || 0}%</strong><p class="text-xs">${escapeHTML(job.stage || "")}</p>${job.error ? `<p class="text-xs text-red-700">${escapeHTML(job.error)}</p>` : ""}${job.status === "completed" ? '<p class="text-xs text-indigo-700">知识点已追加到本章，原有内容与学习记录保留。</p>' : ""}</article>`).join("");
  for (const id of state.selectedVersions) if (!state.versions.some(item => canvasVersionId(item) === id && canvasVersionReady(item))) state.selectedVersions.delete(id);
  if (el("chapterCanvasList")) {
    // Polling must not replace interactive controls when the server's versions are unchanged.
    const signature = JSON.stringify(state.versions);
    if (context.canvasListSignature !== signature) {
      el("chapterCanvasList").innerHTML = state.versions.map(item => canvasVersionHtml(item, "data-chapter-version", state.selectedVersions.has(canvasVersionId(item)))).join("") || '<p class="pdf-document-empty">本章暂无关联 Canvas 版本，请先选择并关联。</p>';
      context.canvasListSignature = signature;
    }
    el("chapterCanvasList").querySelectorAll('[data-chapter-version]').forEach(node => {
      node.checked = state.selectedVersions.has(node.dataset.chapterVersion);
      node.onchange = () => {
        if (node.checked) state.selectedVersions.add(node.dataset.chapterVersion); else state.selectedVersions.delete(node.dataset.chapterVersion);
        updateChapterGenerateButton(context);
      };
    });
    if (activeCourse.canvas && el("chapterCanvasConsent")) el("chapterCanvasConsent").checked = context.canvasConsent === true;
  }
  el("chapterPdfFile").disabled = !enabled || !context.unitId;
  updateChapterGenerateButton(context);
}
function updateChapterGenerateButton(context) {
  if (!chapterMaterialVisible(context)) return;
  const state = chapterMaterialsState(context.courseId, context.unitId);
  const running = state.jobs.some(job => job.kind === "chapter" && job.unitId === context.unitId && ["queued", "running", "saving"].includes(job.status));
  const button = el("chapterGenerateButton");
  const count = state.selected.size + state.selectedVersions.size;
  button.disabled = !count || count > 8 || !context.unitId || (state.selected.size > 0 && serverMode?.pdfTextbook !== "enabled") || (state.selectedVersions.size > 0 && (serverMode?.mode !== "live" || !el("chapterCanvasConsent")?.checked)) || running;
  button.textContent = running ? "本章正在生成，可继续浏览" : `联合生成并追加知识点${count ? `（${count} 份资料）` : ""}`;
}
async function refreshChapterMaterials(context) {
  const state = chapterMaterialsState(context.courseId, context.unitId);
  const [docs, jobs, versions] = await Promise.all([
    request(`/courses/${context.courseId}/pdf-documents?unitId=${encodeURIComponent(context.unitId)}`),
    request(`/courses/${context.courseId}/pdf-jobs`),
    activeCourse?.canvas ? request(`/courses/${context.courseId}/canvas-materials?unitId=${encodeURIComponent(context.unitId)}`) : Promise.resolve([]),
  ]);
  state.versions = versions;
  state.docs = docs;
  state.failures = state.failures.filter(failure => !docs.some(doc => doc.status === "failed" && doc.name === failure.name));
  state.jobs = jobs;
  practiceDocumentCache.delete(`${context.courseId}:${context.unitId}`);
  renderChapterMaterials(context);
  for (const job of jobs.filter(item => item.kind === "chapter" && ["queued", "running", "saving"].includes(item.status))) trackChapterJob(context.courseId, job);
  return { docs, jobs };
}
function scheduleChapterMaterials(context) {
  context.timer = setTimeout(async () => {
    if (!chapterMaterialVisible(context)) return;
    try { await refreshChapterMaterials(context); }
    catch (e) { if (chapterMaterialVisible(context)) el("chapterPdfStatus").textContent = e.message; }
    if (chapterMaterialVisible(context)) scheduleChapterMaterials(context);
  }, 1600);
}
async function openChapterMaterials(unitId = appState.currentChapterId) {
  if (activeCourse?.readOnlySnapshot) return showToast("自动快照只读，请进入我的章节。");
  if (!isChapterCourse()) return;
  const courseId = activeCourse.id;
  const chapter = activeCourse.units.find(unit => unit.id === unitId);
  if (!chapter) { openChapterEditor(); return; }
  const enabled = serverMode?.pdfTextbook === "enabled";
  dialog(`<h3 class="font-bold mb-3">章节课件</h3><label for="chapterMaterialsSelect">先选择章节</label><select id="chapterMaterialsSelect" class="chapter-input">${activeCourse.units.map(unit => `<option value="${escapeHTML(unit.id)}" ${unit.id === unitId ? "selected" : ""}>${escapeHTML(unit.title)}</option>`).join("")}</select><p class="text-xs text-slate-600 leading-6">多份课件联合生成知识点，默认追加到所选章节；不会替换已有内容或新建课程版本。${enabled ? "" : "本地 PDF 上传与检索需要配置百炼；Canvas 固定版本无需百炼，配置模型并明确同意后即可生成。"}</p><label for="chapterPdfFile" class="block text-sm mt-3">选择多份 PDF（每份最多 ${Math.round((Number(serverMode?.pdfMaxBytes) || 100e6) / 1e6)} MB）</label><input id="chapterPdfFile" type="file" accept="application/pdf,.pdf" multiple class="chapter-input" ${enabled ? "" : "disabled"}><label class="settings-check"><input id="chapterPdfConsent" type="checkbox" ${enabled ? "" : "disabled"}>我同意将所选 PDF 发送至阿里云百炼解析、索引与检索；文件名和内容将离开本机，云端保留策略需另行管理。</label><div class="flex flex-wrap gap-2 mt-3"><button type="button" id="chapterUploadButton" class="pdf-action pdf-upload-primary" ${enabled ? "" : "disabled"}>逐份上传并索引</button><button type="button" id="chapterAssociateButton" class="pdf-action">复用课程中已有 PDF</button></div><p id="chapterPdfStatus" role="status" aria-live="polite" class="text-xs text-slate-500 mt-2">上传与生成期间可切换页面；结果不会自动跳转。</p><div id="chapterDocumentList"></div>${activeCourse.canvas ? '<h4 class="pdf-document-group-title">Canvas 固定版本</h4><button type="button" id="chapterCanvasAssociateButton" class="pdf-action">选择 / 关联 Canvas 版本</button><div id="chapterCanvasList"></div><label class="settings-check"><input id="chapterCanvasConsent" type="checkbox">我明确同意将所选 Canvas 版本的文本发送给已配置模型，用于生成知识点；内容将离开本机。未同意不会发送。</label>' : ''}<button type="button" id="chapterGenerateButton" class="pdf-action pdf-rebuild-primary" disabled>选择已就绪 PDF 后联合生成</button><div id="chapterJobList"></div>`);
  const context = { courseId, unitId, title: chapter.title, opening: modalVersion };
  chapterMaterialModal = context;
  el("chapterMaterialsSelect").addEventListener("change", event => openChapterMaterials(event.target.value));
  el("chapterUploadButton").addEventListener("click", () => uploadChapterPdfs(context));
  el("chapterGenerateButton").addEventListener("click", () => generateChapterKnowledge(context));
  el("chapterAssociateButton").addEventListener("click", () => openChapterAssociate(context));
  if (activeCourse.canvas) {
    el("chapterCanvasAssociateButton").addEventListener("click", () => openChapterCanvasAssociate(context));
    el("chapterCanvasConsent").addEventListener("change", event => {
      context.canvasConsent = event.target.checked;
      updateChapterGenerateButton(context);
    });
  }
  try {
    await refreshChapterMaterials(context);
    if (chapterMaterialVisible(context)) scheduleChapterMaterials(context);
  } catch (e) { if (chapterMaterialVisible(context)) el("chapterPdfStatus").textContent = e.message; }
}
async function uploadChapterPdfs(context) {
  if (!chapterMaterialVisible(context)) return;
  const files = [...(el("chapterPdfFile").files || [])];
  if (!files.length) return showToast("请先选择 PDF 文件");
  if (!el("chapterPdfConsent").checked) return showToast("上传第三方服务前，请勾选明确同意");
  const state = chapterMaterialsState(context.courseId, context.unitId);
  return runFrontendTask({ key: `chapter-upload:${context.courseId}:${context.unitId}`, label: `上传课件 · ${context.title}`, lock: `chapter-upload:${context.courseId}:${context.unitId}` }, async task => {
    if (chapterMaterialVisible(context)) {
      el("chapterUploadButton").disabled = true;
      el("chapterPdfFile").value = "";
      el("chapterPdfConsent").checked = false;
    }
    let succeeded = 0;
    for (const [index, file] of files.entries()) {
      task.progress = { stage: `上传 ${index + 1}/${files.length}：${file.name}` };
      renderTaskStatus();
      if (chapterMaterialVisible(context)) el("chapterPdfStatus").textContent = task.progress.stage;
      try {
        if (!/\.pdf$/i.test(file.name)) throw Error("只接受 .pdf 文件");
        if (file.size > (Number(serverMode?.pdfMaxBytes) || 100e6)) throw Error("文件超过大小限制");
        const response = await fetch(`/api/courses/${context.courseId}/pdf-documents`, {
          method: "POST", headers: { "Content-Type": "application/pdf", "X-File-Name": encodeURIComponent(file.name), "X-PDF-Consent": "aliyun-bailian-knowledge-base-v1", "X-Unit-Id": context.unitId }, body: file,
        });
        const result = await response.json();
        if (!response.ok) throw Error(result.error || "PDF 上传失败");
        succeeded++;
      } catch (e) {
        state.failures.push({ name: file.name, error: e.message, created: Date.now() });
      }
      // Each file is independent; one rejected stream must not abort later uploads.
      try { await refreshChapterMaterials(context); } catch { /* Retry through modal polling; keep local failures. */ }
    }
    if (chapterMaterialVisible(context)) {
      el("chapterUploadButton").disabled = serverMode?.pdfTextbook !== "enabled";
      el("chapterPdfStatus").textContent = `本次 ${succeeded}/${files.length} 份已接收；失败记录已保留。索引就绪后可多选联合生成。`;
      renderChapterMaterials(context);
    }
    showToast(`课件上传结束：${succeeded}/${files.length} 份已接收`);
    return { succeeded, failed: files.length - succeeded };
  });
}
async function retryChapterDocument(context, documentId) {
  return runFrontendTask({ key: `pdf-retry:${context.courseId}:${documentId}`, label: "重试课件索引" }, async () => {
    await request(`/courses/${context.courseId}/pdf-documents/${encodeURIComponent(documentId)}/retry`, "POST", {});
    await refreshChapterMaterials(context);
  });
}
async function openChapterAssociate(context) {
  const opening = modalVersion;
  try {
    const docs = await request(`/courses/${context.courseId}/pdf-documents`);
    if (!chapterMaterialVisible(context) || opening !== modalVersion) return;
    const items = docs.filter(doc => !(doc.unitIds || []).includes(context.unitId));
    dialog(`<h3 class="font-bold">复用已有 PDF</h3><p class="text-xs mt-2">仅建立章节关联，不重复上传或建云端索引。</p><fieldset class="chapter-pdf-selection">${items.map(doc => `<label><input type="checkbox" data-associate-document value="${escapeHTML(doc.id)}">${escapeHTML(doc.name)}（${escapeHTML(pdfDocumentStatus(doc.status))}）</label>`).join("") || '<p>没有可复用的课件。</p>'}</fieldset><button type="button" id="associateDocumentsButton" class="pdf-action pdf-rebuild-primary" ${items.length ? "" : "disabled"}>关联至本章</button><button type="button" id="returnChapterMaterials" class="pdf-action">返回章节课件</button>`);
    const modal = modalVersion;
    el("returnChapterMaterials").addEventListener("click", () => openChapterMaterials(context.unitId));
    el("associateDocumentsButton").addEventListener("click", () => {
      const documentIds = [...document.querySelectorAll('[data-associate-document]:checked')].map(node => node.value);
      if (!documentIds.length) return showToast("请至少选择一份课件");
      runFrontendTask({ key: `associate:${context.courseId}:${context.unitId}:${documentIds.slice().sort().join(",")}`, lock: `chapter-associate:${context.courseId}:${context.unitId}`, label: "关联章节课件" }, async () => {
        const docs = await request(`/courses/${context.courseId}/units/${encodeURIComponent(context.unitId)}/documents`, "POST", { documentIds });
        practiceDocumentCache.delete(`${context.courseId}:${context.unitId}`);
        if (activeCourse?.id === context.courseId && modal === modalVersion) await openChapterMaterials(context.unitId);
        return docs;
      });
    });
  } catch (e) { error(e); }
}
async function openChapterCanvasAssociate(context) {
  const opening = modalVersion;
  try {
    const versions = await request(`/courses/${context.courseId}/canvas-materials`);
    if (!chapterMaterialVisible(context) || opening !== modalVersion) return;
    dialog(`<h3 class="font-bold">选择 Canvas 固定版本</h3><p>仅关联资料，不发送模型。可同时关联当前版与可用的历史版；知识点不会自动覆盖。</p>${versions.map(item => canvasVersionHtml(item, "data-associate-version", (item.unitIds || []).includes(context.unitId))).join("")}<button type="button" id="associateCanvasVersions" class="pdf-action">保存本章版本关联</button><button type="button" id="returnCanvasMaterials" class="pdf-action">返回章节课件</button>`);
    const modal = modalVersion;
    el("returnCanvasMaterials").addEventListener("click", () => openChapterMaterials(context.unitId));
    el("associateCanvasVersions").addEventListener("click", () => {
      const versionIds = [...document.querySelectorAll('[data-associate-version]:checked')].map(node => node.value);
      runFrontendTask({ key: `canvas-associate:${context.courseId}:${context.unitId}:${versionIds.slice().sort().join(",")}`, lock: `chapter-associate:${context.courseId}:${context.unitId}`, label: "关联 Canvas 版本" }, async () => {
        const result = await request(`/courses/${context.courseId}/units/${encodeURIComponent(context.unitId)}/canvas-materials`, "POST", { versionIds });
        practiceDocumentCache.delete(`${context.courseId}:${context.unitId}`);
        if (activeCourse?.id === context.courseId && modal === modalVersion) await openChapterMaterials(context.unitId);
        return result;
      });
    });
  } catch (e) { error(e); }
}
function trackChapterJob(courseId, job, task = null) {
  const key = `chapter-job:${courseId}:${job.id}`;
  if (!task && ["running", "completed"].includes(chapterJobs.get(key)?.status)) return chapterJobs.get(key).promise;
  const work = async targetTask => {
    chapterJobs.set(key, targetTask);
    targetTask.chapterId = job.unitId;
    targetTask.progress = job;
    return waitForChapterJob(courseId, job.id, targetTask);
  };
  return task ? work(task) : runFrontendTask({ key, label: "章节知识点生成", lock: `chapter-generate:${courseId}:${job.unitId}`, target: { ...captureView(), courseId, chapterId: job.unitId } }, work);
}
async function waitForChapterJob(courseId, jobId, task) {
  let failures = 0;
  while (true) {
    let jobs;
    try { jobs = await request(`/courses/${courseId}/pdf-jobs`); failures = 0; }
    catch (e) {
      if (++failures >= 8) throw Error("暂时无法追踪生成任务，请稍后在本章课件查看。" + e.message);
      await new Promise(resolve => setTimeout(resolve, 2500));
      continue;
    }
    const job = jobs.find(item => item.id === jobId);
    if (!job) throw Error("没有找到章节生成任务，请重新打开课程资料核对");
    task.progress = job;
    const state = chapterMaterialsState(courseId, job.unitId);
    state.jobs = jobs;
    renderTaskStatus();
    if (chapterMaterialModal?.courseId === courseId && chapterMaterialModal.unitId === job.unitId) renderChapterMaterials(chapterMaterialModal);
    if (job.status === "failed") throw Error(job.error || "章节生成失败，已有知识点未修改");
    if (job.status === "completed") {
      const course = await request(`/courses/${courseId}`);
      if (activeCourse?.id === courseId) {
        // Merge only additions for the job's target chapter: never replace a newer note,
        // selected chapter, lesson state, or another page with a stale full-course snapshot.
        const chapter = activeCourse.units.find(unit => unit.id === job.unitId);
        const generated = course.units.find(unit => unit.id === job.unitId);
        if (chapter && generated) {
          const ids = new Set((chapter.lessons || []).map(lesson => lesson.id));
          chapter.lessons ||= [];
          chapter.lessons.push(...(generated.lessons || []).filter(lesson => !ids.has(lesson.id)));
          if (generated.sourceIds) chapter.sourceIds = [...new Set([...(chapter.sourceIds || []), ...generated.sourceIds])];
        }
        if (course.research?.sources?.length) {
          activeCourse.research ||= {};
          activeCourse.research.sources ||= [];
          const ids = new Set(activeCourse.research.sources.map(source => source.id));
          const targetIds = new Set(job.result?.sourceIds || generated?.sourceIds || []);
          activeCourse.research.sources.push(...course.research.sources.filter(source => targetIds.has(source.id) && !ids.has(source.id)));
        }
        if (document.body.dataset.view === "course") {
          if (!currentLesson() && appState.currentChapterId === job.unitId) showEmptyChapter();
          else syncView();
        }
      }
      practiceDocumentCache.delete(`${courseId}:${job.unitId}`);
      try { await refreshCourseList(); if (document.body.dataset.view === "home") renderHomeCourses(); } catch { /* Content was saved successfully; list can refresh later. */ }
      showToast("知识点已追加到目标章节，未切换当前页面");
      return job.result || { courseId, unitId: job.unitId };
    }
    await new Promise(resolve => setTimeout(resolve, 1400));
  }
}
async function generateChapterKnowledge(context) {
  if (!chapterMaterialVisible(context)) return;
  const state = chapterMaterialsState(context.courseId, context.unitId);
  const documentIds = state.docs.filter(doc => chapterDocumentReady(doc) && state.selected.has(doc.id)).map(doc => doc.id);
  const versionIds = state.versions.filter(item => canvasVersionReady(item) && state.selectedVersions.has(canvasVersionId(item))).map(canvasVersionId);
  if (!documentIds.length && !versionIds.length) return showToast("请至少选择一份可用课件或 Canvas 版本");
  if (documentIds.length + versionIds.length > 8) return showToast("一次联合生成最多选择 8 份资料，请减少选择");
  if (documentIds.length && serverMode?.pdfTextbook !== "enabled") return showToast("包含 PDF 时需先配置百炼");
  if (versionIds.length && serverMode?.mode !== "live") return showToast("Canvas 文本生成需要先启用 Magpie 订阅或配置 API 模型");
  if (versionIds.length && !el("chapterCanvasConsent")?.checked) return showToast("请明确同意将 Canvas 文本发送给已配置模型");
  const key = `chapter-generate:${context.courseId}:${context.unitId}:${documentIds.slice().sort().join(",")}:${versionIds.slice().sort().join(",")}`;
  return runFrontendTask({ key, label: `生成知识点 · ${context.title}`, lock: `chapter-generate:${context.courseId}:${context.unitId}`, target: { ...captureView(), chapterId: context.unitId } }, async task => {
    const job = await request(`/courses/${context.courseId}/units/${encodeURIComponent(context.unitId)}/generate`, "POST", { documentIds, versionIds, requestKey: crypto.randomUUID(), ...(versionIds.length ? { consentCanvas: true } : {}) });
    chapterJobs.set(`chapter-job:${context.courseId}:${job.id}`, task);
    state.jobs = [job, ...state.jobs.filter(item => item.id !== job.id)];
    renderChapterMaterials(context);
    return trackChapterJob(context.courseId, job, task);
  });
}
async function openMaterials(legacy = false) {
  if (!activeCourse) return;
  if (!legacy && isChapterCourse()) return openChapterMaterials();
  if (!activeCourse.canvas && !legacy) {
    const courseId = activeCourse.id, target = captureView();
    if (isChapterCourse()) return openChapterMaterials();
    const converted = await enableChapterMode();
    if (!isCurrentView(target) && !converted) return;
    if (activeCourse?.id !== courseId) return;
    if (converted) return openChapterMaterials();
  }
  if (activeCourse.canvas) {
    const {id,files} = activeCourse.canvas;
    dialog('<h3 class="font-bold mb-3">已导入课件</h3><ul class="space-y-2 text-sm">' +
      files.map(f => '<li><a class="text-indigo-700 underline" target="_blank" rel="noopener" href="/api/canvas/material/' +
        encodeURIComponent(id) + '/' + encodeURIComponent(f.id) + '">' + escapeHTML(f.name) + '</a></li>').join("") + '</ul>');
    return;
  }
  const courseId = activeCourse.id, target = captureView();
  const opening = ++modalVersion;
  clearTimeout(pdfPollTimer);
  pdfModalCourseId = courseId;
  try {
    const [pdfDocs, pdfJobs] = await Promise.all([
      request(endpoint("pdf-documents")),
      request(endpoint("pdf-jobs")),
    ]);
    if (!isCurrentView(target) || opening !== modalVersion) return;
    const enabled = serverMode?.pdfTextbook === "enabled";
    const maxMb = Math.round((Number(serverMode?.pdfMaxBytes) || 100e6) / 1e6);
    const notice = enabled
      ? "阿里云百炼负责 PDF 解析、独立知识库索引和原文检索，所选模型依据真实切片生成课程骨架及最终课程。检索不到可核验原文时会停止，不会按模型记忆补写。"
      : "PDF 教材模式尚未启用：请启用 Magpie 订阅或配置 API 模型，并完成百炼 AccessKey 和 WORKSPACE_ID 配置。配置完成后即可在下方上传并索引 PDF。";
    dialog(
      '<h3 class="font-bold mb-3">课程资料 · 百炼 PDF</h3><section class="pdf-workflow-section" aria-labelledby="pdfMaterialsTitle"><div class="flex flex-wrap items-center justify-between gap-2"><h4 id="pdfMaterialsTitle" class="text-sm font-bold">PDF 教材模式</h4><span class="text-xs ' +
        (enabled ? "text-emerald-700" : "text-slate-500") +
        '">' +
        (enabled ? "已配置" : "未配置") +
        '</span></div><p id="pdfConfigNotice" class="text-xs leading-6 text-slate-600 mt-2">' +
        notice +
        '</p><label for="pdfFile" class="block text-xs font-semibold mt-4 mb-2">同时选择多份 PDF（每份最大 ' +
        maxMb +
        ' MB，逐份流式上传，不转 Base64）</label><input id="pdfFile" type="file" accept="application/pdf,.pdf" multiple class="text-xs w-full min-h-11" ' +
        (enabled ? "" : "disabled") +
        '><label class="flex items-start gap-2 text-xs leading-5 text-slate-700 mt-3 cursor-pointer"><input id="pdfConsent" type="checkbox" class="mt-1 w-4 h-4" ' +
        (enabled ? "" : "disabled") +
        '><span>我明确同意将所选 PDF 发送至阿里云百炼进行解析、建立课程共享知识库索引并用于检索；文件名和课程内容将离开本机，云端资料需按自己的保留策略另行管理。</span></label><div class="flex flex-wrap items-center gap-3 mt-3"><button id="pdfUploadBtn" type="button" onclick="uploadPdfTextbook(this)" class="pdf-action pdf-upload-primary px-4 rounded-xl text-white text-xs font-semibold" ' +
        (enabled ? "" : "disabled") +
        '>逐份上传并开始索引</button><span id="pdfLiveStatus" role="status" aria-live="polite" class="text-xs text-slate-500">索引期间可关闭弹窗，稍后回到本课程查看。</span></div><label for="pdfChapterTitle" class="block text-xs font-semibold mt-5 mb-2">联合生成的新章节标题</label><input id="pdfChapterTitle" type="text" maxlength="160" class="w-full min-h-11 border border-slate-300 rounded-xl px-3 text-sm" value="PDF 补充章节" ' +
        (enabled ? "" : "disabled") +
        '><p class="text-xs leading-6 text-slate-600 mt-2">勾选下方多份已就绪 PDF 后联合生成一个全新章节，追加到原课程；不会合并旧目录或改写已有知识点。</p><div id="pdfDocumentList" class="mt-3"></div><button id="pdfAppendBtn" type="button" onclick="startPdfAppend(this)" class="pdf-action pdf-rebuild-primary mt-3" disabled>选择多份 PDF 后联合追加章节</button><div id="pdfJobList"></div></section>',
    );
    pdfModalCourseId = courseId;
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
  const files = [...(el("pdfFile").files || [])];
  if (!files.length) return showToast("请先选择一份或多份 PDF 教材");
  if (!el("pdfConsent").checked)
    return showToast("上传第三方服务前，请勾选明确同意");
  const maxBytes = Number(serverMode?.pdfMaxBytes) || 100e6;
  pdfActionPending = true;
  btn.disabled = true;
  el("pdfFile").value = "";
  el("pdfConsent").checked = false;
  let succeeded = 0;
  const failures = [];
  const serverMessages = [];
  let pollScheduled = false;
  try {
    for (const [index, file] of files.entries()) {
      btn.textContent = `正在上传 ${index + 1}/${files.length}…`;
      if (el("pdfLiveStatus")) el("pdfLiveStatus").textContent = `正在上传：${file.name}`;
      try {
        if (!/\.pdf$/i.test(file.name)) throw Error("只接受 .pdf 文件");
        if (file.size > maxBytes) throw Error("PDF 超过 " + Math.round(maxBytes / 1e6) + " MB 限制");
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
        if (!result.duplicate) succeeded++;
        if (result.message) serverMessages.push(files.length === 1 ? result.message : `${file.name}：${result.message}`);
      } catch (e) {
        failures.push(`${file.name}：${e.message}`);
      }
      const state = await refreshPdfView();
      if (!pollScheduled && state && pdfWorkflowActive(state.docs, state.jobs)) {
        schedulePdfPoll(300);
        pollScheduled = true;
      }
    }
    const details = [...serverMessages, ...failures];
    const message = details.length
      ? files.length === 1 && !failures.length
        ? details[0]
        : `本次 ${succeeded}/${files.length} 份新接收；${details.join("；")}`
      : `${succeeded} 份 PDF 已接收，阿里云百炼正在逐份解析并建立共享索引`;
    showToast(message);
    if (el("pdfLiveStatus")) el("pdfLiveStatus").textContent = message;
  } catch (e) {
    error(e);
    if (el("pdfLiveStatus")) el("pdfLiveStatus").textContent = e.message;
  } finally {
    pdfActionPending = false;
    if (btn.isConnected) {
      btn.disabled = false;
      btn.textContent = "逐份上传并开始索引";
    }
    const state = await refreshPdfView();
    if (!pollScheduled && state && pdfWorkflowActive(state.docs, state.jobs)) schedulePdfPoll(300);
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
async function startPdfAppend(btn) {
  if (pdfActionPending) return;
  const documentIds = [...document.querySelectorAll("[data-pdf-append-document]:checked")].map((node) => node.dataset.pdfAppendDocument);
  if (!documentIds.length) return showToast("请至少选择一份已就绪 PDF");
  if (documentIds.length > 8) return showToast("一次联合追加最多选择 8 份 PDF");
  const title = el("pdfChapterTitle").value.trim();
  if (!title) return showToast("请填写新章节标题");
  pdfActionPending = true;
  btn.disabled = true;
  try {
    const job = await request(endpoint("pdf-append"), "POST", { documentIds, title, requestKey: crypto.randomUUID() });
    pendingPdfJob = { id: job.id, courseId: activeCourse.id, kind: "append" };
    showToast("联合追加任务已开始；只有完整生成并校验后才会保存新章节");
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
  const title = (el("pdfCourseTitle")?.value || activeCourse.title + " · PDF 版").trim();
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
  if (activeCourse?.readOnlySnapshot) return showToast("自动快照为只读，请进入「我的章节」保存笔记。");
  if (!currentLesson()) return showToast("请先选择一个知识点");
  const target = captureView();
  dialog(
    '<h3 class="font-bold mb-3">本单元笔记</h3><textarea id="noteEditor" class="border rounded-xl p-3 w-full text-sm" rows="10">' +
      escapeHTML(activeCourse.notes?.[appState.activeUnitId] || "") +
      "</textarea>" +
      button("保存笔记", "saveNote(this)"),
  );
  noteTarget = { ...target, modal: modalVersion };
}
let noteTarget = null;
async function saveNote(btn) {
  const target = noteTarget;
  if (!target || !isCurrentView(target) || target.modal !== modalVersion) return;
  const course = activeCourse, text = el("noteEditor").value;
  btn.disabled = true;
  try {
    await request(`/courses/${target.courseId}/notes`, "POST", { lesson: target.lessonId, text });
    course.notes ??= {};
    course.notes[target.lessonId] = text;
    showToast("笔记已保存");
    if (isCurrentView(target) && target.modal === modalVersion) el("workModal").close();
  } catch (e) {
    error(e);
  } finally {
    if (btn.isConnected) btn.disabled = false;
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
  const model = serverMode?.mode === "live"
    ? (serverMode.magpie ? "Magpie · " : "服务端模型 · ") + serverMode.model
    : "未配置模型 · 示范课";
  el("apiModeLabel").textContent = (serverMode?.settingsRestartRequired ? "待重启 · " : "") + model;
  const status = el("serverStatus");
  if (status) status.textContent = model + " · 百炼 PDF " + (serverMode?.pdfTextbook === "enabled" ? "已启用" : "未启用");
}
async function settingsRequest(method = "GET", payload, endpoint = "/api/settings") {
  const response = await fetch(endpoint, {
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
function magpiePanel(selection, defaultPort = 3425) {
  return '<legend>Magpie 订阅</legend>' +
    (selection ? '<strong>已启用 · ' + escapeHTML(selection.model) + '</strong>' : '') +
    '<p class="settings-help">在本机 Magpie 登录 ChatGPT、Claude 或 Copilot 后，检测可用模型。无需在这里填写密钥。 <a href="https://usemagpie.ai/docs/subscriptions" target="_blank" rel="noopener noreferrer">接入说明 ↗</a></p>' +
    '<div class="magpie-row"><label class="settings-field magpie-port">本机端口<input id="magpiePort" inputmode="numeric" maxlength="5" value="' + (selection?.port || defaultPort) + '"></label>' +
    '<button type="button" id="magpieDetect" class="magpie-primary">检测模型</button>' +
    (selection ? '<button type="button" id="magpieDisable">' + (serverMode?.apiConfigured === false ? '返回示范模式' : '切回 API') + '</button>' : '') +
    '</div><div id="magpiePicker" hidden><label class="settings-field">订阅模型<select id="magpieModel"></select></label>' +
    '<div class="magpie-row"><button type="button" id="magpieEnable" class="magpie-primary">启用订阅</button>' +
    '<button type="button" id="magpieTest">测试一次</button><span class="settings-help">测试会发送一句短消息，消耗少量额度。</span></div>' +
    '<p class="settings-help">启用后，提问和相关课程片段会经 Magpie 发给所选模型。搜索、百炼解析和视觉服务单独配置。</p></div>' +
    '<p id="magpieMessage" class="settings-message" role="status"></p>';
}
function bindMagpie() {
  const panel = el("magpiePanel");
  if (!panel) return;
  const portInput = el("magpiePort"), picker = el("magpiePicker"), select = el("magpieModel");
  const message = el("magpieMessage");
  const show = (text, failed = false) => {
    message.toggleAttribute("data-error", failed);
    message.textContent = text;
  };
  portInput.oninput = () => { picker.hidden = true; select.replaceChildren(); show(""); };
  portInput.onkeydown = (event) => {
    if (event.key === "Enter") { event.preventDefault(); el("magpieDetect").click(); }
  };
  select.onchange = () => show("");
  async function run(action) {
    const port = Number(portInput.value);
    if (action !== "disable" && (!/^\d{1,5}$/.test(portInput.value) || port < 1 || port > 65535)) {
      show("请输入 1 到 65535 之间的本机端口。", true);
      return;
    }
    const version = settingsOpenVersion;
    const active = settingsFormState.magpie;
    const payload = action === "disable" ? { action } : { action, port, model: select.value };
    if (action === "detect") { picker.hidden = true; select.replaceChildren(); }
    panel.disabled = true;
    show({ detect: "正在读取本机模型…", test: "正在测试订阅模型…", enable: "正在启用…", disable: "正在切换…" }[action]);
    try {
      const result = await settingsRequest("POST", payload, "/api/settings/magpie");
      if (action === "enable" || action === "disable") {
        serverMode = await request("/status");
        updateApiModeLabel();
        if (version !== settingsOpenVersion || !panel.isConnected) return;
        settingsFormState.magpie = result.selection;
        panel.innerHTML = magpiePanel(result.selection, settingsFormState.magpiePort);
        bindMagpie();
        el("magpieMessage").textContent = action === "enable" ? "新请求已切换到订阅模型。" :
          (serverMode.mode === "live" ? "已切回原 API 配置。" : "已返回示范模式。");
        return;
      }
      if (version !== settingsOpenVersion || !panel.isConnected) return;
      if (action === "test") { show("模型已回复，测试成功。"); return; }
      if (!result.models.length) {
        show("已连接 Magpie，未找到可用的订阅模型。请在 Magpie 登录订阅并启用模型后重新检测。", true);
        return;
      }
      const names = { codex: "ChatGPT", claude: "Claude", copilot: "GitHub Copilot", gemini: "Gemini", antigravity: "Antigravity" };
      for (const id of result.models) {
        select.add(new Option((names[id.split("/")[0]] || "订阅") + " · " + id, id));
      }
      if (active?.port === port && result.models.includes(active.model)) select.value = active.model;
      picker.hidden = false;
      show("检测到 " + result.models.length + " 个订阅模型。");
    } catch (err) { show(err.message, true); }
    finally { panel.disabled = false; }
  }
  el("magpieDetect").onclick = () => run("detect");
  el("magpieTest").onclick = () => run("test");
  el("magpieEnable").onclick = () => run("enable");
  if (el("magpieDisable")) el("magpieDisable").onclick = () => run("disable");
}
function renderProviderManager(state) {
  const profiles = state.profiles || [];
  return '<fieldset class="settings-group"><legend>API 模型供应商</legend><p class="settings-help">API 模式下使用：' + escapeHTML(state.runningProfile?.name || '现有配置') + '；下次启动：' + escapeHTML(profiles.find((p) => p.id === state.activeProfileId)?.name || '现有配置') + '。修改后重启生效。使用 Magpie 期间保留这些配置。</p><div class="provider-list">' + profiles.map((p) => '<article class="provider-card"><strong>' + escapeHTML(p.name) + '</strong><p>' + escapeHTML(protocolLabels[p.protocol] || p.protocol) + ' · ' + escapeHTML(p.model) + '</p><small>' + (p.hasKey ? '密钥已配置' : '未配置密钥') + (p.id === state.activeProfileId ? ' · 下次使用' : '') + '</small><div class="provider-actions"><button type="button" data-provider-edit="' + escapeHTML(p.id) + '">编辑</button><button type="button" data-provider-select="' + escapeHTML(p.id) + '" ' + (p.id === state.activeProfileId ? 'disabled' : '') + '>设为使用项</button><button type="button" data-provider-delete="' + escapeHTML(p.id) + '" ' + (p.id === state.activeProfileId || profiles.length < 2 ? 'disabled' : '') + '>删除</button></div></article>').join('') + '</div><button type="button" class="pdf-action" onclick="editModelProvider()">＋ 新增供应商</button><div id="providerEditor"></div><p id="providerMessage" role="status" class="settings-message"></p></fieldset>';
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
  el("settingsForm").innerHTML = '<p class="settings-notice">本机共享配置。Magpie 切换立即生效。API、搜索与百炼配置保存到本机 data/settings.json，优先于 .env，重启后生效。密钥以明文存储，请保护电脑和备份。</p>' +
    '<p id="settingsRestartNotice" class="settings-notice" ' + (state.restartRequired ? '' : 'hidden') + '>配置已保存，请关闭启动窗口后重新运行 start.bat。当前请求仍使用原配置；保存不会验证密钥、额度或自动调用云端。</p>' +
    '<fieldset id="magpiePanel" class="settings-group magpie-panel">' + magpiePanel(state.magpie, state.magpiePort) + '</fieldset>' +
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
  bindMagpie();
  bindProviderActions();
}
openApiModal = async () => {
  modalVersion++;
  const version = ++settingsOpenVersion;
  settingsFocusReturn = document.activeElement;
  el("apiModal").classList.remove("hidden");
  el("apiModal").querySelector('.settings-close')?.focus();
  el("settingsForm").innerHTML = '<p role="status">正在读取配置…</p>';
  updateApiModeLabel();
  try {
    const [state, status] = await Promise.all([settingsRequest(), request("/status")]);
    if (version === settingsOpenVersion && !el("apiModal").classList.contains("hidden")) {
      serverMode = status;
      updateApiModeLabel();
      renderSettingsForm(state);
    }
  }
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
    if (/^canvas-[1-9]\d{0,15}$/.test(params.get("course") || "") && (params.has("lesson") || params.get("chapters") === "1")) {
      await refreshCourseList();
      await loadSavedCourse(params.get("course"), params.get("lesson") || undefined);
    } else await showCourseHome();
    lucide.createIcons();
  } catch (e) {
    error(e);
  }
});

exportMarkdown = () => {
  const l = currentLesson();
  if (!l) return showToast("请先选择一个知识点");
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
  const version = beginNavigation();
  try {
    if (activeCourse) {
      await persistStudy();
      if (version !== viewVersion) return;
      await studyQueue;
      if (version !== viewVersion) return;
    }
    stopPlayback();
    activeCourse = null;
    // 返回课程首页时回到内置示范课，不把上一次打开的 Canvas 课程（如劳动经济学）
    // 留作当前默认课程。已保存的 Canvas 课程仍会保留在课程列表中。
    appState.currentCourseKey = "economics";
    updatePresetPillStyles("economics");
    if (new URLSearchParams(location.search).has("lesson")) history.replaceState(null, "", "/");
    setPageView("home");
    await refreshCourseList();
    if (version !== viewVersion) return;
    renderHomeCourses();
  } catch (e) {
    error(e);
  }
}
function renderHomeCourses() {
  if (document.body.dataset.view !== "home") return;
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
          " 个章节/单元 · " +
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
function openBlankCourseEditor() {
  dialog('<h3 class="font-bold mb-3">创建空白课程</h3><p class="text-xs text-slate-500">先命名课程，再手工建章、添加多份课件。不会自动生成内容或迁移 Canvas。</p><label for="blankCourseTitle">课程名称</label><input id="blankCourseTitle" class="chapter-input" maxlength="180" placeholder="例如：线性代数复习"><button type="button" id="createBlankCourseButton" class="pdf-action pdf-rebuild-primary">创建空白课程</button>');
  const opening = modalVersion;
  el("blankCourseTitle").focus();
  el("createBlankCourseButton").addEventListener("click", () => createBlankCourse(opening));
}
async function createBlankCourse(opening = modalVersion) {
  const title = el("blankCourseTitle").value.trim();
  if (!title) return showToast("请填写课程名称");
  const target = captureView();
  return runFrontendTask({ key: `blank-course:${title}`, lock: "course-creation", label: `空白课程 · ${title}`, target }, async task => {
    const course = await request("/courses/blank", "POST", { title });
    task.resultCourseId = course.id;
    await refreshCourseList();
    if (document.body.dataset.view === "home") renderHomeCourses();
    if (isCurrentView(target) && opening === modalVersion) {
      dialog(`<h3 class="font-bold mb-3">空白课程已创建</h3><p class="text-sm">${escapeHTML(title)} 已保存。打开后可以手工命名第一章。</p><button type="button" id="openBlankCourseButton" class="pdf-action pdf-rebuild-primary">打开课程并建章</button>`);
      el("openBlankCourseButton").addEventListener("click", () => loadSavedCourse(course.id));
    }
    showToast("空白课程已保存，可从课程列表或任务状态打开");
    return course;
  });
}
function courseVersionGroup(courseId) {
  const byId = new Map(allSavedCourses.map(course => [course.id, course]));
  function ancestors(id) {
    const ids = new Set();
    while (id && !ids.has(id)) { ids.add(id); id = byId.get(id)?.versionOf; }
    return ids;
  }
  const target = ancestors(courseId);
  return allSavedCourses.filter(course => [...ancestors(course.id)].some(id => target.has(id))).sort((a, b) => (Number(b.version) || 1) - (Number(a.version) || 1));
}
async function openCourseHistory(courseId = activeCourse?.id || "") {
  const target = captureView(), opening = modalVersion;
  try {
    if (!allSavedCourses.length) await refreshCourseList();
    if (!isCurrentView(target) || opening !== modalVersion) return;
    const courses = courseId ? courseVersionGroup(courseId) : allSavedCourses;
    dialog(`<h3 class="font-bold mb-3">${courseId ? "课程历史版本" : "全部课程与历史版本"}</h3><p class="text-xs text-slate-500">首页只展示每门课程的最新版本；这里保留全部版本入口。打开不会迁移或覆盖课程。</p><div class="course-history-list">${courses.map(course => `<article><h4>${escapeHTML(course.title)}</h4><p>版本 ${Number(course.version) || 1}${course.versionNote ? " · " + escapeHTML(course.versionNote) : ""}${course.canvas ? " · Canvas 课程" : ""}</p><button type="button" class="pdf-action" data-history-course="${escapeHTML(course.id)}">打开此版本</button></article>`).join("") || '<p>暂无历史版本。</p>'}</div>`);
    el("workModal").querySelectorAll('[data-history-course]').forEach(node => node.addEventListener("click", () => loadSavedCourse(node.dataset.historyCourse)));
  } catch (e) { error(e); }
}
async function createFromHome() {
  const topic = el("homeTopic").value.trim();
  if (!topic) {
    showToast("请输入课程主题与学习目标");
    el("homeTopic").focus();
    return;
  }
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
