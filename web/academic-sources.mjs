import {htmlToText,readLimited} from "./generated/course-search-agent.mjs";
import {subjectsFor,termHints} from "./subject-terms.mjs";

// Only these editor-reviewed URLs can be opened. Never dereference search,
// model or browser supplied links. Extract fresh passages, not cached answers.
const accounting="https://openstax.org/books/principles-managerial-accounting/pages/";
const books=[
  {topics:["margin","breakEven"],siteName:"清华大学出版社",type:"textbook",title:"《管理会计》第 3 章 本量利分析 · 书内第 54 页",
   url:"https://www.tup.tsinghua.edu.cn/upload/books/yz/050599-01.pdf",
   sha256:"35a2493c6e033fabe8539269eb1a5f57997d331a37610374775f4f24c6aa9b0e",
   pages:[[9,"书内第 54 页 · 边际贡献法","营业利润＝单位边际贡献×销售量－固定成本。盈亏平衡点销售量＝固定成本÷单位边际贡献。"]]},
  {topics:["margin"],siteName:"OpenStax",type:"textbook",title:"《管理会计》§3.1 单位边际贡献与边际贡献率",
   url:accounting+"3-1-explain-contribution-margin-and-calculate-contribution-margin-per-unit-contribution-margin-ratio-and-total-contribution-margin",
   anchor:"Contribution margin is the amount",check:"variable cost per unit"},
  {topics:["breakEven"],siteName:"OpenStax",type:"textbook",title:"《管理会计》§3.2 保本销量与保本销售额",
   url:accounting+"3-2-calculate-a-break-even-point-in-units-and-dollars",
   anchor:"The break-even point is the dollar amount",check:"fixed costs"},
  {topics:["margin","breakEven"],siteName:"财政部",type:"guideline",title:"《管理会计应用指引》第 401、403 号 · 本量利分析与边际分析",
   url:"https://kjs.mof.gov.cn/zhengcefabu/201710/P020171019290297338815.pdf",
   // Indexed from the 2017 PDF, printed and PDF page numbers agree. A replacement
   // edition must be re-indexed before any formula can be attached to it.
   sha256:"41d49d1d3a640bbb846496ad966ce9c0099bd3e9e8f86599777621b22558edfb",
   pages:[[9,"第 401 号第二条","营业利润＝（单价－单位变动成本）×业务量－固定成本"],
          [10,"第 401 号第八条","盈亏平衡点的业务量＝固定成本÷（单价－单位变动成本）"],
          [20,"第 403 号第六条","单位边际贡献＝单价－单位变动成本"]]},
  {topics:["margin","breakEven"],siteName:"上海市财政局",type:"case",title:"《上海市医院成本管理暂行办法》本量利分析 · 医院场景示例（2014）",
   url:"https://czj.sh.gov.cn/zys_8908/zcfg_8983/zcfb_8985/shbz_9024/20140710/0017-156473.html",
   anchor:"研究分析医院结余为零的业务量",check:"保本点业务量＝固定成本",stop:" 保本点医疗收入＝固定成本",limit:170},
  {topics:["lp"],siteName:"Google OR-Tools",type:"manual",title:"线性规划 · 目标函数与可行区域",
   url:"https://developers.google.com/optimization/lp/lp_example?hl=zh-cn",anchor:"目标函数 3x",check:"可行区域",limit:160},
  {topics:["regression"],siteName:"NIST",type:"manual",title:"统计手册 §4.1.4.1 线性最小二乘回归",
   url:"https://www.itl.nist.gov/div898/handbook/pmd/section1/pmd141.htm",anchor:"Linear least squares regression is",check:"modeling method"},
  {topics:["regression"],siteName:"OpenIntro",type:"textbook",title:"《现代统计学导论》§24 线性回归推断",
   url:"https://openintro-ims.netlify.app/inf-model-slr",anchor:"In particular, we will use the least squares",check:"regression line"},
  {topics:["testing"],siteName:"NIST",type:"manual",title:"统计手册 §1.3.5 假设检验",
   url:"https://www.itl.nist.gov/div898/handbook/eda/section3/eda35.htm",anchor:"Thus hypothesis tests are",check:"alternative hypothesis"},
  {topics:["joins"],siteName:"PostgreSQL",type:"manual",title:"官方教程 §2.6 表连接",
   url:"https://www.postgresql.org/docs/current/tutorial-join.html",anchor:"What we want the query to do",check:"outer join",stop:"; city |"},
  {topics:["grouping"],siteName:"PostgreSQL",type:"manual",title:"官方教程 §2.7 聚合函数",
   url:"https://www.postgresql.org/docs/current/tutorial-agg.html",anchor:"Aggregates are also very useful",check:"GROUP BY"},
  {topics:["tokens"],siteName:"NLTK",type:"textbook",title:"《Python 自然语言处理》§3 分词",
   url:"https://www.nltk.org/book/ch03.html",anchor:"For some writing systems, tokenizing",check:"words"},
  {topics:["classification"],siteName:"NLTK",type:"textbook",title:"《Python 自然语言处理》§6 文本分类",
   url:"https://www.nltk.org/book/ch06.html",anchor:"Classification is the task of choosing",check:"class"},
];

