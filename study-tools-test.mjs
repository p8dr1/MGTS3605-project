import test from "node:test";
import {DatabaseSync} from "node:sqlite";
import {createUpdateTracker} from "./canvas/updates.mjs";
import assert from "node:assert/strict";
import {createAgenda} from "./canvas/agenda.mjs";
import {planSkill} from "./learning-harness.mjs";
import {answerLearningQuestion} from "./research-agent.mjs";

test("an imported course routes only locally readable assignments to tutoring",()=>{
  const db=new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE courses(id TEXT PRIMARY KEY, body TEXT)");
    db.prepare("INSERT INTO courses VALUES(?,?)").run("canvas-11",JSON.stringify({title:"A"}));
    const tracker=createUpdateTracker(db);
    const work=[{id:"1",contextId:"available"},{id:"2"},{id:"3",locked:true,contextId:"stale"}];
    tracker.record("canvas-11",{files:[],assignments:[]},[],work);
    const assignments=tracker.calendar(true)[0].assignments;
    assert.deepEqual(assignments.map(a=>a.local),[true,false,false]);
    assert.ok(assignments.every(a=>!("contextId" in a)));
    assert.ok(!("local" in tracker.calendar()[0].assignments[0]));
  } finally { db.close(); }
});
const local = () => [{id:"11",name:"A",known:true,assignments:[
  {id:"1",submitted:false,local:true},{id:"2"},{id:"3",local:false},{id:"file-x",local:true}
]}];
const rows=[
  {id:"11",name:"A",known:true,assignments:[{id:"1",submitted:true},{id:"3"}]},
  {id:"12",name:"B",term:{id:5,name:"2026-2027 Fall"},code:"(2026-2027-1)",known:true,assignments:[{id:"1",submitted:null}]},
  {id:"13",name:"C",known:false,assignments:[]}
];
test("agenda includes unimported courses, keys assignments by course, preserves local uploads",async()=>{
  const agenda=createAgenda({local,bound:()=>true,read:async()=>rows});
  const {courses:[a,b,c]}=await agenda.snapshot();
  assert.deepEqual(a.assignments.map(i=>i.id),["1","3","file-x"]);
  assert.ok(a.assignments[0].submitted && a.assignments[0].local);
  assert.equal(a.assignments[1].local,false);
  assert.equal(b.imported,false);
  assert.equal(b.term.id,5);
  assert.equal(b.code,"(2026-2027-1)");
  assert.equal(b.assignments[0].local,false);
  assert.equal(c.known,false);
});
test("agenda deduplicates reads, expires and drops cached results on disconnect",async()=>{
  let n=0,online=true,t=0;
  const agenda=createAgenda({local,bound:()=>online,now:()=>t,read:async()=>{
    if (++n>1)throw Error("offline");
    return rows;
  }});
  await Promise.all([agenda.snapshot(),agenda.snapshot()]);
  await agenda.snapshot();
  assert.equal(n,1);
  t+=180000;
  assert.equal((await agenda.snapshot()).mode,"cached");
  online=false;
  assert.equal((await agenda.snapshot()).courses.length,1);
  online=true;
  assert.equal((await agenda.snapshot()).mode,"offline");
});
const request={course:{id:"course",title:"数学",units:[{title:"函数",lessons:[{id:"one",title:"一次函数",
  slides:[{title:"斜率",bullets:["斜率决定直线的方向。"],narration:"斜率为正时，函数单调递增。"}]}]}]},
  lesson:"one",scope:"course",question:"考前复习",skill:"auto"};
const reply=(id="E1",skill="review")=>({
  sections:planSkill(skill,"").sections.map(title=>({title,text:"斜率为正则递增。",evidenceIds:[id]})),
  claims:[{status:"supported",text:"斜率为正则递增。",evidenceIds:[id]}],gaps:[]
});
test("automatic routing, explicit overrides and closed skill registry",()=>{
  for(const [q,id] of [["错因","diagnose"],["出题","quiz"],["期末","review"],["函数","explain"]])
    assert.equal(planSkill("auto",q).id,id);
  assert.equal(planSkill("review","出题").id,"review");
  assert.throws(()=>planSkill("constructor",""));
  assert.equal(planSkill(undefined,""),null);
});
test("skill receives retrieved material, corrects invalid citation once and returns trace",async()=>{
  let calls=0;
  const session=await answerLearningQuestion({...request,llm:{writer:async(messages,json)=>{
    assert.ok(json);
    assert.match(messages.at(-1).content,/斜率/);
    return ++calls===1?reply("E999"):reply();
  }}});
  assert.equal(calls,2);
  assert.equal(session.research.skill.id,"review");
  assert.match(session.answer,/复习清单/);
  assert.doesNotMatch(session.answer,/E999/);
  assert.equal(session.research.webSearchAttempted,false);
  assert.ok(session.research.operations.some(o=>o.type==="skill" && o.status==="partial"));
});
test("malformed quizzes fail after one repair, network failures are never retried",async()=>{
  let calls=0;
  await assert.rejects(answerLearningQuestion({...request,skill:"quiz",llm:{writer:async()=>{
    calls++;return reply("E1","quiz");
  }}}),/校验失败/);
  assert.equal(calls,2);
  await assert.rejects(answerLearningQuestion({...request,llm:{writer:async()=>{
    calls++;throw Error("offline");
  }}}),/offline/);
  assert.equal(calls,3);
});
