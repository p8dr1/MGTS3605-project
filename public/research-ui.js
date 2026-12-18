/* Continuous learning research UI. All dynamic source text is escaped before rendering. */
const researchUiState = { action: "ask", context: "", title: "", plan: null, reviewing: false };
const researchClaimLabels = {
  supported: "已支持",
  partial: "部分支持",
  disputed: "存在争议",
  insufficient: "证据不足",
};
const researchScopeLabels = { course: "仅课程", textbook: "课程＋百炼 PDF", web: "智能联网", web_force: "始终联网" };
const researchKindLabels = { course: "课程内容", local: "课堂资料", pdf: "PDF 教材", web: "网络补充" };

function updateResearchScopeHint() {
  const scope = el("researchScope")?.value || "course";
  const hints = {
    course: "不联网，只使用当前课程和已采用证据。",
    textbook: "不联网；读取当前课程、已采用证据和已索引的百炼 PDF 教材。",
    web: "先评估证据能否直接完整回答；不足、无法判断或回答后仍有缺口时联网，搜索服务只收到检索式。",
    web_force: "始终执行网页搜索和原文读取，不经过自动跳过判断；搜索服务只收到检索式。",
  };
  if (el("researchScopeHint")) el("researchScopeHint").textContent = hints[scope];
}

function focusResearchQuestion() {
  researchUiState.action = "ask";
  researchUiState.context = "";
  el("interruptInput").focus();
}

function visibleResearchContext(position = appState.renderedStepCount) {
  const step = appState.steps?.[Math.max(0, position - 1)];
  if (!step) return "";
  return [...new Set([step.title, step.narrative, ...(step.points || []), step.formula, step.trailingNarrative, step.speech, step.calloutText].filter(Boolean))].join("\n").slice(0, 7000);
}

async function startGuidedResearch(action) {
  if (!currentLesson()) return showToast("请先选择一个知识点");
  const prompts = {
    verify: "请查证当前这段内容：哪些表述得到支持，哪些需要修正或补充条件？",
    supplement: "请补充这个主题的最新可靠资料，并说明它与当前课程内容的关系。",
    counterexample: "请寻找与当前结论相反的观点、反例或适用边界，并并列展示证据。",
    case: "请找一个能解释当前内容的具体案例，并核对案例中的关键事实。",
    reexplain: "请优先换一份可靠资料重新讲解当前内容，并指出解释角度有何不同。",
  };
  researchUiState.action = action;
  researchUiState.context = action === "verify" ? visibleResearchContext() : "";
  el("researchScope").value = action === "verify" ? "textbook" : "web";
  updateResearchScopeHint();
  el("interruptInput").value = prompts[action] || prompts.verify;
  await handleInterruptSubmit();
}

function researchOperationText(operation) {
  const labels = {
    skill: "技能执行",
    plan: "调研计划",
    "retrieve-course": "读取课程",
    "retrieve-local": "检索课堂资料",
    "retrieve-textbook": "检索 PDF 教材",
    decision: "检索决策",
    search: "网页搜索",
    open: "打开网页",
    exclude: "排除来源",
    compose: "回答证据编组",
    visual: "课件视觉理解",
  };
  const main = operation.query || operation.detail || operation.title || "";
  const count = Number.isInteger(operation.count) ? ` · ${operation.count} 项` : "";
  const error = operation.error ? ` · ${operation.error}` : "";
  return `${labels[operation.type] || operation.type} · ${main}${count}${error}`;
}

function researchEvidenceHtml(evidence) {
  const external = safeExternalUrl(evidence.url);
  return `<div class="research-evidence-snippet"><strong>${escapeHTML(evidence.id)} · ${escapeHTML(researchKindLabels[evidence.kind] || "资料")} · ${escapeHTML(evidence.title)}</strong><br><span>${escapeHTML(evidence.location || "位置未标注")} · ${evidence.verification === "full-text" ? "已读取正文/原文" : "仅搜索摘要"}${evidence.status === "pending" ? " · 待采用" : ""}</span><p class="mt-2 whitespace-pre-wrap">${escapeHTML(evidence.text || evidence.visualContext || "图片切片；视觉分析见下方原图与说明")}</p>${external ? `<a href="${escapeHTML(external)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center min-h-11">访问原始网页</a>` : ""}</div>`;
}

