import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { pageAnswer } from "./activities.mjs";

const demo=()=>JSON.parse(fs.readFileSync(new URL("./demo.json",import.meta.url)));
const turn=()=>({questionId:"q1",fileId:"example-slides",sectionIndex:0,step:1,hintText:"写出两个向量",text:"这一步为什么？"});
test("原页追问仅携带当前题、当前页与提示",async()=>{
  const result=await pageAnswer(demo(),turn(),async(messages,json)=>{
    const data=JSON.parse(messages[1].content);
    assert.equal(json,false);assert.equal(data.student,"这一步为什么？");assert.match(data.pageExcerpt,/余弦相似度/);
    assert.equal(data.step,1);assert.equal(data.stepText,"写出两个向量");assert.doesNotMatch(messages[1].content,/作者情绪/);
    return "先比较方向。";
  });
  assert.equal(result.answer,"先比较方向。");assert.equal(result.citation.fileName,"自编讲义 · 文本相似度");
});
test("换题或取消勾选后不接受上一题的来源",async()=>{
  await assert.rejects(()=>pageAnswer(demo(),{...turn(),questionId:"q2"},null),/不匹配/);
  const c=demo();c.materials[0].selected=false;
  await assert.rejects(()=>pageAnswer(c,turn(),null),/不匹配/);
});
test("模型不可用时保留出处与步骤",async()=>{
  const out=await pageAnswer(demo(),turn(),()=>{throw Error("offline");});
  assert.match(out.mode,/原文/);assert.ok(out.answer.includes(out.citation.quote));assert.equal(out.step,1);
});
test("两份练习包的结果分别是两项待补和四项已核对",()=>{
  for(const [name,missing] of [["草稿.zip",2],["林同学-12345678.zip",0]]){
    const raw=fs.readFileSync(new URL("../public/selfcheck-examples/"+name,import.meta.url));
    const input=Buffer.concat([Buffer.from(JSON.stringify({context:demo(),filename:name})+"\n"),raw]);
    const output=execFileSync(process.env.CANVAS_PYTHON||"python3",["-B",fileURLToPath(new URL("./preflight.py",import.meta.url))],{input});
    const rows=JSON.parse(output).items;
    assert.equal(rows.length,4);assert.equal(rows.filter(r=>r.status==="missing").length,missing);
    assert.ok(rows.every(r=>r.quote && r.origin));if(missing)assert.match(rows.find(r=>r.label.includes("必填")).detail,/第二组向量/);
  }
});
test("缺少指定 Notebook 的 ZIP 不会被标记为齐全",()=>{
  const c=demo();c.attachments[0].sections[0].text=c.attachments[0].sections[0].text.replace("练习.ipynb","另一份.ipynb");
  const filename="林同学-12345678.zip",raw=fs.readFileSync(new URL("../public/selfcheck-examples/"+filename,import.meta.url));
  const output=execFileSync(process.env.CANVAS_PYTHON||"python3",["-B",fileURLToPath(new URL("./preflight.py",import.meta.url))],{input:Buffer.concat([Buffer.from(JSON.stringify({context:c,filename})+"\n"),raw])});
  const rows=JSON.parse(output).items;
  assert.ok(rows.some(r=>r.label.includes("另一份.ipynb") && r.status==="missing"));
  assert.ok(rows.some(r=>r.label==="结果表" && r.status==="missing"));
});
