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
