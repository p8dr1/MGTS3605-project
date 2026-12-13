// Only Canvas-issued OAuth grants. Never accept personal access tokens from a form or request header.
const CANVAS = 'https://oc.sjtu.edu.cn';
const APP = 'https://sjtuknow.hongxun1026.wang';
export const CALLBACK = '/api/canvas/oauth/callback';
const RETURN = APP + CALLBACK;
const SCOPES = 'url:GET|/api/v1/courses url:GET|/api/v1/courses/:course_id/files';
const COOKIE = '__Host-sjtuknow-canvas';
const MAX_FILE = 32 * 1024 * 1024;
const FILE_HOSTS = new Set(['oc.sjtu.edu.cn','s3.jcloud.sjtu.edu.cn','331a60d07b0a4ac5b121dba66bf2b863-files.s3.jcloud.sjtu.edu.cn']);
const ID = /^[1-9]\d{0,15}$/;
const enc = new TextEncoder();
const fail = (message, status=400) => {throw Object.assign(new Error(message),{public:true,status})};
const issue = (message,status=400)=>Response.json({error:message},{status});
const nonces = () => crypto.randomUUID();
const cookie = (value,age)=>COOKIE+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+age;
const setCookie = (r, value) => { r.headers.append('Set-Cookie',value);return r; };
const redirect = result=>new Response(null,{status:303,headers:{Location:APP+'/?canvas='+result}});
export const configured = env=>/^\d+$/.test(env.CANVAS_CLIENT_ID||'') && Boolean(env.CANVAS_CLIENT_SECRET);
export const oauthPath = path=>/^\/api\/canvas\/(?:binding|courses|course-files\/[1-9]\d{0,15}|file\/[1-9]\d{0,15}\/[1-9]\d{0,15}|oauth\/(?:start|callback|disconnect))$/.test(path);

