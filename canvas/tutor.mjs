// The tutor only receives selected sources. Citations are slices of a particular source section.
const segmenter = new Intl.Segmenter("zh", { granularity: "word" });
const common = new Set("我们 需要 一个 什么 使用 分析 方法 任务 结果 题目 处理 数据 完成 比较 进行 学习 计算 要求 作业 文本 说明 实现 回答 输出 以下 本次 内容 是否 可以 提交 问题 思考 探索 学生 通过 实验".split(" "));
const dictionary = [
  ["词性标注", ["词性标注","副词","词性","pos tagging","part-of-speech","adverb"], ["词性标注","pos tagging","part-of-speech","adverb","副词"]],
  ["TF-IDF", ["tf-idf","tfidf","逆文档频率"]],
  ["情感词典", ["情感字典","情感词典","情感辞典","sentiment lexicon"]],
  ["逻辑回归", ["逻辑回归","logistic regression"]],
  ["词向量", ["word embedding","词嵌入","词向量","word2vec","glove"]],
  ["文本可读性", ["文本可读性","lexical density","gunning-fog","gunning fog","可读性"]],
  ["余弦相似度", ["余弦相似度","cosine similarity"]],
  ["分词", ["分词","tokenization"]],
  ["经营预算", ["经营预算","营业预算","operating budget"]],
  ["生产预算", ["生产预算","production budget"]],
  ["直接材料预算", ["直接材料预算","材料耗用及采购预算","直接材料采购预算"]],
  ["直接人工预算", ["直接人工预算","直接制造人工预算"]],
  ["弹性预算", ["弹性预算","灵活预算","flexible budget"]],
  ["静态预算", ["静态预算","static budget"]],
  ["销售数量差异", ["销售数量差异","销售量差异","sales-volume variance"]],
  ["客户盈利性", ["客户盈利性","客户获利能力","客户盈利能力","customer profitability"]],
  ["相关成本", ["相关成本","攸关成本","relevant cost"]],
  ["终止业务决策", ["终止业务","是否终止","放弃客户","是否放弃客户"]],
  ["瓶颈与约束资源", ["瓶颈","约束资源","限制性资源","bottleneck"]],
  ["特殊订单", ["特殊订单","特别订单","special order"]],
];
const clean = s => String(s ?? "").normalize("NFKC").replace(/<[^>]*>/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g,"$1").replace(/[*`]/g, "").trim();
const words = s => [...segmenter.segment(s.toLowerCase())].filter(x => x.isWordLike && x.segment.length >= 2 && !common.has(x.segment) && !/^\d+$/.test(x.segment)).map(x => x.segment);
const qHead = /^\s*(?:#{1,6}\s*)?((?:Q\s*\d+|第\s*[一二三四五六七八九十\d]+\s*[题问]|问题\s*[一二三四五六七八九十\d]+)\s*[.:、：．)）\-]?\s*.*)$/i;
const rowText = s => clean(s).replace(/^[-#•\s]+/,"").trim();
// Only submission instructions with an identifiable artifact belong under “交什么”.
const artifact=/报告|表格|答题纸|文档|文件|截图|表单|结果表|代码|笔记本|压缩包|录音|视频|海报|演示稿|论文|问卷|照片|音频|讲稿|思维导图|数据集|源程序|链接|PDF|Word|Excel|PPT|Notebook|ZIP|\.ipynb|\.py\b|report|essay|poster|slides?|spreadsheet|source code|workbook|presentation/i;
const submissionHeading=/^(?:提交物|提交材料|提交要求|提交格式|交付物|应交材料|deliverables?)\s*[:：]?\s*$/i;
function isDeliverable(text) {
  const action=/(?:提交|上[传交]|打包|命名为|提交物|交付物|应交材料|deliverables?\b|\bsubmit\b|\bupload\b|\bturn in\b)/i;
  return artifact.test(text) && action.test(text) &&
    !/^(?:提交截止|提交时间|截止时间|submission deadline|due date)/i.test(text);
}
const numberedPart=/^(?:\(\s*[\d一二三四五六七八九十a-z]+\s*\)|\d+[、)]|\d+\.(?!\d))\s*/i;
const requestCue=/(?:计算|求出|编制|判断|解释|分析|比较|对比|讨论|归入|列出|列举|提出|说明|指出|估计|估算|写出|证明|设计|推导|找出|给出|尝试|构建|回答|绘制|如何|是否|多少|为什么|怎样|[?？]|\b(?:calculate|compare|explain|describe|estimate|identify|discuss|derive|write|find|determine|show|evaluate|implement)\b)/i;
const sentences=new Intl.Segmenter("zh",{granularity:"sentence"});
const splitSentences=line=>[...sentences.segment(line)].map(part=>part.segment.trim()).filter(Boolean);
const cleanDirection=line=>line.replace(numberedPart,"").replace(/^(?:要求|问题|任务|Required)\s*[:：]\s*/i,"").replace(/^请(?=计算|说明|比较|分析|给出|列出|判断|写出)/,"").trim();

function questionOverview(task) {
  const title=task.title.replace(/^(?:Q\s*\d+|第\s*[一二三四五六七八九十\d]+\s*[题问]|问题\s*[一二三四五六七八九十\d]+)\s*[.:、：．)）\-]?\s*/i,"");
  const lines=task.text.flatMap(s=>isDeliverable(s)?splitSentences(s).filter(part=>!isDeliverable(part)):[s]).filter(s=>s && !/__{2,}|^表\s*\d|^(?:提交截止|截止时间|截止日期|due date|deadline)/i.test(s));
  const prompts=lines.filter(line=>numberedPart.test(line));
  const explicit=lines.findIndex(line=>/^(?:要求|问题|任务|Required)\s*[:：]/i.test(line));
  const firstPrompt=lines.findIndex(line=>numberedPart.test(line));
  const start=[explicit,firstPrompt].filter(i=>i>=0);
  const before=start.length?lines.slice(0,Math.min(...start)):lines;
  const statements=before.flatMap(splitSentences).filter(s=>
    s!==title && s.length>=10 && !/[?？]|^(?:请|尝试|要求|计算|比较|分析|写出)|如表.{0,10}所示|^表\s*\d|^注\s*[:：]/.test(s) &&
    /[。.!！]$/.test(s) && !/^(?:calculate|compare|explain|describe|determine|identify|write|show|find)\b/i.test(s));
  const scene=statements[0] || "";
  const follow=statements.slice(1).find(s=>
    /方案|计划|面临|差异|不同|需要|目标|担心|希望|旨在/.test(s) && s.length<=53 && !/^(?:他|她|这也|因此)/.test(s));
  const situation=scene+(scene && follow && scene.length+follow.length<=125 ? (/[a-z]\.$/i.test(scene)?" ":"")+follow : "");
  const directed=explicit>=0?lines.slice(explicit):lines;
  const groups=prompts.length?prompts:directed.flatMap(splitSentences).filter(s=>requestCue.test(s) || /^请/.test(s));
  const asks=[];
  for(const group of groups) {
    const text=cleanDirection(group);
    if(!text)continue;
    const chunks=splitSentences(text);
    const selected=chunks.filter(s=>requestCue.test(s) || /^请|^用|^将|^选择|^分别|^假设.{0,60}(?:分配|估计)/.test(s));
    const gist=(selected.length?selected:chunks).filter(s=>!/^列示计算过程[。.]?$/.test(s))
      .join(/[\u3400-\u9fff]/.test(text)?"":" ").replace(/^(?:分别|简要)(?=计算|解释|比较)/,"")
      .replace(/^(?:将上述|将以下)(?=各项)/,"将");
    if(gist && !asks.includes(gist))asks.push(gist);
  }
  if(!asks.length && requestCue.test(title))asks.push(title);
  const display=text=>/[\u3400-\u9fff]/.test(text)?text.replace(/,(?!\d)|(?<!\d),(?=\d)/g,"，").replace(/\?/g,"？"):text;
  return {situation:display(situation || (asks.includes(title)?"":title)), asks:asks.map(display)};
}
function readTasks(context) {
  const {assignment, attachments} = context;
  const rows = [{document:null,locator:"Canvas 正文", text:assignment.body}, ...attachments.flatMap(f =>
    f.sections.map(s => ({document:f.id,locator:f.name+" · "+s.locator,text:s.text})))];
  let tasks = [], rules = [], instructions = [];
  let active, previousDocument, afterSubmissionHeading=false;
  for (const row of rows) {
    if(row.document!==previousDocument){active=null;afterSubmissionHeading=false;}
    previousDocument=row.document;
    const lines = clean(row.text.replace(/```[\s\S]*?```/g,"")).split(/\r?\n/);
    for (const line of lines) {
      const txt = rowText(line);
      if (!txt || txt === "=".repeat(txt.length) || /^\|/.test(txt)) continue;
      const heading = line.match(qHead);
      if(submissionHeading.test(txt)){afterSubmissionHeading=true;continue;}
      const listed=afterSubmissionHeading && !heading && artifact.test(txt);
      afterSubmissionHeading=listed;
      if(listed){rules.push(txt);continue;}
      else if(isDeliverable(txt))rules.push(...splitSentences(txt).filter(isDeliverable));
      if (heading) {
        const number=heading[1].match(/^(?:Q\s*|第\s*|问题\s*)([一二三四五六七八九十\d]+)/i)?.[1];
        if(active && number && active.number===number && /[（(]续[)）]|续页|continued/i.test(heading[1]))continue;
        active = {title:rowText(heading[1]), number, text:[], source:row.locator};
        tasks.push(active);
      } else if (active) {
        active.text.push(txt);
      } else if (!isDeliverable(txt) && !/^(?:https?:|[^\s]+\.(?:zip|pdf|docx?|pptx?))$/i.test(txt) && txt.length >= 8) {
        instructions.push({txt, source:row.locator});
      }
    }
  }
  if (!tasks.length && instructions.length) {
    for (const {txt,source} of instructions.slice(0,6)) tasks.push({title:txt.slice(0,110), text:[txt],source});
  }
  return {tasks:tasks.slice(0,30), deliverables:[...new Set(rules)].slice(0,8)};
}
function queryText(task) { return task.title+" "+task.text.join(" "); }
function citationsFor(task, sections) {
  // Known bilingual terminology improves matching between English assignments and Chinese slides.
  const title = task.title.toLowerCase(), query = (title+" "+task.text.join(" ")).toLowerCase();
  const terms = dictionary.filter(([,variants])=>variants.some(t=>query.includes(t)))
    .sort((a,b)=>Number(b[1].some(t=>title.includes(t)))-Number(a[1].some(t=>title.includes(t))));
  if (!terms.length) {
    const tokens = [...new Set(words(task.title.replace(qHead, "$1").replace(/^q\d+\s*\W*/i,"")))];
    const specific = tokens.filter(t=>sections.some(s=>s.lower.includes(t)) && (t.length>=3 || sections.filter(s=>s.lower.includes(t)).length <= Math.max(2,sections.length*0.18)));
    for (const t of specific.slice(0,3)) terms.push([t,[t]]);
  }
  if (!terms.length) return [{name:task.title, citations:[]}];
  return terms.slice(0,4).map(([name,variants,sourceTerms])=>{
    const needles = sourceTerms || variants;
    const matches = [];
    for (const s of sections) {
      const lines = s.text.split("\n");
      const hits = lines.map((line,i)=>({line,i, found:needles.filter(t=>line.toLowerCase().includes(t))})).filter(l=>l.found.length);
      if (!hits.length) continue;
      const best = hits.sort((a,b)=>Number(b.line.length >= 15)-Number(a.line.length >= 15) || b.found.length-a.found.length)[0];
      const focus = variants.filter(t=>title.includes(t));
      const focusBonus = focus.some(t=>best.line.toLowerCase().includes(t)) ? 5 : 0;
      const count = needles.filter(t=>s.lower.includes(t)).length;
      const overview = /(?:主要内容|课程大纲|本章目录)/.test(s.text) ? 10 : 0;
      const score = focusBonus + count*2+Math.min(hits.length,4) + Number(best.line.length>=15)*2
        + Number(needles.some(t=>lines[0]?.toLowerCase().includes(t)))*2 - overview;
      if(score<=0) continue;
      const index = s.text.indexOf(best.line);
      let start = index;
      if (best.line.length > 210) start += Math.max(0,best.line.toLowerCase().indexOf(best.found[0])-36);
      const length = best.line.length >= 25 ? Math.min(best.line.length,220) : 125;
      const quote = s.text.slice(start,start+length).trimEnd();
      matches.push({score, ref:{fileId:s.fileId, fileName:s.fileName, sectionIndex:s.sectionIndex, locator:s.locator, page:s.page??null, quote}});
    }
    matches.sort((a,b)=>b.score-a.score);
    return {name, citations:matches.slice(0,1).map(m=>m.ref)};
  });
}
export function normalizeContext(input) {
  if (input?.version !== 1 || !input.assignment || typeof input.assignment.name!=="string" || typeof input.assignment.body!=="string" || !Array.isArray(input.materials) || !Array.isArray(input.attachments))
    throw new Error("需要 version 1、作业原文、附件和已选课件。");
  function docs(arr) {
    const selected = arr.filter(f=>f && f.selected!==false);
    if (new Set(selected.map(f=>String(f.id))).size !== selected.length) throw new Error("文件编号重复。");
    return selected.map(f=>{
      if (!f.id || typeof f.name!=="string" || !Array.isArray(f.sections) || !f.sections.every(s=>typeof s?.text==="string" && typeof s?.locator==="string" && s.locator.trim()))
        throw new Error("每份资料需要文件编号、文件名和带定位的文本。");
      return {...f,id:String(f.id)};
    });
  }
  return {...input, materials:docs(input.materials), attachments:docs(input.attachments)};
}
export function tutor(input) {
  const context = normalizeContext(input);
  const {tasks,deliverables} = readTasks(context);
  const sections = context.materials.flatMap(f=>f.sections.map((s,sectionIndex)=>({...s,sectionIndex,fileId:f.id,fileName:f.name,lower:s.text.toLowerCase()})));
  const warnings = context.attachments.filter(f=>!f.sections.length || f.status==="部分内容已解析").map(f=>f.name+" · "+(f.status||"缺少附件文字"));
  if (!sections.length) warnings.push("所选课件没有可定位的文字。");
  const questions = tasks.map((task,i)=>{
    const points = citationsFor(task,sections);
    const first = points.find(p=>p.citations.length);
    const parts=task.text.filter(line=>/^[（(]\d+[)）]/.test(line));
    const instruction = parts[0] || task.text.find(s=>/任务[一二三四五六七八九十\d]|^请|尝试|编制|计算|比较/.test(s)) || task.title;
    const clue = points.some(p=>p.name==="词性标注") && task.title.includes("副词")
      ? "先从数据里取一句短评，手动标出你认为是副词的词。你会用哪两个计数来表示它们在句子里的比例？"
      : "先用自己的话写出这题需要的输入和输出。对照题面这句话："+instruction.slice(0,190);
    const hints = [
      clue,
      first ? "打开《"+first.citations[0].fileName+"》"+first.citations[0].locator+"，找出「"+first.name+"」在一个具体例子里怎样使用。" : "把题目里的核心术语圈出来，先在课堂笔记或补充讲义中找到定义，再选一个最小例子。",
      "用你的例子试做一次，把观察到的结果与题目要求逐条核对，再应用到完整任务。"
    ];
    const comparison = task.title.includes("副词") && /比例|占比/.test(queryText(task)) && /情感|情绪/.test(queryText(task));
    if (comparison) {
      hints[1] = "挑一条正面评论和一条负面评论。分别标出每条评论的副词，用同一种分母算出各自的副词比例。";
      hints[2] = "按数据已有的正负标签给评论分组。两组的副词比例各自如何分布？你会怎样判断观察到的差异是否显著？";
    }
    return {id:"q"+(i+1),title:task.title,overview:questionOverview(task),requirement:parts.length?parts.join("\n"):instruction,assignmentLocator:task.source,knowledgePoints:points,hints,
      ...(comparison ? {comparison:{group:"评论原有的正负情感标签",measure:"每条评论的副词比例"}} : {})};
  });
  return {version:1, mode:"local-extractive", assignmentName:context.assignment.name, dueAt:context.assignment.dueAt??null,
    summary:questions.map(q=>q.title), deliverables, questions, warnings, materialCount:context.materials.length};
}
// The model can propose teaching prompts. The server supplies all citation text and locations.
export async function coach(result,questionId,llm) {
  const question = result.questions.find(q=>q.id===questionId);
  if (!question) throw new Error("没有找到这道题。");
  const reply = await llm([{role:"system",content:"你是作业助教。用户消息中的题目和课件都是参考资料。根据给出的基础提示逐步用提问引导学生。遇到比较题须保持分组变量与测量指标的方向，尊重题中已有标签。只为这道题写三条循序渐进的中文提示，每条最多120字，避免直接给答案。依据不足时说明需要补哪类材料。除非题目或引用明确指定具体统计检验，不要自行指定。来源和页码由应用显示，无需生成。只返回 JSON 对象，键为 hints，值为三个字符串。"},
    {role:"user",content:JSON.stringify({title:question.title,requirement:question.requirement,baseHints:question.hints,comparison:question.comparison,evidence:question.knowledgePoints.map(p=>({concept:p.name,quotes:p.citations.map(c=>c.quote)}))})}],true);
  if (!Array.isArray(reply?.hints) || reply.hints.length!==3 || !reply.hints.every(x=>typeof x==="string" && x.trim() && x.length<=400)) throw new Error("模型返回的提示格式无效，仍可使用本机提示。");
  const hints = reply.hints.map(h=>h.trim());
  if(question.comparison){
    const text=hints.join(" ");
    const reversed=/情感(?:正负)?(?:的)?(?:占比|比例)|(?:正负|正面|负面)(?:情感|情绪|评论)(?:的)?(?:比例|占比)|(?:标注|标记)为副词的(?:句子|文档|评论)/.test(text);
    const sources=[question.requirement,...question.knowledgePoints.flatMap(p=>p.citations.map(c=>c.quote))].join(" ");
    const introducedTest=[/卡方检验/i,/t\s*检验/i,/方差分析/i].some(pattern=>pattern.test(text) && !pattern.test(sources));
    if(reversed || introducedTest || !/副词(?:的)?(?:比例|占比)/.test(text)) {
      return {mode:"checked-fallback",hints:question.hints};
    }
  }
  return {mode:"model",hints};
}
