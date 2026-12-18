import assert from 'node:assert/strict';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {readFileSync} from 'node:fs';
// Offline execution of the built Worker; all outbound requests terminate at this fake institution.
const app='https://sjtuknow.hongxun1026.wang', canvas='https://oc.sjtu.edu.cn';
const secret=crypto.randomUUID(), sample=crypto.randomUUID(), verify=crypto.randomUUID();
const fileBytes=readFileSync('example.zip');
let calls=0,leaked=false,unsafe=false,exchanged=0;
const mf=new Miniflare(convertV4MiniflareOptions({
  modules:true,scriptPath:'.wrangler/build/worker.js',
  compatibilityDate:'2026-07-01',compatibilityFlags:['nodejs_compat','fetch_redirect_error'],
  bindings:{CANVAS_CLIENT_ID:'101',CANVAS_CLIENT_SECRET:secret},
  durableObjects:{ROOMS:{className:'StudyRoom',useSQLite:true}},
  outboundService:async req=>{
    const url=new URL(req.url);calls++;
    const auth=req.headers.get('authorization');
    if(req.headers.has('cookie')||req.url.includes(sample)||req.url.includes(secret))leaked=true;
    if(url.origin===canvas && url.pathname==='/login/oauth2/token'){
      const fields=new URLSearchParams(await req.text());
      if(fields.get('client_secret')!==secret||fields.get('code')!=='demo-only'||req.method!=='POST')return Response.json({},{status:400});
      exchanged++;
      return Response.json({access_token:sample,expires_in:3500,refresh_token:'ignored'});
    }
    if(url.origin===canvas && url.pathname.startsWith('/api/v1/')){
      if(auth!=='Bearer '+sample||req.method!=='GET')return Response.json({},{status:401});
      if(url.pathname==='/api/v1/courses'){
        if(url.searchParams.get('page')==='1')return Response.json([{id:1,name:'课程一',course_code:'A',term:{id:31,name:'2026-2027 Fall'}}],{headers:{Link:'<https://example.invalid/page>; rel="next"'}});
        return Response.json([{id:2,name:'课程二',course_code:'B',term:{id:32,name:'2025-2026 Fall'}}]);
      }
      if(url.pathname==='/api/v1/courses/1/files'){
        return Response.json([1,2,3,4].map(id=>({id,size:fileBytes.length,display_name:'第'+id+'节.pdf',
          url:canvas+'/files/'+id+'/download?verifier='+verify,locked_for_user:id===2,hidden_for_user:id===3})));
      }
    }
    if(auth)leaked=true;
    if(url.origin===canvas&&url.pathname==='/files/1/download'&&url.searchParams.get('verifier')===verify)return Response.redirect('https://s3.jcloud.sjtu.edu.cn/mock',302);
    if(url.origin===canvas&&url.pathname==='/files/4/download')return Response.redirect('https://example.invalid/mock',302);
    if(url.href==='https://s3.jcloud.sjtu.edu.cn/mock')return new Response(fileBytes);
    unsafe=true;return new Response(null,{status:400});
  }
}));
function browser(){
  const jar=new Map();
  const req=async(path,method='GET',headers={},expect=200)=>{
    const res=await mf.dispatchFetch(app+'/api/canvas/'+path,{method,redirect:'manual',headers:{
      origin:app,Cookie:[...jar].map(([k,v])=>k+'='+v).join('; '),...headers}});
    assert.equal(res.status,expect,path.split('?')[0]+' status '+res.status);
    for(const c of res.headers.getSetCookie()){
      assert.ok(c.includes('Secure')&&c.includes('HttpOnly'));
      assert.ok(!c.includes(sample)&&!c.includes(secret));
      const [k,v]=c.split(';')[0].split('=');
      jar.set(k,v);
    }
    return res;
  };
  return {jar,req};
}
try{
  const a=browser(),b=browser();
  assert.deepEqual(await (await a.req('binding')).json(),{bound:false,available:true});
  await b.req('binding');
  await a.req('oauth/start','POST',{origin:'https://example.invalid'},403);
  await a.req('courses','GET',{},401);
  const link=new URL((await (await a.req('oauth/start','POST')).json()).url);
  assert.equal(link.origin,canvas);assert.equal(link.pathname,'/login/oauth2/auth');
  assert.equal(link.searchParams.get('redirect_uri'),app+'/api/canvas/oauth/callback');
  assert.ok(!link.href.includes(secret));
  const path='oauth/callback?code=demo-only&state='+link.searchParams.get('state');
  const cross={origin:canvas,'sec-fetch-site':'cross-site'};
  const cb=async client=>(await client.req(path,'GET',cross,303)).headers.get('location');
  assert.equal(await cb(b),app+'/?canvas=expired');
  assert.equal(await cb(a),app+'/?canvas=ready');
  assert.equal(await cb(a),app+'/?canvas=expired');
  assert.equal(exchanged,1);
  assert.equal((await (await a.req('binding')).json()).bound,true);
  const key='__Host-sjtuknow-canvas';
  b.jar.set(key,a.jar.get(key));
  assert.equal((await (await b.req('binding')).json()).bound,false);
  const rows=await (await a.req('courses')).json();
  assert.deepEqual(rows.map(c=>c.name),['课程一','课程二']);
  const files=await (await a.req('course-files/1')).json();
  assert.deepEqual(files.map(f=>f.id),['1','4']);
  assert.ok(!JSON.stringify(files).includes(verify));
  await a.req('file/1/2','GET',{},404);
  await a.req('file/1/4','GET',{},403);
  const file=await a.req('file/1/1');
  assert.deepEqual(Buffer.from(await file.arrayBuffer()),fileBytes);
  const previous=a.jar.get(key);
  await a.req('oauth/disconnect','POST');
  a.jar.set(key,previous);
  await a.req('courses','GET',{},401);
  assert.equal(unsafe,false);assert.equal(leaked,false);
  console.log('Passed simulated OAuth, state consumption, isolated grants, pagination, file visibility, signed download, disconnect. Mock calls:',calls);
}finally{await mf.dispose()}