function researchWebStatus(research) {
  const freshCount = Number(research.freshWebEvidenceCount) || 0;
  if (research.webEvidenceIncluded === true)
    return freshCount ? `回答已纳入 ${freshCount} 项本次网页证据` : "回答已纳入网页证据";
  if (research.webSearchAttempted || research.searchExecuted)
    return "已尝试联网，但未获得可纳入回答的网页证据";
  if (research.webEvidenceIncluded === false) return "本次未联网";
  // Backward-compatible label for sessions saved before evidence inclusion was tracked.
  return research.usedWeb ? "已执行联网检索" : "本次未联网";
}

function renderResearchDetails(bubbleId, session) {
  const bubble = document.getElementById(bubbleId);
  const body = bubble?.querySelector(".msg-body");
  if (!body) return;
  bubble.querySelector(".research-detail")?.remove();
  body.querySelector(".research-visual")?.remove();
  const integratedNarration = session.visualNarrative || session.visualFigure?.integratedNarration || "";
  if (integratedNarration && session.visualFigure)
    renderNarrativeWithFigure(body, integratedNarration, session.visualFigure);
  const detail = document.createElement("div");
  detail.className = "research-detail";
  const byId = new Map(session.evidence.map((item) => [item.id, item]));
  const pending = session.evidence.filter((item) => item.status === "pending").length;
  const claims = session.claims.map((claim) => {
    const linked = claim.evidenceIds.map((id) => byId.get(id)).filter(Boolean);
    return `<details class="research-claim"><summary><span class="claim-status claim-${escapeHTML(claim.status)}">${escapeHTML(researchClaimLabels[claim.status])}</span>${escapeHTML(claim.text)}</summary>${linked.length ? linked.map(researchEvidenceHtml).join("") : '<p class="research-evidence-snippet">没有可关联的证据；请把此观点视为尚未证明，而不是事实。</p>'}</details>`;
  }).join("");
  const operations = session.research.operations.map((operation) => `<div class="research-operation">${escapeHTML(researchOperationText(operation))}</div>`).join("");
  const gaps = session.research.gaps.length
    ? `<div class="research-log"><p class="font-semibold text-amber-800 mt-3">仍未查清 / 检索警示</p>${session.research.gaps.map((gap) => `<p class="research-operation">${escapeHTML(gap)}</p>`).join("")}</div>`
    : "";
  detail.innerHTML = `<p class="research-answer-meta">${escapeHTML(researchScopeLabels[session.scope])} · ${escapeHTML(researchWebStatus(session.research))} · ${session.evidence.length} 项证据${pending ? ` · ${pending} 项待采用` : ""}</p>${claims}<details class="research-log"><summary>查看实际调研记录（${session.research.operations.length} 步）</summary>${operations}</details>${gaps}${pending ? '<button type="button" class="evidence-review-action mt-3 bg-indigo-50 text-indigo-700 hover:bg-indigo-100" data-open-evidence-center>审核待采用证据</button>' : ""}`;
  if (session.visualFigure && !integratedNarration) {
    const visual = document.createElement("div");
    visual.className = "research-visual mt-3";
    visual.innerHTML = pdfFigureHtml(session.visualFigure, true);
    body.appendChild(visual);
  }
  if (session.research.skill) {
    const badge = document.createElement("div");
    badge.className = "skillResult";
    badge.textContent = session.research.skill.name + " · 已检查格式与引用编号";
    detail.prepend(badge);
  }
  body.appendChild(detail);
  detail.querySelector("[data-open-evidence-center]")?.addEventListener("click", openEvidenceCenter);
  lucide.createIcons();
}

