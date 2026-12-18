"use strict";
const Planner = (() => {
  const el = id=>document.getElementById(id);
  function link(a) {
    const local = a.local !== false && a.imported !== false;
    if (local) return "/canvas.html?"+new URLSearchParams({course:a.course,assignment:a.id});
    return "https://oc.sjtu.edu.cn/courses/"+encodeURIComponent(a.course)+"/assignments/"+encodeURIComponent(a.id);
  }
  function watch(onChange) {
    const filter = el("filter"), status = el("status"), refresh = el("refresh");
    let loading = false, initial = true, last = 0, snapshot;
    const toggle=el("termSwitch");
    toggle.onclick=()=>{
      toggle.setAttribute("aria-checked",String(toggle.getAttribute("aria-checked")!=="true"));
      apply(true);
    };
    function scopeLink() {
      const back = el("back");
      const local = filter.selectedOptions[0]?.dataset.imported==="true";
      back.href=local?"/canvas.html?course="+encodeURIComponent(filter.value):"/";
      back.textContent=local?"← 课程目录":"← 返回首页";
    }
    filter.addEventListener("change",scopeLink);
    async function load(force=false) {
      if (loading) return;
      loading=true;refresh.disabled=true;refresh.textContent="同步中…";
      try {
        const response=await fetch("/api/canvas/calendar?all=1"+(force?"&refresh=1":""),{cache:"no-store"});
        if (!response.ok) throw Error();
        const [{currentSemester},data]=await Promise.all([import("./canvas-terms.js"),response.json()]);
        snapshot={...data,semester:currentSemester(data.courses)};
        apply(initial);
        initial=false;last=Date.now();toggle.disabled=false;
      } catch {status.textContent="暂时无法读取作业，点击刷新重试。";}
      finally {loading=false;refresh.disabled=false;refresh.textContent="刷新";}
    }
    function apply(reset){
        const {mode,syncedAt,semester}=snapshot;
        const selected=initial?new URLSearchParams(location.search).get("course"):filter.value;
        // A link from a past course should still open that course's own calendar.
        if(initial && selected && snapshot.courses.some(c=>c.id===selected) && !semester.courses.some(c=>c.id===selected))
          toggle.setAttribute("aria-checked","false");
        const current=toggle.getAttribute("aria-checked")==="true";
        const courses=current?semester.courses:snapshot.courses;
        if(selected && !courses.some(c=>c.id===selected)){
          const url=new URL(location.href);
          url.searchParams.delete("course");
          history.replaceState(null,"",url);
          reset=true;
        }
        filter.replaceChildren(new Option("全部课程",""),...courses.map(c=>{
          const opt=new Option(c.name+(c.known===false?" · 未同步":""),c.id);
          opt.dataset.imported=String(c.imported!==false);
          return opt;
        }));
        if (courses.some(c=>c.id===selected)) filter.value=selected;
        filter.disabled=!courses.length;
        scopeLink();
        const missed=courses.filter(c=>c.known===false);
        const note={
          web:"网页版仅提供演示课程。请在桌面版连接 Canvas 同步作业。",
          unbound:"尚未连接 Canvas，仅显示本地记录。",offline:"暂时无法连接 Canvas，仅显示本地记录。请检查网络或重新连接。",
          cached:"刷新失败，正在显示上次同步的作业。",live:""
        };
        status.textContent=note[mode] ?? "当前服务仅提供已导入课程。请重新启动新版桌面服务。";
        if (mode==="unbound"){
          const a=document.createElement("a");a.href="/?connect=canvas";a.textContent="连接 Canvas";status.append(a);
        }
        if (missed.length) {
          const info=document.createElement("details"), title=document.createElement("summary");
          title.textContent=missed.length+" 门课未能同步，可能缺少读取权限";
          info.append(title,missed.map(c=>c.name).join("、"));status.append(info);
        }
        if(current && !courses.length && snapshot.courses.length)
          status.append("未找到本学期的课程，关闭「仅本学期」可查看全部课程。");
        el("syncTime").textContent=(current?semester.label:"全部学期")+" · "+courses.length+" 门课程"+(syncedAt?" · "+new Date(syncedAt).toLocaleTimeString("zh-CN",{hour:"2-digit",minute:"2-digit"})+" 更新":"");
        onChange(courses,reset);
    }
    refresh.onclick=()=>load(true);
    // Recheck the binding after a user returns from another tab or browser history.
    document.addEventListener("visibilitychange",()=>{if(!document.hidden)last=0;});
    window.addEventListener("pageshow",e=>{if(e.persisted)last=0;});
    CanvasStatus.watch(()=>Date.now()-last>=180000 ? load():undefined);
  }
  return {watch,link};
})();
