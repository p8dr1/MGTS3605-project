"use strict";
const byId=id=>document.getElementById(id);
const make=(tag,cls,text)=>{
  const el=document.createElement(tag);
  el.className=cls;el.textContent=text;return el;
};
let course, lessons=[], selected, page=0, results=[], requestId=0;
const size=4;
const label=s=>String(s||"").replace(/^(第\s*\d+\s*(讲|章|单元)|板书\s*\d+|\d+[.、]\s+)[：:·\s]*/,"").replace(/\*\*/g,"").trim();
function connect(a,b){
  const base=byId("map").getBoundingClientRect();
  const from=a.getBoundingClientRect(),to=b.getBoundingClientRect();
  const x=from.right-base.left, y=from.top-base.top+from.height/2;
  const X=to.left-base.left, Y=to.top-base.top+to.height/2;
  const path=document.createElementNS("http://www.w3.org/2000/svg","path");
  path.setAttribute("d","M"+x+" "+y+" C"+[(x+X)/2,y,(x+X)/2,Y,X,Y].join(" "));
  if(b.classList.contains("picked")||b.classList.contains("onPath"))path.setAttribute("class","pathActive");
  byId("edges").append(path);
}
function draw(){
  byId("edges").replaceChildren();
  if(matchMedia("(max-width:650px)").matches)return;
  for(const branch of byId("branches").children){
    const [unit,leaves]=branch.children;
    connect(byId("origin"),unit);
    for(const leaf of leaves.children)connect(unit,leaf);
  }
}
function list(){
  const q=byId("query").value.toLowerCase().trim();
  results=lessons.map(l=>({...l,visible:l.nodes.filter(p=>
    (l.title+" "+p.name+" "+p.text).toLowerCase().includes(q))})).filter(l=>l.visible.length);
  page=0;selected=results[0]?.visible[0];render();
}
function render(){
  const count=results.reduce((n,l)=>n+l.visible.length,0);
  byId("graphCount").textContent=results.length+" 讲 · "+count+" 个知识点 · 根据课程板书整理";
  byId("origin").textContent=course.title.split("：")[0];
  byId("origin").title=course.title;
  byId("pageLabel").textContent=results.length?(page+1)+" / "+Math.ceil(results.length/size):"0 / 0";
  byId("older").disabled=!page;byId("newer").disabled=(page+1)*size>=results.length;
  const branches=byId("branches");branches.replaceChildren();
  byId("mapPane").hidden=!count;
  if(!count){byId("inspector").textContent=lessons.length?"没有匹配的知识点":"课程还没有讲次，生成板书后即可查看。";draw();return;}
  for(const l of results.slice(page*size,page*size+size)){
    const section=make("div","branch","");
    const unit=make("button","unitNode"+(selected.lesson===l.id?" onPath":""),"");
    unit.append(make("small","","第 "+(l.index+1)+" 讲"),make("span","",l.title));
    unit.title=l.title;
    unit.onclick=()=>pick(l.visible[0]);
    const leaves=make("div","leaves","");
    let start=Math.max(0,Math.min(l.visible.indexOf(selected)-1,l.visible.length-3));
    for(const p of l.visible.slice(start,start+3)){
      const node=make("button","leaf"+(p===selected?" picked":""),p.name);
      node.title=p.name;
      node.onclick=()=>pick(p);node.setAttribute("aria-pressed",String(p===selected));
      leaves.append(node);
    }
    if(l.visible.length>3){
      const more=make("button","moreLeaves","全部 "+l.visible.length+" 个知识点 →");
      more.onclick=()=>pick(l.visible[0],true);
      leaves.append(more);
    }
    section.append(unit,leaves);branches.append(section);
  }
  inspect();draw();
}
function pick(p,all=false){
  selected=p;
  render();
  if(all)byId("siblings").open=true;
  if(matchMedia("(max-width:940px)").matches)byId("inspector").scrollIntoView({behavior:"smooth",block:"start"});
}
function inspect(){
  const node=selected, box=byId("inspector");
  const l=lessons.find(l=>l.id===node.lesson);
  box.replaceChildren(make("small","pointMeta","第 "+(l.index+1)+" 讲  /  板书 "+(node.index+1)),make("h2","",node.name));
  const content=make("div","pointText",node.text||"本讲尚未生成详细板书。");
  box.append(content);
  if(window.renderMathInElement)renderMathInElement(content,{throwOnError:false,delimiters:[
    {left:"$$",right:"$$",display:true},{left:"$",right:"$",display:false},
    {left:"\\(",right:"\\)",display:false},{left:"\\[",right:"\\]",display:true}]});
  const a=make("a","calendarLink","进入本讲 →");
  a.href="/?"+new URLSearchParams({study:course.id,lesson:l.id});box.append(a);
  const group=make("details","","");group.id="siblings";group.open=l.nodes.length<=7;
  group.append(make("summary","","本讲知识点 · "+l.nodes.length));
  for(const p of l.nodes){
    const jump=make("button",p===node?"current":"",p.name);
    jump.onclick=()=>{
      if(byId("query").value){byId("query").value="";list();page=Math.floor(results.findIndex(x=>x.id===l.id)/size);}
      pick(p,true);
    };
    group.append(jump);
  }
  box.append(group);
  // Cross-lecture edges only when a full topic name appears verbatim in the other board.
  const specific=s=>s.length>=4 && !/^(例子与应用|本讲小结|课堂小结|练习与思考|知识回顾)$/.test(s);
  const other=lessons.filter(v=>v.id!==l.id).flatMap(v=>v.nodes).filter(p=>
    (specific(p.name) && (node.text+" "+node.name).includes(p.name)) ||
    (specific(node.name) && (p.text+" "+p.name).includes(node.name)));
  if(other.length)box.append(make("h3","","跨讲关联 · 同名概念"));
  for(const p of other.slice(0,6)){
    const b=make("button","related","第 "+(lessons.find(x=>x.id===p.lesson).index+1)+" 讲 · "+p.name);
    b.onclick=()=>{byId("query").value="";list();page=Math.floor(results.findIndex(x=>x.id===p.lesson)/size);pick(p);};
    box.append(b);
  }
}
async function read(url){
  const response=await fetch(url,{cache:"no-store"});
  if(!response.ok)throw Error("课程加载失败，请返回首页重试。");
  return response.json();
}
async function load(){
  const run=++requestId;
  byId("graphCount").textContent="正在整理知识点…";
  byId("query").disabled=true;
  byId("subject").disabled=false;
  byId("graphCard").hidden=true;byId("inspector").hidden=true;
  try{
    const id=byId("subject").value;
    const data=await read("/api/courses/"+encodeURIComponent(id));
    if(run!==requestId)return;
    course=data;
    lessons=course.units.flatMap(u=>u.lessons||[]).map((l,index)=>{
      const title=label(l.title)||"第 "+(index+1)+" 讲";
      const slides=l.slides?.length?l.slides:l.originalSteps||[];
      const nodes=slides.map((s,i)=>{
        const points=(s.bullets||[]).join("\n\n");
        const prose=s.narration || s.narrative || "";
        const formula=s.formula?("\n\n$$"+String(s.formula).replace(/^\$+|\$+$/g,"")+"$$"):"";
        return {name:label(s.title)||title,lesson:l.id,index:i,text:((points||prose)+formula).replace(/\*\*/g,"")};
      });
      return {id:l.id,title,index,nodes};
    });
    byId("graphCard").hidden=false;byId("inspector").hidden=false;
    byId("query").value="";byId("query").disabled=false;list();
    if(!lessons.some(l=>l.nodes.length))byId("inspector").textContent="本课暂无可展示的板书。";
    history.replaceState(null,"","/graph.html?course="+encodeURIComponent(id));
  }catch(error){if(run===requestId)byId("graphCount").textContent=error.message;}
}
async function start(){
  const cards=await read("/api/courses?view=cards");
  const old=new Set(cards.map(c=>c.versionOf).filter(Boolean));
  const current=cards.filter(c=>!old.has(c.id));
  if(!current.length){byId("graphCount").textContent="暂无课程，请先在首页创建课程。";return;}
  const filter=byId("subject");
  filter.replaceChildren(...current.map(c=>new Option(c.title,c.id)));
  const preferred=new URLSearchParams(location.search).get("course")||localStorage.getItem("rea_last_course");
  if(current.some(c=>c.id===preferred))filter.value=preferred;
  filter.onchange=load;
  byId("query").oninput=list;
  for(const [id,step] of [["older",-1],["newer",1]])byId(id).onclick=()=>{
    page+=step;selected=results[page*size].visible[0];render();
  };
  new ResizeObserver(draw).observe(byId("map"));
  await load();
}
start().catch(e=>byId("graphCount").textContent=e.message);
