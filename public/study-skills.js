"use strict";
window.StudySkills = (() => {
  const items=[
    ["auto","自动选择","sparkles","根据问题匹配技能",""],
    ["explain","概念精讲","book-open","核心概念 · 实例 · 误区","用一个直观例子讲清本讲的核心概念。"],
    ["review","考前速记","notebook-pen","必会知识 · 易混点 · 清单","请把本讲整理成一份 15 分钟考前复习清单。"],
    ["quiz","随堂自测","list-checks","两道短答题 · 答案 · 解析","围绕本讲的重点出两道短答题，答案与题目分开。"],
    ["diagnose","错因诊断","scan-search","核对思路 · 错因 · 变式",""]
  ];
  function open(){
    if (!currentLesson() || activeCourse?.readOnlySnapshot) return;
    const enabled = serverMode?.mode==="live";
    const lesson=currentLesson(), scope=el("researchScope");
    dialog(`<section class="skillsDialog">
      <h2>学习技能</h2><p>${escapeHTML(lesson.title)}</p>
      <div class="skillChoices">${items.map(([id,name,icon,description])=>`<button data-skill="${id}" aria-pressed="false"><i data-lucide="${icon}"></i><strong>${name}</strong><small>${description}</small></button>`).join("")}</div>
      <label for="skillQuestion">学习需求</label>
      <textarea id="skillQuestion" rows="3" maxlength="3600"></textarea>
      <div class="skillFoot"><span>范围 · ${escapeHTML(scope.selectedOptions[0].textContent)}</span><button id="skillRun">${enabled?"运行技能 →":"配置模型 →"}</button></div>
    </section>`);
    const input=el("skillQuestion"), draft=el("interruptInput").value.trim();
    let selected="auto", last="";
    const buttons=el("workModal").querySelectorAll("[data-skill]");
    input.value=draft;
    for(const button of buttons)button.onclick=()=>{
      selected=button.dataset.skill;
      for(const item of buttons)item.setAttribute("aria-pressed",String(item===button));
      const sample=items.find(item=>item[0]===selected)[4];
      if(!input.value.trim() || input.value===last)input.value=sample;
      last=sample;
      input.placeholder=selected==="diagnose"?"粘贴题目和你的解题过程…":"输入需求，例如“帮我整理本讲的考前重点”…";
    };
    buttons[0].click();
    el("skillRun").onclick=()=>{
      if(!enabled){el("workModal").close();openApiModal();return;}
      if(!input.value.trim()){input.focus();input.setCustomValidity("请填写学习需求");input.reportValidity();input.oninput=()=>input.setCustomValidity("");return;}
      if(currentLesson()!==lesson)return;
      el("interruptInput").value=input.value.trim();
      researchUiState.action="ask";researchUiState.context="";
      el("workModal").close();
      document.body.classList.add("sky-chat-open");
      handleInterruptSubmit(undefined,selected);
    };
    lucide.createIcons();
  }
  return {open};
})();
