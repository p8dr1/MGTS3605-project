import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createUpdateTracker, diffSnapshot} from "./updates.mjs";

const file = (id,name,folderId="5") => ({id,name,folderId,size:100,updatedAt:"2026-12-08T08:00:00Z"});
const old = file("1","讲义.pdf");
const assignment = {id:"7",name:"计算题",dueAt:"2026-12-15T08:00:00Z"};

test("比较课件身份、同名不同目录、重复文件、仅版本变化和实际截止时刻",() => {
  const other = file("9",old.name,"8");
  const sameName = {...old,id:"3"};
  const added = file("4","案例.pptx");
  const previous = {files:[old,other],assignments:[assignment]};
  const next = {files:[sameName,added,{...other,updatedAt:"2026-12-08T09:00:00Z"}],
    assignments:[{...assignment,dueAt:"2026-12-15T16:00:00+08:00"}]};
  const changes = diffSnapshot(previous,next);
  assert.deepEqual(changes.map(c=>c.kind), ["replaced","added","updated"]);
  assert.equal(changes[0].before.id,"1");
  assert.equal(changes[0].after.id,"3");
  assert.deepEqual(diffSnapshot({files:[other],assignments:[]},{files:[sameName],assignments:[]}).map(c=>c.kind),["added"]);
  assert.deepEqual(diffSnapshot({files:[old,{...old,id:"6"}],assignments:[]},{files:[sameName],assignments:[]}).map(c=>c.kind),["added"]);
  assert.equal(diffSnapshot(previous,{...previous,files:[{...old,size:120},other]})[0].kind,"replaced");
  for (const [from,to] of [[null,assignment.dueAt],[assignment.dueAt,null],[assignment.dueAt,"2026-12-16T12:00:00Z"]]){
    const changes = diffSnapshot({files:[],assignments:[{...assignment,dueAt:from}]},{files:[],assignments:[{...assignment,dueAt:to}]});
    assert.deepEqual(changes.map(c=>[c.kind,c.before.dueAt,c.after.dueAt]),[["rescheduled",from,to]]);
  }
});

test("旧导入补录基线，重复检查、重新打开和多窗口已读均保留未读变化",() => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE courses(id TEXT PRIMARY KEY); INSERT INTO courses VALUES ('c'),('d')");
  const tracker = createUpdateTracker(db);
  const fresh = {files:[old,file("8","此前未选.txt")],assignments:[assignment]};
  const first = tracker.record("c",fresh,[old]);
  assert.equal(first.found,0);
  assert(first.firstDates);
  const changed={files:[{...old,size:200},fresh.files[1],file("6","新讲义.pdf")],assignments:[{...assignment,dueAt:null}]};
  const result=tracker.record("c",changed);
  assert.deepEqual(result.pending.map(x=>x.kind),["replaced","added","rescheduled"]);
  assert.equal(tracker.record("c",changed).found,0);
  assert.equal(createUpdateTracker(db).get("c").pending.length,3);
  tracker.record("c",{...changed,assignments:null});
  const followup=tracker.record("c",{...changed,assignments:[assignment]});
  assert.equal(followup.found,1);
  assert.equal(tracker.acknowledge("c",result.pending.map(e=>e.eventId)).pending.length,1);
  assert.equal(tracker.get("d").pending.length,0);
  db.exec("DELETE FROM courses WHERE id='c'");
  assert.equal(tracker.get("c").pending.length,0);
  db.close();
});
