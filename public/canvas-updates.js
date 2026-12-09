"use strict";

const updateTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone:"Asia/Shanghai", year:"numeric", month:"2-digit", day:"2-digit",
  hour:"2-digit", minute:"2-digit", hourCycle:"h23"
});
const updateSeconds = new Intl.DateTimeFormat("zh-CN", {
  timeZone:"Asia/Shanghai", year:"numeric", month:"2-digit", day:"2-digit",
  hour:"2-digit", minute:"2-digit", second:"2-digit", hourCycle:"h23"
});
let pendingUpdates = [];
let fileChoices = new Map();
let displayedEvents = [];
let savingUpdates = false;
function selectedUpdates() {
  return Array.from($("updateList").querySelectorAll("input:checked"), input=>input.value);
}
function updateActions() {
  const selection = selectedUpdates();
  const choices = selection.length ? selection.map(id=>fileChoices.get(id)).filter(Boolean) : [...fileChoices.values()];
  const replace = choices.some(c=>c.previousId), add = choices.some(c=>!c.previousId);
  const label = replace ? (add ? "应用所选更改" : "更新为新版") : "加入本课";
  const count = selection.length;
  const button = $("addUpdateFiles");
  button.hidden = !$("updateList").querySelector("input");
  button.disabled = savingUpdates || count === 0;
  button.textContent = count ? label + "（" + count + "）" : label;
  $("replacementHint").hidden = !(selection.length && replace);
  $("readUpdates").disabled = savingUpdates || count > 0;
  $("closeUpdates").disabled = savingUpdates;
  for (const input of $("updateList").querySelectorAll("input")) input.disabled = savingUpdates;
}
function displayTime(value, seconds = false) {
  if (!value) return "未设置";
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? String(value) : (seconds ? updateSeconds : updateTime).format(date);
}
function showUpdateControls(state) {
  pendingUpdates = state.pending;
  fileChoices = new Map((state.choices || []).map(c=>[c.eventId,c]));
  $("updateControls").hidden = false;
  $("updateBubble").hidden = !pendingUpdates.length;
  $("updateBubble").textContent = pendingUpdates.length + " 条更新";
  $("updateBubble").setAttribute("aria-label", "查看 " + pendingUpdates.length + " 条课程更新");
  $("updateStatus").hidden = !state.checkedAt;
  $("updateStatus").textContent = state.checkedAt ? "上次记录于 " + displayTime(state.checkedAt) : "";
}
function showUpdateDetails() {
  displayedEvents = pendingUpdates.map(item => item.eventId);
  const imported = new Set(courseImport.files.map(f=>f.id));
  $("updateFeedback").textContent = "";
  $("updateContext").textContent = courseImport.name + " · 时间均为北京时间";
  const labels = {added:"新增课件", replaced:"课件被替换", updated:"课件已更新", rescheduled:"作业改期"};
  const size = bytes => Number.isFinite(bytes) ? bytes.toLocaleString("zh-CN") + " 字节" : "未知";
  $("updateList").replaceChildren(...[...pendingUpdates].reverse().map(change => {
    const {before,after,kind} = change;
    const item = node("li","");
    const link = node("a", after.name);
    link.href = "https://oc.sjtu.edu.cn/courses/" + encodeURIComponent(scopeId) +
      (kind === "rescheduled" ? "/assignments/" : "/files/") + encodeURIComponent(after.id);
    link.target = "_blank"; link.rel = "noopener noreferrer";
    const choice = fileChoices.get(change.eventId);
    item.append(node("small",choice?.previousId ? "已导入课件 · 有新版" : labels[kind]));
    const alreadyImported = imported.has(after.id);
    if (choice) {
      const label = node("label","");
      label.className = "check updateChoice";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.value = change.eventId;
      label.append(input,node("span",after.name));
      link.textContent = "查看原件 ↗";
      link.setAttribute("aria-label","在 Canvas 查看《" + after.name + "》");
      const row = node("div","");
      row.className = "updateFileRow";
      row.append(label,link);
      item.append(row);
    } else {
      item.append(link);
      if (kind === "added" && (change.unavailable || alreadyImported))
        item.append(node("p",alreadyImported ? "已加入本课" : "Canvas 当前不可访问"));
    }
    if (kind === "rescheduled") {
      item.append(node("p", "原截止时间　" + displayTime(before.dueAt)),
                  node("p", "现截止时间　" + displayTime(after.dueAt)));
    } else if (kind === "added") {
      if (after.size != null) item.append(node("p", "文件大小　" + size(after.size)));
    } else {
      if (before.name !== after.name) item.append(node("p","原文件名　" + before.name));
      if (before.id !== after.id) item.append(node("p","Canvas 文件编号　" + before.id + " → " + after.id));
      if (before.size !== after.size) item.append(node("p","文件大小　" + size(before.size) + " → " + size(after.size)));
      if (before.updatedAt !== after.updatedAt) item.append(node("p","更新时间　" +
        displayTime(before.updatedAt,true) + " → " + displayTime(after.updatedAt,true)));
    }
    return item;
  }));
  updateActions();
  if (!$("updateDetails").open) $("updateDetails").showModal();
}

