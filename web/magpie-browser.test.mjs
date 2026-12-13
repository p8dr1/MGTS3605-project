import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {gateway,subscriptions} from "./magpie-browser.mjs";

const key="sk-magpie-key-"+crypto.randomUUID(), model="codex/gpt-test";
const catalog={data:[{id:model,reasoning_levels:["low"],supported_reasoning_levels:[{effort:"high"}]},
  {id:"claude/sonnet"},{id:"gemini/image",kind:"image"},{id:"openai/paid"},{id:"codex/<script>"}]};
test("Only subscription chat models and advertised reasoning levels",()=>{
  assert.deepEqual([...subscriptions(catalog)],[[model,["low","high"]],["claude/sonnet",[]]]);
  for(const port of [0,65536,"3425@evil","3425/a","1e2"]) assert.throws(()=>gateway(port,key));
  assert.throws(()=>gateway(3425,"other-api-key"));
});
test("Loopback only, safe errors, no redirect or automatic paid fallback",async(t)=>{
  let code=200, count=0, payload, secretEcho=false;
  const server=createServer(async(req,res)=>{
    count++;
    assert.equal(req.headers.authorization,"Bearer "+key);
    assert.equal(req.headers.cookie,undefined);
    res.setHeader("content-type","application/json");
    if(req.url==="/v1/models") return res.end(JSON.stringify(catalog));
    assert.equal(req.url,"/v1/chat/completions");
    let raw="";for await(const chunk of req)raw+=chunk;
    payload=JSON.parse(raw);
    res.statusCode=code;
    if(code===307)res.setHeader("location","/v1/models");
    res.end(JSON.stringify({choices:[{message:{content:secretEcho?key:"ok",reasoning_content:key},finish_reason:"stop"}]}));
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>server.close());
  const client=gateway(server.address().port,key);
  assert.throws(()=>client.select(model));
  await client.detect();
  assert.throws(()=>client.select(model,"ultra"));
  const call=client.select(model,"high"), input=[{role:"user",content:"hello",extra:"discard"}];
  assert.equal(await call(input,true),"ok");
  assert.equal(payload.reasoning_effort,"high");
  assert.equal(payload.response_format.type,"json_object");
  assert.deepEqual(payload.messages.at(-1),{role:"user",content:"hello"});
  await client.select(model)(input);
  assert.equal(payload.reasoning_effort,undefined);
  for (code of [307,401,403,429,500]) await assert.rejects(call(input),e=>!e.message.includes(key));
  code=200;secretEcho=true;
  await assert.rejects(call(input),/拦截/);
  assert.equal(count,9);
});
