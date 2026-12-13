const subscriptionSearchLabel="DuckDuckGo · 无结果时尝试维基百科";
// No model or search traffic until the learner explicitly picks an action.
function quickResearchPlan(title) {
  const objective=title.trim().slice(0,500);
  const first=objective.split(/[。！？；\n,，!?]|\.\s/)[0].trim();
  const subject=(first.split(/[：:]\s*/).at(-1) || first)
    .replace(/^(?:请)?(?:给我|帮我|带我|我想)?(?:学习|了解|讲解|介绍|学会|掌握|理解|解释)(?:一下)?/,"").trim();
  const terms=(subject||first||objective).split(/、|以及|(?<=[\u4e00-\u9fff])(?:和|与)(?=[\u4e00-\u9fff]{2})/).map(s=>s.trim().slice(0,90)).filter(Boolean);
  const steps=[...new Set(terms)].slice(0,3).map((query,i)=>({
    id:"q"+(i+1),goal:"核对「"+query+"」的定义和适用条件",query,category:"direct"
  }));
  return {plan:{objective,steps},searchProvider:subscriptionSearchLabel};
}

function addSubscriptionActions(title) {
  const group=el("confirmPlanBtn").parentElement;
  const action=(id,label,fn)=>{
    const button=document.createElement("button");
    button.type="button";button.id=id;
    button.className="plan-review-action border border-slate-300 text-slate-700 hover:bg-slate-100";
    button.textContent=label;
    button.addEventListener("click",fn);
    return button;
  };
  const refine=action("refinePlanBtn","AI 细化计划",async()=>{
    const modal=el("workModal"),version=modalVersion;
    const objective=el("researchPlanObjective").value.trim();
    if(!objective)return showToast("请填写学习目标");
    const controls=[...modal.querySelectorAll("input,textarea,select,button:not([aria-label])")].filter(x=>!x.disabled);
    controls.forEach(x=>x.disabled=true);
    refine.textContent="正在细化…";
    try {
      const result=await request("/research-plans","POST",{
        title:objective.slice(0,420)+"\n请覆盖核心概念，每个检索式只写一个简短术语，至少给出一个通用英文检索词。"
      });
      if(modal.open && modalVersion===version && refine.isConnected) {
        // Keep the learner's goal (including explicit length and example constraints).
        openResearchPlanEditor({...result.plan,objective},title,subscriptionSearchLabel);
      }
    } catch(e) {
      if(modal.open && modalVersion===version)showToast(e.message || "计划细化失败，已保留原计划");
    } finally {
      controls.forEach(x=>x.disabled=false);
      refine.textContent="AI 细化计划";
    }
  });
  group.insertBefore(refine,el("confirmPlanBtn"));
  group.append(action("modelOnlyBtn","仅用订阅模型生成",createCourseWithConfirmedPlan));
  group.nextElementSibling.textContent="AI 细化会用一次订阅请求按学习目标重拟检索方向。联网调研仅使用检索摘要，查无资料会停止。仅用订阅模型生成会跳过检索，不附来源。";
}