$("updateBubble").onclick = showUpdateDetails;
$("closeUpdates").onclick = () => $("updateDetails").close();
$("updateList").onchange = updateActions;
$("updateDetails").addEventListener("cancel", event => { if (savingUpdates) event.preventDefault(); });
$("addUpdateFiles").onclick = async () => {
  const eventIds = selectedUpdates();
  if (savingUpdates || !eventIds.length) return;
  savingUpdates = true;
  updateActions();
  $("updateFeedback").textContent = "正在读取所选课件并整理课次…";
  try {
    const {addedCount,replacedCount,directory} = await api("add-update-files",{courseId:scopeId,eventIds});
    const message = [addedCount && "已将 " + addedCount + " 份新课件加入本课",
      replacedCount && "已将 " + replacedCount + " 份课件更新为新版"].filter(Boolean).join("，") + "。";
    try { await showImportedCourse(directory); }
    catch (error) { note("作业列表刷新失败。" + error.message); }
    $("updateStatus").hidden = false;
    $("updateStatus").textContent = message;
    if (pendingUpdates.length) {
      showUpdateDetails();
      $("updateFeedback").textContent = message;
    } else {
      $("updateDetails").close();
      $("checkUpdates").focus();
    }
  } catch (error) {
    $("updateFeedback").textContent = error.message;
  } finally {
    savingUpdates = false;
    updateActions();
    if ($("updateDetails").open && !document.activeElement?.closest("#updateDetails")) $("closeUpdates").focus();
  }
};
$("checkUpdates").onclick = async () => {
  const button = $("checkUpdates");
  button.disabled = $("updateBubble").disabled = true;
  button.textContent = "正在检查…";
  $("updateStatus").hidden = false;
  $("updateStatus").textContent = "正在核对 Canvas 课件和作业截止时间…";
  try {
    const state = await api("check-updates",{courseId:scopeId});
    showUpdateControls(state);
    await loadAssignments();
    const result = state.found ? "发现 " + state.found + " 条变化，可点气泡查看。" :
      state.firstFiles ? "已记录当前课件清单。" : "本次未发现新变化。";
    $("updateStatus").textContent = result + (state.firstDates ? "已记录当前作业截止时间，之后可对比改期。" : "") +
      "　" + displayTime(state.checkedAt);
  } catch (error) {
    $("updateStatus").textContent = "检查未完成。" + error.message;
  } finally {
    button.disabled = $("updateBubble").disabled = false;
    button.textContent = "检查更新";
  }
};
$("readUpdates").onclick = async () => {
  if (savingUpdates) return;
  savingUpdates = true;
  updateActions();
  try {
    const state = await api("read-updates",{courseId:scopeId,events:displayedEvents});
    showUpdateControls(state);
    $("updateDetails").close();
    (pendingUpdates.length ? $("updateBubble") : $("checkUpdates")).focus();
  } catch(error) {
    $("updateFeedback").textContent = "已读状态保存失败。" + error.message;
  } finally {
    savingUpdates = false;
    updateActions();
  }
};