renderConversation = function () {
  el("chatHistoryList").innerHTML = `<div class="p-3 rounded-xl bg-indigo-50 text-xs text-indigo-900 leading-relaxed">关于「${escapeHTML(currentLesson()?.title || activeCourse.title)}」，你想了解什么？</div>`;
  for (const message of activeCourse.conversations?.[appState.activeUnitId] || [])
    appendChatMessage(message.role, message.content);
  for (const session of (activeCourse.researchSessions || []).filter((item) => item.lesson === appState.activeUnitId)) {
    appendChatMessage("user", session.question);
    const bubble = appendChatMessage("ai", session.answer);
    renderResearchDetails(bubble, session);
  }
};

handleInterruptSubmit = async function (event, skill) {
  event?.preventDefault();
  if (activeCourse?.readOnlySnapshot) return showToast("自动快照为只读，请在「我的章节」提问并保存进度。");
  const question = el("interruptInput").value.trim();
  if (!question || !currentLesson()) return;
  const course = activeCourse, courseId = course.id, lesson = currentLesson(), target = captureView();
  const scope = el("researchScope").value, action = researchUiState.action;
  const context = researchUiState.context || (action === "ask" ? window.Sky?.questionContext?.() || "" : "");
  const consentCanvas = !!course.canvas && isChapterCourse(course) && scope !== "course";
  if (consentCanvas && !confirm("此检索范围会读取本章关联 Canvas 版本文本，并发送给已配置模型用于回答。你明确同意本次发送吗？")) return;
  const key = `research:${courseId}:${lesson.id}:${JSON.stringify([question, scope, action, context, skill])}`;
  return runFrontendTask({ key, label: `研究追问 · ${lesson.title}`, lock: lessonLock(courseId, lesson.id), target }, async () => {
    if (isCurrentView(target)) {
      stopPlayback();
      appState.isInterrupted = true;
      el("interruptBanner").classList.remove("hidden");
      setREAState("adapt");
      el("interruptInput").value = "";
    }
    // Consume only this submission's options, never reset a later task in finally.
    researchUiState.action = "ask";
    researchUiState.context = "";
    if (isCurrentView(target)) appendChatMessage("user", question);
    const bubble = isCurrentView(target) ? appendChatMessage("ai", skill ? "正在检索材料并执行学习技能…" : "正在制定调研计划，并按范围检索证据……", true) : null;
    const previous = (course.researchSessions || []).filter(item => item.lesson === lesson.id).slice(-3).flatMap(item => [
      { role: "user", content: item.question }, { role: "assistant", content: item.answer },
    ]);
    try {
      const session = await request(`/courses/${courseId}/research`, "POST", { lesson: lesson.id, question, scope, action, context, ...(skill ? {skill} : {}), history: previous, ...(consentCanvas ? { consentCanvas: true } : {}) });
      // Never replace activeCourse with an old full-course response.
      course.researchSessions ??= [];
      if (!course.researchSessions.some(item => item.id === session.id)) course.researchSessions.push(session);
      if (activeCourse?.id === courseId && activeCourse !== course) {
        activeCourse.researchSessions ??= [];
        if (!activeCourse.researchSessions.some(item => item.id === session.id)) activeCourse.researchSessions.push(session);
      }
      if (isCurrentView(target)) {
        updateChatMessage(bubble, session.answer);
        renderResearchDetails(bubble, session);
        if (session.visualFigure) insertPdfFigureAdaptBoard(session.question, session.visualFigure);
        if (appState.ttsEnabled) speakText(session.answer);
        syncView();
      }
      showToast("研究回答已保存，可重新进入该讲查看");
      return session;
    } catch (e) {
      if (isCurrentView(target)) updateChatMessage(bubble, e.message + "。本次没有保存研究回答，可调整范围后重试。");
      throw e;
    } finally {
      if (isCurrentView(target)) setREAState("execute");
    }
  });
};

