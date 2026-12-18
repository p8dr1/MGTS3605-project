"use strict";
const find=id=>document.getElementById(id);
let catalog=[],selected="全部";
const statusNames=["全部","待提交","已截止","已提交","待同步"];
function node(tag,text,cls=""){
  const n=document.createElement(tag);
  n.className=cls;n.textContent=text;return n;
}
function due(a){
  if(!a.dueAt)return Infinity;
  const n=Date.parse(a.dueAt.length===10?a.dueAt+"T23:59:59.999+08:00":a.dueAt);
  return Number.isFinite(n)?n:Infinity;
}
function group(a){
  if(a.submitted===true)return "已提交";
  if(a.submitted!==false)return "待同步";
  return due(a)<Date.now()?"已截止":"待提交";
}
function label(a){
  if(!Number.isFinite(due(a)))return "未设截止时间";
  if(a.dueAt.length===10)return a.dueAt;
  return new Date(due(a)).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
}
function render(){
  const q=find("find").value.trim().toLowerCase(),filter=find("filter").value;
  const data=catalog.filter(c=>!filter || filter===c.id)
    .flatMap(c=>c.assignments.map(a=>({...a,course:c.id,courseName:c.name,imported:c.imported,state:group(a)})))
    .filter(a=>(a.name+" "+a.courseName).toLowerCase().includes(q));
  find("buckets").replaceChildren(...statusNames.map(name=>{
    const b=node("button",name);
    b.append(node("span",data.filter(a=>name==="全部"||a.state===name).length));
    b.setAttribute("aria-pressed",String(name===selected));
    b.onclick=()=>{selected=name;render();find("buckets").querySelector("[aria-pressed=true]").focus();};
    return b;
  }));
  const shown=data.filter(a=>selected==="全部"||a.state===selected).sort((a,b)=>{
    const priority=statusNames.indexOf(a.state)-statusNames.indexOf(b.state);
    if(priority)return priority;
    if(!Number.isFinite(due(a))||!Number.isFinite(due(b)))return due(a)-due(b);
    return a.state==="待提交"?due(a)-due(b):due(b)-due(a);
  });
  const rows=find("workRows");rows.replaceChildren();
  if(!shown.length){rows.append(node("p",q?"未找到匹配的作业":"当前范围内暂无作业","empty"));return;}
  const head=node("div","","workLine columns");
  for(const name of ["作业 / 课程","截止时间（北京）","状态",""])head.append(node("span",name));
  rows.append(head);
  const fragment = document.createDocumentFragment();
  for(const a of shown){
    const row=node("a","","workLine");row.href=Planner.link(a);
    const local=row.getAttribute("href").startsWith("/");
    if(!local){row.target="_blank";row.rel="noopener noreferrer";}
    const text=node("div","");text.append(node("strong",a.name),node("small",a.courseName));
    const time=node("div",label(a),"workDue");
    const remaining=due(a)-Date.now();
    if(a.state==="待提交" && remaining>0 && remaining<=72*3600000)
      time.append(node("small",remaining<3600000?"不足 1 小时":"剩余 "+Math.ceil(remaining/3600000)+" 小时","urgent"));
    const flag=node("span",a.state,"flag state-"+statusNames.indexOf(a.state));
    row.append(text,time,flag,node("span",local?"查看作业 →":"Canvas ↗","goWork"));
    fragment.append(row);
  }
  rows.append(fragment);
}
find("find").oninput=render;
find("filter").onchange=render;
Planner.watch(courses=>{catalog=courses;render();});