async function readPassage(book) {
  const response=await fetch(book.url,{redirect:"error",signal:AbortSignal.timeout(8000),
    headers:{"User-Agent":"SJTUKnow/1.0 (https://sjtuknow.hongxun1026.wang)"}});
  const mime=response.headers.get("content-type")||"";
  if(!response.ok || !(book.pages?/application\/pdf/i:/text\/html/i).test(mime)){
    await response.body?.cancel();
    throw Error("来源不可用");
  }
  const bytes=await readLimited(response,book.pages?1450000:650000);
  if(book.pages) {
    const hash=await crypto.subtle.digest("SHA-256",bytes);
    if(Buffer.from(hash).toString("hex")!==book.sha256)throw Error("文件版本已变更");
    return book.pages.map(([p,section,text])=>"PDF 第 "+p+" 页 · "+section+"　"+text).join("\n");
  }
  const body=htmlToText(bytes.toString("utf8")).replace(/\s+/g," ");
  const start=body.toLowerCase().indexOf(book.anchor.toLowerCase());
  if(start<0)throw Error("未找到章节定位词");
  const sample=body.slice(start,start+(book.limit||620));
  if(!sample.toLowerCase().includes(book.check.toLowerCase())||sample.length<35)throw Error("章节原文不足");
  if(book.stop && sample.indexOf(book.stop)>35)return sample.split(book.stop)[0].trim();
  const end=Math.max(sample.lastIndexOf(". "),sample.lastIndexOf("。"),sample.lastIndexOf("！"));
  return (end>90?sample.slice(0,end+1):sample+"…").trim();
}

// Scoped to one course. Shared chapters are downloaded once even for concurrent queries.
export function academicIndex() {
  const cache=new Map(),metadata=new Map(),evidence=new WeakMap(),trace=[];
  async function lookup(query) {
    const topics=subjectsFor(query);
    const entries=books.filter(b=>b.topics.some(id=>topics.includes(id)));
    const hits=await Promise.all(entries.map(async book=>{
      if(!cache.has(book.url)){
        if(cache.size>=10)return null;
        cache.set(book.url,readPassage(book).catch(()=>null));
      }
      const snippet=await cache.get(book.url);
      if(!snippet)return null;
      if(!metadata.has(book.url))metadata.set(book.url,{
        materialType:book.type,siteName:book.siteName,queries:[],
        ...(book.pages?{pageNumbers:book.pages.map(p=>p[0]),editionSha256:book.sha256}:{})
      });
      const meta=metadata.get(book.url);
      meta.queries.push(query);
      const item={title:book.title,url:book.url,snippet};
      evidence.set(item,meta);
      return item;
    }));
    const results=hits.filter(Boolean);
    trace.push({query,equivalents:termHints(query),checked:entries.length,matched:results.length});
    return results;
  }
  return {lookup,evidence,trace};
}
