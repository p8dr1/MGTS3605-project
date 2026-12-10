import {canvasPython, utf8Args} from "./python.mjs";
import {receiveFile} from "./upload.mjs";
import {inspectSubmission, media, serveBytes, pageAnswer} from "./activities.mjs";
import {execFile} from "node:child_process";
import {createReadStream} from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {coach, tutor, normalizeContext} from "./tutor.mjs";

const assets = path.dirname(fileURLToPath(import.meta.url));
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export function canvasRoutes({data, llm, configured, body, send, saveCanvasCourse, binding, updateTracker, getCourse}) {
  const base = path.resolve(data,"canvas");
  const importing = new Map();
  const checking = new Map();
  const refreshed=new Map(), refreshing=new Map();
  const remoteFiles=files=>files.filter(f=>f.origin!=="local");
  const localFiles=files=>files.filter(f=>f.origin==="local");
  function baseWork(rows) {
    return (rows||[]).filter(row=>!row.local).map(({baseContextId,localCopy,uploadIds,...row})=>
      baseContextId===undefined ? row : {...row,contextId:baseContextId});
  }
  async function overlay(canvas,rows) {
    if(!localFiles(canvas.files).length)return rows;
    return bridge("local-work",{courseId:canvas.id,files:canvas.files,work:rows||[],term:canvas.term});
  }
  async function generate({updateSnapshot, work, ...canvas}, extras=[], localChange=false, readEvents=[]) {
    if(updateSnapshot && updateSnapshot.assignments===null && updateTracker.work("canvas-"+canvas.id)?.some(a=>!a.id.startsWith("file-")))
      throw new Error("Canvas 作业清单暂时不可用，已保留上次导入的课程。请稍后重新导入。");
    canvas.files=[...canvas.files,...extras];
    const generated = await bridge("lessons", {files:canvas.files.filter(f=>f.role!=="assignment")});
    work=await overlay(canvas,work);
    await analyzeAll(work);
    const course=saveCanvasCourse(canvas, generated, updateSnapshot, work, localChange, readEvents);
    if(updateSnapshot?.assignments)refreshed.set(canvas.id,Date.now());
    return course;
  }
  function courseJob(courseId, work) {
    const promise = work().finally(() => importing.delete(courseId));
    importing.set(courseId, promise);
    return promise;
  }
  function directory(course) {
    const {id,name,code,files} = course.canvas;
    const learning = course.canvasLearningSnapshot || { units: course.units, unavailable: course.canvasLearning?.unavailable || [] };
    return {structureVersion:course.structureVersion, updates:updateTracker.get(course.id,remoteFiles(files)), modelAvailable:modelAvailable(), modelLabel, canvas:{id,name,code,files:files.map(({id,name,origin,role}) => ({id,name,origin,role}))}, units: learning.units.map(u => ({
      id:u.id, lessonId:u.lessons[0]?.id, title:u.title, boards:u.lessons[0]?.slides?.length || 0, sourceFileId:u.sourceFileId,
      snapshotUrl:`?canvasSnapshot=1&lesson=${encodeURIComponent(u.lessons[0]?.id || u.id)}`,
      started:Boolean(course.study?.[u.id]), clipped:u.clipped
    })), unavailable:learning.unavailable || []};
  }
  const localModel = process.env.CANVAS_LOCAL_MODEL;
  const modelLabel = localModel ? "本机 "+localModel : "项目配置的模型";
  const modelAvailable = () => Boolean(localModel || configured());
  const teach = localModel ? async (messages, structured=true) => {
    const res = await fetch("http://127.0.0.1:11434/api/chat", {
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({model:localModel,messages,stream:false,
        ...(structured ? {format:{type:"object",properties:{hints:{type:"array",minItems:3,maxItems:3,items:{type:"string"}}},required:["hints"]}} : {}),
        options:{temperature:0.2,num_predict:450}}),signal:AbortSignal.timeout(90000)
    });
    if(!res.ok) throw new Error("本机模型不可用，请检查 Ollama 中是否已安装 "+localModel+"。");
    const out=await res.json();
    return structured ? JSON.parse(out.message.content) : out.message.content;
  } : llm;
  const bridge = async (operation,payload,slot=null) => {
    const interpreter = await canvasPython();
    return new Promise((resolve,reject)=>{
      const child = execFile(interpreter,[...utf8Args,path.join(assets,"source.py"),operation],{
        windowsHide:true,
        env:{...process.env,DATA_DIR:path.resolve(data),HYPERKNOW_CANVAS_SLOT:slot || ""},timeout:["import-course","append-files"].includes(operation)?1800000:["prepare","lessons","updates","local-work"].includes(operation)?600000:125000,maxBuffer:operation==="lessons"?64*1024**2:5e6
      },(err,stdout,stderr)=>{
        if(err) return reject(new Error(stderr.trim().split("\n").at(-1) || (err.code === "ENOENT"
          ? "找不到 Canvas 解释器，请检查运行包或 CANVAS_PYTHON 设置。"
          : err.killed ? "读取交大 Canvas 超时，请检查网络后重试。" : "本机 Canvas 客户端启动失败。")));
        try { resolve(JSON.parse(stdout)); } catch {reject(new Error("本机客户端返回格式错误。"));}
      });
      child.stdin.on("error",()=>{});
      child.stdin.end(JSON.stringify(payload));
    });
  };
  let liveRequests = 0;
  let changingBinding = false;
  async function readCanvas(operation, payload) {
    if (!binding.isBound()) throw Object.assign(new Error("请在首页「从Canvas导入」中连接 Canvas。"), {
      status:409, code:"CANVAS_UNBOUND"
    });
    if (changingBinding) throw Object.assign(new Error("正在更改 Canvas 绑定，请稍后重试。"), {status:409});
    liveRequests++;
    try { return await bridge(operation, payload, binding.slot()); }
    finally { liveRequests--; }
  }
  async function load(id) {
    if(id!=="demo" && !uuid.test(id??"")) throw new Error("作业上下文编号无效。");
    try {
      const raw=JSON.parse(await fs.readFile(id==="demo"?path.join(assets,"demo.json"):path.join(base,id+".json"),"utf8"));
      if (raw.autoPrepared) {
        const expand=async doc=>{
          if (!doc.documentKey) return doc;
          if(!uuid.test(doc.documentKey)) throw new Error("课件索引无效。");
          return JSON.parse(await fs.readFile(path.join(base,"documents",doc.documentKey+".json"),"utf8"));
        };
        raw.materials=await Promise.all(raw.materials.map(expand));
        raw.attachments=await Promise.all(raw.attachments.map(expand));
      }
      return normalizeContext(raw);
    }
    catch(e){if(e.code==="ENOENT") throw new Error("未找到这份作业。");throw e;}
  }
  async function assignmentAnalysis(id) {
    const cached=updateTracker.analysis(id);
    if(cached?.analysisRevision===2) return cached;
    const c=await load(id);
    const describe=({name,status,sections})=>({name,status,sectionCount:sections.length});
    const detail={analysisRevision:2, analysis:tutor(c), assignment:c.assignment, attachments:c.attachments.map(describe),
      materials:c.materials.map(describe)};
    if(id!=="demo") updateTracker.saveAnalysis(id,detail);
    return detail;
  }
  async function analyzeAll(work) {
    for(const row of work || []) if(row.contextId) await assignmentAnalysis(row.contextId);
  }
  function syncWork(course) {
    const courseId=course.canvas.id, id=course.id;
    if(!checking.has(courseId)){
      const job=readCanvas("updates",{courseId,term:course.canvas.term,importedFiles:remoteFiles(course.canvas.files),previous:baseWork(updateTracker.work(id))})
        .then(async ({updateSnapshot,work})=>{
          work=await overlay(course.canvas,work);
          await analyzeAll(work);
          const state=updateTracker.record(id,updateSnapshot,remoteFiles(course.canvas.files),work);
          refreshed.set(courseId,Date.now());
          return state;
        }).finally(()=>checking.delete(courseId));
      checking.set(courseId,job);
    }
    return checking.get(courseId);
  }
  async function refreshStatuses(courseId) {
    const id="canvas-"+courseId;
    if(!binding.isBound() || importing.has(courseId) || checking.has(courseId) || Date.now()-(refreshed.get(courseId)||0)<60000)
      return;
    if(!refreshing.has(courseId)){
      const lastRefresh=refreshed.get(courseId);
      const job=readCanvas("status",{courseId}).then(statuses=>{
        if(lastRefresh===refreshed.get(courseId) && !importing.has(courseId) && !checking.has(courseId)){
          updateTracker.setStatuses(id,statuses);
          refreshed.set(courseId,Date.now());
        }
      }).finally(()=>refreshing.delete(courseId));
      refreshing.set(courseId,job);
    }
    return refreshing.get(courseId);
  }
  function publicContext(context) {
    return {...context,materials:context.materials.map(({pdfKey,...f})=>f),attachments:context.attachments.map(({pdfKey,...f})=>f)};
  }
  return async function handle(req,res,url,port) {
    const origin = "http://"+req.headers.host;
    if (!["127.0.0.1:"+port,"localhost:"+port].includes(req.headers.host) ||
        (req.headers.origin && req.headers.origin!==origin) || req.headers["sec-fetch-site"]==="cross-site")
      return send(res,403,{error:"请从本机学习助手打开 Canvas。"});
    const [, , , action,id, fid] = url.pathname.split("/");
    if(req.method==="POST") {
      if(action==="upload"){
        if(req.headers["content-type"]!=="application/octet-stream")return send(res,415,{error:"请选择一个本地文件。"});
        if(!/^[1-9]\d{0,15}$/.test(id))return send(res,400,{error:"课程编号无效。"});
        const course=getCourse("canvas-"+id), role=url.searchParams.get("role")||"auto";
        if(!course.canvas || !["auto","assignment","material"].includes(role))return send(res,400,{error:"课程或文件类型无效。"});
        if(importing.has(id) || checking.has(id))return send(res,409,{error:"这门课正在处理文件，请稍后重试。"});
        const result=await courseJob(id,async()=>{
          const file=await receiveFile(req,base,id,(file,staged)=>bridge("identify-upload",{file,staged,role}));
          const old=course.canvas.files.find(f=>f.id===file.id);
          const work=updateTracker.work(course.id);
          const baseRows=baseWork(work??updateTracker.assignments(course.id));
          if(old?.cacheKey!==file.cacheKey || old.role!==file.role){
            const files=course.canvas.files.filter(f=>f.id!==file.id);
            await generate({...course.canvas,files:[...files,file],work:baseRows},[],true);
          }
          const assignments=updateTracker.work(course.id)||[];
          const target=assignments.find(a=>a.id==="file-"+file.id || a.uploadIds?.includes(file.id));
          return {name:file.name,role:file.role,assignmentId:file.role==="assignment"?target?.id:null,duplicate:old?.cacheKey===file.cacheKey && old.role===file.role};
        });
        return send(res,200,result);
      }
      if(action==="preflight"){
        if(req.headers["content-type"]!=="application/octet-stream") return send(res,415,{error:"请选择一个本地文件。"});
        return send(res,200,await inspectSubmission(req,await load(id),decodeURIComponent(req.headers["x-filename"]||"")));
      }
      if(!req.headers["content-type"]?.startsWith("application/json")) return send(res,415,{error:"需要 JSON 请求。"});
      const b=await body(req);
      if(action==="connect" || action==="disconnect"){
        if(changingBinding || liveRequests || importing.size || checking.size)
          return send(res,409,{error:"正在处理 Canvas 请求，请稍后重试。"});
        changingBinding=true;
        try {
          if(action==="disconnect"){
            const slot=binding.slot();
            if(binding.isBound() && slot) await bridge("forget",{},slot);
            binding.setBound(false);
            return send(res,200,{bound:false});
          }
          if(binding.isBound()) return send(res,409,{error:"当前已绑定。请重新打开课程列表，或先解除绑定再更换令牌。"});
          if(typeof b?.token!=="string" || !/^[!-~]{1,8000}$/.test(b.token))
            return send(res,400,{error:"请输入交大 Canvas API 访问令牌。"});
          const courses=await bridge("bind",{token:b.token},binding.reserveSlot());
          binding.setBound(true);
          return send(res,200,{bound:true,courses});
        } finally {changingBinding=false;}
      }
      if(action==="transcribe"){
        if(typeof b.audio!=="string" || b.audio.length>1500000) throw new Error("录音过长或格式无效。");
        return send(res,200,await media("transcribe",{audio:b.audio,vocabulary:String(b.vocabulary||"").slice(0,140)}));
      }
      if(action==="speak"){
        if(typeof b.text!=="string" || b.text.length>1500) throw new Error("朗读内容过长。");
        return serveBytes(res,"audio/wav",await media("speech",{text:b.text}));
      }
      if(action==="page-question")return send(res,200,await pageAnswer(await load(b.contextId),b,b.allowModel===true && modelAvailable()?teach:null));
      if(action==="import-course"){
        const courseId=String(b.courseId);
        if(!/^[1-9]\d{0,15}$/.test(courseId)) throw new Error("课程编号无效。");
        if(importing.has(courseId) || checking.has(courseId)) return send(res,409,{error:"这门课正在读取中，请稍候再导入。"});
        let prior=[];
        try {prior=getCourse("canvas-"+courseId).canvas.files;}catch(e){if(e.status!==404)throw e;}
        const course = await courseJob(courseId, async () => {
          const incoming=await readCanvas("import-course",b);
          const lessonIds=new Map(prior.filter(f=>f.lessonFileId).map(f=>[f.id,f.lessonFileId]));
          for(const f of incoming.files) if(lessonIds.has(f.id)) f.lessonFileId=lessonIds.get(f.id);
          return generate(incoming,localFiles(prior));
        });
        return send(res,200,{id:course.id,title:course.title,fileCount:course.canvas.files.length,lessonCount:course.units.length,assignmentCount:updateTracker.work(course.id)?.filter(a=>a.contextId).length ?? null});
      }
      if(["check-updates","read-updates","add-update-files","course-work","submission-status"].includes(action)){
        const courseId=String(b.courseId);
        if(!/^[1-9]\d{0,15}$/.test(courseId)) return send(res,400,{error:"课程编号无效。"});
        const id="canvas-"+courseId;
        const course=getCourse(id);
        if(!course.canvas) return send(res,404,{error:"未找到已导入课程。"});
        if(action==="add-update-files"){
          const byEvent=b.eventIds!==undefined;
          const keys=byEvent?b.eventIds:b.fileIds, pattern=byEvent?uuid:/^[1-9]\d{0,15}$/;
          if(!Array.isArray(keys) || !keys.length || !keys.every(key=>typeof key==="string" && pattern.test(key)))
            return send(res,400,{error:"请勾选要加入或更新的课件。"});
          if(importing.has(courseId) || checking.has(courseId))
            return send(res,409,{error:"这门课正在处理文件，请稍后重试。"});
          const existing=remoteFiles(course.canvas.files);
          const state=updateTracker.get(id,existing);
          const requested=new Set(keys);
          const selected=state.choices.filter(choice=>byEvent ? requested.has(choice.eventId) :
            !choice.previousId && requested.has(choice.fileId));
          const resolved=new Set(selected.map(c=>byEvent?c.eventId:c.fileId));
          if(!byEvent) for(const f of existing) resolved.add(f.id); // Older clients send additions by file ID.
          if([...requested].some(key=>!resolved.has(key)))
            return send(res,409,{error:"更新清单已变化，请重新检查后选择课件。"});
          let saved=course;
          if(selected.length){
            const events=new Map(state.pending.map(e=>[e.eventId,e]));
            const changes=selected.map(c=>({file:events.get(c.eventId).after,previousId:c.previousId}));
            saved=await courseJob(courseId,async()=>{
              const incoming=await readCanvas("append-files",{courseId,changes,importedFiles:existing,
                previous:baseWork(updateTracker.work(id)),term:course.canvas.term});
              return generate({...course.canvas,...incoming},localFiles(course.canvas.files),false,selected.flatMap(c=>c.events));
            });
          }
          const replacedCount=selected.filter(c=>c.previousId).length;
          return send(res,200,{addedCount:selected.length-replacedCount,replacedCount,directory:directory(saved)});
        }
        if(action==="submission-status"){
          await refreshStatuses(courseId);
          return send(res,200,{assignments:updateTracker.assignments(id)});
        }
        if(action==="read-updates"){
          if(!Array.isArray(b.events) || !b.events.every(key=>typeof key==="string" && uuid.test(key)))
            return send(res,400,{error:"更新记录编号无效。"});
          return send(res,200,updateTracker.acknowledge(id,b.events,remoteFiles(course.canvas.files)));
        }
        if(importing.has(courseId)) return send(res,409,{error:"正在导入课程，请在完成后检查更新。"});
        if(action==="course-work"){
          let message="";
          if(updateTracker.needsWork(id)){
            if(binding.isBound()){
              try { await syncWork(course); } catch(error) { message=error.message; }
            } else message="连接 Canvas 后即可补全这门课程的作业分析。";
          }
          if(!message && updateTracker.work(id)!==null && !updateTracker.hasAssignmentList(id))
            message="已显示从课件识别的作业。Canvas 作业清单暂时不可用，可点「检查更新」重试。";
          return send(res,200,{assignments:updateTracker.assignments(id),message});
        }
        return send(res,200,await syncWork(course));
      }
      if(action==="learning-course"){
        const courseId=String(b.courseId);
        if(!/^[1-9]\d{0,15}$/.test(courseId)) throw new Error("课程编号无效。");
        const job=importing.get(courseId);
        if(job) await job;
        const current=getCourse("canvas-"+courseId);
        const course=(current.canvasLearningSnapshot?.version===1 || (current.structureVersion!==2 && current.canvasLearning?.version===1)) ? current :
          await courseJob(courseId, () => generate(current.canvas));
        return send(res,200,directory(course));
      }
      if(action==="prepare") return send(res,200,await readCanvas("prepare",b));
      if(action==="tutor") return send(res,200,tutor(b.contextId?await load(b.contextId):b));
      if(action==="coach"){
        if(b.allowModel!==true || !modelAvailable()) throw new Error("请先配置模型，并确认发送本题片段。");
        return send(res,200,await coach(tutor(await load(b.contextId)),b.questionId,teach));
      }
    }
    if(req.method==="GET"){
      if(action==="calendar") return send(res,200,{courses:updateTracker.calendar()});
      if(action==="assignment-analysis") return send(res,200,await assignmentAnalysis(id));
      if(action==="binding") return send(res,200,{bound:binding.isBound()});
      if(action==="library"){
        let names;
        try {names=await fs.readdir(base);} catch(e){if(e.code!=="ENOENT") throw e;names=[];}
        const saved=[];
        for(const file of names.filter(n=>n.endsWith(".json") && uuid.test(n.slice(0,-5)))){
          const key=file.slice(0,-5), c=JSON.parse(await fs.readFile(path.join(base,file),"utf8"));
          if(c.autoPrepared) continue;
          saved.push({contextId:key,name:c.assignment.name,courseId:c.courseId, count:c.materials.length,created:(await fs.stat(path.join(base,file))).mtimeMs});
        }
        saved.sort((a,b)=>b.created-a.created);
        return send(res,200,{saved,modelAvailable:modelAvailable(),modelLabel});
      }
      if(action==="course-files"){
        const files=await readCanvas("course-files",{courseId:id});
        let selectedFileIds=null;
        try {selectedFileIds=getCourse("canvas-"+id).canvas.files.map(f=>f.id);}
        catch(e){if(e.status!==404)throw e;}
        return send(res,200,{files,selectedFileIds});
      }
      if(action==="material"){
        if(!/^[1-9]\d{0,15}$/.test(id)) throw new Error("课程编号无效。");
        const file=getCourse("canvas-"+id).canvas?.files.find(f=>f.id===fid);
        if(!file || !/^[0-9a-f]{64}\.[a-z0-9]{1,12}$/.test(file.cacheKey)) return send(res,404,{error:"这份文件没有导入本课程。"});
        const local=path.join(base,"files",file.cacheKey);
        const stat=await fs.stat(local);
        const pdf=file.cacheKey.endsWith(".pdf");
        res.writeHead(200,{"Content-Type":pdf?"application/pdf":"application/octet-stream","Content-Length":stat.size,
          "Content-Disposition":(pdf?"inline":"attachment")+"; filename*=UTF-8''"+encodeURIComponent(file.name).replace(/'/g,"%27"),
          "X-Content-Type-Options":"nosniff","Cache-Control":"private, no-store"});
        createReadStream(local).on("error",()=>res.destroy()).pipe(res);
        return;
      }
      if(action==="courses") return send(res,200,await readCanvas("courses",{}));
      if(action==="catalog") return send(res,200,await readCanvas("catalog",{courseId:id}));
      if(action==="context") return send(res,200,publicContext(await load(id)));
      if(action==="source"){
        const c=await load(id);
        const f=c.materials.find(f=>f.id===fid);
        const index=Number(url.searchParams.get("section"));
        const section=Number.isSafeInteger(index) && index>=0 && f?.sections[index];
        if(!section) return send(res,404,{error:"找不到引用位置。"});
        if(url.searchParams.get("format")==="preview" && /^[a-f0-9]{64}\.pdf$/.test(f.pdfKey??"") && Number.isInteger(section.page)){
          return serveBytes(res,"image/png",await media("preview",{path:path.join(base,"files",f.pdfKey),page:section.page}));
        }
        if(url.searchParams.get("format")==="pdf" && /^[a-f0-9]{64}\.pdf$/.test(f.pdfKey??"")){
          const file=path.join(base,"files",f.pdfKey);
          await fs.access(file);
          res.writeHead(200,{"Content-Type":"application/pdf","Content-Disposition":"inline","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"});
          createReadStream(file).on("error",()=>res.destroy()).pipe(res);
          return;
        }
        return send(res,200,{fileName:f.name, ...section, pdf:Boolean(f.pdfKey),url:f.url??null});
      }
    }
    return send(res,404,{error:"找不到此 Canvas 接口。"});
  };
}
