import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import test from 'node:test';

const root = new URL('./public/', import.meta.url);
const scripts = await Promise.all(['math-utils.js','content-utils.js','original.js','integration.js','research-ui.js'].map(async name => [name, await readFile(new URL(name, root), 'utf8')]));
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return {promise,resolve,reject}; };
const flush = async () => { for (let i=0;i<12;i++) await Promise.resolve(); };
function harness() {
  const nodes = new Map(), listeners = {}, calls = [], replies = [];
  function node(id='') {
    const classes = new Set();
    return { id, value:'', textContent:'', innerHTML:'', dataset:{}, hidden:false, disabled:false, isConnected:true, open:false,
      classList:{add(...s){s.forEach(x=>classes.add(x));},remove(...s){s.forEach(x=>classes.delete(x));},contains(s){return classes.has(s);},toggle(s,on){if(on)classes.add(s);else classes.delete(s);}},
      children:[], style:{}, addEventListener(){}, querySelector(){return node();}, querySelectorAll(){return [];}, appendChild(){}, insertAdjacentHTML(){}, focus(){}, getClientRects(){return [1];},
      showModal(){this.open=true;},close(){this.open=false;},remove(){},setAttribute(){},scrollIntoView(){}, };
  }
  const document={body:node('body'),getElementById(id){if(!nodes.has(id))nodes.set(id,node(id));return nodes.get(id);},querySelectorAll(){return [];},querySelector(){return node();},createElement(){return node();},addEventListener(){}};
  const context=vm.createContext({console,document,URL,URLSearchParams,Map,Set,Promise,Date,Math,JSON,Blob,crypto:{randomUUID:()=>`progress-${calls.length}`},
    setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,clearInterval(){},requestAnimationFrame(){},
    localStorage:{getItem(){return null;},setItem(){},removeItem(){}},location:{search:'',assign(){}},history:{replaceState(){}},navigator:{},confirm:()=>true,
    lucide:{createIcons(){}}, fetch:async()=>{throw Error('Unexpected real fetch');},
  });
  context.window=context;
  context.addEventListener=(name,fn)=>{listeners[name]=fn;};
  for(const [name,code] of scripts)vm.runInContext(code,context,{filename:name});
  context.mockRequest=(path,method='GET',data)=>{const d=deferred();calls.push({path,method,data,...d});return d.promise;};
  context.recordReply=(...args)=>replies.push(args);
  vm.runInContext(`request = mockRequest; persistStudy = () => Promise.resolve(); stopPlayback = () => {}; syncView = () => {}; renderConversation = () => {}; renderQuiz = () => {}; startBoardPlayback = () => {}; renderNextBoardStep = () => {}; renderMathInContainer = () => {}; setREAState = () => {}; showToast = () => {}; appendChatMessage = () => 'bubble'; updateChatMessage = (...args) => recordReply(...args); renderResearchDetails = () => {};`,context);
  const run=code=>vm.runInContext(code,context);
  const course=(id='A')=>({id,title:id,units:[{id:'u1',lessons:[{id:'l1',title:'第一讲',slides:[],quiz:[]},{id:'l2',title:'第二讲',slides:[],quiz:[]}]}],defaultUnitId:'l1',study:{}});
  context.courseA=course();context.courseB=course('B');
  run(`activeCourse = courseA; appState.activeUnitId = 'l1'; appState.activeStage = 'lecture';`);
  for (const id of ['interruptInput','topicInput','noteEditor','practiceDocument','researchScope']) document.getElementById(id);
  return {run,nodes,calls,replies,context,listeners,course};
}
test('actual script override order: navigation wins over out-of-order course loads', async()=>{
  const h=harness();
  const a=h.run(`loadSavedCourse('A')`);await flush();
  const b=h.run(`loadSavedCourse('B')`);await flush();
  h.calls.find(x=>x.path==='/courses/B').resolve(h.course('B'));await b;
  h.calls.find(x=>x.path==='/courses/A').resolve(h.course('A'));await a;
  assert.equal(h.run('activeCourse.id'),'B');
});
test('deepen reuses running task after stage switch; old completion cannot render wrong stage',async()=>{
  const h=harness();const first=h.run(`showStage('learn')`);await flush();
  await h.run(`switchStage('lecture')`);
  const second=h.run(`switchStage('learn')`);await flush();
  assert.equal(h.calls.filter(x=>x.path.endsWith('/deepen')).length,1);
  h.calls[0].resolve([{title:'深入',bullets:[]}]);await Promise.all([first,second]);
  assert.equal(h.run('appState.activeStage'),'learn');assert.equal(h.run('currentLesson().deepSlides.length'),1);
});
test('research response never replaces another active course or renders a stale bubble',async()=>{
  const h=harness();h.nodes.get('interruptInput').value='问题';
  const task=h.run('handleInterruptSubmit()');await flush();
  h.run(`beginNavigation(); activeCourse = courseB;`);
  h.calls[0].resolve({id:'s1',lesson:'l1',answer:'旧回答'});await task;
  assert.equal(h.run('activeCourse.id'),'B');assert.equal(h.replies.length,0);
  assert.equal(h.calls.length,1);
});
test('same key dedup and target locks; old finally cannot clear a newer lock',async()=>{
  const h=harness();const d=deferred();h.context.d=d;
  const p=h.run(`runFrontendTask({key:'same',label:'first',lock:'L'},()=>d.promise)`);
  const q=h.run(`runFrontendTask({key:'same',label:'first',lock:'L'},()=>{throw Error('duplicate')})`);
  assert.equal(p,q);
  assert.equal(await h.run(`runFrontendTask({key:'other',label:'other',lock:'L'},()=>42)`),null);
  h.run(`targetLocks.set('L', {id:'newer'})`);d.resolve(1);await p;
  assert.equal(h.run(`targetLocks.get('L').id`),'newer');
  assert.equal(h.run(`frontendTasks.get('same').status`),'completed');
});
test('plan survives navigation without stealing modal and can be reopened from task data',async()=>{
  const h=harness();h.nodes.get('topicInput').value='topic';
  const p=h.run('handleCraftCourse()');await flush();h.run('beginNavigation()');
  h.calls[0].resolve({plan:{objective:'目标',steps:[]},searchProvider:'mock'});await p;
  assert.equal(h.run(`frontendTasks.get('plan:topic').plan.objective`),'目标');
  assert.equal(h.nodes.get('workModal').open,false);
});
test('notes and quiz old responses cannot update switched target or close new modal',async()=>{
  const h=harness();h.run('openNotes()');h.nodes.get('noteEditor').value='saved';
  h.context.btn={disabled:false,isConnected:true};const p=h.run('saveNote(btn)');await flush();
  h.run(`beginNavigation(); activeCourse = courseB; dialog('new modal');`);
  h.calls[0].resolve({});await p;
  assert.equal(h.run('activeCourse.notes'),undefined);assert.equal(h.nodes.get('workModal').open,true);
  const q=h.run('submitQuiz(btn)');await flush();h.run(`beginNavigation();appState.activeUnitId='l2'`);
  h.calls[1].resolve({study:{},results:[],score:100});await q;
  assert.equal(h.run('activeCourse.attempts'),undefined);
});
test('course creation uses one slot, records result, and never navigates on completion',async()=>{
  const h=harness();
  h.run(`researchUiState.title='new';`);
  const step={querySelector(selector){return {checked:true,value:selector==='[data-plan-category]'?'direct':'text'};}};
  h.context.document.getElementById('researchPlanSteps').querySelectorAll=()=>[step];
  h.context.document.getElementById('researchPlanObjective').value='objective';
  const p=h.run('createCourseWithConfirmedPlan()');await flush();
  assert.equal(h.calls[0].path,'/courses');
  h.run(`beginNavigation();activeCourse=courseB;`);
  const blocked=await h.run(`runFrontendTask({key:'another',label:'another',lock:'course-creation'},()=>99)`);
  assert.equal(blocked,null);
  h.calls[0].resolve(h.course('NEW'));await flush();
  h.calls.find(x=>x.path==='/courses?view=cards').resolve([]);await p;
  assert.equal(h.run('activeCourse.id'),'B');
  assert.equal(h.run(`[...frontendTasks.values()].find(t=>t.key.startsWith('course:')).resultCourseId`),'NEW');
});
test('navigation generation advances before awaiting study persistence',async()=>{
  const h=harness(), d=deferred();h.context.d=d;
  h.run(`persistStudy=()=>d.promise`);
  const p=h.run(`selectUnit('l2')`);
  h.run(`persistStudy=()=>Promise.resolve()`);
  const q=h.run(`selectUnit('l1')`);await q;d.resolve();await p;
  assert.equal(h.run('appState.activeUnitId'),'l1');
});
test('revisited course merges only research session, not stale full course state',async()=>{
  const h=harness();h.nodes.get('interruptInput').value='问题';
  const p=h.run('handleInterruptSubmit()');await flush();
  h.context.revisited=h.course();h.context.revisited.notes={l1:'new note'};
  h.run(`beginNavigation();activeCourse=revisited;`);
  h.calls[0].resolve({id:'s1',lesson:'l1',answer:'saved'});await p;
  assert.equal(h.run('activeCourse.researchSessions[0].id'),'s1');
  assert.equal(h.run('activeCourse.notes.l1'),'new note');assert.equal(h.replies.length,0);
});
test('lesson regeneration and practice generation exclude each other but not unrelated targets',async()=>{
  const h=harness();h.context.btn={disabled:false,isConnected:true};
  h.context.document.querySelectorAll=(selector)=>selector==='[data-practice-document]:checked'?[{value:'doc'}]:[];
  h.run(`serverMode={mode:'live',pdfTextbook:'enabled'}`);
  const p=h.run('generateLessonPractice(btn)');await flush();
  const r=await h.run('regenerateUnit()');assert.equal(r,null);
  assert.equal(h.calls.length,1);
  h.run(`beginNavigation(); appState.activeUnitId='l2'`);
  const q=h.run('regenerateUnit()');await flush();assert.equal(h.calls.length,2);
  h.calls[1].resolve(h.course());await q;
  h.calls[0].resolve({});await flush();h.calls[2].resolve(h.course());await p;
});
