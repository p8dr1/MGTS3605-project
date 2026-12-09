"use strict";
const CanvasStatus = {
  label(a, now=Date.now()) {
    if(a.submitted===true)return "已提交";
    const end=a.dueAt && Date.parse(a.dueAt.length===10?a.dueAt+"T23:59:59.999+08:00":a.dueAt);
    return end && now>end ? "已截止" : "";
  },
  state(a){return a.submitted===true?"submitted":a.submitted===false?"unsubmitted":"unknown";},
  text(a){return a.submitted===true?"已提交":a.submitted===false?"未提交":"提交状态待同步";},
  watch(refresh) {
    let busy=false;
    const run=async()=>{
      if(document.hidden || busy)return;
      busy=true;
      try {await refresh();} catch { /* Keep the saved submission state while offline. */ }
      finally {busy=false;}
    };
    document.addEventListener("visibilitychange",run);
    window.addEventListener("pageshow",e=>{if(e.persisted)run();});
    setInterval(run,60000);
    run();
  }
};