const syncViewBeforeResearch = syncView;
syncView = function () {
  syncViewBeforeResearch();
  const pending = (activeCourse?.evidenceCenter || []).filter((item) => item.status === "pending").length;
  if (el("pendingEvidenceCount")) el("pendingEvidenceCount").textContent = `(${pending})`;

};

function evidenceStatusLabel(status) {
  return { pending: "待采用", adopted: "已采用", rejected: "已排除" }[status] || status;
}

function evidenceCanBeAdopted(item) {
  return item.status === "pending" && (item.relatedClaims || []).some((claim) => claim.status !== "insufficient");
}

function selectedEvidenceIds() {
  return [...el("workModal").querySelectorAll("[data-evidence-select]:checked")].map((input) => input.value);
}

function updateEvidenceSelectionUI() {
  const modal = el("workModal");
  const inputs = [...modal.querySelectorAll("[data-evidence-select]")];
  for (const input of inputs) input.disabled = researchUiState.reviewing || input.dataset.adoptable !== "true";
  const enabled = inputs.filter((input) => input.dataset.adoptable === "true");
  const selected = inputs.filter((input) => input.checked && !input.disabled);
  const selectAll = el("evidenceSelectAll");
  if (selectAll) {
    selectAll.disabled = researchUiState.reviewing || !enabled.length;
    selectAll.checked = enabled.length > 0 && selected.length === enabled.length;
    selectAll.indeterminate = selected.length > 0 && selected.length < enabled.length;
  }
  if (el("evidenceSelectedCount")) el("evidenceSelectedCount").textContent = `已选择 ${selected.length} 项`;
  for (const id of ["adoptSelectedEvidence", "rejectSelectedEvidence"]) {
    if (el(id)) el(id).disabled = researchUiState.reviewing || !selected.length;
  }
  modal.querySelectorAll("[data-review-id]").forEach((button) => {
    button.disabled = researchUiState.reviewing || (button.dataset.decision === "adopt" && button.dataset.adoptable !== "true");
  });
}

