import {groupCanvasTerms} from './canvas-terms.js';
import {candidates,supported,extract} from './web-reader.js';
const $=id=>document.getElementById(id), modal=$('canvasImportDialog'), status=$('canvasImportStatus');
const make=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
let files=[],selected=new Set(),busy=false,connected=false,remote=false,prepared=null,groups=[],current,term,screen,revision=0;
function show(next,title){
  screen=next;
  for(const id of ['webStart','webCourses','webFiles'])$(id).hidden=id!==next;
  $('canvasImportTitle').textContent=title;
  $('canvasImportConfirm').hidden=next!=='webFiles';
  $('canvasUnbind').hidden=!connected||next==='webFiles';
  $('canvasImportBack').hidden=next==='webStart';
  $('canvasImportBack').textContent=next==='webCourses'?'导入下载的课件':'返回';
  status.textContent='';modal.scrollTop=0;
}
function lock(on){
  busy=on;
  for(const id of ['webStart','webCourses','webFiles'])$(id).inert=on;
  for(const id of ['canvasImportClose','canvasImportBack','canvasUnbind','canvasImportConfirm'])$(id).disabled=on;
  if(!on&&screen==='webFiles')counter();
}
async function job(fn){
  if(busy)return;
  lock(true);
  try{await fn()}catch(e){
    if(e.status===401){connected=false;show('webStart','从 Canvas 导入');$('webAuth').hidden=false;$('canvasBind').textContent='重新授权';}
    status.textContent=e.message||'操作未完成，请重试。';
  }finally{lock(false)}
}
async function api(path,post=false,binary=false){
  const res=await fetch('/api/canvas/'+path,{method:post?'POST':'GET',cache:'no-store',redirect:'error'});
  if(!res.ok){const msg=await res.json().catch(()=>({}));throw Object.assign(Error(msg.error||'暂时无法连接 Canvas'),{status:res.status})}
  return binary?res.arrayBuffer():res.json();
}
function clear(){
  files=[];selected.clear();prepared=null;groups=[];current=term=null;
  for(const id of ['canvasCourseChoices','canvasTermSelect','canvasFileChoices'])$(id).replaceChildren();
  for(const id of ['webInput','webName','canvasCourseSearch'])$(id).value='';
  $('webNotice').textContent='';
}
async function open(result){
  clear();remote=false;connected=false;
  const rev=++revision;
  show('webStart','从 Canvas 导入');
  $('webAuth').hidden=true;$('webAuthInfo').textContent='正在确认学校授权状态…';
  if(!modal.open)modal.showModal();
  const message={expired:'授权已过期，请重试。',cancel:'已取消授权。',failed:'授权未完成，请稍后重试。',unavailable:'本站还未开通学校授权。'};
  try{
    const state=await api('binding');
    if(!modal.open||rev!==revision)return;
    connected=state.bound;
    $('webAuth').hidden=!state.available;
    $('webAuthInfo').textContent=state.available?'':'学校直连待开通。你可以先导入从 Canvas 下载的课件，无需安装软件或填写令牌。';
    $('canvasBind').textContent=connected?'选择 Canvas 课程':'前往交大 Canvas 授权 ↗';
    if(connected && !busy && screen==='webStart')await job(loadCourses);
    if(Object.hasOwn(message,result))status.textContent=message[result];
  }catch{$('webAuthInfo').textContent='暂时无法确认授权状态，仍可使用下载的课件。'}
}
$('openCanvasImport').onclick=()=>open('');
$('canvasImportClose').onclick=()=>modal.close();
modal.oncancel=e=>{if(busy)e.preventDefault()};
modal.onclose=()=>{revision++;clear()};
$('canvasBind').onclick=()=>job(async()=>{
  if(connected)return loadCourses();
  const {url}=await api('oauth/start',true);
  const target=new URL(url);
  if(target.origin!=='https://oc.sjtu.edu.cn'||target.pathname!=='/login/oauth2/auth')throw Error('授权地址无效。');
  location.assign(target.href);
});
$('canvasUnbind').onclick=()=>job(async()=>{
  await api('oauth/disconnect',true);
  connected=false;clear();show('webStart','从 Canvas 导入');
  $('webAuth').hidden=false;$('canvasBind').textContent='前往交大 Canvas 授权 ↗';
  status.textContent='本站已断开连接，导入的课程仍在学习空间。可在 Canvas 账户设置中撤销应用授权。';
});
async function loadCourses(){
  show('webCourses','选择 Canvas 课程');status.textContent='正在读取课程…';
  const data=await api('courses');
  ({groups,current}=groupCanvasTerms(data));term=current||groups[0];
  $('canvasTermSelect').replaceChildren(...groups.map(t=>new Option(t.label,t.key)));
  $('canvasTermSelect').value=term?.key||'';
  $('canvasCourseSearch').value='';
  $('canvasOtherTerms').hidden=groups.length<=1;
  $('canvasTermPicker').hidden=true;$('canvasTermToggle').setAttribute('aria-expanded','false');
  status.textContent='';listCourses();
}
function listCourses(){
  const key=$('canvasCourseSearch').value.toLowerCase().trim();
  const matches=(term?.courses||[]).filter(c=>(c.name+' '+c.code).toLowerCase().includes(key));
  $('canvasTermHeading').textContent=(term&&term===current?'本学期 · ':'')+(term?.label||'课程')+'（'+matches.length+' 门）';
  $('canvasCourseChoices').replaceChildren(...matches.map(c=>{
    const b=make('button',c.name);b.type='button';b.append(make('small',c.code));
    b.onclick=()=>job(async()=>{
      status.textContent='正在读取课件列表…';
      const all=await api('course-files/'+c.id);
      const items=all.filter(f=>supported(f.name)&&f.size<=32*1048576&&f.size>0)
        .map(f=>({...f,load:()=>api('file/'+c.id+'/'+f.id,false,true)}));
      if(!items.length)throw Error('这门课还没有可读取的课件。可以返回后导入已下载的文件。');
      select(items,c.name,true,items.length===all.length?'':(all.length-items.length)+' 份文件不支持或过大，未选入。');
    });
    return b;
  }));
}
$('canvasCourseSearch').oninput=listCourses;
$('canvasTermToggle').onclick=()=>{
  const box=$('canvasTermPicker');box.hidden=!box.hidden;
  $('canvasTermToggle').setAttribute('aria-expanded',String(!box.hidden));
};
$('canvasTermSelect').onchange=e=>{term=groups.find(t=>t.key===e.target.value);listCourses()};
function counter(){
  const all=$('canvasAllFiles');
  $('canvasSelectedCount').textContent='已选 '+selected.size+' / '+files.length;
  all.checked=files.length>0&&selected.size===files.length;all.indeterminate=!!selected.size&&!all.checked;
  $('canvasImportConfirm').disabled=busy||!selected.size||selected.size>40||!$('webName').value.trim();
}
function resetPrepared(){
  prepared=null;status.textContent='';$('canvasImportConfirm').textContent='确认导入';counter();
}
function draw(){
  $('canvasFileChoices').replaceChildren(...files.map((f,i)=>{
    const row=document.createElement('label'),box=document.createElement('input');
    box.type='checkbox';box.checked=selected.has(i);
    box.onchange=()=>{if(box.checked)selected.add(i);else selected.delete(i);resetPrepared()};
    row.append(box,make('span',f.name),make('small',f.size>=1048576?(f.size/1048576).toFixed(1)+' MB':Math.ceil(f.size/1024)+' KB'));
    return row;
  }));
  resetPrepared();
}
function select(items,title,isRemote,notice){
  files=items;remote=isRemote;selected=new Set(items.map((_,i)=>i));
  show('webFiles','选择导入的课件');
  $('webName').value=title.trim().slice(0,120);
  $('webNotice').textContent=(items.length>40?'每次最多 40 份，请取消部分勾选。 ':'')+notice;
  draw();
}
$('canvasAllFiles').onchange=e=>{selected=new Set(e.target.checked?files.map((_,i)=>i):[]);draw()};
$('webName').oninput=counter;
$('canvasImportBack').onclick=()=>{
  prepared=null;files=[];selected.clear();$('canvasFileChoices').replaceChildren();
  if(screen==='webFiles'&&remote){show('webCourses','选择 Canvas 课程');listCourses()}
  else{show('webStart','从 Canvas 导入');$('webAuth').hidden=!(connected||!$('webAuthInfo').textContent)}
};
async function readLocal(input){
  if(!input.length)return;
  status.textContent='正在整理文件…';
  const {files:items,notices}=await candidates(input);
  if(!items.length)throw Error(notices.slice(0,4).join('\n')||'请选择支持的课件。');
  const single=input.length===1?input[0].name.replace(/\.[^.]+$/,''):'';
  select(items,single||'我的 Canvas 课程',false,notices.length?'已跳过 '+notices.length+' 份文件。'+notices.slice(0,2).join('、'):'');
}
$('webDrop').onclick=()=>$('webInput').click();
$('webInput').onchange=e=>{const input=Array.from(e.target.files);e.target.value='';job(()=>readLocal(input))};
for(const event of ['dragover','dragleave','drop'])$('webDrop').addEventListener(event,e=>{
  e.preventDefault();$('webDrop').classList.toggle('over',event==='dragover');
  if(event==='drop'){const files=Array.from(e.dataTransfer.files);job(()=>readLocal(files))}
});
$('webExample').onclick=()=>job(async()=>{
  const res=await fetch('/example.zip');if(!res.ok)throw Error('示例未载入。');
  await readLocal([new File([await res.blob()],'示例 · 文本分析入门.zip')]);
});
$('canvasImportConfirm').onclick=()=>job(async()=>{
  if(!prepared){
    const chosen=files.filter((_,i)=>selected.has(i)),read=[],skipped=[];
    let excerpt=false,empty=0,chars=138000,limit=400;
    for(const [i,file] of chosen.entries()){
      const label='正在整理 '+(i+1)+' / '+chosen.length+' · '+file.name;
      status.textContent=label;
      try{
        const result=await extract(file,Math.floor(limit/(chosen.length-i)),Math.floor(chars/(chosen.length-i)),
          (n,total)=>status.textContent=label+' · 第 '+n+' / '+total+' 页');
        read.push(result.file);excerpt||=result.excerpt;empty+=result.empty;
        chars-=result.file.pages.reduce((n,p)=>n+p.text.length,0);
        limit-=result.file.pages.length;
      }catch(e){
        if(e.status===401)throw e;
        skipped.push(file.name+'：'+(/[\u4e00-\u9fff]/.test(e.message)?e.message.slice(0,100):'无法读取，请检查文件或网络'));
      }
    }
    if(!read.length)throw Error('没有读取到课件正文，未创建课程。\n'+skipped.slice(0,4).join('\n'));
    prepared={files:read,excerpt:excerpt||!!empty};
    if(skipped.length||excerpt||empty){
      status.textContent=[skipped.length?'有 '+skipped.length+' 份课件未读入。':'',...skipped.slice(0,3),
        empty?'跳过 '+empty+' 页无文字内容。':'',excerpt?'篇幅较长，已节选部分原文。可取消部分勾选后重新整理。':'',
        '再次确认后只保存已读取的内容。'].filter(Boolean).join('\n');
      $('canvasImportConfirm').textContent='仅导入已读取的 '+read.length+' 份';
      status.scrollIntoView({block:'nearest'});return;
    }
  }
  status.textContent='正在保存到学习空间…';
  const saved=await request('/courses/import-materials','POST',{title:$('webName').value.trim(),...prepared});
  modal.close();
  try{
    await refreshCourseList();renderHomeCourses();
    const card=document.querySelector('[data-open-course="'+saved.id+'"]');
    card?.focus({preventScroll:true});card?.scrollIntoView({block:'nearest'});
    showToast('已导入《'+saved.title+'》，共 '+saved.fileCount+' 份课件、'+saved.lessonCount+' 课。');
  }catch{showToast('课程已保存，请刷新首页查看。')}
});
const returned=new URLSearchParams(location.search).get('canvas');
if(returned){
  history.replaceState(null,'','/');
  window.addEventListener('load',()=>open(returned),{once:true});
}
$('webDelete').onclick=async()=>{
  const c=activeCourse;
  if(!c?.webMaterials || !confirm('删除《'+c.title+'》及该课程的笔记与进度？不会修改 Canvas 中的任何内容。'))return;
  try{
    stopPlayback();await persistStudy();await studyQueue;
    await request('/courses/'+c.id,'DELETE');
    activeCourse=null;
    await showCourseHome();showToast('已删除导入课程');
  }catch{showToast('删除失败，请刷新后重试。')}
};
