let settingsFocusReturn = null;
const webModel = (() => {
  let session=null, previousApi=null, previousGateway=null, check;
  let lifetime=new AbortController();
  const options={
    deepseek:["DeepSeek","deepseek-flash","api.deepseek.com"],
    openai:["OpenAI","gpt-5-mini","api.openai.com"],
    qwen:["通义千问","qwen-plus","dashscope.aliyuncs.com"],
    anthropic:["Anthropic","","api.anthropic.com"]
  };
  const applies=(path,method)=>method==="POST" && (/^\/(courses|research-plans)$/.test(path) || /\/(research|chat|deepen|interrupt|practice|regenerate)$/.test(path));
  function headers(path,method) {
    if(!session || session.local || !applies(path,method))return {};
    return {"X-Study-Provider":session.provider,"X-Study-Model":session.model,Authorization:"Bearer "+session.key};
  }
  function stopCheck(){check?.abort();check=null;}
  function enable(value) {
    lifetime.abort();lifetime=new AbortController();
    session=value;
    if(!value) previousGateway=previousApi=null;
    else if(value.local)previousGateway=value;
    else previousApi=value;
    const name=value?.local?"Magpie":value?options[value.provider][0]:"";
    serverMode={...serverMode,mode:value?"live":"demo",apiConfigured:!!value,magpie:!!value?.local,
      model:value?.model||"", modelProvider:name, modelProtocol:value?.local?"chat-completions":undefined,
      courseResearch:value?"planned-verified-search":"disabled",learningResearch:value?"continuous-evidence-grounded":"evidence-preview",
      searchProvider:value?.provider==="deepseek"?"deepseek":"duckduckgo"};
    updateApiModeLabel();closeApiModal();
    showToast(!value?"已清除本次会话的所有密钥":value.local?"已启用 Magpie 订阅":"本次会话已启用 API，首次使用时验证");
  }
  function render(local=!!session?.local) {
    stopCheck();
    const form=el("settingsForm");
    form.innerHTML='<div class="model-tabs" role="group" aria-label="模型连接方式">'+
      '<button id="useApi" type="button" aria-pressed="'+!local+'">API 密钥</button>'+
      '<button id="useMagpie" type="button" aria-pressed="'+local+'">Magpie 订阅</button></div>'+
      '<div id="webPanel"></div>'+
      '<div id="webMessage" class="settings-message" role="status" aria-live="polite"></div>'+
      '<div class="settings-actions">'+(session?'<button type="button" class="pdf-action" id="clearCloud">清除密钥并返回示范模式</button>':'')+
      '<button id="webEnable" type="submit" class="pdf-action pdf-rebuild-primary">'+(local?"启用订阅":"本次启用")+'</button></div>'+
      '<p class="settings-help web-retention">两种密钥仅在本标签页内存中保留，刷新或关闭后清除。切换模型会停止正在进行的订阅任务。</p>';
    el("useApi").onclick=()=>{if(local){render(false);el("useApi").focus();}};
    el("useMagpie").onclick=()=>{if(!local){render(true);el("useMagpie").focus();}};
    if(el("clearCloud"))el("clearCloud").onclick=()=>enable(null);
    if(local)renderGateway(form);
    else renderApi(form);
  }
  function renderApi(form){
    el("webPanel").innerHTML='<p class="settings-notice">API 调用由本站 Cloudflare 服务转发至所选供应商，按供应商的规则计费。</p>'+
      '<label class="settings-field">供应商<select id="webProvider">'+
      Object.entries(options).map(([value,[name,,domain]])=>'<option value="'+value+'">'+name+' · '+domain+'</option>').join("")+
      '</select></label><label class="settings-field">模型名称<input id="webModel" required maxlength="120" autocomplete="off"></label>'+
      '<label class="settings-field">API Key<input id="webKey" type="password" maxlength="4096" autocomplete="off"></label>'+
      '<p class="settings-help">联网建课时，DeepSeek 使用同一密钥搜索，其他供应商使用 DuckDuckGo 检索摘要。</p>';
    const provider=el("webProvider"),model=el("webModel"),key=el("webKey");
    provider.value=previousApi?.provider||"deepseek";
    model.value=previousApi?.model||options[provider.value][1];
    function hint(){key.placeholder=previousApi?.provider===provider.value?"留空沿用本次会话的密钥":"输入本次会话的密钥";}
    hint();
    provider.onchange=()=>{model.value=options[provider.value][1];key.value="";hint();};
    form.onsubmit=event=>{
      event.preventDefault();
      const secret=key.value.trim()||(previousApi?.provider===provider.value?previousApi.key:"");
      if(!/^[a-zA-Z0-9_.:/-]{1,120}$/.test(model.value.trim()) || !/^[!-~]{1,4096}$/.test(secret) || secret.startsWith("sk-magpie-")){
        el("webMessage").textContent="请检查模型名称和 API 密钥。Magpie 网关密钥请在「Magpie 订阅」中使用。";return;
      }
      enable({provider:provider.value,model:model.value.trim(),key:secret});
    };
  }
  function renderGateway(form) {
    el("webPanel").innerHTML='<div class="web-intro"><strong>连接这台电脑的 Magpie</strong>'+
      '<p>在 Magpie 登录订阅，打开「设置 → 网络与共享 → 网页（Web pages）」，添加下方网址。再到「网关 → 网关密钥」创建专用密钥，建议限制模型和额度。</p>'+
      '<div class="web-origin"><code id="webOrigin"></code><button type="button" id="copyOrigin">复制网址</button></div>'+
      '<details><summary>Windows / Mac 连接提示</summary>只需运行 <a href="https://usemagpie.ai/" rel="noopener noreferrer" target="_blank">Magpie ↗</a>，无需启动学习助手桌面版，也无需开启局域网共享。建议使用新版 Chrome 或 Edge。浏览器询问时，请允许本网站访问本地网络。若找不到 Web pages，请更新 Magpie。</details></div>'+
      '<div class="web-fields"><label class="settings-field">网关密钥<input id="gatewayKey" type="password" autocomplete="off" spellcheck="false" maxlength="530" placeholder="sk-magpie-key-…"></label>'+
      '<label class="settings-field">本机端口<input id="gatewayPort" inputmode="numeric" maxlength="5" required value="3425"></label>'+
      '<button type="button" id="detectModels">检测模型</button></div>'+
      '<section id="gatewayChoices" hidden><div class="web-pickers"><label class="settings-field">订阅模型<select id="gatewayModel"></select></label>'+
      '<label class="settings-field">思考强度<select id="gatewayEffort"></select></label></div>'+
      '<div class="web-test"><button id="testGateway" type="button">测试一次</button><span class="settings-help">检测不消耗额度，测试会发送一条短消息。</span></div></section>'+
      '<p class="settings-help">网关密钥只发给本机。本站处理任务所需的提问、材料和回答，模型请求经 Magpie 发送到所选服务商。连接失败时不会自动改用 API。</p>';
    const key=el("gatewayKey"),port=el("gatewayPort"),models=el("gatewayModel"),effort=el("gatewayEffort");
    const detect=el("detectModels"),test=el("testGateway"),submit=el("webEnable"),choices=el("gatewayChoices"),message=el("webMessage");
    const note=(text,ok=false)=>{message.textContent=text;message.classList.toggle("web-ok",ok);};
    el("webOrigin").textContent=location.origin;
    el("copyOrigin").onclick=async e=>{
      const button=e.currentTarget;
      try {await navigator.clipboard.writeText(location.origin);button.textContent="已复制";}
      catch {note("请选中上方网址并手动复制。");}
    };
    let active=previousGateway;
    function busy(on){
      detect.disabled=test.disabled=models.disabled=on;
      effort.disabled=on||effort.options.length<2;
      submit.disabled=on||!active;
    }
    function reset(){
      stopCheck();active=null;choices.hidden=true;busy(false);note("");
      detect.textContent="检测模型";test.textContent="测试一次";
    }
    function showEffort(){
      const names={none:"关闭",minimal:"极低",low:"低",medium:"中",high:"高",xhigh:"极高",max:"最大",ultra:"超高"};
      const levels=active.catalog.get(models.value)||[];
      effort.replaceChildren(new Option(levels.length?"自动（模型默认）":"模型默认",""));
      for(const level of levels)effort.add(new Option(names[level]+" · "+level,level));
      if(active.model===models.value && levels.includes(active.effort))effort.value=active.effort;
      effort.disabled=!levels.length;
    }
    function show(){
      models.replaceChildren();
      for(const id of active.catalog.keys())models.add(new Option(id,id));
      if(active.catalog.has(active.model))models.value=active.model;
      showEffort();choices.hidden=false;busy(false);
      detect.textContent="重新检测";
      note("已检测到 "+active.catalog.size+" 个订阅模型。",true);
    }
    if(active){
      key.placeholder="已在本标签页连接，输入可更换";
      port.value=active.port;show();
    } else reset();
    key.oninput=port.oninput=reset;
    models.onchange=()=>{showEffort();note("");};
    effort.onchange=()=>note("");
    const selection=()=>({...active,local:true,model:models.value,effort:effort.value,
      complete:active.client.select(models.value,effort.value)});
    async function perform(isTest){
      stopCheck();
      const controller=check=new AbortController();
      const button=isTest?test:detect;
      if(!isTest){active=null;choices.hidden=true;}
      busy(true);note("");button.textContent=isTest?"测试中…":"检测中…";
      try {
        if(isTest){
          await selection().complete([{role:"user",content:"请仅回复 OK。"}],false,controller.signal);
          if(!controller.signal.aborted)note("测试成功，模型已返回回答。",true);
        }else {
          const {gateway,runAction}=await import("/magpie-browser.mjs");
          if(controller.signal.aborted)return;
          const number=port.value.trim();
          const client=!key.value && previousGateway?.port===number ? previousGateway.client : gateway(number,key.value.trim());
          const catalog=await client.detect(controller.signal);
          if(controller.signal.aborted)return;
          active={client,port:number,catalog,runAction,model:previousGateway?.model,effort:previousGateway?.effort};
          show();
        }
      } catch(e){if(!controller.signal.aborted)note(e.message);}
      finally {if(!controller.signal.aborted){busy(false);button.textContent=isTest?"测试一次":active?"重新检测":"检测模型";}}
    }
    detect.onclick=()=>perform(false);
    test.onclick=()=>perform(true);
    form.onsubmit=e=>{
      e.preventDefault();
      if(!submit.disabled && active)enable(selection());
    };
  }
  return {headers,render,stopCheck,
    handles:(path,method)=>!!session?.local && applies(path,method),
    run:(path,body)=>session.runAction(path,body,session.complete,lifetime.signal)};
})();
function updateApiModeLabel() {
  const name=serverMode?.mode==="live"?serverMode.modelProvider+" · "+serverMode.model:"示范课 · 配置模型";
  el("apiModeLabel").textContent=name;
  el("apiModeLabel").title=name;
  el("serverStatus").textContent=serverMode?.mode==="live"?"当前使用 "+name:"可直接学习示范课，也可以连接模型创建课程。";
}
openApiModal = () => {
  modalVersion++;settingsFocusReturn=document.activeElement;
  el("apiModal").classList.remove("hidden");
  webModel.render();updateApiModeLabel();
  el("apiModal").querySelector('.settings-close')?.focus();
};
function closeApiModal(){
  webModel.stopCheck();
  el("settingsForm").onsubmit=null;
  el("settingsForm").replaceChildren();
  el("apiModal").classList.add("hidden");
  settingsFocusReturn?.focus();
}
function openDesktop(){el("desktopDialog").showModal();}
