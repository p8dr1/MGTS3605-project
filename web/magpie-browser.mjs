// Runs in the user's tab only. No server-supplied URL, port, key, model or arbitrary request.
const known = /^(codex|claude|copilot|gemini|antigravity)\/[a-zA-Z0-9._:/+-]{1,180}$/;
const levels = new Set(["none","minimal","low","medium","high","xhigh","max","ultra"]);
export function subscriptions(data) {
  if (!Array.isArray(data?.data)) throw Error("接口没有返回 Magpie 模型清单，请核对端口。");
  const result = new Map();
  for (const entry of data.data) {
    if (typeof entry?.id !== "string" || !known.test(entry.id) || (entry.kind && entry.kind !== "chat")) continue;
    const efforts = [entry.reasoning_levels,entry.supported_reasoning_levels].flatMap(items =>
      Array.isArray(items) ? items.map(item => typeof item === "string" ? item : item?.effort) : []);
    result.set(entry.id, [...new Set(efforts.filter(item => levels.has(item)))]);
  }
  if (!result.size) throw Error("当前密钥没有可用的订阅模型。请在 Magpie 中启用订阅并检查密钥的模型范围。");
  return result;
}

export function gateway(port, key) {
  if (!/^\d{1,5}$/.test(String(port)) || Number(port)<1 || Number(port)>65535) throw Error("请核对 Magpie 网关端口。");
  if (!/^sk-magpie-key-[\x21-\x7e]{6,512}$/.test(key)) throw Error("请填写 Magpie 的网关密钥（sk-magpie-key- 开头）。");
  const base = "http://127.0.0.1:" + Number(port) + "/v1/";
  let available;
  async function local(body, signal) {
    const timeout = AbortSignal.timeout(body ? 240000 : 20000);
    const headers = {Authorization: "Bearer " + key};
    if (body) headers["Content-Type"]="application/json";
    let response, data;
    try {
      response = await fetch(base + (body ? "chat/completions" : "models"), {
        mode:"cors", credentials:"omit", redirect:"error", referrerPolicy:"no-referrer", cache:"no-store",
        method:body ? "POST" : "GET", headers, body:body ? JSON.stringify(body) : undefined,
        signal: signal ? AbortSignal.any([timeout,signal]) : timeout
      });
      if (response.ok) data=await response.json();
    } catch {
      if (signal?.aborted) throw Error("已取消本次订阅请求。");
      if (timeout.aborted) throw Error("Magpie 响应超时，请检查本机网关或降低思考强度。");
      throw Error("连接不到本机 Magpie。请检查端口、网页白名单和浏览器的本地网络权限。");
    }
    if (response.status===401 || response.status===403) throw Error("Magpie 拒绝访问，请检查网关密钥、允许的网站和模型权限。");
    if (response.status===429) throw Error("Magpie 额度不足或请求频繁，请检查订阅用量。");
    if (!response.ok || data?.error) throw Error("Magpie 请求失败，请检查网关中的订阅和模型状态。");
    return data;
  }
  return {
    async detect(signal) {
      available = subscriptions(await local(null,signal));
      return new Map([...available].map(([name,efforts])=>[name,efforts.slice()]));
    },
    select(model, effort="") {
      if (!available?.has(model) || (effort && !available.get(model).includes(effort))) throw Error("请先检测并选择可用的订阅模型和思考强度。");
      return async (messages,json=false,signal) => {
        if (!Array.isArray(messages) || !messages.length || messages.some(m=>!["user","system","assistant"].includes(m?.role) || typeof m.content!=="string"))
          throw Error("订阅请求的消息格式不正确。");
        const request={model,messages:messages.map(({role,content})=>({role,content}))};
        if (effort) request.reasoning_effort=effort;
        if (json) {
          request.messages.unshift({role:"system",content:"只返回一个有效 JSON 值，不使用 Markdown 围栏或额外说明。"});
          request.response_format={type:"json_object"};
        }
        const reply=await local(request,signal);
        const choice=reply?.choices?.[0], msg=choice?.message;
        if (!msg || msg.refusal || msg.tool_calls?.length || (choice.finish_reason && choice.finish_reason!=="stop") ||
            typeof msg.content!=="string" || !msg.content.trim() || msg.content.length>400000)
          throw Error("Magpie 返回的回答不完整，已停止本次操作。");
        // Never relay gateway metadata, reasoning traces or error bodies to the application.
        if (msg.content.includes(key)) throw Error("Magpie 的回答包含网关密钥，已拦截。");
        return msg.content;
      };
    }
  };
}

// A tab never serializes the session or accepts a network destination from a task.
export function runAction(path, body, complete, signal) {
  return new Promise((resolve,reject)=>{
    if(signal.aborted) return reject(Error("模型配置已切换。"));
    const socket=new WebSocket((location.protocol==="https:"?"wss://":"ws://")+location.host+"/api/magpie/session");
    const active=new AbortController();
    let count=0;
    const changed=()=>stop(Error("模型配置已切换，本次任务已停止。"));
    const timeout=setTimeout(()=>stop(Error("连接学习助手超时，请检查网络。")),20000);
    const lifetime=setTimeout(()=>stop(Error("本次任务超时，请重新尝试。")),13*60000);
    function stop(error,data) {
      if(active.signal.aborted)return;
      clearTimeout(timeout);clearTimeout(lifetime);
      signal.removeEventListener("abort",changed);
      active.abort();
      if(socket.readyState<2)socket.close();
      if(error)reject(error);
      else resolve(data);
    }
    signal.addEventListener("abort",changed,{once:true});
    socket.onopen=()=>{
      clearTimeout(timeout);
      socket.send(JSON.stringify({type:"start",path,body:body||{}}));
    };
    socket.onerror=socket.onclose=()=>stop(Error("订阅连接已断开，请检查网络并刷新网页。未切换到付费 API。"));
    socket.onmessage=async event=>{
      if(active.signal.aborted)return;
      try {
        const msg=JSON.parse(event.data);
        if(msg.type==="result") {
          if(!msg.ok) return stop(Error(msg.data?.error||"当前任务未完成。"));
          return stop(null,msg.data);
        }
        if(msg.type!=="call" || msg.id!==++count || count>16 || typeof msg.json!=="boolean")throw Error("订阅任务格式不正确。");
        const text=await complete(msg.messages,msg.json,active.signal);
        if(!active.signal.aborted)socket.send(JSON.stringify({type:"answer",id:msg.id,text}));
      } catch(e) {
        stop(e instanceof SyntaxError ? Error("未收到有效的任务内容。") : e);
      }
    };
  });
}
