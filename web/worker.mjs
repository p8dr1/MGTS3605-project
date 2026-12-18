import {upgrade} from "./magpie-session.mjs";
import {canvasOAuth,oauthPath,sessionStore,CALLBACK} from "./canvas-oauth.mjs";
import {buildImport} from "./canvas-course.mjs";
import { DurableObject } from "cloudflare:workers";
import { seed, run } from "./generated/core.mjs";
import { tutor } from "./generated/tutor.mjs";
import demo from "./generated/demo.json";

import {VERSION} from "./generated/revision.mjs";
const days = 30, TTL = days * 86400;
const providers = new Map([
  ["deepseek", ["DeepSeek", "https://api.deepseek.com", "chat-completions"]],
  ["openai", ["OpenAI", "https://api.openai.com/v1", "responses"]],
  ["qwen", ["通义千问", "https://dashscope.aliyuncs.com/compatible-mode/v1", "chat-completions"]],
  ["anthropic", ["Anthropic", "https://api.anthropic.com", "anthropic-messages"]],
]);
const reply = (value, status=200) => Response.json(value,{status});
const error = (message, status=400) => reply({error:message},status);
const needsDesktop = "此操作需要桌面版。请使用桌面版的本机服务，凭据无需提交到本站。";

function configFrom(req) {
  const auth = req.headers.get("authorization") || "";
  if (/^Bearer sk-magpie-/i.test(auth)) throw Error("网关密钥仅用于浏览器直连。");
  if (!auth) return {key:"", model:"", models:{}, base:"", protocol:"chat-completions", name:"示范课"};
  const spec=providers.get(req.headers.get("x-study-provider"));
  const model=req.headers.get("x-study-model") || "";
  if(!spec || !/^[a-zA-Z0-9_.:/-]{1,120}$/.test(model) || !/^Bearer [!-~]{1,4096}$/.test(auth))
    throw Error("请核对所选供应商、模型名称和密钥。");
  const [name,base,protocol]=spec;
  return {name,base,protocol,key:auth.slice(7),model,models:{planner:model,writer:model,extractor:model}};
}
function status(config) {
  return reply({version:VERSION, cloud:true, mode:config.key?"live":"demo",model:config.model,modelProvider:config.name,
    modelProtocol:config.protocol,researchModels:config.models,apiConfigured:!!config.key,settingsRestartRequired:false,
    magpie:false,magpieBrowser:true,courseResearch:config.key?"planned-verified-search":"disabled",learningResearch:config.key?"continuous-evidence-grounded":"evidence-preview",
    searchProvider:config.key?(config.name==="DeepSeek"?"deepseek":"duckduckgo"):"disabled",
    pdfTextbook:"disabled",bailianConfigured:false,coursewareVisuals:{configured:false},pdfMaxBytes:0});
}
function security(response, api, cookie, page) {
  // Only the main study page can reach the loopback gateway.
  const connect=page ? " http://127.0.0.1:*/v1/models http://127.0.0.1:*/v1/chat/completions "+(page.protocol==="https:"?"wss://sjtuknow.hongxun1026.wang":"ws://127.0.0.1:*") : "";
  const out = new Response(response.body,response);
  for(const [key,value] of Object.entries({
    "Strict-Transport-Security":"max-age=31536000",
    "X-Content-Type-Options":"nosniff", "Referrer-Policy":"no-referrer", "X-Frame-Options":"DENY",
    "Content-Security-Policy":"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'"+connect+"; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    "X-SJTUKnow-Revision":VERSION.slice(0,7)
  })) out.headers.set(key,value);
  if(api || cookie)out.headers.set("Cache-Control","private, no-store");
  if(cookie)out.headers.append("Set-Cookie",cookie);
  return out;
}
export default {
  async fetch(req,env) {
    const url=new URL(req.url);
    if(url.hostname==="sjtuknow.hongxun1026.wang" && url.protocol==="http:"){
      url.protocol="https:";
      url.port="";
      return Response.redirect(url.href,308);
    }
    const api=url.pathname.startsWith("/api/");
    if(!api) {
      if(!["GET","HEAD"].includes(req.method)) return error("请求方法不支持",405);
      if(url.pathname==="/")url.pathname="/index.html";
      const main=url.pathname==="/index.html";
      const asset=security(await env.ASSETS.fetch(new Request(url,{method:req.method})),false,null,main?url:null);
      if(main || /\.(?:m?js|css)$/.test(url.pathname))asset.headers.set("Cache-Control","no-cache");
      return asset;
    }
    if(!["GET","POST","PATCH","DELETE"].includes(req.method)) return error("请求方法不支持",405);
    const origin=req.headers.get("origin");
    if (!(url.pathname===CALLBACK && req.method==="GET") && ((origin && origin!==url.origin) || (req.method!=="GET" && origin!==url.origin) || req.headers.get("sec-fetch-site")==="cross-site"))
      return error("只允许本站发起请求",403);
    if(url.pathname==="/api/health")return security(reply({ok:true,version:VERSION}),true);
    const secure=url.protocol==="https:", key=secure?"__Host-sjtuknow":"sjtuknowDev";
    const value=(req.headers.get("cookie")||"").split(/;\s*/).find(s=>s.startsWith(key+"="))?.slice(key.length+1);
    let id;
    if(value && /^[0-9a-f]{64}$/.test(value))try{id=env.ROOMS.idFromString(value);}catch{}
    if(url.pathname==="/api/magpie/session"){
      if(req.method!=="GET" || req.headers.get("upgrade")?.toLowerCase()!=="websocket")
        return error("需要 WebSocket 连接",426);
      if(!id || !origin || origin!==url.origin || url.search || req.headers.has("authorization") ||
         (req.headers.has("sec-fetch-site") && req.headers.get("sec-fetch-site")!=="same-origin"))
        return error("请在本站刷新后重新连接。",403);
      return env.ROOMS.get(id).fetch(req);
    }
    id??=env.ROOMS.newUniqueId();
    const cookie=key+"="+id.toString()+"; Path=/; HttpOnly; SameSite=Lax; Max-Age="+TTL+(secure?"; Secure":"");
    if(url.pathname.startsWith("/api/settings")) return security(error("网页版使用当前标签页的模型设置，不提供桌面配置接口。",403),true);
    if(Number(req.headers.get("content-length"))>512000) return error("请求内容过长",413);
    try {
      if(url.pathname==="/api/status")return security(status(configFrom(req)),true,cookie);
      if(oauthPath(url.pathname)){
        if(req.headers.has("authorization"))return security(error("请通过学校授权。",400),true);
        if(req.method==="POST" && (Number(req.headers.get("content-length"))>0 || (req.body && !req.headers.has("content-length")) ))return security(error("此操作无需提供任何凭据。"),true);
        if(url.pathname===CALLBACK && !value)return security(Response.redirect(url.origin+"/?canvas=expired",303),true);
        const r=await env.ROOMS.get(id).fetch(req);
        return security(r,true,cookie);
      }
      if(url.pathname.startsWith("/api/canvas/"))return security(req.method==="GET" ? demoCanvas(url.pathname.slice(12),url) : error(needsDesktop,409),true);
      if(!/^\/api\/(courses(?:\/|$)|history$|tasks(?:\/|$)|course-generation\/|research-plans$)/.test(url.pathname))
        return security(error("接口不存在",404),true);
      const room=env.ROOMS.get(id);
      return security(await room.fetch(req),true,cookie);
    }catch{return security(error("服务暂时不可用，请刷新后重试。",503),true);}
  }
};
function database(sql) {
  return {
    prepare(sqlText) {
      return {
        get:(...args)=>sql.exec(sqlText,...args).toArray()[0],
        all:(...args)=>sql.exec(sqlText,...args).toArray(),
        run:(...args)=>sql.exec(sqlText,...args)
      };
    }
  };
}
function demoCanvas(route,url){
  if(route==="calendar")return reply({courses:[],mode:"web"});
  if(route==="library")return reply({modelAvailable:false,modelLabel:"桌面模型",saved:[]});
  if(route==="assignment-analysis/demo") {
    const info = ({name,status,id,sections})=>({name,status,id,sectionCount:sections.length});
    return reply({assignment:demo.assignment,attachments:demo.attachments.map(info),materials:demo.materials.map(info),analysis:tutor(demo)});
  }
  if(route.startsWith("source/demo/")) {
    const file=demo.materials.find(m=>String(m.id)===decodeURIComponent(route.split("/")[2]));
    const section=file?.sections?.[Number(url.searchParams.get("section"))];
    if(section)return reply({...section,fileName:file.name,pdf:false});
  }
  return error(needsDesktop,409);
}
export class StudyRoom extends DurableObject {
  constructor(ctx,env) {
    super(ctx,env);
    this.activeSessions=0;
    this.progress=new Map();
    this.sql=ctx.storage.sql;
    this.db=database(this.sql);
    this.init();
  }
  init() {
    this.sql.exec("CREATE TABLE IF NOT EXISTS courses(id TEXT PRIMARY KEY,body TEXT NOT NULL,created TEXT)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,course TEXT,kind TEXT,detail TEXT,created TEXT)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,title TEXT,due TEXT,done INTEGER)");
    seed(this.db);
  }
  async alarm(){
    await this.ctx.storage.deleteAll();
    this.progress.clear();
    this.renewal=0;
    this.needsInit=true;
  }
  async fetch(req) {
    try {
      const url=new URL(req.url);
      const route=url.pathname.slice(5);
      if(this.needsInit){this.init();this.needsInit=false;}
      if(!this.renewal || Date.now()>this.renewal){
        await this.ctx.storage.setAlarm(Date.now()+TTL*1000);
        this.renewal=Date.now()+3600000;
      }
      if(oauthPath(url.pathname)){
        return await canvasOAuth(req,this.env,this.ctx.id.toString(),sessionStore(this.sql));
      }
      if(route==="magpie/session"){
        if(this.activeSessions>=4)return error("同时进行的订阅任务过多",429);
        const response=upgrade((path,input,browserCall)=>{
          const taskURL=new URL("/api"+path,url.origin);
          const config={name:"Magpie",key:"browser-only",base:"https://invalid.invalid",model:"subscription",models:{},browserCall};
          return this.execute({method:"POST"},taskURL,input,config);
        },()=>this.activeSessions--);
        this.activeSessions++;
        return response;
      }
      const config=configFrom(req);
      const b={};
      if(!["GET","DELETE"].includes(req.method)){
        if(!/^application\/json\b/i.test(req.headers.get("content-type")||""))return error("仅支持 JSON",415);
        const raw=await req.text();
        if(raw.length>256000)return error("内容过长",413);
        const input=JSON.parse(raw||"{}");
        if(!input || Array.isArray(input) || typeof input!=="object" || Object.hasOwn(input,"__proto__"))return error("参数格式不正确");
        Object.assign(b,input);
      }
      return await this.execute(req,url,b,config);
    }catch{return error("请求格式错误，请检查输入。");}
  }
  async execute(req,url,b,config) {
    try {
      const route=url.pathname.slice(5);
      if(/^courses\/[^/]+\/(pdf-jobs|pdf-documents|canvas-materials)$/.test(route)&&req.method==="GET")return reply([]);
      if(/\/(pdf-|visuals|canvas-materials)|\/units\/[^/]+\//.test(route) || b.draftId || b.versionIds?.length || b.documentIds?.length || b.documentId)
        return error(needsDesktop,409);
      if((route==="courses" || route==="research-plans") && req.method==="POST" && !config.key)
        return error("生成新主题需要先在右上角配置自己的模型，示范课和空白建课可直接使用。");
      if(route==="courses" && req.method==="POST" && !b.plan)return error("请先确认调研计划。");
      if(!config.key && /\/(deepen|regenerate|interrupt|practice)$/.test(route))return error("请先在右上角配置本次会话使用的模型。");
      if(!config.key && String(b.scope||"").startsWith("web"))return error("联网调研需要先配置模型。");
      if(req.method==="POST" && ["courses","courses/blank","courses/import-materials"].includes(route) && this.db.prepare("SELECT COUNT(*) AS count FROM courses").get().count>=40)
        return error("当前试用空间已达到 40 门课上限。");
      if(route==="courses/import-materials"){
        if(req.method!=="POST")return error("请用 POST 导入",405);
        const course=buildImport(b);
        this.db.prepare("INSERT INTO courses VALUES(?,?,?)").run(course.id,JSON.stringify(course),course.created);
        return reply({id:course.id,title:course.title,fileCount:course.units.length,lessonCount:course.units.flatMap(u=>u.lessons).length},201);
      }
      return await run({req,url,db:this.db,config,courseGenerationProgress:this.progress,b,
        pdfWorkflow:{listDocuments:()=>[],readyDocuments:()=>[],retrieveForLearning:async()=>({items:[]})},
        coursewareVisuals:{configured:()=>false,status:()=>({configured:false})},
        canvasMaterials:{list:()=>[]}});
    }catch(e){
      const msg=e instanceof SyntaxError?"请求格式错误":String(e.message||"");
      return error(/[\u4e00-\u9fff]/.test(msg)?msg.slice(0,220):"操作未完成，请检查输入或刷新后重试。",e.status>=400&&e.status<=599?e.status:400);
    }
  }
}
