import {groupCanvasTerms} from "./canvas-terms.js";

(() => {
  const modal=el("canvasImportDialog"), status=el("canvasImportStatus");
  let terms=[], currentTerm=null, selectedTerm=null, expanded=false;
  let course=null, files=[], selected=new Set(), epoch=0, busy=false, ready=false;
  let changingBinding=false, bindingKnown=false;

  function clearPicker() {
    epoch++;
    course=null; files=[]; selected.clear(); ready=false;
    terms=[]; currentTerm=null; selectedTerm=null; expanded=false;
    for(const id of ["canvasBindingStep","canvasUnbind","canvasCourseStep","canvasFileStep","canvasOtherTerms",
      "canvasImportBack","canvasImportConfirm","canvasImportRetry","canvasTermHeading"]) el(id).hidden=true;
    for(const id of ["canvasCourseChoices","canvasFileChoices","canvasTermSelect"]) el(id).replaceChildren();
    el("canvasTokenForm").reset();
    el("canvasTokenForm").hidden=true;
    el("canvasBind").hidden=false;
    el("canvasCourseSearch").value="";
    el("canvasImportName").textContent="";
  }
  function showUnbound(message="") {
    clearPicker();
    bindingKnown=true;
    el("canvasImportTitle").textContent="连接交大 Canvas";
    el("canvasBindingStep").hidden=false;
    status.textContent=message;
    if(modal.open) el("canvasBind").focus();
  }
  async function openImporter() {
    clearPicker();
    bindingKnown=false;
    const key=epoch;
    el("canvasImportTitle").textContent="选择 Canvas 课程";
    status.textContent="正在读取绑定状态…";
    try {
      const {bound}=await request("/canvas/binding");
      if(key!==epoch)return;
      bindingKnown=true;
      if(bound) await chooseCourse();
      else showUnbound();
    } catch(e) {
      if(key===epoch){status.textContent=e.message;el("canvasImportRetry").hidden=false;}
    }
  }
  function listCourses(){
    const query=el("canvasCourseSearch").value.trim().toLowerCase();
    const visible=selectedTerm?.courses || [];
    const isCurrent=selectedTerm===currentTerm;
    el("canvasTermHeading").textContent=(isCurrent?"本学期":"所选学期")+
      (selectedTerm?" · "+selectedTerm.label:"")+"（"+visible.length+" 门）";
    const matches=visible.filter(c=>(c.name+" "+c.code).toLowerCase().includes(query));
    el("canvasCourseChoices").replaceChildren(...matches.map(c=>{
      const b=document.createElement("button"), code=document.createElement("small");
      b.type="button";b.textContent=c.name;code.textContent=c.code || "";b.append(code);
      b.onclick=()=>selectCourse(c);return b;
    }));
    status.textContent=matches.length?"":visible.length?"这个学期没有匹配的课程。":
      terms.length?"本学期暂无可选课程，可以在下方查看其他学期。":"当前账号没有可访问的课程。";
    el("canvasCourseChoices").scrollTop=0;
  }
  function showTermControls(){
    const others=terms.filter(t=>t!==currentTerm);
    el("canvasOtherTerms").hidden=!others.length;
    el("canvasTermPicker").hidden=!expanded;
    el("canvasTermToggle").setAttribute("aria-expanded",String(expanded));
    el("canvasTermToggle").textContent=expanded?(selectedTerm===currentTerm?"收起其他学期":"返回本学期并收起"):"其他学期";
    const options=[new Option(currentTerm?"本学期 · "+currentTerm.label:"本学期","")];
    for(const t of others)options.push(new Option(t.label+"（"+t.courses.length+" 门）",t.key));
    el("canvasTermSelect").replaceChildren(...options);
    el("canvasTermSelect").value=selectedTerm===currentTerm?"":selectedTerm.key;
  }
  async function chooseCourse(keepSelection=false, verifiedCourses){
    const key=++epoch;course=null;ready=false;
    el("canvasImportTitle").textContent="选择 Canvas 课程";
    el("canvasBindingStep").hidden=true;
    el("canvasUnbind").hidden=false;el("canvasUnbind").disabled=true;
    el("canvasFileStep").hidden=true;el("canvasCourseStep").hidden=false;
    el("canvasImportBack").hidden=el("canvasImportConfirm").hidden=el("canvasImportRetry").hidden=true;
    const previousKey=keepSelection?selectedTerm?.key:null;
    if(!keepSelection){expanded=false;el("canvasCourseSearch").value="";}
    el("canvasTermHeading").hidden=el("canvasOtherTerms").hidden=true;
    el("canvasCourseSearch").disabled=true;
    el("canvasCourseChoices").replaceChildren();status.textContent="正在读取交大 Canvas 课程…";
    try{
      const rows=verifiedCourses ?? await request("/canvas/courses");
      if(key!==epoch)return;
      const grouped=groupCanvasTerms(rows);
      terms=grouped.groups;currentTerm=grouped.current;
      selectedTerm=terms.find(t=>t.key===previousKey) || currentTerm;
      el("canvasTermHeading").hidden=false;el("canvasCourseSearch").disabled=false;
      listCourses();showTermControls();el("canvasCourseSearch").focus();
    }catch(e){
      if(key!==epoch)return;
      if(e.code==="CANVAS_UNBOUND")showUnbound();
      else {status.textContent=e.message;el("canvasImportRetry").hidden=false;}
    }
    finally{if(key===epoch)el("canvasUnbind").disabled=false;}
  }
  function updateCount(){
    el("canvasSelectedCount").textContent="已选 "+selected.size+" / "+files.length;
    el("canvasAllFiles").checked=files.length>0 && selected.size===files.length;
    el("canvasAllFiles").indeterminate=selected.size>0 && selected.size<files.length;
    el("canvasAllFiles").disabled=!files.length;
  }
  function drawFiles(){
    el("canvasFileChoices").replaceChildren(...files.map(f=>{
      const label=document.createElement("label"), box=document.createElement("input");
      box.type="checkbox";box.checked=selected.has(f.id);
      box.onchange=()=>{if(box.checked)selected.add(f.id);else selected.delete(f.id);updateCount();};
      label.append(box,document.createTextNode(f.name));return label;
    }));
    updateCount();
  }
  async function selectCourse(c){
    const key=++epoch;course=c;ready=false;
    el("canvasUnbind").hidden=true;
    el("canvasImportTitle").textContent="选择导入的课件";el("canvasImportName").textContent=c.name;
    el("canvasCourseStep").hidden=el("canvasOtherTerms").hidden=true;el("canvasFileStep").hidden=false;
    el("canvasImportBack").hidden=el("canvasImportConfirm").hidden=false;
    el("canvasImportConfirm").disabled=true;el("canvasFileControls").hidden=el("canvasImportRetry").hidden=true;
    el("canvasFileChoices").replaceChildren();status.textContent="正在读取课件列表…";
    try{
      const data=await request("/canvas/course-files/"+encodeURIComponent(c.id));
      if(key!==epoch)return;
      files=data.files;
      const previous=data.selectedFileIds && new Set(data.selectedFileIds);
      selected=new Set(files.filter(f=>!previous || previous.has(f.id)).map(f=>f.id));
      drawFiles();el("canvasFileControls").hidden=false;ready=true;el("canvasImportConfirm").disabled=false;
      status.textContent=!files.length?"本课程没有可访问的课件，可直接添加课程。":previous?"已恢复上次导入的选择。":"";
    }catch(e){
      if(key!==epoch)return;
      if(e.code==="CANVAS_UNBOUND")showUnbound();
      else {status.textContent=e.message;el("canvasImportRetry").hidden=false;}
    }
  }
  el("openCanvasImport").onclick=()=>{modal.showModal();if(!busy && !changingBinding)openImporter();};
  el("canvasImportClose").onclick=()=>modal.close();
  modal.addEventListener("close",()=>{el("canvasTokenForm").reset();if(!busy && !changingBinding)epoch++;});
  el("canvasUnbind").onclick=async()=>{
    if(changingBinding || busy)return;
    changingBinding=true;
    el("canvasUnbind").disabled=true;
    el("canvasCourseStep").inert=el("canvasOtherTerms").inert=true;
    try {
      await request("/canvas/disconnect","POST",{});
      showUnbound("已解除此学习助手的绑定，已导入课程可继续学习。");
    } catch(e) {status.textContent=e.message;}
    finally{
      changingBinding=false;el("canvasUnbind").disabled=false;
      el("canvasCourseStep").inert=el("canvasOtherTerms").inert=false;
    }
  };
  const tokenForm=el("canvasTokenForm"), tokenInput=el("canvasAccessToken");
  el("canvasBind").onclick=()=>{
    tokenForm.reset();
    el("canvasBind").hidden=true;tokenForm.hidden=false;
    status.textContent="";
    tokenInput.focus();
  };
  tokenForm.onsubmit=async event=>{
    event.preventDefault();
    if(changingBinding)return;
    const token=tokenInput.value.trim();
    if(!token){status.textContent="请输入交大 Canvas 访问令牌。";tokenInput.focus();return;}
    changingBinding=true;
    tokenInput.value="";tokenInput.disabled=el("canvasVerify").disabled=true;
    status.textContent="正在验证账号并读取课程…";
    try {
      const state=await request("/canvas/connect","POST",{token});
      tokenForm.hidden=true;
      if(modal.open)await chooseCourse(false,state.courses);
    } catch(e) {
      status.textContent=e.message;
    } finally {
      changingBinding=false;tokenInput.disabled=el("canvasVerify").disabled=false;
      if(modal.open && !tokenForm.hidden)tokenInput.focus();
    }
  };
  el("canvasCourseSearch").oninput=listCourses;
  el("canvasImportBack").onclick=()=>chooseCourse(true);
  el("canvasTermToggle").onclick=()=>{
    expanded=!expanded;
    if(!expanded && selectedTerm!==currentTerm){selectedTerm=currentTerm;el("canvasCourseSearch").value="";}
    listCourses();showTermControls();
    if(expanded)el("canvasTermSelect").focus();
  };
  el("canvasTermSelect").onchange=e=>{
    selectedTerm=terms.find(t=>t.key===e.target.value)||currentTerm;
    el("canvasCourseSearch").value="";listCourses();showTermControls();
  };
  el("canvasImportRetry").onclick=()=>!bindingKnown?openImporter():course?selectCourse(course):chooseCourse();
  el("canvasAllFiles").onchange=e=>{selected=new Set(e.target.checked?files.map(f=>f.id):[]);drawFiles();};
  el("canvasImportConfirm").onclick=async()=>{
    if(busy || !course || !ready)return;
    busy=true;el("canvasFileStep").inert=true;el("canvasImportConfirm").disabled=el("canvasImportBack").disabled=true;
    status.textContent="正在本机保存 "+selected.size+" 份课件并整理课程与作业分析…";
    try{
      const imported=await request("/canvas/import-course","POST",{courseId:course.id,selectedFileIds:[...selected]});
      await refreshCourseList();renderHomeCourses();modal.close();
      const card=el("homeCourseGrid").querySelector('[data-open-course="'+imported.id+'"]');
      card?.focus({preventScroll:true});card?.scrollIntoView({block:"nearest"});
      showToast("已导入《"+imported.title+"》，共 "+imported.fileCount+" 份课件，"+imported.lessonCount+" 课可学习"+(imported.assignmentCount===null?"，作业清单暂未读取":"，已分析 "+imported.assignmentCount+" 项作业")+(imported.fallback?"。"+imported.fallback+" 讲暂用课件摘录，可在课次列表单独重试。":""));
    }catch(e){if(e.code==="CANVAS_UNBOUND")showUnbound();else status.textContent=e.message;if(!modal.open)showToast(e.message);}
    finally{busy=false;el("canvasFileStep").inert=false;el("canvasImportConfirm").disabled=el("canvasImportBack").disabled=false;}
  };
})();
