import assert from 'node:assert/strict';
const base=process.argv[2] || 'http://127.0.0.1:18946';
function client() {
  let cookie="";
  return async (route,method='GET',body,expected=200,origin=base,extras={})=>{
    const resp=await fetch(base+route,{method,headers:{Origin:origin,...(cookie?{Cookie:cookie}:{}),...(body?{"Content-Type":"application/json"}:{}),...extras},...(body?{body:JSON.stringify(body)}:{})});
    const header=resp.headers.get("set-cookie");
    if(header) {
      assert.match(header,/HttpOnly/i);
      if(base.startsWith("https:"))assert.match(header,/; Secure/i);
      cookie=header.split(";")[0];
    }
    const data=await resp.text();
    assert.equal(resp.status,expected,route+" returned "+resp.status+" "+data.slice(0,105));
    if(expected<300)assert.match(resp.headers.get("cache-control"),/no-store/);
    return JSON.parse(data);
  };
}
const page=await fetch(base);
assert.ok(page.ok);
if(base==="https://sjtuknow.hongxun1026.wang"){
  assert.match(page.headers.get("strict-transport-security")||"", /max-age=[1-9]/i);
  for(const route of ["/","/canvas.html?example=1","/api/health"]){
    const redirect=await fetch(base.replace("https:","http:")+route,{redirect:"manual"});
    assert.equal(redirect.status,308);
    assert.equal(redirect.headers.get("location"),base+route);
    await redirect.body?.cancel();
  }
  console.log("Passed HTTPS redirects and HSTS");
}
const html=await page.text();
assert.ok(html.includes("SJTUKnow") && html.includes("网页版"));
assert.ok(!html.includes("canvasAccessToken"));
for(const asset of ["/assets/tailwind.css","/assets/lucide.js","/vendor/katex.min.css","/vendor/katex.min.js","/vendor/contrib/auto-render.min.js","/integration.js","/canvas.html","/calendar.html"]){
  const file=await fetch(base+asset);assert.equal(file.status,200,asset);await file.body.cancel();
}
for(const forbidden of ["/.env","/data/app.sqlite","/server.mjs","/wrangler.jsonc"]){
  const resp=await fetch(base+forbidden);assert.equal(resp.status,404,forbidden);await resp.body.cancel();
}
console.log("Passed static resources and file isolation");
const a=client(), b=client();
assert.equal((await a("/api/status")).mode,"demo");
assert.equal((await b("/api/status")).mode,"demo");
const list=await a("/api/courses?view=cards");
assert.equal(list.length,3);
const other=await b("/api/courses?view=cards");
assert.equal(other.length,3);
assert.notEqual(list[0].id,other[0].id);
const path="/api/courses/"+list[0].id;
await b(path,"GET",null,404);
await a("/api/settings","GET",null,403);
await a("/api/settings/magpie","POST",{action:"detect"},403);
await a("/api/courses/blank","POST",{title:"blocked"},403,"https://elsewhere.invalid");
console.log("Passed room isolation, settings isolation and cross-origin rejection");
const course=await a(path);
const l=course.units.flatMap(u=>u.lessons).find(l=>l.quiz.length>0);
const lesson=l.id;
await a(path+"/notes","POST",{lesson,text:"测试笔记"});
assert.equal((await a(path)).notes[lesson],"测试笔记");
await a(path+"/study","POST",{lesson,stage:"lecture",count:1});
assert.equal((await a(path)).study[lesson].count,1);
const answers=l.quiz.map(q=>q.answer);
assert.ok((await a(path+"/quiz","POST",{lesson,answers})).results.every(r=>r.correct));
assert.equal((await a(path+"/attempt","POST",{lesson,answers:answers.filter((_,i)=>!(i%2)),stage:"practice"})).score,100);
assert.equal((await a(path+"/chat","POST",{lesson,question:"这一步是什么？"})).mode,"demo");
const research=await a(path+"/research","POST",{lesson,question:"举个例子",action:"ask",scope:"course"});
assert.ok(research.evidence.length);
console.log("Passed lessons, notes, progress, quiz, question and study evidence");
const c=await a("/api/courses/blank","POST",{title:"测试课程"},201);
const url="/api/courses/"+c.id;
const updated=await a(url+"/units","POST",{title:"第一章"},201);
assert.equal(updated.units[0].title,"第一章");
assert.equal((await a(url+"/units/"+updated.units[0].id,"PATCH",{title:"修改后的章节"})).units[0].title,"修改后的章节");
assert.equal((await b("/api/courses?view=cards")).length,3);
await a(url,"DELETE");
assert.equal((await a("/api/courses?view=cards")).length,3);
const task=await a("/api/tasks","POST",{title:"测试任务",due:"2026-12-14"},201);
await a("/api/tasks/"+task.id,"PATCH",{done:true});
assert.equal((await a("/api/tasks"))[0].done,1);
assert.equal((await b("/api/tasks")).length,0);
console.log("Passed chapter edits, course deletion and tasks");
const work=await a("/api/canvas/assignment-analysis/demo");
assert.equal(work.analysis.questions.length,2);
const ref=work.analysis.questions[0].knowledgePoints[0].citations[0];
assert.ok((await a("/api/canvas/source/demo/"+ref.fileId+"?section="+ref.sectionIndex)).text.includes(ref.quote));
assert.equal((await a("/api/status","GET",null,200,base,{Authorization:"Bearer test-placeholder","X-Study-Provider":"deepseek","X-Study-Model":"deepseek-flash"})).mode,"live");
assert.equal((await a("/api/status")).mode,"demo");
console.log("Passed sample assignment, citation and non-persistent model settings");
assert.ok(html.includes('/web-import.js') && html.includes('选择课件或 ZIP'));
const binding=await a('/api/canvas/binding');
assert.equal(typeof binding.available,'boolean');
assert.equal(binding.bound,false);
if(!binding.available)await a('/api/canvas/oauth/start','POST',null,503);
await a('/api/canvas/connect','POST',{},409);
await a('/api/courses/import-materials','POST',{title:'不应建课',files:[]},400);
const imported=await a('/api/courses/import-materials','POST',{title:'课件导入自测',files:[
  {name:'第一章.pdf',pages:[{n:4,text:'分词是切分句子的过程。词表是有顺序的列表。词频是词的出现次数。'},{n:7,text:'示例原文'}]},
  {name:'第二章.pptx',pages:[{n:3,text:'示例第二课'}]}]},201);
const imRoute='/api/courses/'+imported.id;
assert.equal(imported.lessonCount,2);
const im=await a(imRoute);
assert.ok(im.webMaterials);
assert.equal(im.units[0].lessons[0].slides[1].sourceLabel,'第一章.pdf · 第 7 页');
assert.equal(im.units[1].lessons[0].slides[0].sourceLabel,'第二章.pptx · 第 3 张幻灯片');
assert.ok(im.units[0].lessons[0].quiz.length>=2);
await b(imRoute,'GET',null,404);
await a(imRoute+'/notes','POST',{lesson:im.defaultUnitId,text:'课件笔记'});
assert.equal((await a(imRoute)).notes[im.defaultUnitId],'课件笔记');
await a(imRoute,'DELETE');
await a(imRoute,'GET',null,404);
console.log("Passed course import, source locators, lesson notes, room boundaries and removal");