async function openEvidenceCenter() {
  if (!activeCourse) return;
  const courseId = activeCourse.id, target = captureView(), opening = ++modalVersion;
  try {
    const data = await request(endpoint("evidence"));
    if (!isCurrentView(target) || opening !== modalVersion) return;
    const items = data.items.sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending"));
    const html = items.length ? items.map((item) => {
      const external = safeExternalUrl(item.url);
      const adoptable = evidenceCanBeAdopted(item);
      const claims = (item.relatedClaims || []).map((claim) => `<p class="research-evidence-snippet"><span class="claim-status claim-${escapeHTML(claim.status)}">${escapeHTML(researchClaimLabels[claim.status] || claim.status)}</span>${escapeHTML(claim.text)}</p>`).join("");
      const selector = item.status === "pending" ? `<label class="evidence-select-label evidence-item-select"><input type="checkbox" data-evidence-select data-adoptable="${adoptable}" value="${escapeHTML(item.id)}" ${adoptable ? "" : "disabled"} aria-label="选择 ${escapeHTML(item.title)}">${adoptable ? "选择这条证据" : "没有可支持观点，不能采用"}</label>` : "";
      const actions = item.status === "pending" ? `<div class="flex flex-wrap gap-2 mt-3"><button type="button" class="evidence-review-action bg-indigo-600 text-white hover:bg-indigo-700" data-review-id="${escapeHTML(item.id)}" data-decision="adopt" data-adoptable="${adoptable}" ${adoptable ? "" : "disabled"}>采用并另存新版本</button><button type="button" class="evidence-review-action border border-slate-300 text-slate-700 hover:bg-slate-100" data-review-id="${escapeHTML(item.id)}" data-decision="reject" data-adoptable="${adoptable}">排除这条证据</button></div>` : "";
      return `<article class="evidence-center-item">${selector}<div class="research-source-meta"><span>${escapeHTML(researchKindLabels[item.kind] || item.kind)}</span><span>${escapeHTML(evidenceStatusLabel(item.status))}</span><span>${item.pageNumber ? `第 ${item.pageNumber} 页` : ""}</span></div><h4 class="research-source-title">${escapeHTML(item.title)}</h4><details><summary class="cursor-pointer min-h-11 flex items-center text-xs font-semibold text-indigo-700">展开原文与关联观点</summary><p class="research-source-evidence">${escapeHTML(item.text)}</p>${claims}</details>${external ? `<a href="${escapeHTML(external)}" target="_blank" rel="noopener noreferrer" class="research-source-link">访问来源</a>` : ""}${actions}</article>`;
    }).join("") : '<p class="text-sm text-slate-500 py-5">还没有待采用证据。选择“查教材”或“允许联网”提问后，新证据会先进入这里。</p>';
    const selectionBar = data.pending ? `<div class="evidence-selection-bar"><div class="flex flex-wrap items-center justify-between gap-2"><label class="evidence-select-label"><input id="evidenceSelectAll" type="checkbox">全选可采用证据</label><span id="evidenceSelectedCount" class="text-xs text-slate-500" role="status" aria-live="polite">已选择 0 项</span></div><div class="flex flex-wrap gap-2 mt-2"><button id="adoptSelectedEvidence" type="button" class="evidence-review-action bg-indigo-600 text-white hover:bg-indigo-700" disabled>批量采用并另存一个新版本</button><button id="rejectSelectedEvidence" type="button" class="evidence-review-action border border-slate-300 text-slate-700 hover:bg-slate-100" disabled>批量排除</button></div></div>` : "";
    dialog(`<h3 class="font-bold mb-2">研究证据中心</h3><p class="research-source-intro">新资料可以先用于回答，但不会自动改写课程。单条或批量采用都会追加研究补充板书；批量采用只另存一个新课程版本，原课程保持不变。排除只改变证据状态。</p><p class="text-xs text-slate-500 mb-3">待采用 ${data.pending} 项 · 共 ${items.length} 项</p>${selectionBar}<div>${html}</div>`);
    el("workModal").querySelectorAll("[data-review-id]").forEach((button) =>
      button.addEventListener("click", () => reviewEvidenceDecision(button.dataset.reviewId, button.dataset.decision)),
    );
    el("workModal").querySelectorAll("[data-evidence-select]").forEach((input) => input.addEventListener("change", updateEvidenceSelectionUI));
    el("evidenceSelectAll")?.addEventListener("change", (event) => {
      el("workModal").querySelectorAll("[data-evidence-select][data-adoptable=\"true\"]").forEach((input) => { input.checked = event.target.checked; });
      updateEvidenceSelectionUI();
    });
    el("adoptSelectedEvidence")?.addEventListener("click", () => reviewEvidenceDecision(selectedEvidenceIds(), "adopt"));
    el("rejectSelectedEvidence")?.addEventListener("click", () => reviewEvidenceDecision(selectedEvidenceIds(), "reject"));
    updateEvidenceSelectionUI();
  } catch (e) {
    error(e);
  }
}

