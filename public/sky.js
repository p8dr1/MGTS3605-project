// 晴空视图。课程、学习进度和模型状态仍由 integration.js 管理。
window.Sky = (() => {
  const byId = id => document.getElementById(id);
  const body = document.body;
  const narrow = () => matchMedia("(max-width: 1040px)").matches;
  const covers = [];
  const recentKey = "sjtuknow.recent";
  const icon = name => '<i data-lucide="' + name + '"></i>';
  function recent() {
    try {
      const list = JSON.parse(localStorage.getItem(recentKey));
      if (Array.isArray(list)) return list;
      return [localStorage.getItem("rea_last_course")].filter(Boolean);
    } catch { return []; }
  }
  function forget(ids) {
    try {
      localStorage.setItem(recentKey,JSON.stringify(recent().filter(id=>!ids.includes(id))));
      if (ids.includes(localStorage.getItem("rea_last_course"))) localStorage.removeItem("rea_last_course");
    } catch {}
  }
  function remember(id) {
    try { localStorage.setItem(recentKey, JSON.stringify([id, ...recent().filter(x => x !== id)].slice(0, 80))); } catch {}
  }
  const progress = c => Math.min(100, Math.round(100 * (c.completedStages || 0) / Math.max(1, c.lessonCount * 4))) || 0;
  function cover(index) {
    if (!covers[index]) {
      const surface = document.createElement("canvas");
      art(surface, index);
      covers[index] = surface.toDataURL("image/png");
    }
    return covers[index];
  }
  function courses(data) {
    const history = recent();
    const weight = c => history.includes(c.id) ? history.indexOf(c.id) : Infinity;
    const latest = data.slice().sort((a,b) => weight(a) - weight(b));
    const sort = byId("skySort").value;
    const q = byId("skySearch").value.trim().toLowerCase();
    const rows = (sort === "recent" ? latest : data).filter(c => c.title.toLowerCase().includes(q));
    if (sort === "name") rows.sort((a,b) => a.title.localeCompare(b.title,"zh-CN"));
    if (sort === "progress") rows.sort((a,b) => progress(b)-progress(a));
    byId("homeCourseCount").textContent = rows.length;
    const colors = ["#335dff", "#ff8b46", "#976bff", "#15b19c"];
    const styles = new Map(data.map((c,i) => [c.id, i % colors.length]));
    const links = latest.filter(c => history.includes(c.id) || c.completedStages).slice(0,3);
    byId("skyRecent").previousElementSibling.textContent = links.length ? "最近学习" : "最近创建";
    byId("skyRecent").innerHTML = (links.length ? links : data.slice(0,3)).map(c =>
      '<button data-recent-course="'+escapeHTML(c.id)+'" style="--course:'+colors[styles.get(c.id)]+'">'+escapeHTML(c.title)+'</button>'
    ).join("");
    const grid = byId("homeCourseGrid");
    grid.innerHTML = rows.map(c => {
      const k = styles.get(c.id), pct = progress(c);
      const kind = c.canvas ? "Canvas" : c.seedKey ? "示范课" : "自建课程";
      const title = c.title.split("：");
      const subtitle = c.canvas ? (c.canvas.fileCount || 0)+" 份课件 · "+c.unitCount+" 个单元" :
        title.slice(1).join("：") || c.description || c.unitCount+" 个章节";
      const label = c.canvas && Number(c.structureVersion) !== 2 ? "选择课次" : c.completedStages ? "继续学习" : "进入课程";
      return `<article class="sky-card" style="--course:${colors[k]}">
        <button class="sky-open" data-open-course="${escapeHTML(c.id)}" title="${escapeHTML(c.title)}">
          <div class="sky-cover"><img src="${cover(k)}" alt=""><span>${kind}</span></div>
          <div class="sky-info"><h3>${escapeHTML(c.canvas ? c.title : title[0] || c.title)}</h3>
            <p>${escapeHTML(subtitle)}</p>
            <div class="sky-row"><span>${Number(c.lessonCount)||0} 讲 · ${label}</span><span>${pct}%</span></div>
            <div class="sky-track"><div style="width:${pct}%"></div></div>
          </div>
        </button>
        <button type="button" class="sky-delete" data-delete-course="${escapeHTML(c.id)}" title="删除课程" aria-label="删除课程《${escapeHTML(c.title)}》">${icon("trash-2")}</button>
      </article>`;
    }).join("") || '<p class="sky-empty">'+(q ? "没有找到匹配的课程" : "还没有课程，从上方创建第一门课吧。")+'</p>';
    lucide.createIcons();
  }
  function sync(course, lessons, lesson) {
    byId("skyTitle").textContent = course.title;
    byId("skyTitle").title = course.title;
    byId("courseMapLink").href="/graph.html?course="+encodeURIComponent(course.id);
    byId("currentCourseName").title = course.title;
    byId("currentCourseName").textContent = course.seedKey ? course.title.split("：")[0] : course.title;
    if (selectedPoint && selectedPoint.lesson !== lesson?.id) {
      const input = byId("interruptInput");
      if (input.value.startsWith(selectedPoint.prefix)) input.value = input.value.slice(selectedPoint.prefix.length);
      selectedPoint = undefined;
    }
    const n = lessons.indexOf(lesson) + 1;
    byId("skyLessonCount").textContent = n ? "第 "+n+" / "+lessons.length+" 讲" : lessons.length+" 讲";
    const done = course.study?.[lesson?.id]?.stages || {};
    for (const tab of document.querySelectorAll("[data-stage]")) {
      const stage = tab.dataset.stage;
      tab.disabled = !lesson || (course.readOnlySnapshot && stage !== "lecture");
      tab.setAttribute("aria-pressed", String(!!lesson && appState.activeStage === stage));
      tab.classList.toggle("sky-done", !!done[stage]);
      tab.title = tab.textContent + (done[stage] ? " · 已完成" : "");
    }
    if (!lesson || appState.activeStage !== "lecture") byId("skyFigure").hidden = true;
    byId("skyFiles").hidden = !byId("canvasLessonDirectory").hidden;
    const row = byId("courseOutlineContainer").querySelector('[data-current=true], [data-lesson-select][aria-current]');
    if (row && lesson && byId("courseOutlineContainer").dataset.visibleLesson !== lesson.id) {
      row.scrollIntoView({block:"nearest"});
      byId("courseOutlineContainer").dataset.visibleLesson = lesson.id;
    }
  }
  function syncFigures() {
    byId("skyFigure").hidden = !byId("skyVisualOptions");
    byId("skyFigure").setAttribute("aria-expanded","false");
  }
  function figures() {
    const panel = byId("skyVisualOptions");
    if (!panel) return;
    panel.hidden = !panel.hidden;
    byId("skyFigure").setAttribute("aria-expanded", String(!panel.hidden));
    if (!panel.hidden) panel.scrollIntoView({block:"start"});
  }
  function resetPanels() {
    body.classList.remove("sky-nav-open","sky-outline-open","sky-chat-open","sky-focus");
    document.querySelectorAll(".sky-menu").forEach(menu => menu.open = false);
  }
  function panel(name) {
    if (name === "chat" && !narrow()) {
      body.classList.remove("sky-focus");
      body.classList.toggle("sky-hide-chat");
      return;
    }
    const cls = "sky-"+name+(name==="focus" ? "" : "-open");
    const open = !body.classList.contains(cls);
    resetPanels();
    body.classList.toggle(cls,open);
  }
  function more() {
    const menu = byId("skyMore"), open = !menu.open;
    body.classList.remove("sky-focus", "sky-chat-open");
    if(narrow()) body.classList.add("sky-outline-open");
    menu.open = open;
  }
  let selectedPoint;
  function questionContext() {
    if (!selectedPoint || selectedPoint.steps !== appState.steps ||
        selectedPoint.lesson !== currentLesson()?.id || !byId("interruptInput").value.startsWith(selectedPoint.prefix)) return "";
    return visibleResearchContext(selectedPoint.number);
  }
  function ask(step) {
    body.classList.remove("sky-hide-chat","sky-focus","sky-outline-open");
    body.classList.add("sky-chat-open");
    const input = byId("interruptInput");
    if (input.disabled) return showToast("当前仅支持预览");
    const heading = byId("typewriter-target-"+step)?.previousElementSibling?.textContent;
    stopPlayback();
    const prefix = "关于板书 "+step+(heading ? "「"+heading+"」" : "")+"，";
    const previous = selectedPoint?.prefix;
    input.value = prefix + (previous && input.value.startsWith(previous) ? input.value.slice(previous.length) : input.value);
    selectedPoint = {number:step, prefix, steps:appState.steps, lesson:currentLesson()?.id};
    researchUiState.context = "";
    researchUiState.action = "ask";
    input.focus();
  }
  function library() {
    resetPanels();
    byId("skySearch").value = "";
    renderHomeCourses();
    byId("homeCourseGrid").previousElementSibling.scrollIntoView({behavior:"smooth"});
  }
  function search() {
    const input=byId("skySearch");
    input.hidden = !input.hidden;
    if (input.hidden) { input.value=""; renderHomeCourses(); }
    else input.focus();
  }
  function attach() {
    const box = byId("homeCoursewareFile")?.parentElement;
    if (!box) return;
    const expanded = box.classList.toggle("sky-expanded");
    byId("skyAttach").setAttribute("aria-expanded",String(expanded));
  }
  byId("skyAttach").hidden = !byId("homeCoursewareFile");
  byId("skySearch").addEventListener("input",renderHomeCourses);
  byId("skySort").addEventListener("change",renderHomeCourses);
  document.addEventListener("click", event => {
    const target = event.target.closest("button, a");
    if (!target) return;
    if (target.dataset.deleteCourse) return confirmCourseRemoval(target.dataset.deleteCourse);
    const { openCourse = target.dataset.recentCourse, layout } = target.dataset;
    if (openCourse) { remember(openCourse); resetPanels(); loadSavedCourse(openCourse); }

    if (layout) {
      byId("homeCourseGrid").classList.toggle("sky-list",layout === "list");
      for (const item of document.querySelectorAll("[data-layout]")) item.setAttribute("aria-pressed",String(item === target));
    }
    if (target.closest(".sky-pop")) target.closest("details.sky-menu").open=false;
    if (target.closest("#skyNav")) body.classList.remove("sky-nav-open");
  });
  document.addEventListener("pointerdown", event => {
    for (const menu of document.querySelectorAll("details.sky-menu[open]"))
      if (!menu.contains(event.target) && !event.target.closest('[onclick="Sky.more()"]')) menu.open=false;
    if(!event.target.closest("#skyNav,.sky-mobile")) body.classList.remove("sky-nav-open");
    if(!event.target.closest("#leftSidebar,#mobileMenuBtn")) body.classList.remove("sky-outline-open");
    if(!event.target.closest("#rightSidebar,#skyChat")) body.classList.remove("sky-chat-open");
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || document.querySelector("dialog[open],#apiModal:not(.hidden)")) return;
    if (event.target === byId("skySearch")) search();
    resetPanels();
  });
  byId("courseOutlineContainer").addEventListener("click",e=>{
    if(e.target.closest("[data-lesson-select],[data-lesson-stage],[role=button]")) body.classList.remove("sky-outline-open");
  });
  function reflectStatus() {
    const label = byId("apiModeLabel").textContent;
    body.classList.toggle("sky-demo", /未配置|示范课/.test(label));
    byId("skyModel").textContent = label;
    byId("skyModel").title = label;

  }
  const statusObserver = new MutationObserver(reflectStatus);
  for(const id of ["apiModeLabel"]) statusObserver.observe(byId(id),{childList:true,subtree:true,characterData:true});
  reflectStatus();

function rand(seed){let s=seed;return ()=>((s=(1664525*s+1013904223)>>>0)/4294967296)}
function canvas(c,w,h){
 c.width=w*2;c.height=h*2;const g=c.getContext('2d');g.scale(2,2);return g
}
function grain(g,amount){
 let a=g.getImageData(0,0,g.canvas.width,g.canvas.height),d=a.data,n=rand(14)
 for(let j=0;j<d.length;j+=4){let v=(n()-.5)*amount;d[j]+=v;d[j+1]+=v;d[j+2]+=v}
 g.putImageData(a,0,0)
}

function fade(g,x,y,X,Y,colors){
 const l=g.createLinearGradient(x,y,X,Y);colors.forEach((col,i)=>l.addColorStop(i/(colors.length-1),col));return l
}
function art(c,k){
 let w=400,h=166,g=canvas(c,w,h)
 const pal=[['#e0edff','#b7d4ff','#2d6afd','#0c30ab','#95e7ff'],['#ffe9d9','#ffc999','#ff8037','#be4104','#fff2a6'],['#efeaff','#d2c1ff','#9762ff','#5624b9','#ffe1ff'],['#ddfff5','#9ae5d7','#00b199','#025b64','#d7ffee']][k]
 g.fillStyle=fade(g,0,0,w,h,pal.slice(0,2));g.fillRect(0,0,w,h)
 g.save();g.translate(222,89);g.rotate([-.36,.42,-.45,-.1][k])
 for(let j=0;j<146;j++){
  const t=j/145,theta=t*Math.PI*1.45
  const x=(t-.5)*[218,196,170,190][k],y=[Math.sin(6.28*t)*-39,0,Math.sin(t*9.42+1)*29,Math.cos(t*6.28)*54][k]
  let a=[.16+theta*.42,.4+.2*Math.cos(t*6.28),theta*.7,theta*.4][k]
  const r=[66+22*Math.cos(theta*2),73+17*Math.cos(12.56*t),65+17*Math.cos(12.56*t),55][k]
  g.save();g.translate(x,y);g.rotate(a)
  let grad=fade(g,-r,-r,r,r,[pal[4],pal[2],pal[3],pal[2],pal[4]])
  g.fillStyle=grad;g.beginPath()
  if(k===1){g.roundRect(-44,-r,88,r*2,17)}
  else if(k===2){g.roundRect(-r,-r,2*r,2*r,37)}
  else{g.ellipse(0,0,r*.62,r,0,0,Math.PI*2)}
  g.fill();g.strokeStyle=j%4===0?'#ffffffaa':'#ffffff40';g.lineWidth=.73;g.stroke();g.restore()
 }
 g.restore();grain(g,8)
}

  return {courses,remember,forget,sync,syncFigures,figures,panel,resetPanels,more,ask,questionContext,library,search,attach};
})();

