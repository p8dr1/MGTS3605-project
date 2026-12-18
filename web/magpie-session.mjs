// One WebSocket per action. Only the initiating tab answers calls for this action.
// No shared queue, model credentials, configurable URLs or cross-room identifiers.
const action = /^\/(?:courses|research-plans|courses\/[a-zA-Z0-9_-]{1,128}\/(?:research|chat|deepen|interrupt|practice|regenerate))$/;
const fail = message => Response.json({error:message},{status:400});
export function upgrade(execute, onRelease) {
  const [client,socket]=Object.values(new WebSocketPair());
  socket.accept();
  let started=false, closed=false, sequence=0;
  const waiting=new Map();
  const startTimer=setTimeout(()=>finish(fail("等待学习请求超时。")),15000);
  const lifetime=setTimeout(()=>finish(fail("学习任务超时，请重新尝试。")),12*60000);
  function release() {
    if(closed)return;
    closed=true;
    onRelease();
    clearTimeout(startTimer);
    clearTimeout(lifetime);
    for(const {reject} of waiting.values()) reject(Error("本次订阅连接已结束。"));
    waiting.clear();
  }
  function finish(response) {
    if(closed)return;
    release();
    if(!response || socket.readyState!==1)return;
    response.json().then(data=>socket.send(JSON.stringify({type:"result",ok:response.ok,data})))
      .catch(()=>{}).finally(()=>socket.close(1000,"done"));
  }
  function call(messages,json=false) {
    if(closed || sequence>=16)throw Error("会话已结束或达到本次任务的调用上限。");
    const id=++sequence;
    return new Promise((resolve,reject)=>{
      waiting.set(id,{resolve,reject,json});
      socket.send(JSON.stringify({type:"call",id,messages,json}));
    });
  }
  socket.addEventListener("close",release);
  socket.addEventListener("error",release);
  socket.addEventListener("message",async event=>{
    if(closed)return;
    try {
      if(typeof event.data!=="string" || event.data.length>(started?850000:256000)) throw Error();
      const msg=JSON.parse(event.data);
      if(!started) {
        if(msg.type!=="start" || typeof msg.path!=="string" || !action.test(msg.path) ||
           !msg.body || Array.isArray(msg.body) || typeof msg.body!=="object" || Object.hasOwn(msg.body,"__proto__")) throw Error();
        started=true;
        clearTimeout(startTimer);
        const response=await execute(msg.path,msg.body,call);
        finish(response);
        return;
      }
      const pending=waiting.get(msg.id);
      if(msg.type!=="answer" || !pending || typeof msg.text!=="string" || !msg.text.trim() || msg.text.length>400000) throw Error();
      waiting.delete(msg.id);
      if(!pending.json) return pending.resolve(msg.text);
      try { pending.resolve(JSON.parse(msg.text.trim().replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,""))); }
      catch { pending.reject(Error("订阅模型没有返回有效 JSON，请重试或切换模型。")); }
    } catch {
      finish(fail("订阅任务格式不正确或已失效，请重新尝试。"));
    }
  });
  return new Response(null,{status:101,webSocket:client});
}