async function reviewEvidenceDecision(centerIds, decision) {
  const ids = [...new Set((Array.isArray(centerIds) ? centerIds : [centerIds]).filter(Boolean))];
  if (researchUiState.reviewing || !ids.length) return;
  const message = ids.length === 1
    ? "将把这个证据支持的观点追加为研究补充板书，并另存为新课程版本。原课程不变，继续吗？"
    : `将一次采用所选的 ${ids.length} 条证据，合并研究补充板书，并且只另存一个新课程版本。原课程不变，继续吗？`;
  if (decision === "adopt" && !confirm(message)) return;
  const target = captureView(), opening = modalVersion;
  researchUiState.reviewing = true;
  updateEvidenceSelectionUI();
  try {
    const result = await request(endpoint("evidence"), "POST", { centerIds: ids, decision });
    if (!isCurrentView(target) || opening !== modalVersion) return;
    if (decision === "adopt") {
      el("workModal").close();
      await refreshCourseList();
      if (!isCurrentView(target)) return;
      showToast(ids.length === 1 ? "研究补充已保存为新课程版本" : `已采用 ${ids.length} 条证据，并只保存一个新课程版本`);
      await loadSavedCourse(result.course.id);
    } else {
      activeCourse = result.course;
      showToast(ids.length === 1 ? "证据已排除，不会加入课程" : `已排除 ${ids.length} 条证据`);
      syncView();
      await openEvidenceCenter();
    }
  } catch (e) {
    error(e);
  } finally {
    researchUiState.reviewing = false;
    if (el("workModal")?.open) updateEvidenceSelectionUI();
  }
}

function planStepHtml(step, index) {
  const category = ["direct", "conditions", "supplement", "counterpoint", "latest"].includes(step.category) ? step.category : "direct";
  return `<div class="plan-step" data-plan-step data-id="${escapeHTML(step.id || `q${index + 1}`)}"><label class="flex items-center gap-2 cursor-pointer"><input type="checkbox" data-plan-enabled checked class="w-4 h-4">采用这个调研方向</label><label>研究目标</label><input data-plan-goal value="${escapeHTML(step.goal)}" maxlength="300"><label>检索式（只会把这些检索词发送给搜索服务）</label><textarea data-plan-query rows="2" maxlength="300">${escapeHTML(step.query)}</textarea><label>调研方向</label><select data-plan-category class="research-scope-select"><option value="direct" ${category === "direct" ? "selected" : ""}>核心概念与直接证据</option><option value="conditions" ${category === "conditions" ? "selected" : ""}>权威解释与适用条件</option><option value="supplement" ${category === "supplement" ? "selected" : ""}>应用、案例与补充资料</option><option value="counterpoint" ${category === "counterpoint" ? "selected" : ""}>争议与相反观点</option><option value="latest" ${category === "latest" ? "selected" : ""}>近期资料</option></select></div>`;
}

function openResearchPlanEditor(plan, title, provider) {
  researchUiState.plan = plan;
  researchUiState.title = title;
  dialog(`<h3 class="font-bold mb-2">先确认调研计划</h3><p class="research-source-intro">课程不会立即生成。你可以修改目标、检索式，或取消不重要的方向。确认后，服务端才会多轮搜索、打开网页、保存证据，再生成课程。当前搜索层：${escapeHTML(provider || "未配置")}。</p><label for="researchPlanObjective" class="block text-xs font-semibold text-slate-600 mb-2">学习目标</label><textarea id="researchPlanObjective" rows="2" class="w-full border border-slate-300 rounded-xl p-3 text-sm">${escapeHTML(plan.objective)}</textarea><div id="researchPlanSteps">${plan.steps.map(planStepHtml).join("")}</div><div class="flex flex-wrap gap-2 mt-4"><button type="button" id="addPlanStepBtn" class="plan-review-action border border-slate-300 text-slate-700 hover:bg-slate-100">补充一个方向</button><button type="button" id="confirmPlanBtn" class="plan-review-action bg-indigo-600 text-white hover:bg-indigo-700">确认计划并开始调研</button></div><p class="text-xs text-slate-500 mt-3">至少保留一个有效调研方向。课程仍以实际检索到的网页证据为基础，不强制要求课程大纲或教材目录。</p>`);
  el("addPlanStepBtn").addEventListener("click", () => {
    const count = el("researchPlanSteps").querySelectorAll("[data-plan-step]").length;
    if (count >= 6) return showToast("最多保留 6 个调研方向");
    el("researchPlanSteps").insertAdjacentHTML("beforeend", planStepHtml({ id: `q${count + 1}`, goal: "补充一个需要核验的问题", query: title, category: "supplement" }, count));
  });
  el("confirmPlanBtn").addEventListener("click", createCourseWithConfirmedPlan);
}

