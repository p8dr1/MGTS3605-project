import test from "node:test";
import {groupCanvasTerms,currentSemester} from "../public/canvas-terms.js";
import assert from "node:assert/strict";
import {mkdtemp, readFile, rm, writeFile, unlink} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {execFileSync} from "node:child_process";

test("导入只保存所选文件，按 ID 区分重名文件，失败后可复用已完成的下载",async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),"canvas-course-test-"));
  const cli=path.join(dir,"client.py"),source=fileURLToPath(new URL("./source.py",import.meta.url));
  const ingest=ids=>JSON.parse(execFileSync(process.env.CANVAS_PYTHON||"python3",["-B",source,"import-course"],{
    input:JSON.stringify({courseId:"12",selectedFileIds:ids}),stdio:["pipe","pipe","pipe"],
    env:{...process.env,DATA_DIR:dir,SJTU_CANVAS_CLIENT:cli}
  }));
  try{
    await writeFile(cli,`import json,sys
from pathlib import Path
root=Path(__file__).parent
op=sys.argv[1]
if op=="courses": out=[{"id":12,"name":"测试课程"}]
elif op=="files":
    out=[{"id":i,"display_name":"同名.txt","size":1,"updated_at":"1","html_url":"https://oc.sjtu.edu.cn/","locked_for_user":i==3} for i in (1,2,3)]
elif op=="download":
    fid=sys.argv[3]
    with (root/"requests").open("a") as log: log.write(fid+"\\n")
    if fid=="2" and (root/"fail").exists(): sys.exit(1)
    Path(sys.argv[4]).write_text(fid);out={}
else: sys.exit(2)
print(json.dumps(out))
`);
    assert.deepEqual(ingest([]).files,[]);
    assert.throws(()=>ingest(["3"]),/已变化/);
    await writeFile(path.join(dir,"fail"),"");
    assert.throws(()=>ingest(["1","2"]),/未能保存/);
    await unlink(path.join(dir,"fail"));
    const course=ingest(["1","2","1"]);
    assert.deepEqual(course.files.map(f=>f.id),["1","2"]);
    assert.notEqual(course.files[0].cacheKey,course.files[1].cacheKey);
    assert.equal(await readFile(path.join(dir,"canvas","files",course.files[1].cacheKey),"utf8"),"2");
    assert.deepEqual(ingest(["2"]).files.map(f=>f.id),["2"]);
    assert.equal((await readFile(path.join(dir,"requests"),"utf8")).replaceAll("\r\n","\n"),"1\n2\n2\n");
  }finally{await rm(dir,{recursive:true,force:true});}
});

test("作业中心和日历按本学期筛选课程，旧记录可依据课程代码归类",()=>{
  const now=Date.parse("2026-12-17T12:00:00Z");
  const dated={id:"A",term:{id:5,name:"2026-2027 Fall",start_at:"2026-09-01",end_at:"2027-01-30"}};
  const imported={id:"B",code:"本-(2026-2027-1)-ECON3610",imported:true};
  const old={id:"C",term:{name:"2025-2026 Fall"}};
  const ended={id:"D",code:imported.code,term:{id:6,start_at:"2026-03-01",end_at:"2026-07-01"}};
  const data=[dated,imported,old,ended,{id:"E"}];
  assert.deepEqual(currentSemester(data,now).courses.map(c=>c.id),["A","B"]);
  assert.deepEqual(currentSemester([imported,old],now).courses,[imported]);
  assert.equal(currentSemester([old],now).courses.length,0);
  assert.equal(data.length,5);
});

test("本学期按 Canvas 起止日期选择，学期交叠时采用已开始的新学期",()=>{
  const autumn={id:10,name:"2025-2026 Fall",start_at:"2025-08-15T00:00:00Z",end_at:"2026-02-08T00:00:00Z"};
  const spring={id:11,name:"2025-2026 Spring",start_at:"2026-02-01T00:00:00Z",end_at:"2026-07-15T00:00:00Z"};
  const rows=[{id:"1",term:autumn},{id:"2",term:spring},{id:"3",term:spring},{id:"4",code:"开课说明"}];
  assert.equal(groupCanvasTerms(rows,Date.parse("2026-01-31T23:59:59Z")).current.label,"2025–2026 学年 · 秋季");
  const live=groupCanvasTerms(rows,Date.parse(spring.start_at));
  assert.deepEqual(live.current.courses.map(c=>c.id),["2","3"]);
  assert.equal(live.groups.at(-1).label,"未标明学期");
  assert.equal(groupCanvasTerms(rows,Date.parse(spring.end_at)).current,null);
  assert.deepEqual(groupCanvasTerms([]),{groups:[],current:null});
});

test("课件正文生成稳定课次和有出处的板书，同章使用最新可读版本", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "canvas-lessons-"));
  const {mkdir} = await import("node:fs/promises");
  const cache = path.join(dir, "canvas", "files");
  const source = fileURLToPath(new URL("./source.py", import.meta.url));
  const material = (id, name, suffix = "md") => ({
    id, name, cacheKey:id.padStart(64,"0")+"."+suffix, updatedAt:"2026-09-0"+id
  });
  const old = material("1", "chapter 2 样本 polished.md");
  const latest = material("2", "chapter 2 样本 updated.md");
  const archive = material("3", "数据.zip", "zip");
  const build = files => JSON.parse(execFileSync(process.env.CANVAS_PYTHON || "python3", ["-B",source,"lessons"], {
    env:{...process.env,DATA_DIR:dir}, input:JSON.stringify({files})
  }));
  try {
    await mkdir(cache,{recursive:true});
    const content = "抽样分布\n抽样分布描述统计量在重复抽样中的变化。\n\n标准误\n标准误用于衡量统计量在重复抽样中的波动。";
    for(const file of [old,latest]) await writeFile(path.join(cache,file.cacheKey),content);
    const {units,unavailable} = build([latest,archive,old]);
    assert.equal(units.length,1);
    const lesson = units[0].lessons[0];
    assert.equal(units[0].sourceFileId, latest.id);
    assert.equal(lesson.id,build([old]).units[0].id);
    assert.deepEqual(unavailable.map(f=>f.id),[archive.id]);
    assert(lesson.quiz.length>=2);
    for (const slide of [...lesson.slides,...lesson.deepSlides]) {
      assert.equal(slide.canvasSource.fileId,latest.id);
      assert(content.includes(slide.canvasSource.excerpt));
      assert.match(slide.canvasSource.locator,/段/);
    }
    await writeFile(path.join(cache,latest.cacheKey),"");
    const fallback = build([old,latest]);
    assert.equal(fallback.units[0].sourceFileId,old.id);
    assert.equal(fallback.unavailable[0].id,latest.id);
    assert.deepEqual(build([]).units,[]);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
