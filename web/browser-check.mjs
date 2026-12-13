// Browser + real workerd. Use a disposable loopback gateway with synthetic keys, never a user's subscription.
import {chromium} from "playwright-core";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {extname} from "node:path";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
const httpsFixture=process.argv[2]==="--https-fixture";
const fixture=!process.argv[2] || httpsFixture;
const testKey="sk-magpie-key-"+crypto.randomUUID();
const plan={objective:"理解边际贡献",steps:[{goal:"核对定义",query:"contribution margin",category:"direct"}]};
const model="codex/web-test", title="边际贡献测试课";
const course={title,description:"本量利分析",units:[{title:"基础",sourceIds:["S1"],lessons:[{title:"定义",slides:[{title:"定义",bullets:["边际贡献等于销售收入减去变动成本。"],narration:"用边际贡献分析方案。"}],quiz:[]}]}]};
let mf,browser,target,code=200,leak=false,unwanted=false,postCount=0,webCalls=0,preflight=0;
const calls=[],errors=[];
const fake=createServer(async(req,res)=>{
  if(req.headers.origin!==target || req.headers.cookie || req.headers.referer){res.writeHead(403);res.end();return;}
  res.setHeader("Access-Control-Allow-Origin",target);
  if(req.method==="OPTIONS"){
    preflight++;
    res.writeHead(204,{"Access-Control-Allow-Headers":"content-type,authorization","Access-Control-Allow-Methods":"GET,POST","Access-Control-Allow-Private-Network":"true"});
    res.end();return;
  }
  if(req.headers.authorization!=="Bearer "+testKey){res.writeHead(401);res.end();return;}
  res.setHeader("Content-Type","application/json");
  if(req.url==="/v1/models")return res.end(JSON.stringify({data:[
    {id:model,kind:"chat",supported_reasoning_levels:[{effort:"low"},{effort:"high"}]},{id:"openai/not-a-subscription"},{id:"claude/another"}
  ]}));
  if(req.url!=="/v1/chat/completions"){res.writeHead(404);res.end();return;}
  postCount++;
  let body="";for await(const chunk of req)body+=chunk;
  const data=JSON.parse(body);
  calls.push(data);
  if(code!==200){res.writeHead(code);res.end("hidden upstream error");return;}
  const prompt=data.messages.map(m=>m.content).join("\n");
  const answer=prompt.includes("调研规划员")?JSON.stringify(plan):prompt.includes("资料分析员")?"资料已按来源整理。":
    prompt.includes("创建中文课程")?JSON.stringify(course):data.response_format?JSON.stringify({answer:"按课程定义计算边际贡献。",claims:[]}):
    prompt.includes("仅回复 OK")?"OK":"由测试网关回答";
  res.end(JSON.stringify({choices:[{message:{content:answer,reasoning_content:testKey},finish_reason:"stop"}]}));
});
async function check() {
  if(fixture) {
    const types={".js":"text/javascript",".mjs":"text/javascript",".html":"text/html",".css":"text/css",".woff2":"font/woff2",".zip":"application/zip"};
    mf=new Miniflare(convertV4MiniflareOptions({
      modules:true,scriptPath:".wrangler/build/worker.js",compatibilityDate:"2026-07-01",
      compatibilityFlags:["nodejs_compat","fetch_redirect_error"],host:"127.0.0.1",
      durableObjects:{ROOMS:{className:"StudyRoom",useSQLite:true}},
      serviceBindings:{ASSETS:async req=>{
        const name=new URL(req.url).pathname;
        try {return new Response(await readFile("site"+name),{headers:{"Content-Type":types[extname(name)]||"application/octet-stream"}});}
        catch {return new Response(null,{status:404});}
      }},
      outboundService:async req=>{
        if(new URL(req.url).hostname!=="html.duckduckgo.com" || req.headers.has("authorization")) {unwanted=true;return new Response(null,{status:403});}
        webCalls++;
        return new Response('<a class="result__a" href="https://example.edu/test">边际贡献</a><a class="result__snippet">边际贡献是销售收入与变动成本的差额。适用于本量利分析。</a>',{headers:{"Content-Type":"text/html"}});
      }
    }));
    target=(await mf.ready).origin;
    if(httpsFixture)target="https://sjtuknow.hongxun1026.wang";
  } else {
    target=new URL(process.argv[2]).origin;
    assert.ok(["127.0.0.1","sjtuknow.hongxun1026.wang"].includes(new URL(target).hostname));
  }
  await new Promise(r=>fake.listen(0,"127.0.0.1",r));
  const port=fake.address().port;
  const channel=process.env.TEST_BROWSER||(process.platform==="win32"?"msedge":"chrome");
  browser=await chromium.launch({channel,headless:true});
  console.log(channel,browser.version(),fixture?"isolated search":target);
  const context=await browser.newContext({viewport:{width:1280,height:830}});
  const page=await context.newPage();
  if(httpsFixture){
    // Serve this build on the HTTPS origin in a disposable browser; never contact production.
    await page.route(target+"/**",async route=>{
      const u=new URL(route.request().url());
      if(u.pathname==="/api/status")return route.fulfill({json:{mode:"demo"}});
      if(u.pathname.startsWith("/api/"))return route.fulfill({json:[]});
      const entry=await mf.dispatchFetch(u.href);
      await route.fulfill({status:entry.status,headers:Object.fromEntries(entry.headers),body:Buffer.from(await entry.arrayBuffer())});
    });
  }
  if(target.startsWith("https:")){
    // Permission in this disposable browser context only.
    const cdp=await context.newCDPSession(page);
    const {targetInfo:{browserContextId}}=await cdp.send("Target.getTargetInfo");
    assert.ok(browserContextId);
    // Chrome splits loopback from LAN in recent versions. Never change the user's default profile.
    const grant=name=>cdp.send("Browser.setPermission",{permission:{name},browserContextId,setting:"granted",origin:target});
    await grant("loopback-network").catch(()=>grant("local-network-access"));
  }
  page.setDefaultTimeout(12000);
  page.on("pageerror",e=>errors.push(e.message));
  page.on("console",m=>{if(m.type()==="error")console.log("browser",m.text().slice(0,170));});
  page.on("request",req=>{
    if(new URL(req.url()).origin!=="http://127.0.0.1:"+port && JSON.stringify([req.url(),req.headers(),req.postData()]).includes(testKey))leak=true;
  });
  page.on("websocket",ws=>{
    ws.on("framesent",({payload})=>{if(String(payload).includes(testKey))leak=true;});
    ws.on("socketerror",e=>console.log("WebSocket",String(e).slice(0,100)));
  });
  await page.goto(target+"/");
  const label=page.locator("#apiModeLabel");
  await page.waitForFunction(()=>document.querySelector("#apiModeLabel").textContent.includes("配置模型"));
  await page.click("#apiModeBadge");
  await page.fill("#webKey",testKey);
  await page.click("#webEnable");
  assert.match(await page.innerText("#webMessage"),/Magpie/);
  await page.fill("#webKey","api-test-placeholder");
  await page.click("#webEnable");
  await page.click("#apiModeBadge");await page.click("#useMagpie");
  await page.fill("#gatewayPort",String(port));
  await page.fill("#gatewayKey",testKey+"bad");
  await page.click("#detectModels");
  await page.waitForFunction(()=>document.querySelector("#webMessage").innerText.length>0);
  assert.match(await page.innerText("#webMessage"),/拒绝访问/);
  await page.fill("#gatewayKey",testKey);await page.click("#detectModels");
  await page.waitForFunction(()=>document.querySelector("#webMessage").innerText.length>0);
  assert.match(await page.innerText("#webMessage"),/2 个订阅/);
  assert.equal(postCount,0);
  await page.selectOption("#gatewayModel","claude/another");assert.ok(await page.isDisabled("#gatewayEffort"));
  await page.selectOption("#gatewayModel",model);await page.selectOption("#gatewayEffort","high");
  await page.click("#testGateway");
  await page.waitForFunction(()=>document.querySelector("#webMessage").innerText.includes("测试成功"));
  await page.click("#webEnable");
  assert.match(await label.textContent(),/Magpie/);
  if(httpsFixture){
    assert.equal(leak,false);assert.equal(postCount,1);
    console.log("Passed HTTPS origin to loopback model discovery and test call");
    return;
  }
  await page.fill("#homeTopic","边际贡献");await page.click("#homeCreateBtn");
  try{await page.waitForSelector("#confirmPlanBtn");}catch(e){console.log((await page.locator("body").innerText()).slice(-420));throw e;}
  assert.equal(await page.inputValue("#researchPlanObjective"),plan.objective);
  if(fixture){
    await page.click("#confirmPlanBtn");
    try{await page.waitForFunction(t=>document.querySelector("#homeCourseGrid").innerText.includes(t),title);}
    catch(e){console.log((await page.locator("body").innerText()).slice(-460));throw e;}
    assert.ok(webCalls>0);
    const saved=await page.evaluate(async title=>{const list=await request("/courses?view=cards");return request("/courses/"+list.find(c=>c.title===title).id);},title);
    assert.equal(saved.units[0].lessons[0].title,"定义");assert.equal(saved.research.sources[0].url,"https://example.edu/test");
    console.log("Passed planned research, two model rounds, real course validation, citations and saving");
    await page.fill("#homeTopic","边际贡献的例子");
    await page.click("#homeCreateBtn");
    await page.waitForSelector("#confirmPlanBtn");
  }
  const searchBefore=webCalls;
  await page.click("#modelOnlyBtn");
  await page.waitForFunction(()=>document.querySelector("#homeCourseGrid").innerText.includes("未联网核验"));
  assert.equal(webCalls,searchBefore);
  const direct=await page.evaluate(async()=>{
    const cards=await request("/courses?view=cards");
    return request("/courses/"+cards.find(c=>c.directOnly).id);
  });
  assert.equal(direct.research.searchExecuted,false);
  assert.equal(direct.units[0].sourceIds,undefined);
  console.log("Passed explicit model-only course, no web claims or source IDs");
  const chat=()=>page.evaluate(async()=>{
    const courses=await request("/courses?view=cards");
    const path="/courses/"+courses[0].id;
    const lesson=(await request(path)).units[0].lessons[0].id;
    const result=await request(path+"/chat","POST",{lesson,question:"定义是什么？"});
    const research=await request(path+"/research","POST",{lesson,question:"解释一下",scope:"course"});
    return [result.answer,research.answer];
  });
  assert.deepEqual(await chat(),["由测试网关回答","按课程定义计算边际贡献。"]);
  await page.evaluate(id=>request("/courses/"+id,"DELETE"),direct.id);
  code=429;const old=postCount;
  await assert.rejects(chat(),/额度不足/);assert.equal(postCount,old+1);
  assert.ok(calls.every(c=>c.model===model && c.reasoning_effort==="high"));
  assert.ok(preflight>0);
  assert.ok(!await page.evaluate(k=>JSON.stringify([localStorage,sessionStorage,document.cookie]).includes(k),testKey));
  assert.equal(leak,false);assert.equal(unwanted,false);
  await page.click("#apiModeBadge");await page.click("#useApi");await page.click("#webEnable");
  assert.match(await label.textContent(),/DeepSeek/);
  await page.click("#apiModeBadge");await page.click("#useMagpie");await page.click("#webEnable");
  assert.match(await label.textContent(),/Magpie/);
  await page.reload();
  await page.waitForFunction(()=>document.querySelector("#apiModeLabel").textContent.includes("配置模型"));
  await page.click("#apiModeBadge");await page.click("#useMagpie");
  assert.equal(await page.inputValue("#gatewayKey"),"");assert.ok(await page.isDisabled("#webEnable"));
  await page.setViewportSize({width:375,height:720});
  assert.ok(await page.evaluate(()=>{const m=document.querySelector(".settings-modal");return m.scrollWidth<=m.clientWidth+1;}));
  assert.deepEqual(errors,[]);
  console.log("Passed CORS, detection, local test, reasoning, chat, study Q&A, 429, no fallback, key isolation, API switch, reload, narrow screen");
}
try { await check(); } finally {
  await browser?.close();fake.closeAllConnections();fake.close();await mf?.dispose();
}