handleCraftCourse = async function () {
  const title = el("topicInput").value.trim();
  if (!title) return;
  const target = captureView(), opening = modalVersion;
  return runFrontendTask({ key: `plan:${title}`, label: `调研计划 · ${title}`, lock: "course-creation", target }, async task => {
    const result = await request("/research-plans", "POST", { title });
    task.plan = result.plan;
    task.title = title;
    task.provider = result.searchProvider;
    if (isCurrentView(target) && opening === modalVersion)
      openResearchPlanEditor(result.plan, title, result.searchProvider);
    else showToast("调研计划已生成，返回首页再次点击生成课程即可查看");
    return result;
  });
};

async function pollGenerationTask(task, id) {
  if (task.status !== "running") return;
  try {
    task.progress = await request("/course-generation/" + id);
    if (task.status !== "running") return;
    if (activeCourseGenerationId === id) renderCourseGeneration(task.progress);

  } catch { /* Final POST owns success/failure; polling is best effort. */ }
  if (task.status === "running") task.pollTimer = setTimeout(() => pollGenerationTask(task, id), 700);
}
async function createCourseWithConfirmedPlan() {
  const steps = [...el("researchPlanSteps").querySelectorAll("[data-plan-step]")].filter(step => step.querySelector("[data-plan-enabled]").checked).map((step, index) => ({
    id: `q${index + 1}`, goal: step.querySelector("[data-plan-goal]").value.trim(),
    query: step.querySelector("[data-plan-query]").value.trim(), category: step.querySelector("[data-plan-category]").value,
  })).filter(step => step.goal && step.query);
  if (!steps.length) return showToast("请至少保留一个包含研究目标和检索式的调研方向");
  const plan = { objective: el("researchPlanObjective").value.trim(), steps };
  if (!plan.objective) return showToast("请填写学习目标");
  const title = researchUiState.title;
  const draftId = homeCoursewareDraftId || "";
  const key = `course:${title}:${draftId}:${JSON.stringify(plan)}`;
  const target = captureView();
  el("workModal").close();
  return runFrontendTask({ key, label: `生成课程 · ${title}`, lock: "course-creation", target }, async task => {
    const progressId = crypto.randomUUID();
    // A separate poll belongs to each task; a newer task cannot be stopped by an old finally.
    activeCourseGenerationId = progressId;
    renderCourseGeneration({ status: "running", step: 1, stage: "正在提交课程生成任务", detail: title });
    task.pollTimer = setTimeout(() => pollGenerationTask(task, progressId), 200);
    try {
      await ensureHomeCoursewareReady();
      const course = await request("/courses", "POST", { title, plan, progressId, draftId: draftId || undefined });
      resetHomeCourseware();
      task.resultCourseId = course.id;
      if (activeCourseGenerationId === progressId) renderCourseGeneration({ status: "completed", step: 5, stage: "课程已生成并保存", detail: "可从首页进入课程。" });
      await refreshCourseList();
      if (document.body.dataset.view === "home") renderHomeCourses();
      showToast("课程已保存，可从首页进入");
      return course;
    } catch (e) {
      if (activeCourseGenerationId === progressId) renderCourseGeneration({ status: "failed", step: task.progress?.step || 1, stage: "课程生成失败", detail: e.message });
      throw e;
    } finally {
      clearTimeout(task.pollTimer);
      if (activeCourseGenerationId === progressId) activeCourseGenerationId = "";
    }
  });
}

createFromHome = async function () {
  const topic = el("homeTopic").value.trim();
  if (!topic) { showToast("请输入课程主题与学习目标"); el("homeTopic").focus(); return; }
  el("topicInput").value = topic;
  el("homeCreateStatus").textContent = "正在制定调研计划…";
  return handleCraftCourse();
};

window.addEventListener("DOMContentLoaded", updateResearchScopeHint);
