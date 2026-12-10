import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {tutor,coach} from "./tutor.mjs";
const demo=()=>JSON.parse(readFileSync(new URL("./demo.json",import.meta.url)));
test("每条引用都能在对应文档、章节中逐字找到",()=>{
  const c=demo(), r=tutor(c);
  assert.equal(r.questions.length,2);assert.equal(r.deliverables.length,1);
  const point=r.questions[0].knowledgePoints[0];assert.equal(point.name,"余弦相似度");
  const ref=point.citations[0], f=c.materials.find(f=>f.id===ref.fileId), section=f.sections[ref.sectionIndex];
  assert.equal(ref.locator,section.locator);assert.ok(section.text.includes(ref.quote));assert.equal(ref.page,null);
  assert.deepEqual(r.questions[1].knowledgePoints.flatMap(p=>p.citations),[]);
});
test("取消的文件和作业附件均不能冒充已选讲义的证据",()=>{
  const c=demo();c.materials[0].selected=false;
  c.attachments[0].sections[0].text+=" 余弦相似度。";
  const r=tutor(c);assert.equal(r.materialCount,0);assert.ok(r.questions.every(q=>q.knowledgePoints.every(p=>!p.citations.length)));
});
test("只有附件名称时说明资料缺失",()=>{
  const c=demo();c.assignment.body="hw.zip";c.attachments=[{id:"a",name:"hw.zip",status:"未选取",sections:[]}];
  const r=tutor(c);assert.equal(r.questions.length,0);assert.match(r.warnings.join(" "),/hw.zip/);
});
test("重名文件仍以文件 ID 区分",()=>{
  const c=demo();c.materials.unshift({id:"other",name:c.materials[0].name,sections:[{locator:"第一节",text:"苹果与香蕉"}]});
  const ref=tutor(c).questions[0].knowledgePoints[0].citations[0];
  assert.equal(ref.fileId,"example-slides");
});
test("模型收到本题依据，返回值不能改写引用",async()=>{
  const r=tutor(demo()), before=JSON.stringify(r);
  const hints=await coach(r,"q1",async messages=>{
    const input=JSON.parse(messages[1].content);
    assert.ok(input.evidence[0].quotes.length);assert.doesNotMatch(messages[1].content,/作者情绪/);
    return {hints:["写出两个向量","比较方向","核对结果"],citations:["编的页码"]};
  });assert.equal(hints.hints.length,3);assert.equal(JSON.stringify(r),before);
  await assert.rejects(()=>coach(r,"q1",async()=>({hints:[]})));
});

test("把情感比例误作比较指标时回到题面提示",async()=>{
  const c=demo();c.assignment.body="Q1. 副词的比例与情感正负的关系\n请比较情感为正或为负的评论的副词比例。";
  const result=tutor(c);
  const answer=await coach(result,"q1",async()=>({hints:["标注副词","计算情感正负的比例","进行比较"]}));
  assert.equal(answer.mode,"checked-fallback");assert.match(answer.hints[2],/按数据已有的正负标签/);
  const unsupported=await coach(result,"q1",async()=>({hints:["比较副词比例","给评论分组","使用卡方检验"]}));
  assert.equal(unsupported.mode,"checked-fallback");
});

test("Word 作业的跨段题干与续页归属于同一题",()=>{
  const c=demo();c.assignment.body="作业见附件";
  c.attachments=[{id:"homework",name:"作业.docx",sections:[
    {locator:"第 1 段",text:"第1题 样本估计"},{locator:"第 2 段",text:"(1)计算样本均值。"},
    {locator:"第 8 段",text:"第1题 样本估计(续)"},{locator:"第 9 段",text:"(2)比较两组结果。"},
    {locator:"第 10 段",text:"第2题 回归模型"}
  ]}];
  const result=tutor(c);
  assert.equal(result.questions.length,2);
  assert.match(result.questions[0].requirement,/计算样本均值。\n\(2\)比较两组结果/);
  assert.doesNotMatch(result.questions[1].requirement,/计算样本均值/);
});

test("逐题概括关联本题的情境与各小问，忽略空白表格和提交时间",()=>{
  const c=demo();c.attachments=[];
  c.assignment.body=[
    "第1题 产能选择","纺织厂准备比较两项扩产方案。","要求:",
    "(1)计算两种方案的产量。","产量：________","(2)判断应选择哪个方案并解释原因。",
    "第2题 定价","书店计划开展优惠活动。","请比较两种定价方法。","提交截止：周五。"
  ].join("\n");
  const r=tutor(c);
  assert.match(r.questions[0].overview.situation,/纺织厂/);
  assert.equal(r.questions[0].overview.asks.length,2);
  assert.match(r.questions[0].overview.asks.join(" "),/选择哪个方案/);
  assert.doesNotMatch(JSON.stringify(r.questions[0].overview),/____|书店/);
  assert.match(r.questions[1].overview.asks.join(" "),/定价方法/);
  assert.deepEqual(r.deliverables,[]);
});

test("提交说明可出现在题内或独立段落，只有明确提交物才进入交什么",()=>{
  const c=demo();c.attachments=[];
  c.assignment.body="Q1. 比较两段文字。\n解释两者的区别。提交一份 PDF 报告。\n提交材料：\n结果表.xlsx";
  const r=tutor(c);
  assert.deepEqual(r.deliverables,["提交一份 PDF 报告。","结果表.xlsx"]);
  assert.match(r.questions[0].overview.asks.join(""),/区别/);
  assert.doesNotMatch(JSON.stringify(r.questions[0].overview),/PDF|结果表/);
});
