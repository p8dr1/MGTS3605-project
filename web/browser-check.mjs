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
const course={title,description:"本量利分析",researchSummary:"摘要给出了边际贡献的定义。",units:[{title:"基础",sourceIds:["S999"],lessons:[{title:"定义",slides:[{title:"定义",bullets:["边际贡献等于销售收入减去变动成本。"],narration:"用边际贡献分析方案。"}],quiz:[]}]}]};
let mf,browser,target,code=200,leak=false,unwanted=false,postCount=0,webCalls=0,preflight=0;
const calls=[],errors=[];
const externalRequests=[];
let withTextbooks=false;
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
        const u=new URL(req.url);
        externalRequests.push(req.url);
        if(req.headers.has("authorization") || req.url.includes(testKey) || req.headers.has("cookie")) {unwanted=true;return new Response(null,{status:403});}
        if(["kjs.mof.gov.cn","www.tup.tsinghua.edu.cn"].includes(u.hostname))
          return new Response("changed edition",{headers:{"Content-Type":"application/pdf"}});
        if(u.hostname==="czj.sh.gov.cn")return withTextbooks
          ? new Response("研究分析医院结余为零的业务量，采用单位边际贡献计算。保本点业务量＝固定成本÷单位边际贡献。",{headers:{"Content-Type":"text/html"}})
          : new Response(null,{status:503});
        if(u.hostname==="openstax.org") {
          const content=u.pathname.includes("3-1-")?"Contribution margin is the amount a sale contributes after variable cost per unit.":"The break-even point is the dollar amount that covers variable and fixed costs.";
          return new Response(withTextbooks?content:"chapter unavailable",{headers:{"Content-Type":"text/html"}});
        }
        if(u.hostname==="en.wikipedia.org" && u.pathname==="/w/api.php") {
          const topic=u.searchParams.get("gsrsearch");
          return Response.json({query:{pages:[{ns:0,title:"Inventory",extract:"Not the requested topic. ".repeat(12)},
            {ns:0,title:"Break-even point",extract:"Break-even point in economics and accounting. ".repeat(7)}].filter(p=>topic==="Break-even point" || p.title==="Inventory")}});
        }
        if(u.hostname!=="html.duckduckgo.com"){unwanted=true;return new Response(null,{status:403});}
        webCalls++;
        if(withTextbooks){
          const word=u.searchParams.get("q");
          if(!["边际贡献","保本销量"].includes(word))return new Response("");
          const path=word==="边际贡献"?"margin":"volume";
          return new Response('<a class="result__a" href="https://example.edu/'+path+'">'+word+'</a><a class="result__snippet">'+word+'属于管理会计本量利分析的一部分。需要核对价格、固定成本、销量和单位变动成本。</a>',{headers:{"Content-Type":"text/html"}});
        }
        if(u.searchParams.get("q")!=="contribution margin")return new Response("");
        return new Response('<a class="result__a" href="https://example.edu/test">Contribution margin</a><a class="result__snippet">Contribution margin is revenue less variable costs.</a>',{headers:{"Content-Type":"text/html"}});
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
  await page.click(".sky-settings:visible, #apiModeBadge:visible");
  await page.fill("#webKey",testKey);
  await page.click("#webEnable");
  assert.match(await page.innerText("#webMessage"),/Magpie/);
  await page.fill("#webKey","api-test-placeholder");
  await page.click("#webEnable");
  await page.click(".sky-settings:visible, #apiModeBadge:visible");await page.click("#useMagpie");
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
  assert.equal(await page.inputValue("#researchPlanObjective"),"边际贡献");
  assert.equal(await page.inputValue("[data-plan-query]"),"边际贡献");
  assert.equal(postCount,1);assert.equal(webCalls,0);
  if(fixture){
    await page.click("#refinePlanBtn");
    await page.waitForFunction(()=>document.querySelector("[data-plan-query]").value==="contribution margin");
    assert.equal(webCalls,0);assert.equal(postCount,2);
    await page.click("#addPlanStepBtn");
    await page.locator("[data-plan-query]").last().fill("Break-even point");
    await page.click("#confirmPlanBtn");
    try{await page.waitForFunction(t=>document.querySelector("#homeCourseGrid").innerText.includes(t),title);}
    catch(e){console.log((await page.locator("body").innerText()).slice(-460));throw e;}
    assert.ok(webCalls>0);
    const saved=await page.evaluate(async title=>{const list=await request("/courses?view=cards");return request("/courses/"+list.find(c=>c.title===title).id);},title);
    assert.equal(saved.units[0].lessons[0].title,"定义");assert.equal(saved.research.sources[0].url,"https://example.edu/test");
    assert.equal(postCount,3);
    assert.equal(saved.research.sources.length,2);
    assert.equal(saved.research.sources[1].url,"https://en.wikipedia.org/wiki/Break-even_point");
    assert.equal(saved.research.toolUsage.tool_fetch,0);
    assert.equal(saved.research.sourceContentVerified,false);
    assert.ok(saved.research.report.includes(course.researchSummary));
    assert.ok(!saved.units[0].sourceIds.includes("S999"));
    assert.ok(!JSON.stringify(calls.at(-1)).includes("Not the requested topic"));
    await page.locator('[data-open-course="'+saved.id+'"]').click();
    await page.waitForFunction(id=>activeCourse?.id===id,saved.id);
    await page.click("#skyMore summary");
    await page.click("#researchSourcesBtn");
    assert.ok((await page.innerText("#workModal")).includes(course.researchSummary));
    assert.equal(await page.locator('#workModal a[href="https://en.wikipedia.org/wiki/Break-even_point"]').count(),1);
    await page.keyboard.press("Escape");
    await page.evaluate(()=>showCourseHome());
    console.log("Passed local plan, optional AI refinement, indexed fallback, one model round for report and course, citations and saving");
    await assert.rejects(page.evaluate(()=>request("/courses","POST",{title:"test",plan:{objective:"test",steps:[{goal:"test",query:"missing"}]}})),/未找到可用摘要/);
    assert.equal(postCount,3);
    withTextbooks=true;
    const from=externalRequests.length;
    await page.fill("#homeTopic","管理会计入门：边际贡献和保本销量。只讲一课。私有例题固定成本 2400 元。");
    await page.click("#homeCreateBtn");await page.waitForSelector("#confirmPlanBtn");
    assert.deepEqual(await page.locator("[data-plan-query]").evaluateAll(nodes=>nodes.map(n=>n.value)),["边际贡献","保本销量"]);
    assert.equal(await page.locator("[data-subject-hint]:visible").count(),2);
    assert.equal(externalRequests.length,from);
    const oldCount=await page.locator("#homeCourseGrid [data-open-course]").count();
    await page.click("#confirmPlanBtn");
    await page.waitForFunction(n=>document.querySelectorAll("#homeCourseGrid [data-open-course]").length>n,oldCount);
    const auto=await page.evaluate(async()=>request("/courses/"+document.querySelector("#homeCourseGrid [data-open-course]").dataset.openCourse));
    assert.equal(postCount,4);
    assert.equal(auto.research.sources.length,5);
    assert.equal(auto.research.toolUsage.tool_fetch,3);
    assert.equal(auto.research.sources.filter(s=>s.siteName==="OpenStax" && s.verification==="excerpt").length,2);
    assert.deepEqual(auto.units[0].sourceIds,auto.research.sources.map(s=>s.id));
    await page.locator('[data-open-course="'+auto.id+'"]').click();
    await page.waitForFunction(()=>document.querySelectorAll("#courseOutlineContainer .unit-source-link").length===5);
    await page.evaluate(()=>showCourseHome());
    assert.deepEqual(auto.research.queries,["边际贡献","保本销量"]);
    assert.equal(externalRequests.slice(from).filter(u=>u.includes("kjs.mof.gov.cn")).length,1);
    assert.ok(externalRequests.slice(from).every(u=>!decodeURIComponent(u).includes("私有例题")&&!u.includes("2400")));
    assert.ok(!JSON.stringify(calls.at(-1)).includes("changed edition"));
    console.log("Passed unedited Chinese plan, chapter extraction, PDF edition rejection, source deduplication and query privacy");
    await page.fill("#homeTopic","边际贡献的例子");
    await page.click("#homeCreateBtn");
    await page.waitForSelector("#confirmPlanBtn");
  }
  const searchBefore=webCalls,modelBefore=postCount;
  await page.click("#modelOnlyBtn");
  await page.waitForFunction(()=>document.querySelector("#homeCourseGrid").innerText.includes("未联网核验"));
  assert.equal(webCalls,searchBefore);
  assert.equal(postCount,modelBefore+1);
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
  await page.click(".sky-settings:visible, #apiModeBadge:visible");await page.click("#useApi");await page.click("#webEnable");
  assert.match(await label.textContent(),/DeepSeek/);
  await page.click(".sky-settings:visible, #apiModeBadge:visible");await page.click("#useMagpie");await page.click("#webEnable");
  assert.match(await label.textContent(),/Magpie/);
  await page.reload();
  await page.waitForFunction(()=>document.querySelector("#apiModeLabel").textContent.includes("配置模型"));
  await page.click(".sky-settings:visible, #apiModeBadge:visible");await page.click("#useMagpie");
  assert.equal(await page.inputValue("#gatewayKey"),"");assert.ok(await page.isDisabled("#webEnable"));
  await page.click(".settings-close");
  for (const width of [320,390,1366]) {
    await page.setViewportSize({width,height:810});
    const widths=await page.evaluate(async()=>{
      const card=document.createElement("div");
      card.style.width=Math.min(innerWidth-106,516)+"px";
      document.body.append(card);
      for(const formula of [
        "单位边际贡献 = 单价 − 单位变动成本；保本销量 = 每月固定成本 ÷ 单位边际贡献",
        "当月利润 = 实际销量 × 单位边际贡献 − 每月固定成本 = 180 × 20 − 2400 = 1200 元",
        "a=\\frac{1}{2}\\;b=2",
        "单位边际贡献＝50－30＝20（元/件）",
        "2400÷20＝120（件），180×20－2400＝1200（元）",
        "f(x＝1，y＝2)＝3",
      ]){
        const box=document.createElement("div");
        box.className="board-formula";box.textContent="$$"+formula+"$$";card.append(box);
      }
      renderMathInContainer(card);renderMathInContainer(card);
      await document.fonts.ready;
      const sizes=[...card.querySelectorAll(".katex-display")].map(n=>[n.clientWidth,n.scrollWidth]);
      card.remove();return sizes;
    });
    assert.equal(widths.length,8);
    assert.ok(widths.every(([w,s])=>w>0 && s<=w+1),JSON.stringify(widths));
  }
  await page.click(".sky-settings:visible, #apiModeBadge:visible");
  await page.setViewportSize({width:375,height:720});
  assert.ok(await page.evaluate(()=>{const m=document.querySelector(".settings-modal");return m.scrollWidth<=m.clientWidth+1;}));
  assert.deepEqual(errors,[]);
  console.log("Passed CORS, detection, local test, reasoning, chat, study Q&A, 429, no fallback, key isolation, API switch, reload, narrow screen");
}
try { await check(); } finally {
  await browser?.close();fake.closeAllConnections();fake.close();await mf?.dispose();
}