async function sessionKey(env,room){
  const base=await crypto.subtle.importKey('raw',enc.encode(env.CANVAS_CLIENT_SECRET),'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:enc.encode(room),info:enc.encode('sjtuknow/canvas/session/v1')},
    base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function seal(key,payload){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const body=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,enc.encode(JSON.stringify(payload)));
  return btoa(String.fromCharCode(...iv,...new Uint8Array(body))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
}
async function unseal(key,req){
  try{
    const token=(req.headers.get('cookie')||'').split(/;\s*/).find(pair=>pair.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
    if(!token || token.length>3800)return null;
    const bytes=Uint8Array.from(atob(token.replaceAll('-','+').replaceAll('_','/')),v=>v.charCodeAt(0));
    const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12)},key,bytes.slice(12));
    const value=JSON.parse(new TextDecoder().decode(data));
    return value.exp>Date.now()?value:null;
  }catch{return null}
}
async function jsonResponse(response){
  if(!response.ok){
    if(response.status===401)fail('连接已过期，请重新授权。',401);
    if(response.status===403)fail('Canvas 未开放此项读取权限。',403);
    if(response.status===429)fail('Canvas 请求繁忙，请稍后再试。',429);
    fail('交大 Canvas 暂时无法访问，请稍后重试。',502);
  }
  if(!response.headers.get('content-type')?.includes('json'))fail('Canvas 未返回有效数据，请重新连接。',502);
  return response.json();
}
// Keep the host, API route and query structure fixed across pages.
async function list(fetcher,access,path){
  const results=[], base = CANVAS+'/api/v1/'+path;
  let page=1;
  for(;page<=20;page++){
    const url=new URL(base);
    url.searchParams.set('per_page','100');
    url.searchParams.set('page',String(page));
    if(path==='courses')url.searchParams.set('include[]','term');
    const response=await fetcher(url.href,{redirect:'error',headers:{Authorization:'Bearer '+access,Accept:'application/json'},signal:AbortSignal.timeout(16000)});
    const data=await jsonResponse(response);
    if(!Array.isArray(data))fail('课程或课件列表格式异常。',502);
    results.push(...data);
    if(!/rel\s*=\s*"?next\b/i.test(response.headers.get('link')||''))return results;
  }
  fail('课程或文件太多，请改用下载后导入。',413);
}
function safeCourse(c){
  return {id:String(c.id),name:String(c.name).slice(0,160),code:String(c.course_code||'').slice(0,180),
    term:c.term?{id:c.term.id,name:String(c.term.name||''),start_at:c.term.start_at,end_at:c.term.end_at}:null};
}
const readable = f=>f && ID.test(String(f.id)) && !(f.locked_for_user || f.hidden_for_user || f.locked || f.hidden);
async function download(fetcher,item){
  const size=Number(item.size);
  if(!Number.isSafeInteger(size)||size<1||size>MAX_FILE)fail('单份课件需小于等于 32 MB。',413);
  const u=new URL(item.url);
  if(u.origin!==CANVAS || !new RegExp('^/(?:courses/[0-9]+/)?files/'+item.id+'/download/?$').test(u.pathname))
    fail('此文件未提供可用的交大下载地址。',403);
  let url=u;
  for(let i=0;i<4;i++){
    if(url.protocol!=='https:'||!FILE_HOSTS.has(url.host)||url.username||url.password)fail('此下载地址不属于交大课件服务。',403);
    // File downloads never receive an Authorization header, cookies or the original request.
    const res=await fetcher(url.href,{redirect:'manual',signal:AbortSignal.timeout(30000)});
    if([301,302,303,307,308].includes(res.status)&&res.headers.get('location')){
      await res.body?.cancel();
      url=new URL(res.headers.get('location'),url);continue;
    }
    if(res.status!==200||!res.body||/html/i.test(res.headers.get('content-type')||''))fail('无法读取课件，请在 Canvas 中下载后导入。',502);
    let seen=0;
    const stream=res.body.pipeThrough(new TransformStream({
      transform(chunk,controller){
        seen+=chunk.byteLength;
        if(seen>size)throw Error('file size mismatch');
        controller.enqueue(chunk);
      },
      flush(){if(seen!==size)throw Error('incomplete file')}
    }));
    return new Response(stream,{headers:{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="material.bin"'}});
  }
  fail('课件下载跳转次数过多。',502);
}

// SQL only stores one-time challenges and a revocable session ID. No tokens or signed URLs in storage.
export function sessionStore(sql){
  sql.exec('CREATE TABLE IF NOT EXISTS canvas_auth (kind TEXT PRIMARY KEY, nonce TEXT NOT NULL, expires INTEGER NOT NULL)');
  return {
    put:(kind,nonce,expires)=>sql.exec('INSERT OR REPLACE INTO canvas_auth VALUES(?,?,?)',kind,nonce,expires),
    consume:(n)=>sql.exec("DELETE FROM canvas_auth WHERE kind='state' AND nonce=? AND expires>? RETURNING nonce",n,Date.now()).toArray().length===1,
    valid:(n)=>sql.exec("SELECT nonce FROM canvas_auth WHERE kind='grant' AND nonce=? AND expires>?",n,Date.now()).toArray().length===1,
    clear:()=>sql.exec('DELETE FROM canvas_auth')
  };
}

export async function canvasOAuth(req,env,room,store,fetcher=fetch){
  const url=new URL(req.url), path=url.pathname.slice(12);
  const callback=url.pathname===CALLBACK;
  if(!oauthPath(url.pathname))return issue('接口不存在',404);
  const post=['oauth/start','oauth/disconnect'].includes(path);
  if(req.method!==(post?'POST':'GET'))return issue('请求方法不支持',405);
  if(post && req.headers.get('origin')!==url.origin)return issue('仅限本站请求',403);
  if(!configured(env)||url.origin!==APP){
    if(callback)return redirect('unavailable');
    return path==='binding'?Response.json({available:false,bound:false}):issue('本站尚未获交大 Canvas 应用授权，请先导入下载的课件。',503);
  }
  try {
    if(path==='oauth/start'){
      const state=nonces();
      store.put('state',state,Date.now()+600000);
      const auth=new URL(CANVAS+'/login/oauth2/auth');
      auth.search=new URLSearchParams({client_id:env.CANVAS_CLIENT_ID,response_type:'code',redirect_uri:RETURN,scope:SCOPES,state}).toString();
      return Response.json({url:auth.href});
    }
    if(path==='oauth/disconnect'){
      store.clear();
      return setCookie(Response.json({bound:false}),cookie('',0));
    }
    const key=await sessionKey(env,room);
    if(callback){
      const state=url.searchParams.get('state')||'';
      if(state.length!==36||!store.consume(state))return redirect('expired');
      const code=url.searchParams.get('code');
      if(!code||code.length>4096||url.searchParams.has('error'))return redirect('cancel');
      const current=nonces();
      store.put('grant',current,Date.now()+60000);
      const response=await fetcher(CANVAS+'/login/oauth2/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(16000),
        headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},
        body:new URLSearchParams({client_id:env.CANVAS_CLIENT_ID,client_secret:env.CANVAS_CLIENT_SECRET,
          grant_type:'authorization_code',redirect_uri:RETURN,code}).toString()});
      const data=await jsonResponse(response);
      if(!/^[!-~]{1,2500}$/.test(data.access_token||''))return redirect('failed');
      const age=Math.min(3300,Math.floor(Number(data.expires_in??3600))-30);
      if(!(age>0))return redirect('expired');
      const exp=Date.now()+age*1000;
      const value=await seal(key,{id:current,access:data.access_token,exp});
      if(!store.valid(current))return redirect('expired');
      store.put('grant',current,exp);
      return setCookie(redirect('ready'),cookie(value,age));
    }
    const grant=await unseal(key,req);
    const bound=Boolean(grant && store.valid(grant.id));
    if(path==='binding')return Response.json({available:true,bound});
    if(!bound)return issue('连接已过期，请重新授权。',401);
    const rows=await list(fetcher,grant.access,path==='courses'?'courses':'courses/'+path.split('/')[1]+'/files');
    if(!store.valid(grant.id))return issue('连接已断开。',401);
    if(path==='courses')return Response.json(rows.filter(c=>c?.name && ID.test(String(c.id))).map(safeCourse));
    const visible=rows.filter(readable);
    if(path.startsWith('course-files/'))return Response.json(visible.map(f=>({id:String(f.id),name:String(f.display_name||f.filename||'').slice(0,240),size:Number(f.size)||0})));
    const item=visible.find(f=>String(f.id)===path.split('/')[2]);
    if(!item)return issue('所选课件已不可用，请重新选择。',404);
    return await download(fetcher,item);
  } catch(err){
    if(callback)return redirect('failed');
    if(err.public)return issue(err.message,err.status);
    return issue('连接交大 Canvas 失败，请稍后重试或用下载的课件导入。',502);
  }
}
