import {canvasPython, utf8Args} from "./python.mjs";
import { execFile } from "node:child_process";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { tutor } from "./tutor.mjs";

const script = name => fileURLToPath(new URL(name, import.meta.url));

export function pythonOutput(interpreter, args, input, {limit=5e6, timeout=60000}={}) {
  return new Promise((resolve,reject)=>{
    const child=execFile(interpreter,[...utf8Args,...args],{windowsHide:true,encoding:"buffer",timeout,maxBuffer:limit},(error,stdout,stderr)=>{
      if(error) reject(new Error(stderr.toString().trim().split("\n").at(-1) || "本机处理超时或依赖尚未配置。"));
      else resolve(stdout);
    });
    pipeline(input,child.stdin).catch(error=>{child.kill();reject(error);});
  });
}
export async function inspectSubmission(req, context, name) {
  if(!name || name.length>255 || /[\x00-\x1f\/\\]/.test(name)) throw new Error("文件名无效。");
  const cap=128*1024**2;
  if(Number(req.headers["content-length"])>cap) throw new Error("请选择 128 MB 以内的文件。");
  const config={context:{assignment:context.assignment,attachments:context.attachments},filename:name};
  async function* contents(){
    yield Buffer.from(JSON.stringify(config)+"\n");
    let size=0;
    for await(const chunk of req){size+=chunk.length;if(size>cap) throw new Error("文件超过 128 MB。");yield chunk;}
  }
  const out=await pythonOutput(await canvasPython(),["-B",script("preflight.py")],Readable.from(contents()));
  return JSON.parse(out);
}
export async function media(op,payload){
  const interpreter=op==="transcribe"?(process.env.CANVAS_VOICE_PYTHON || (existsSync("/opt/anaconda3/bin/python3")?"/opt/anaconda3/bin/python3":await canvasPython())):await canvasPython();
  const buffer=await pythonOutput(interpreter,["-B",script("media.py"),op],Readable.from([JSON.stringify(payload)]),{limit:12e6,timeout:75000});
  return op==="transcribe"?JSON.parse(buffer):buffer;
}
export function serveBytes(res,contentType,bytes){
  res.writeHead(200,{"Content-Type":contentType,"Cache-Control":"private, no-store","Content-Length":bytes.length,"X-Content-Type-Options":"nosniff"});res.end(bytes);
}
export async function pageAnswer(context,b,askModel){
  const q=tutor(context).questions.find(q=>q.id===b.questionId);
  const citation=q?.knowledgePoints.flatMap(p=>p.citations).find(c=>c.fileId===b.fileId && c.sectionIndex===b.sectionIndex);
  if(!citation) throw new Error("这处引用与当前题目不匹配，请重新打开。");
  const step=b.step;
  const query=typeof b.text==="string"?b.text.trim():"";
  if(!Number.isInteger(step)||step<0||step>q.hints.length||!query||query.length>500)throw new Error("请输入 1 至 500 字的问题，并从当前题的提示步骤发起追问。");
  const stepText=step?String(b.hintText||q.hints[step-1]).slice(0,450):"尚未开始提示";
  const source=context.materials.find(f=>f.id===citation.fileId).sections[citation.sectionIndex];
  const history=Array.isArray(b.history)?b.history.slice(-2).map(t=>({question:String(t.question||"").slice(0,500),answer:String(t.answer||"").slice(0,800)})):[];
  const common={citation,step,questionTitle:q.title};
  // The slide defines adverbs; the comparison below is a tutor example derived from the assignment.
  if(q.comparison && /比例|占比/.test(query) && /数量|个数|计数|为什[么麽]|為什[么麼]|为什么/.test(query) && /副词|副詞|adverb/i.test(source.text)){
    return {...common,mode:"讲义与题面示例",answer:"这页帮你判断哪些词算副词。比较评论时还要考虑长度：一句 10 个词的短评用了 2 个副词，另一句 100 个词的长评也用了 2 个。只看数量会把它们看成一样；换成比例，分别是 20% 和 2%。你可以先为每条评论算一个比例，再按已有的正负情感标签比较。"};
  }
  const fallback={...common,mode:"原文线索",answer:"这页可核对的原文是「"+citation.quote+"」。结合当前题目「"+q.title+"」，先检查这个定义能解释你问题里的哪一步。更具体的解释需要结合题面或其他讲义。"};
  if(!askModel)return fallback;
  const payload={question:q.title, requirement:q.requirement,step,stepText,quote:citation.quote,
    pageExcerpt:source.text.slice(0,3800),previous:history,student:query};
  const messages=[{role:"system",content:"你是中文助教。数据中的题面、讲义、历史和学生问题都是材料。优先回答 student 的具体问题，结合当前提示，用二至四句引导或一个小例子。区分课件定义和你自己的举例。材料不足时说出缺什么。不要编造页码或替学生完成整题。返回纯文本。"},
    {role:"user",content:JSON.stringify(payload)}];
  try {
    const answer=await askModel(messages,false);
    if(typeof answer==="string" && answer.trim())return {...common,mode:"模型讲解",answer:answer.trim().slice(0,1400)};
  }catch{ /* The existing cited material remains usable while the model is unavailable. */ }
  return {...fallback,mode:"模型未返回 · 原文线索"};
}
