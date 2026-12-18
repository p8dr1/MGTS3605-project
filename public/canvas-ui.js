"use strict";
const $ = id=>document.getElementById(id);
const node = (tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e;};
const note = text=>{$("notice").textContent=text;};
const drop = (id, rows)=>$(id).replaceChildren(...rows.map(x=>new Option(x.name,x.id)));
const scopeId = new URLSearchParams(location.search).get("course");
let courseImport=null;
let assignments=[], contextId, result, modelAvailable=false, modelLabel="", frame=0, queryRun=0, shown=0, activeHints=[];
async function api(route, data) {
  const r=await fetch("/api/canvas/"+route, data===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
  const out=await r.json();
  if(!r.ok) throw new Error(out.error||"请求失败");
  return out;
}
function listen(id,kind,fn) {
  $(id).addEventListener(kind,async()=>{try {await fn();} catch(e){note(e.message);}});
}
async function library() {
  const state=await api("library");modelAvailable=state.modelAvailable;modelLabel=state.modelLabel;
  $("sharing").textContent="点击后将本题要求及引用片段交给"+state.modelLabel+"生成三步提示。";
  const saved=state.saved.filter(c=>scopeId===null || c.courseId===scopeId);
  $("library").hidden=scopeId!==null && !saved.length;
  $("demo").hidden=scopeId!==null;
  $("saved").replaceChildren(...saved.map(c=>{
    const b=node("button",c.name+" · "+c.count+" 份课件");b.className="entry";b.onclick=()=>openWork(c.contextId).catch(e=>note(e.message));return b;
  }));
}
async function openSelectedAssignment() {
  const row=assignments.find(a=>a.id===$("assignment").value);
  const url=new URL(location.href);
  if(row) url.searchParams.set("assignment",row.id); else url.searchParams.delete("assignment");
  history.replaceState(null,"",url);
  ++frame;
  $("detail").hidden=true;
  resetSubmission("");resetPageTurn();contextId=null;
  if(!row){note("");return;}
  if(row.locked && !row.localCopy){note("Canvas 当前不提供这项作业的题面。可手动上传同名作业文件查看分析。");return;}
  if(!row.contextId){note("这项作业还没有本地分析，连接 Canvas 后请检查更新。");return;}
  await openWork(row.contextId,false);
}
function assignmentOptions(){
  return assignments.map(a=>{
    const label=CanvasStatus.label(a);
    return new Option(a.name+(label?"（"+label+"）":""),a.id);
  });
}
async function refreshSubmissionLabels(){
  const data=await api("submission-status",{courseId:scopeId});
  const statuses=new Map(data.assignments.map(a=>[a.id,a.submitted]));
  for(const a of assignments)if(statuses.has(a.id))a.submitted=statuses.get(a.id);
  const options=$("assignment").options;
  for(const [i,option] of assignmentOptions().entries())if(options[i+1]?.value===option.value)options[i+1].text=option.text;
}
async function loadAssignments() {
  const seq=++queryRun, selected=new URLSearchParams(location.search).get("assignment");
  const box=$("assignment");
  $("picker").hidden=false;
  box.disabled=true;
  let data;
  try {data=await api("course-work",{courseId:scopeId});}
  catch(error){
    if(seq!==queryRun)return;
    if(!assignments.length)box.replaceChildren(new Option("暂未取得作业清单",""));
    box.disabled=!assignments.length;
    throw error;
  }
  if(seq!==queryRun)return;
  assignments=data.assignments;
  box.replaceChildren(new Option(assignments.length?"请选择作业":data.message?"暂未取得作业清单":"本课暂无已发布作业",""),
    ...assignmentOptions());
  box.disabled=!assignments.length;
  box.value=assignments.some(a=>a.id===selected)?selected:"";
  if(box.value){
    const current=assignments.find(a=>a.id===box.value);
    if(!contextId || current.contextId!==contextId || $("detail").hidden)await openSelectedAssignment();
  } else {
    ++frame;contextId=null;$("detail").hidden=true;resetSubmission("");resetPageTurn();
    note(selected?"这项作业已不在当前课程清单中。":"");
  }
  if(data.message)note(data.message);
}
listen("assignment","change",openSelectedAssignment);
async function openWork(id, scroll=true) {
  const seq=++frame;note("正在打开作业分析…");
  let detail;
  try { detail=await api("assignment-analysis/"+encodeURIComponent(id)); }
  catch(e){if(seq===frame) throw e;return;}
  if(seq!==frame)return;
  const analysis=detail.analysis, c=detail;
  resetSubmission(id);
  contextId=id; result=analysis; result.aiSummary=detail.aiSummary;$("title").textContent=c.assignment.name;
  const aiSummary=detail.aiSummary;
  $("aiSummarySection").hidden=!aiSummary?.summary;
  if(aiSummary?.summary){
    $("aiSummary").textContent=aiSummary.summary;
    $("aiKnowledge").textContent=(aiSummary.knowledgePoints||[]).join("、")||"暂未识别";
  }
  $("meta").textContent=analysis.questions.length+" 道题 · "+analysis.materialCount+" 份所选课件 · 本机原文匹配"+(c.assignment.dueAt?" · 截止 "+(c.assignment.dueAt.length===10?c.assignment.dueAt+"（未注明时刻）":new Date(c.assignment.dueAt).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",hour12:false}))+"（北京时间）":"");
  $("original").textContent=c.assignment.source==="file"?"打开作业原文件 ↗":"Canvas 作业原文 ↗";
  $("original").hidden=!c.assignment.url;if(c.assignment.url)$("original").href=c.assignment.url;
  $("summary").replaceChildren(...(result.summary.length?result.summary:["尚未读取到题目要求，请展开资料状态检查附件。"]).map(x=>node("li",x)));
  $("questionOverviews").replaceChildren(...result.questions.map((q,i)=>{
    const item=node("li",""), overview=q.overview;
    item.append(node("strong",q.title.match(/^(?:第\s*[一二三四五六七八九十\d]+\s*[题问]|Q\s*\d+|问题\s*[一二三四五六七八九十\d]+)/i)?.[0] || "第 "+(i+1)+" 题"));
    if(overview.situation)item.append(node("p",overview.situation));
    if(overview.asks.length){
      const answer=node("p","");answer.append(node("b","要回答"),document.createTextNode("　"+overview.asks.map(s=>/[。！？?!.]$/.test(s)?s:s+"。").join(" ")));
      item.append(answer);
    }
    return item;
  }));
  $("contentSection").hidden=!result.questions.length;
  $("deliverables").replaceChildren(...result.deliverables.map(x=>node("p",x)));
  $("deliverablesSection").hidden=!result.deliverables.length;
  $("docs").replaceChildren(...[...c.attachments,...c.materials].map(f=>node("li",f.name+" · "+f.status+" · "+f.sectionCount+" 个文本位置")));
  $("warning").textContent=result.warnings.join("；");
  drop("question",result.questions.map(q=>({id:q.id,name:q.title})));
  $("question").closest(".card").hidden=!result.questions.length;
  if(result.questions.length) showQuestion();
  $("detail").hidden=false;note("");if(scroll)$("detail").scrollIntoView({block:"start"});
}
function showQuestion() {
  resetPageTurn();
  const q=result.questions.find(q=>q.id===$("question").value);
  $("requirement").textContent=q.requirement;
  const aiQuestion=result.aiSummary?.questions?.find(item=>item.id===q.id);
  $("aiQuestionPlan").hidden=!aiQuestion;
  if(aiQuestion) $("aiQuestionPlan").textContent="AI建议："+aiQuestion.focus+"。"+aiQuestion.plan+(aiQuestion.commonMistake?" 常见错误："+aiQuestion.commonMistake:" ");
  $("qsource").textContent="题面出处 · "+q.assignmentLocator;
  $("points").replaceChildren(...q.knowledgePoints.map(p=>{
    const box=node("div","");box.className="point";box.append(node("strong",p.name));
    if(!p.citations.length)box.append(node("p","所选课件中尚未定位到相关段落。"));
    for(const ref of p.citations){
      box.append(node("p",ref.quote));
      const b=node("button",ref.fileName+" · "+ref.locator);b.className="ref";
      b.onclick=()=>openSource(ref).catch(e=>note(e.message));box.append(b);
    }
    return box;
  }));
  shown=0;activeHints=q.hints;$("hints").replaceChildren();$("hint").textContent="开始第一步";$("hint").disabled=false;
  $("coach").hidden=$("sharing").hidden=!modelAvailable;$("coach").disabled=false;
}
let sourceRequest=0;
async function openSource(ref) {
  const seq=++sourceRequest, id=contextId, questionId=$("question").value;
  const route="source/"+encodeURIComponent(id)+"/"+encodeURIComponent(ref.fileId)+"?section="+ref.sectionIndex;
  const s=await api(route);
  if(contextId!==id || $("question").value!==questionId || seq!==sourceRequest) return;
  $("sourceTitle").textContent=s.fileName;$("sourceLabel").textContent=s.locator;
  const pos=s.text.indexOf(ref.quote);
  if(pos>=0)$("pageText").replaceChildren(s.text.slice(0,pos),node("mark",ref.quote),s.text.slice(pos+ref.quote.length));
  else $("pageText").textContent=s.text;
  $("originalPage").hidden=!s.pdf;
  if(s.pdf)$("originalPage").href="/api/canvas/"+route+"&format=pdf#page="+s.page;
  $("pageQuote").textContent=ref.quote;
  $("sourceText").open=!s.pdf;
  bindPageTurn({contextId:id,questionId,fileId:ref.fileId,sectionIndex:ref.sectionIndex,step:shown,
    hintText:shown?activeHints[shown-1]:"",title:$("question").selectedOptions[0].textContent,locator:s.locator,
    modelLabel,allowModel:modelAvailable},s.pdf?"/api/canvas/"+route+"&format=preview":null);
  if(!$("source").open)$("source").showModal();
}
listen("question","change",showQuestion);
listen("demo","click",()=>openWork("demo"));
listen("hint","click",()=>{
  if(shown>=activeHints.length)return;
  $("hints").append(node("li",activeHints[shown++]));$("hint").textContent=shown===activeHints.length?"本题提示已读完":"下一条提示";
  $("hint").disabled=shown===activeHints.length;
});
listen("coach","click",async()=>{
  const id=contextId, q=$("question").value;
  $("coach").disabled=true;note("正在为这道题生成提示…");
  try{
    const out=await api("coach",{contextId:id,questionId:q,allowModel:true});
    if(id!==contextId || q!==$("question").value)return;
    activeHints=out.hints;shown=0;$("hints").replaceChildren();$("hint").disabled=false;$("hint").textContent="查看第一条提示";note(out.mode==="checked-fallback"?"模型提示与题面或现有依据未能对上，已切回按题面准备的三步提示。":"已生成三条提示。");
  } finally{$("coach").disabled=false;}
});
listen("close","click",()=>$("source").close());
async function showImportedCourse(directory){
  if(scopeId===null)return;
  $("library").hidden=true;
  if(!/^[1-9]\d{0,15}$/.test(scopeId))throw Error("课程编号无效。");
  $("courseCategory").textContent="Canvas 课程";
  $("canvasLessons").hidden=false;
  $("lessonCount").textContent="正在整理课件…";
  try {
    directory ??= await api("learning-course",{courseId:scopeId});
  } catch(e) {
    $("lessonCount").textContent="课次加载失败";
    throw e;
  }
  courseImport=directory.canvas;
  showUpdateControls(directory.updates);
  $("courseHeading").textContent=courseImport.name;
  $("courseSubtitle").textContent=courseImport.code || "";
  document.title=courseImport.name+" · Canvas 课程";
  $("manualUpload").hidden=false;
  $("calendarLink").href="/calendar.html?course="+encodeURIComponent(scopeId);
  modelAvailable=directory.modelAvailable;modelLabel=directory.modelLabel;
  $("sharing").textContent="点击后将本题要求及引用片段交给"+modelLabel+"生成三步提示。";
  $("importedMaterials").hidden=false;
  $("importedFileCount").textContent="已导入课件 · "+courseImport.files.length+" 份";
  $("importedFileList").replaceChildren(...courseImport.files.map(f=>{
    const item=node("li",""),link=node("a",f.name);
    link.href="/api/canvas/material/"+scopeId+"/"+encodeURIComponent(f.id);
    link.target="_blank";link.rel="noopener";
    item.append(link);if(f.origin==="local")item.append(node("small",f.role==="assignment"?"本地作业":"本地课件"));return item;
  }));
  if(!courseImport.files.length)$("importedFileList").append(node("li","本次未选择课件。"));
  $("myChapters").href="/?"+new URLSearchParams({course:"canvas-"+scopeId,chapters:"1"});
  document.body.classList.add("imported");
  renderLessonList(directory);
  await loadAssignments();
}
function renderLessonList(directory) {
  const {units,unavailable}=directory;
  $("lessonCount").textContent=units.length+" 课";
  $("lessonList").replaceChildren(...units.map((unit,idx)=>{
    const link=node("a","");link.className="lessonEntry";link.setAttribute("data-number",String(idx+1).padStart(2,"0"));
    link.href="/?"+new URLSearchParams({course:"canvas-"+scopeId,lesson:unit.lessonId || unit.id,...(Number(directory.structureVersion)===2?{canvasSnapshot:"1"}:{})});
    const label=node("div","");
    label.append(node("strong",unit.title),node("small",unit.boards+" 段板书 · "+(unit.enhanced?"AI 已整理":"课件原文摘录")));
    link.append(label,node("span",Number(directory.structureVersion)===2?"预览自动课次（只读） →":unit.started?"继续学习 →":"开始学习 →"));
    if(unit.enhanced && !unit.issue) return link;
    const row=node("div",""), actions=node("div",""), status=node("small",unit.issue || (unit.canEnhance?"尚未生成 AI 板书":"请在首页配置模型后刷新。"));
    status.setAttribute("role","status");
    actions.className="lessonRepair";
    actions.append(status);
    if(unit.canEnhance){
      const retry=node("button",unit.enhanced?"重新整理本讲":"生成本讲 AI 板书");
      retry.type="button";
      retry.onclick=async()=>{
        retry.disabled=true;
        status.textContent="正在用所选模型整理本讲…";
        try{
          const fresh=await api("retry-lesson",{courseId:scopeId,unitId:unit.id});
          renderLessonList(fresh);
        }catch(error){status.textContent=error.message; retry.disabled=false;}
      };
      actions.append(retry);
    }
    row.append(link,actions);
    return row;
  }));
  if(!units.length)$("lessonList").append(node("p","还没有可学习的课次。请导入含正文的讲义，例如 PDF 或 PPTX。"));
  for(const skipped of unavailable){
    const index=courseImport.files.findIndex(f=>f.id===skipped.id);
    if($("importedFileList").children[index]?.lastChild?.textContent===skipped.reason) continue;
    $("importedFileList").children[index]?.append(node("small",skipped.reason));
  }
}
window.addEventListener("DOMContentLoaded", () => {
  (scopeId===null?library():showImportedCourse().then(()=>CanvasStatus.watch(refreshSubmissionLabels))).catch(e => note(e.message));
});
