"use strict";
const get=id=>document.getElementById(id);
const element=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const chinaDate=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit"});
const chinaTime=new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
function dateKey(timestamp){
  if(!timestamp)return "";
  const date=new Date(timestamp);
  if(Number.isNaN(date.valueOf()))return "";
  const [day,month,year]=chinaDate.format(date).split("/");
  return [year,month,day].join("-");
}
const now=dateKey(new Date());
let courses=[], month=now.slice(0,7), day="";
function entries(){
  return courses.filter(c=>!get("filter").value || c.id===get("filter").value)
    .flatMap(c=>c.assignments.map(a=>({...a,course:c.id,courseName:c.name,imported:c.imported,date:dateKey(a.dueAt)})))
    .sort((a,b)=>(Date.parse(a.dueAt)||0)-(Date.parse(b.dueAt)||0) || a.name.localeCompare(b.name,"zh-CN"));
}
function initialMonth(){
  const dates=entries().map(a=>a.date).filter(Boolean);
  const current=now.slice(0,7);
  month=dates.some(d=>d.startsWith(current))?current:(dates.find(d=>d>=now) || dates.at(-1) || now).slice(0,7);
  day="";
}
function linkFor(a){
  const link=element("a",a.name);
  link.href=Planner.link(a);
  if(link.origin!==location.origin){link.target="_blank";link.rel="noopener noreferrer";}
  const dot=element("i","");dot.className="statusDot "+CanvasStatus.state(a);dot.setAttribute("aria-hidden","true");link.prepend(dot);
  link.title=a.courseName+" · "+a.name+" · "+CanvasStatus.text(a);
  link.setAttribute("aria-label",a.name+"，"+CanvasStatus.text(a));
  return link;
}
function agendaItem(a){
  const li=element("li","");li.className="calendarEvent";
  const label=a.date ? Number(a.date.slice(5,7))+"月"+Number(a.date.slice(-2))+"日"+(a.dueAt.length===10?"（未注明时刻）":" "+chinaTime.format(new Date(a.dueAt))) : "截止时间待定";
  const time=element("time",label);if(a.date)time.dateTime=a.dueAt;
  const info=element("div","");info.append(linkFor(a),element("small",a.courseName+" · "+CanvasStatus.text(a)+(CanvasStatus.label(a)==="已截止"?" · 已截止":"")));
  li.append(time,info);return li;
}
function moveMonth(offset){
  const [y,m]=month.split("-").map(Number);
  month=new Date(Date.UTC(y,m-1+offset,1)).toISOString().slice(0,7);day="";render();
}
function render(){
  const all=entries(), due=all.filter(a=>a.date.startsWith(month)), undated=all.filter(a=>!a.date);
  const [y,m]=month.split("-").map(Number);
  get("monthTitle").textContent=y+"年"+m+"月";
  get("unknownLegend").hidden=!all.some(a=>a.submitted==null);
  get("count").textContent=due.length+" 项作业截止 · 北京时间";
  const grid=get("days");grid.replaceChildren();
  const offset=(new Date(Date.UTC(y,m-1,1)).getUTCDay()+6)%7;
  for(let i=0;i<offset;i++)grid.append(element("div",""));
  const total=new Date(Date.UTC(y,m,0)).getUTCDate();
  for(let i=1;i<=total;i++){
    const key=month+"-"+String(i).padStart(2,"0"), list=due.filter(a=>a.date===key);
    const cell=element("div","");cell.className="day"+(list.length?" hasEvents":"");
    const button=element("button",String(i));button.type="button";
    button.setAttribute("aria-label",m+"月"+i+"日，"+list.length+" 项作业截止");
    button.setAttribute("aria-pressed",String(day===key));if(key===now)button.setAttribute("aria-current","date");
    button.onclick=()=>{day=day===key?"":key;render();get("days").querySelectorAll("button")[i-1].focus();};
    if(list.length){
      const dots=element("span","");dots.className="mobileDots";
      for(const a of list){const dot=element("i","");dot.className="statusDot "+CanvasStatus.state(a);dots.append(dot);}
      dots.setAttribute("aria-hidden","true");button.append(dots);
      button.setAttribute("aria-label",button.getAttribute("aria-label")+"，"+list.map(a=>a.name+" "+CanvasStatus.text(a)).join("，"));
    }
    cell.append(button,...list.slice(0,2).map(linkFor));
    if(list.length>2)cell.append(element("small","共 "+list.length+" 项"));
    grid.append(cell);
  }
  const visible=day?due.filter(a=>a.date===day):due;
  get("agendaTitle").textContent=day?m+"月"+Number(day.slice(-2))+"日截止":"本月截止";
  get("allDays").hidden=!day;
  get("events").replaceChildren(...(visible.length?visible.map(agendaItem):[element("li","这"+(day?"一天":"个月")+"没有作业截止。")]));
  get("undated").hidden=!undated.length;get("undatedEvents").replaceChildren(...undated.map(agendaItem));
}
get("prev").onclick=()=>moveMonth(-1);get("next").onclick=()=>moveMonth(1);
get("today").onclick=()=>{month=now.slice(0,7);day=now;render();};
get("allDays").onclick=()=>{day="";render();};
get("filter").onchange=()=>{const url=new URL(location.href);if(get("filter").value)url.searchParams.set("course",get("filter").value);else url.searchParams.delete("course");
  history.replaceState(null,"",url);initialMonth();render();};
Planner.watch((rows,initial)=>{
  courses=rows;
  document.querySelector(".month").hidden=get("agenda").hidden=false;
  if(initial)initialMonth();
  render();
});
