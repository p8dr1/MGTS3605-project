import {execFileSync} from "node:child_process";
import {existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
process.chdir(fileURLToPath(new URL(".",import.meta.url)));
const repo=existsSync("../server.mjs")?"../":"upstream/";
const revision=repo==="../"?execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim():readFileSync("revision.txt","utf8").trim();
if(!/^[a-f0-9]{40}$/.test(revision))throw Error("Expected a Git revision");
import { mkdirSync, copyFileSync, cpSync, readFileSync, writeFileSync, rmSync } from "node:fs";
const read = file => readFileSync(file,"utf8").replaceAll("\r\n","\n");
const save = (file, value) => writeFileSync(file,value);
for (const dir of ["site","generated"]) {
  rmSync(dir,{recursive:true,force:true});
  mkdirSync(dir);
}
save("generated/revision.mjs","export const VERSION="+JSON.stringify(revision)+";\n");
for(const file of ["demo.json","tutor.mjs"])copyFileSync(repo+"canvas/"+file,"generated/"+file);
for(const file of ["magpie-browser.mjs","magpie.css"])copyFileSync(file,"site/"+file);
cpSync(repo+"public","site",{recursive:true,filter:path=>!/(?:^|[\\/])(?:\.|selfcheck-examples(?:[\\/]|$))/.test(path.slice(repo.length))});
for (const file of ["katex.min.css","katex.min.js","contrib/auto-render.min.js","fonts"]) {
  cpSync("node_modules/katex/dist/"+file,"site/vendor/"+file,{recursive:true});
}
for (const file of ["chapters.mjs","practice.mjs","rea.mjs","narrative-utils.mjs","research-agent.mjs","settings.mjs","model-client.mjs","supplements.mjs","presets.json"]) {
  copyFileSync(repo+file,"generated/"+file);
}
function replace(text,first,last,value) {
  const a=text.indexOf(first), b=text.indexOf(last,a+first.length);
  if(a<0||b<0) throw Error("Source layout changed near "+first);
  return text.slice(0,a)+value+text.slice(b);
}
save("generated/seed.mjs", replace(read(repo+"seed.mjs"),'import fs from','export function sampleCourse','import presets from "./presets.json";\n'));
// Use the search provider's indexed results only. Never follow arbitrary client-supplied links.
let search=read(repo+"course-search-agent.mjs");
search=search.slice(search.indexOf("const DEFAULT_USER_AGENT"),search.indexOf("function normalizedUrl("))+
  'export async function readSource() { return ""; }\n';
search=search.replaceAll('signal: AbortSignal.timeout(', 'redirect: "error", signal: AbortSignal.timeout(');
save("generated/course-search-agent.mjs",search+"\nexport {readLimited};\n");
let original=read(repo+"server.mjs");
function part(start,end) {
  const a=original.indexOf(start), b=original.indexOf(end,a+1);
  if(a<0||b<0)throw Error("Missing source "+start);
  return original.slice(a,b);
}
// Reuse the GitHub course handlers and validation. All mutable state is scoped to one room/request.
const core = [
  'import {subscriptionCourse} from "../subscription-course.mjs";',
  part("import { reaAction", "import { createMagpie"),
  part("import { callModel", "import { createSettings"),
  part("import { blankCourse","import { createPdfWorkflow"),
  part("import { cleanEvidenceText", 'import http from'),
  part('import { randomUUID }', 'const root ='),
  'export function seed(db) {',
  part('if (!db.prepare("SELECT id FROM courses LIMIT 1")', '// Fill previously').replace('save(c);','db.prepare("INSERT INTO courses VALUES(?,?,?)").run(c.id,JSON.stringify(c),c.created);'),
  '}',
  'export async function run({req,url,db,config,courseGenerationProgress,b,pdfWorkflow,coursewareVisuals,canvasMaterials}){',
  'const res=null,parts=url.pathname.split("/").filter(Boolean);',
  'const send=(_,status,value)=>Response.json(value,{status});',
  'const searchConfig=searchConfigFromEnv({LLM_BASE_URL:config.base, LLM_API_KEY:config.key, SEARCH_FETCH_PAGES:"false", WEB_SEARCH_IMAGES:"false"});',
  'const currentModel=()=>config;',
  part('function updateCourseGeneration(', 'if (!db.prepare("SELECT id FROM courses LIMIT 1")'),
  part('const schemas =','async function body(req)').replace('if (selected.magpie) await verifyGateway(selected.port);','if (selected.browserCall) return selected.browserCall(messages,json);'),
  part('const researchLlm =', 'const mime ='),
  part('      if (\n        req.method === "GET" &&\n        parts[3]', '      if (url.pathname === "/api/status")'),
  'if(config.browserCall && url.pathname==="/api/courses" && req.method==="POST") return subscriptionCourse({body:b,call:llm,validate,save,event,progress:updateCourseGeneration,assignCourseSourceIds,searchConfig});',
  part('      if (url.pathname === "/api/history")', '    let relative = decodeURIComponent').trimEnd().slice(0,-1),
  '}',
].join("\n").replaceAll("启用 Magpie 订阅或配置 API 模型","配置本次会话的 API 模型").replaceAll("正在写入本地课程库","正在保存课程").replaceAll("本机原文匹配","原文匹配");
if(!core.includes("return selected.browserCall(messages,json)"))throw Error("Missing Magpie task bridge");
save("generated/core.mjs",replace(core.replace('db.prepare("DELETE FROM courses WHERE id=?")','if(c.webMaterials)db.prepare("DELETE FROM events WHERE course=?").run(c.id); db.prepare("DELETE FROM courses WHERE id=?")').replace("completedStages:Object.values", "directOnly:c.research?.kind==='model-only',webMaterials:!!c.webMaterials,completedStages:Object.values"),'          db.exec("BEGIN");','          return send(res, 200, c);',
  '          if(converted) { initializeChapters(c); save(c); }\n'));
let html=read(repo+"public/index.html");
html=replace(html,'        <div class="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">','        <div class="mt-4 flex flex-wrap gap-4 items-center justify-between">',
  '<p class="web-note">网页版 · 课程与笔记仅限当前浏览器，连续 30 天未访问会自动清理。<button type="button" class="desk-link" onclick="openDesktop()">桌面版与本机服务 ↗</button></p>\n');
html=replace(html,'<dialog id="canvasImportDialog"','<div id="apiModal"',`
${read("web-import.html")}
<dialog id="desktopDialog" aria-labelledby="desktopHeading">
<header><h2 id="desktopHeading">在桌面版使用本机服务</h2><button type="button" id="desktopClose" onclick="this.closest('dialog').close()" aria-label="关闭">×</button></header>
<p class="desk-text">网页版可在首页「从Canvas导入」中导入下载的课件。作业同步、百炼索引和课件图解请使用桌面版。</p>
<p class="desk-text">Windows 用户完整解压后双击 <b>start.bat</b>，在打开的页面中选择「从Canvas导入」或右上角的模型设置。</p>
<div class="desk-tools"><a href="https://github.com/p8dr1/MGTS3605-project/archive/${revision}.zip" rel="noopener noreferrer">下载 Windows x64 版 ↗</a>
<a href="http://127.0.0.1:8788/" target="_blank" rel="noopener noreferrer">连接已启动的桌面版 ↗</a>
<a href="/canvas.html">体验示例作业辅导 →</a></div></dialog>`);
html=html.replace('<script type="module" src="/canvas-import.js"></script>',"")

.replace('onsubmit="saveServiceSettings(event)"','')
.replaceAll('配置模型、搜索与百炼服务','配置本次会话模型')
.replace('模型与服务配置','网页版模型设置')
.replace('</head>',`<style>
.web-note,.desk-text {font-size:13px;line-height:1.8;color:#52617b;margin-top:14px}.desk-link,.desk-tools a {color:#4338ca;font-weight:600}.desk-tools {display:flex;gap:12px;flex-wrap:wrap;font-size:14px;margin-top:20px}.desk-tools a {display:block;padding:10px 14px;background:#eef2ff;border-radius:10px}.desk-tools a:hover,.desk-link:hover{text-decoration:underline}.desk-tools a:first-child {background:#4f46e5;color:#fff}
</style><link rel="stylesheet" href="/magpie.css"></head>`);
html=html.replace('<a id="canvasLessonDirectory"', '<button id="webDelete" class="text-xs text-slate-500 mb-3 ml-2" type="button" hidden>删除导入课程</button><a id="canvasLessonDirectory"');
save("site/index.html",html.replace("本地保存 · 上传资料辅助讲解","网页版 · 当前浏览器独立学习空间").replace("SJTUKnow v2.0","SJTUKnow"));
save("site/canvas.html",read(repo+"public/canvas.html").replace("选一道作业，找到它用到的讲义，再开始第一步。","这是示例作业。查看每道题的讲义出处，再点「开始第一步」获取提示。").replace('id="calendarLink"', 'hidden id="calendarLink"').replace('<section class="card" aria-labelledby="checkHeading">','<section hidden class="card" aria-labelledby="checkHeading">').replace('<input type="file" id="submission">','<input disabled type="file" id="submission">').replace('<section class="ask"','<section hidden class="ask"').replace('</head>','<style>[hidden]{display:none!important}.sourceLayout{grid-template-columns:1fr!important}</style><link rel="stylesheet" href="/magpie.css"></head>'));
let js=read(repo+"public/integration.js");
js=replace(js,"let settingsFormState =", 'window.addEventListener("keydown", (event) => {\n  if (el("apiModal")',read("cloud-settings.js"));
js=replace(js,"async function saveServiceSettings(", 'window.addEventListener("DOMContentLoaded", async () => {',"");
js=js.replace('  const r = await fetch("/api" + path, {','  if(webModel.handles(path,method))return webModel.run(path,data);\n  const r = await fetch("/api" + path, {')
.replace('method,\n    headers: { "Content-Type": "application/json" },','method,\n    headers: { "Content-Type": "application/json", ...webModel.headers(path,method) }, redirect:"error",')
.replace('  const btn = el("homeCreateBtn");','  if(serverMode?.mode !== "live"){openApiModal();return;}\n  const btn = el("homeCreateBtn");')
.replace('未能创建课程，请查看错误提示并重试。','请在调研计划中确认生成，或查看任务状态。')
.replaceAll("请先启用 Magpie 订阅或配置 API 模型","请在右上角配置模型")
.replaceAll("PDF 教材模式尚未启用：请启用 Magpie 订阅或配置 API 模型，并完成百炼 AccessKey 和 WORKSPACE_ID 配置。配置完成后即可在下方上传并索引 PDF。","课件上传和索引请使用桌面版。");
if(!js.includes("...webModel.headers")||!js.includes("webModel.run(path,data)"))throw Error("Missing session model transport");
js=replace(js,"async function openMaterials(legacy = false) {","async function uploadPdf", "async function openMaterials() {openDesktop();}\n");
js=js.replace('const visualControls = stage === "lecture" && !course.readOnlySnapshot','const visualControls = stage === "lecture" && !course.readOnlySnapshot && !course.webMaterials')
  .replace('researchEvidenceHtml: researchEvidenceHtml + canvasSourceHtml(s.canvasSource),',
  'researchEvidenceHtml: researchEvidenceHtml + canvasSourceHtml(s.canvasSource) + (s.sourceLabel ? `<p class="mt-4 text-xs text-indigo-700">课件出处 · ${escapeHTML(s.sourceLabel)}</p>` : ""),')
  .replace('c.canvas ? "Canvas 课程" : c.seedKey', 'c.directOnly ? "订阅生成 · 未联网核验" : c.webMaterials ? "导入课件" : c.canvas ? "Canvas 课程" : c.seedKey')
  .replace('const controls = appState.activeStage === "practice" ? practiceControls() : "";','const controls = !activeCourse?.webMaterials && appState.activeStage === "practice" ? practiceControls() : "";')
  .replace('appState.activeStage === "practice" && qs.length ?', '!activeCourse?.webMaterials && appState.activeStage === "practice" && qs.length ?')
  .replace(': activeCourse?.canvas\n      ?', ': activeCourse?.canvas || activeCourse?.webMaterials\n      ?')
  .replace('    directory.hidden = !course.canvas;', '    directory.hidden = !course.canvas;\n    el("webDelete").hidden=!course.webMaterials;');
save("site/integration.js",js);
const researchUI=read(repo+"public/research-ui.js")
  .replaceAll("多轮搜索、打开网页、保存证据","检索资料、保存依据")
  .replace('const result = await request("/research-plans", "POST", { title });',
    'const result = serverMode?.magpie ? quickResearchPlan(title) : await request("/research-plans", "POST", { title });')
  .replace('  el("confirmPlanBtn").addEventListener', '  if(serverMode?.magpie) addSubscriptionActions(title);\n  el("confirmPlanBtn").addEventListener')
  .replace('el("homeCreateStatus").textContent = "正在制定计划', 'el("homeCreateStatus").textContent = serverMode?.magpie ? "" : "正在制定计划')
  .replace('if (activeCourseGenerationId === progressId) renderCourseGeneration({ status: "failed"',
    'if(serverMode?.magpie){task.plan=plan;task.title=title;task.provider=subscriptionSearchLabel;}\n      if (activeCourseGenerationId === progressId) renderCourseGeneration({ status: "failed"')
  .replace('pollGenerationTask(task, progressId), 200','pollGenerationTask(task, progressId), 950')
  .replace('pollGenerationTask(task, id), 700','pollGenerationTask(task, id), 1400')
  .replace('function createCourseWithConfirmedPlan() {','function createCourseWithConfirmedPlan(event) {\n  const modelOnly=event?.currentTarget?.id==="modelOnlyBtn";\n  if(modelOnly && !serverMode?.magpie)return showToast("请先启用 Magpie 订阅");')
  .replace('const key = `course:', 'const key = `course:${modelOnly?"direct":"web"}:')
  .replace('{ title, plan, progressId, draftId:', '{ title, plan, progressId, ...(modelOnly?{modelOnly:true}:{}), draftId:');
if(!researchUI.includes("modelOnly:true") || !researchUI.includes("quickResearchPlan(title)") || !researchUI.includes("addSubscriptionActions(title)"))throw Error("Missing direct generation controls");
save("site/research-ui.js",read("subject-terms.mjs").replace(/^export /gm,"")+"\n"+read("course-planner.js")+"\n"+researchUI);
save("site/canvas-ui.js",read(repo+"public/canvas-ui.js").replace('scopeId===null?library():showImportedCourse()', 'scopeId===null?library().then(()=>{ $("library").hidden=true; return openWork("demo",false); }):showImportedCourse()').replaceAll("本机原文匹配","示例原文匹配"));
save("site/calendar.js",read(repo+"public/calendar.js").replace("导入一门 Canvas 课程后，作业会出现在这里。","请在桌面版使用 Canvas 同步作业与截止日期。网页版与桌面版的学习空间彼此独立。"));
rmSync("site/canvas-import.js");

for(const file of ["web-import.css","web-import.js","web-reader.js","example.zip"])copyFileSync(file,"site/"+file);
for(const file of ["pdf.min.mjs","pdf.worker.min.mjs","pdf.renderer.min.mjs"])copyFileSync("node_modules/pdfjs-dist/legacy/build/"+file,"site/vendor/"+file);
for(const name of ["cmaps","standard_fonts"])cpSync("node_modules/pdfjs-dist/"+name,"site/vendor/"+name,{recursive:true});
copyFileSync("node_modules/pdfjs-dist/LICENSE","site/vendor/pdf-license.txt");
copyFileSync("node_modules/fflate/esm/browser.js","site/vendor/unzip.js");
copyFileSync("node_modules/fflate/LICENSE","site/vendor/fflate-license.txt");
