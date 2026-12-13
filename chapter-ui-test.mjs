import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import test from 'node:test';

const scripts = await Promise.all(['math-utils.js', 'content-utils.js', 'original.js', 'integration.js', 'research-ui.js'].map(async name => [name, await readFile(new URL(`./public/${name}`, import.meta.url), 'utf8')]));
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
function deferred() { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
function fixture(id = 'A') {
  return { id, title: '章节课程', structureVersion: 2, units: [
    { id: 'u1', title: '第一章', lessons: [{ id: 'l1', title: '知识点甲', slides: [], quiz: [] }, { id: 'l2', title: '知识点乙', slides: [], quiz: [] }] },
    { id: 'u2', title: '第二章', lessons: [] },
  ], study: {}, notes: {}, conversations: {}, defaultUnitId: 'l1' };
}
function harness() {
  const nodes = new Map(), timers = [], requests = [], uploads = [], toasts = [], selectors = new Map();
  function node(id = '') {
    const classes = new Set();
    return { id, value: '', textContent: '', innerHTML: '', dataset: {}, hidden: false, disabled: false, isConnected: true, open: false, files: [], checked: false,
      classList: { add(...items) { items.forEach(item => classes.add(item)); }, remove(...items) { items.forEach(item => classes.delete(item)); }, contains(item) { return classes.has(item); }, toggle(item, on) { if (on) classes.add(item); else classes.delete(item); } },
      children: [], style: {}, listeners: {}, addEventListener(name, fn) { this.listeners[name] = fn; }, querySelector() { return node(); }, querySelectorAll(selector) { return selectors.get(`${id}:${selector}`) || []; }, appendChild(child) { this.children.push(child); }, insertAdjacentHTML() {}, focus() {}, getClientRects() { return [1]; },
      showModal() { this.open = true; }, close() { this.open = false; this.listeners.close?.(); }, remove() {}, setAttribute() {}, scrollIntoView() {}, scrollTo() {},
    };
  }
  const document = { body: node('body'), getElementById(id) { if (!nodes.has(id)) nodes.set(id, node(id)); return nodes.get(id); }, querySelectorAll(selector) { return selectors.get(selector) || []; }, querySelector() { return node(); }, createElement() { return node(); }, addEventListener() {} };
  const context = vm.createContext({ console, document, URL, URLSearchParams, Map, Set, Promise, Date, Math, JSON, Blob,
    crypto: { randomUUID: () => `request-${requests.length}` }, setTimeout(fn) { timers.push(fn); return timers.length; }, clearTimeout() {}, setInterval() { return 1; }, clearInterval() {}, requestAnimationFrame() {},
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} }, location: { search: '', assign() {} }, history: { replaceState() {} }, navigator: {}, confirm: () => true,
    lucide: { createIcons() {} }, fetch: async (url, options) => { uploads.push({ url, options }); return { ok: true, async json() { return {}; } }; },
  });
  context.window = context;
  context.addEventListener = () => {};
  for (const [name, source] of scripts) vm.runInContext(source, context, { filename: name });
  let responder = () => { throw Error('Unexpected request'); };
  context.mockRequest = (path, method = 'GET', data) => { requests.push({ path, method, data }); return Promise.resolve().then(() => responder(path, method, data)); };
  context.toast = message => toasts.push(message);
  const run = source => vm.runInContext(source, context);
  run(`request = mockRequest; showToast = toast; startBoardPlayback = () => {}; renderNextBoardStep = () => {}; renderMathInContainer = () => {}; setREAState = () => {};`);
  context.course = fixture();
  run(`activeCourse = course; appState.activeUnitId = 'l1'; appState.currentChapterId = 'u1'; appState.activeStage = 'lecture'; document.body.dataset.view = 'course'; serverMode = {pdfTextbook:'enabled'};`);
  return { nodes, timers, requests, uploads, toasts, selectors, context, run, reply(fn) { responder = fn; }, node, document };
}

test('chapter outline preserves every knowledge point, chapter selection and independent collapse', () => {
  const h = harness();
  h.run('syncView()');
  const html = h.document.getElementById('courseOutlineContainer').innerHTML;
  assert.match(html, /知识点甲/); assert.match(html, /知识点乙/); assert.match(html, /第二章/);
  assert.equal((html.match(/data-lesson-stage=/g) || []).length, 8);
  assert.equal(h.run('appState.activeUnitId'), 'l1');
  h.run(`chapterCollapsed.add('A:u1'); syncView()`);
  assert.match(h.document.getElementById('courseOutlineContainer').innerHTML, /<div hidden>/);
  assert.equal(h.run('appState.activeUnitId'), 'l1');
});

test('legacy multi-lesson courses keep all lessons while standalone demo renderer remains compatible', () => {
  const h = harness(); h.run(`delete activeCourse.structureVersion; syncView()`);
  assert.equal(h.run('UNIVERSAL_COURSES.connected.units.length'), 2);
  assert.match(h.document.getElementById('courseOutlineContainer').children.map(node => node.innerHTML).join(''), /知识点乙/);
  h.run(`appState.currentCourseKey='economics'; renderCourseOutline()`);
  assert.equal(h.document.getElementById('courseOutlineContainer').children.length >= 5, true);
});

test('blank course creation is explicit, returns an open action and never steals navigation', async () => {
  const h = harness(), pending = deferred();
  h.reply(path => path === '/courses/blank' ? pending.promise : []);
  h.run(`openBlankCourseEditor()`); h.document.getElementById('blankCourseTitle').value = '新空课';
  const promise = h.run('createBlankCourse()'); await flush();
  assert.equal(h.requests[0].path, '/courses/blank'); assert.equal(h.requests[0].method, 'POST');
  h.run(`beginNavigation(); activeCourse = {...course,id:'B'}; dialog('另一页面弹窗')`);
  pending.resolve({ id: 'blank', title: '新空课', structureVersion: 2, units: [] }); await promise;
  assert.equal(h.run('activeCourse.id'), 'B');
  assert.match(h.document.getElementById('workModal').innerHTML, /另一页面弹窗/);
  assert.equal(h.run(`[...frontendTasks.values()][0].resultCourseId`), 'blank');
});

test('loading an empty chapter course never writes migration/study or dereferences lesson zero', async () => {
  const h = harness();
  h.run(`activeCourse=null; appState.activeUnitId=''`);
  h.reply(path => { assert.equal(path, '/courses/empty'); return { id: 'empty', title: '空课程', structureVersion: 2, units: [] }; });
  await h.run(`loadSavedCourse('empty')`);
  assert.equal(h.run('activeCourse.id'), 'empty'); assert.equal(h.run('appState.activeUnitId'), '');
  assert.match(h.document.getElementById('whiteboardContent').innerHTML, /创建第一章/);
  assert.equal(h.requests.length, 1);
  const controls = [h.node('note'), h.node('question')]; h.selectors.set('[data-requires-lesson]', controls);
  h.run(`syncView()`); assert.ok(controls.every(node => node.disabled));
});

test('selecting empty chapter clears stale lesson UI and no-lesson actions send no request', async () => {
  const h = harness(); h.run(`persistStudy=()=>Promise.resolve()`);
  await h.run(`selectChapter('u2')`);
  assert.equal(h.run('appState.currentChapterId'), 'u2'); assert.equal(h.run('appState.activeUnitId'), '');
  assert.match(h.document.getElementById('whiteboardContent').innerHTML, /管理本章课件/);
  h.document.getElementById('interruptInput').value = '问题';
  await h.run(`regenerateUnit(); openNotes(); handleInterruptSubmit(); exportMarkdown(); replayBoard()`);
  assert.equal(h.requests.length, 0);
});

test('migration requires confirmation and explicitly supports Canvas while preserving lesson IDs', async () => {
  const h = harness(); h.run(`delete activeCourse.structureVersion`); h.context.confirm = () => false;
  assert.equal(await h.run('enableChapterMode()'), false); assert.equal(h.requests.length, 0);
  h.context.confirm = () => true; h.reply(() => fixture());
  assert.equal(await h.run('enableChapterMode()'), true);
  assert.equal(h.requests[0].path, '/courses/A/chapter-mode/init'); assert.equal(h.requests[0].method, 'POST');
  h.run(`activeCourse.canvas={id:'canvas-1'}; delete activeCourse.structureVersion`);
  assert.equal(await h.run('enableChapterMode()'), true); assert.equal(h.requests.length, 2);
  assert.equal(h.run('isChapterCourse()'), true);
  assert.equal(h.run('courseLessons()[0].id'), 'l1');
});

test('chapter materials scopes GET and uploads every raw PDF independently using x-unit-id', async () => {
  const h = harness(); h.reply(() => []);
  await h.run('openChapterMaterials()');
  assert.ok(h.requests.some(request => request.path === '/courses/A/pdf-documents?unitId=u1'));
  const files = [{ name: '坏文件.pdf', size: 3 }, { name: '第二份.pdf', size: 3 }];
  h.document.getElementById('chapterPdfFile').files = files; h.document.getElementById('chapterPdfConsent').checked = true;
  h.context.fetch = async (url, options) => {
    h.uploads.push({ url, options });
    if (h.uploads.length === 1) return { ok: false, async json() { return { error: '第一份上传失败' }; } };
    return { ok: true, async json() { return {}; } };
  };
  const result = await h.run('uploadChapterPdfs(chapterMaterialModal)');
  assert.equal(result.succeeded, 1); assert.equal(result.failed, 1); assert.equal(h.uploads.length, 2);
  assert.equal(h.uploads[0].options.headers['X-Unit-Id'], 'u1'); assert.equal(h.uploads[1].options.body, files[1]);
  assert.equal(h.uploads[1].options.headers['Content-Type'], 'application/pdf');
  assert.equal(h.run(`chapterMaterialsState('A','u1').failures.length`), 1);
  assert.match(h.document.getElementById('chapterDocumentList').innerHTML, /第一份上传失败/);
});

test('upload completion cannot change a newly opened modal or another course', async () => {
  const h = harness(), pending = deferred(); h.reply(() => []); await h.run('openChapterMaterials()');
  h.document.getElementById('chapterPdfFile').files = [{ name: '课件.pdf', size: 5 }]; h.document.getElementById('chapterPdfConsent').checked = true;
  h.context.fetch = () => pending.promise;
  const promise = h.run('uploadChapterPdfs(chapterMaterialModal)'); await flush();
  h.run(`beginNavigation(); activeCourse={...course,id:'B'}; dialog('新弹窗')`);
  pending.resolve({ ok: true, async json() { return {}; } }); await promise;
  assert.equal(h.run('activeCourse.id'), 'B'); assert.match(h.document.getElementById('workModal').innerHTML, /新弹窗/);
});

test('joint chapter generation submits documentIds/requestKey, appends only the target and does not navigate', async () => {
  const h = harness(), pending = deferred();
  const docs = [{ id: 'd1', name: '一.pdf', status: 'ready', canRebuild: true }, { id: 'd2', name: '二.pdf', status: 'ready', canRebuild: true }];
  let submitted = false;
  h.reply((path, method) => {
    if (path.includes('pdf-documents')) return docs;
    if (path.endsWith('/generate')) { submitted = true; return { id: 'j1', kind: 'chapter', unitId: 'u1', status: 'queued' }; }
    if (path.endsWith('pdf-jobs')) return submitted ? pending.promise : [];
    if (path === '/courses/A') {
      const course = fixture(); course.units[0].lessons.push({ id: 'l3', title: '新知识点', slides: [], quiz: [] }); course.notes.l1 = '旧服务端笔记'; return course;
    }
    if (path === '/courses?view=cards') return [];
    throw Error(path + method);
  });
  await h.run('openChapterMaterials()');
  const promise = h.run('generateChapterKnowledge(chapterMaterialModal)'); await flush();
  const post = h.requests.find(request => request.path.endsWith('/generate'));
  assert.deepEqual([...post.data.documentIds], ['d1', 'd2']); assert.ok(post.data.requestKey);
  const viewVersion = h.run('viewVersion');
  h.run(`activeCourse.notes.l1='新笔记'; appState.currentChapterId='u2'; appState.activeUnitId=''; dialog('留在当前页面')`);
  pending.resolve([{ id: 'j1', kind: 'chapter', unitId: 'u1', status: 'completed', result: { courseId: 'A', unitId: 'u1', lessonIds: ['l3'] } }]); await promise;
  assert.equal(h.run('activeCourse.units[0].lessons.length'), 3); assert.equal(h.run('activeCourse.notes.l1'), '新笔记');
  assert.equal(h.run('appState.currentChapterId'), 'u2'); assert.equal(h.run('viewVersion'), viewVersion);
  assert.match(h.document.getElementById('workModal').innerHTML, /留在当前页面/);
  assert.equal(h.requests.some(request => request.path.includes('pdf-rebuild')), false);
});

test('practice document cache is course+chapter scoped and POST accepts a multi-PDF selection', async () => {
  const h = harness();
  h.reply(path => path.includes('pdf-documents') ? [{ id: path.includes('u1') ? 'd1' : 'd2', name: '课件.pdf', status: 'ready', canRebuild: true }] : fixture());
  h.run('practiceControls()'); await flush();
  assert.equal(h.run(`practiceDocumentCache.get('A:u1')[0].id`), 'd1');
  h.run(`activeCourse.units[1].lessons=[{id:'l3',title:'其他章知识点',slides:[],quiz:[]}]; appState.activeUnitId='l3'; practiceControls()`); await flush();
  assert.equal(h.run(`practiceDocumentCache.get('A:u2')[0].id`), 'd2');
  h.selectors.set('[data-practice-document]:checked', [{ value: 'd2' }, { value: 'd3' }]); h.context.btn = { disabled: false, isConnected: true };
  await h.run('generateLessonPractice(btn)');
  const post = h.requests.find(request => request.path.endsWith('/practice'));
  assert.deepEqual([...post.data.documentIds], ['d2', 'd3']); assert.equal(post.data.lesson, 'l3'); assert.equal(post.data.documentId, undefined);
});

test('manual chapter create/rename use explicit write routes without losing existing lesson objects', async () => {
  const h = harness();
  h.run(`persistStudy=()=>Promise.resolve(); openChapterEditor()`);
  h.document.getElementById('chapterTitleInput').value = '新手工章';
  h.reply((path, method, data) => {
    if (path === '/courses?view=cards') return [];
    const course = fixture();
    if (method === 'POST') course.units.push({ id: 'u3', title: data.title, lessons: [] });
    else course.units[0].title = data.title;
    return course;
  });
  await h.run(`saveChapter('A','',modalVersion)`);
  assert.equal(h.requests[0].path, '/courses/A/units'); assert.equal(h.requests[0].method, 'POST');
  assert.equal(h.run('appState.currentChapterId'), 'u3');
  h.run(`activeCourse.units[0].lessons[0].extra='keep'; openChapterEditor('u1')`);
  h.document.getElementById('chapterTitleInput').value = '改后的章名';
  await h.run(`saveChapter('A','u1',modalVersion)`);
  assert.equal(h.requests.find(request => request.method === 'PATCH').path, '/courses/A/units/u1');
  assert.equal(h.run(`activeCourse.units[0].title`), '改后的章名');
  assert.equal(h.run(`activeCourse.units[0].lessons[0].extra`), 'keep');
});

test('Canvas chapters query is handled as a course entry instead of returning home', async () => {
  const h = harness();
  h.context.location.search = '?course=canvas-61&chapters=1';
  h.run(`savedCourses=[{id:'canvas-61',canvas:{id:'61'},structureVersion:2}]`);
  h.reply(path => path === '/courses/canvas-61' ? ({ ...fixture('canvas-61'), canvas: { id: '61', files: [] } }) : []);
  await h.run(`loadSavedCourse('canvas-61')`);
  assert.equal(h.run('activeCourse.id'), 'canvas-61');
  assert.equal(h.context.document.body.dataset.view, 'course');
});

test('Canvas v2 loads flat lesson IDs without redirect and exposes chapter entry', async () => {
  const h = harness(), redirects = [];
  h.context.location.assign = url => redirects.push(url);
  h.run(`activeCourse=null; savedCourses=[{id:'A',canvas:{id:'99'},structureVersion:2}]`);
  h.reply(() => ({ ...fixture(), canvas: { id: '99', files: [] } }));
  await h.run(`loadSavedCourse('A','l2')`);
  assert.deepEqual(redirects, []); assert.equal(h.run('appState.activeUnitId'), 'l2');
  assert.equal(h.document.getElementById('chapterToolbar').hidden, false);
  const html = await readFile(new URL('./public/canvas.html', import.meta.url), 'utf8');
  assert.match(html, /id="myChapters"/);
  const js = await readFile(new URL('./public/canvas-ui.js', import.meta.url), 'utf8');
  assert.match(js, /canvasSnapshot/); assert.match(js, /unit.lessonId/);
});

test('Canvas snapshot is read-only, does not persist study and directs back to chapters', async () => {
  const h = harness(); h.context.location.search='?canvasSnapshot=1';
  h.run(`activeCourse=null`);
  h.reply(path => { assert.equal(path, '/courses/A?view=canvas-snapshot'); return { ...fixture(), canvas:{id:'99',files:[]}, readOnlySnapshot:true }; });
  await h.run(`loadSavedCourse('A','l1')`);
  const count=h.requests.length;
  await h.run(`persistStudy(); openNotes(); regenerateUnit(); generateLessonPractice({}); handleInterruptSubmit()`);
  assert.equal(h.requests.length,count); assert.equal(h.document.getElementById('snapshotNotice').hidden,false);
  assert.match(h.document.getElementById('snapshotChaptersLink').href,/chapters=1/);
});

test('Canvas versions render fixed downloads, stale warning and unavailable history without fallback', async () => {
  const h=harness(); h.run(`activeCourse.canvas={id:'99',files:[]}; serverMode={mode:'live',pdfTextbook:'disabled'}`);
  h.reply(path => path.includes('canvas-materials') ? [{id:'v1',versionId:'v1',name:'讲义',available:true,stale:true,current:false,unitIds:['u1']},{id:'v0',name:'旧版',available:false}] : []);
  await h.run('openChapterMaterials()');
  assert.ok(h.requests.some(r=>r.path==='/courses/A/canvas-materials?unitId=u1'));
  const html=h.document.getElementById('chapterCanvasList').innerHTML;
  assert.match(html,/已有知识点可能过时/); assert.match(html,/canvas-materials\/v1\/file/); assert.doesNotMatch(html,/canvas-materials\/v0\/file/);
  assert.match(html,/data-chapter-version="v0"[^>]*disabled/);
  h.run(`chapterMaterialsState('A','u1').selectedVersions.add('v1'); updateChapterGenerateButton(chapterMaterialModal)`);
  assert.equal(h.document.getElementById('chapterGenerateButton').disabled,true);
  h.document.getElementById('chapterCanvasConsent').checked=true; h.run('updateChapterGenerateButton(chapterMaterialModal)');
  assert.equal(h.document.getElementById('chapterGenerateButton').disabled,false);
});

test('mixed generation requires explicit Canvas consent and sends both versionIds/documentIds', async () => {
  const h=harness(); h.run(`activeCourse.canvas={id:'99',files:[]}; serverMode={mode:'live',pdfTextbook:'enabled'}`);
  h.reply(path => path.includes('canvas-materials') ? [{id:'v1',name:'讲义',available:true}] : path.includes('pdf-documents') ? [{id:'d1',name:'一.pdf',status:'ready'}] : []);
  await h.run('openChapterMaterials()');
  h.run(`chapterMaterialsState('A','u1').selectedVersions.add('v1')`);
  await h.run('generateChapterKnowledge(chapterMaterialModal)');
  assert.equal(h.requests.some(r=>r.path.endsWith('/generate')),false);
  h.document.getElementById('chapterCanvasConsent').checked=true;
  h.run(`trackChapterJob=async()=>({})`);
  h.reply((path,method) => method==='POST' ? {id:'j',unitId:'u1',kind:'chapter',status:'queued'} : []);
  await h.run('generateChapterKnowledge(chapterMaterialModal)');
  const post=h.requests.find(r=>r.path.endsWith('/generate'));
  assert.deepEqual([...post.data.documentIds],['d1']); assert.deepEqual([...post.data.versionIds],['v1']); assert.equal(post.data.consentCanvas,true); assert.ok(post.data.requestKey);
});

test('Canvas version association saves selected IDs and practice mixed payload enforces consent', async () => {
  const h=harness(); h.run(`activeCourse.canvas={id:'99',files:[]}; serverMode={mode:'live',pdfTextbook:'enabled'}`);
  h.reply(path => path.includes('canvas-materials') ? [{id:'v1',name:'讲义',available:true,unitIds:[]}] : []);
  await h.run('openChapterMaterials()'); await h.run('openChapterCanvasAssociate(chapterMaterialModal)');
  h.selectors.set('[data-associate-version]:checked',[{value:'v1'}]);
  h.document.getElementById('associateCanvasVersions').listeners.click(); await flush();
  const association=h.requests.find(r=>r.method==='POST');
  assert.equal(association.path,'/courses/A/units/u1/canvas-materials'); assert.deepEqual([...association.data.versionIds],['v1']);
  h.selectors.set('[data-practice-document]:checked',[{value:'d1'}]); h.selectors.set('[data-practice-version]:checked',[{value:'v1'}]);
  h.context.btn={disabled:false,isConnected:true}; await h.run('generateLessonPractice(btn)');
  assert.equal(h.requests.some(r=>r.path.endsWith('/practice')),false);
  h.document.getElementById('practiceCanvasConsent').checked=true; h.reply(()=>fixture());
  await h.run('generateLessonPractice(btn)');
  const post=h.requests.find(r=>r.path.endsWith('/practice'));
  assert.deepEqual([...post.data.versionIds],['v1']); assert.deepEqual([...post.data.documentIds],['d1']); assert.equal(post.data.consentCanvas,true);
});

test('Canvas-only generation works without Bailian and combined limit remains eight', async () => {
  const h=harness(); h.run(`activeCourse.canvas={id:'99',files:[]}; serverMode={mode:'live',pdfTextbook:'disabled'}`);
  h.reply(path=>path.includes('canvas-materials')?[{id:'v1',name:'一',available:true}]:[]);
  await h.run('openChapterMaterials()'); h.document.getElementById('chapterCanvasConsent').checked=true;
  h.run(`chapterMaterialsState('A','u1').selectedVersions.add('v1'); trackChapterJob=async()=>({})`);
  h.reply(()=>({id:'j',kind:'chapter',unitId:'u1',status:'queued'}));
  await h.run('generateChapterKnowledge(chapterMaterialModal)');
  const post=h.requests.find(r=>r.path.endsWith('/generate'));
  assert.deepEqual([...post.data.documentIds],[]); assert.deepEqual([...post.data.versionIds],['v1']); assert.equal(post.data.consentCanvas,true);
  h.run(`const s=chapterMaterialsState('A','u1'); s.versions=Array.from({length:9},(_,i)=>({id:'v'+i,available:true})); s.selectedVersions=new Set(s.versions.map(v=>v.id));`);
  const count=h.requests.length; await h.run('generateChapterKnowledge(chapterMaterialModal)'); assert.equal(h.requests.length,count);
});

test('research Canvas retrieval asks consent before posting, course-only remains unchanged', async () => {
  const h=harness(); h.run(`activeCourse.canvas={id:'99',files:[]}`);
  h.document.getElementById('interruptInput').value='问题'; h.document.getElementById('researchScope').value='textbook';
  h.context.confirm=()=>false; await h.run('handleInterruptSubmit()'); assert.equal(h.requests.length,0);
  h.context.confirm=()=>true; h.run(`appendChatMessage=()=>({}); updateChatMessage=()=>{}; renderResearchDetails=()=>{}`);
  h.reply(()=>({id:'r1',lesson:'l1',answer:'回答'})); await h.run('handleInterruptSubmit()');
  assert.equal(h.requests[0].data.consentCanvas,true);
  h.document.getElementById('interruptInput').value='仅课程'; h.document.getElementById('researchScope').value='course'; h.context.confirm=()=>{throw Error('course scope should not ask Canvas consent');};
  await h.run('handleInterruptSubmit()'); assert.equal(h.requests[1].data.consentCanvas,undefined);
});

test('Canvas selection and consent survive delayed polls and changed version lists', async () => {
  const h=harness(); h.run(`activeCourse.canvas={id:'99',files:[]}; serverMode={mode:'live',pdfTextbook:'disabled'}`);
  let versions=[{id:'v1',name:'讲义',available:true}];
  h.reply(path=>path.includes('canvas-materials')?versions:[]);
  const versionCheck=h.node(); versionCheck.dataset.chapterVersion='v1';
  h.selectors.set('chapterCanvasList:[data-chapter-version]',[versionCheck]);
  await h.run('openChapterMaterials()');
  versionCheck.checked=true; versionCheck.onchange();
  // Let the actual scheduled 1.6s poll fire before the user grants consent.
  await h.timers[h.timers.length-1]();
  assert.equal(versionCheck.checked,true);
  assert.equal(h.run(`chapterMaterialsState('A','u1').selectedVersions.has('v1')`),true);
  const consent=h.document.getElementById('chapterCanvasConsent'); consent.checked=true;
  consent.listeners.change({target:consent});
  versions=[...versions,{id:'v2',name:'新版',available:true,current:true}];
  await h.run('refreshChapterMaterials(chapterMaterialModal)');
  assert.equal(consent.checked,true); assert.equal(versionCheck.checked,true);
  assert.equal(h.document.getElementById('chapterGenerateButton').disabled,false);
  assert.match(h.document.getElementById('chapterCanvasList').innerHTML,/data-chapter-version="v1"[^>]*checked/);
  assert.match(h.document.getElementById('workModal').innerHTML,/本地 PDF.*需要配置百炼；Canvas 固定版本无需百炼/);
  consent.checked=false; consent.listeners.change({target:consent});
  await h.run('refreshChapterMaterials(chapterMaterialModal)');
  assert.equal(consent.checked,false); assert.equal(h.document.getElementById('chapterGenerateButton').disabled,true);
});

test('Canvas local sources remain readable and links ignore untrusted relative URLs', () => {
  const h=harness();
  h.run(`activeCourse.canvas={id:'99',files:[]}; activeCourse.research={sources:[{id:'C1',kind:'canvas',localSource:true,versionId:'fixed/one',fileName:'讲义',pageNumber:3,text:'固定版本摘录',url:'/api/courses/other/anything'},{id:'C2',kind:'canvas',versionId:'lost',available:false,text:'旧版摘录',url:'/api/canvas/material/99/latest'},{id:'bad',url:'/arbitrary/local/path'}]}`);
  assert.equal(h.run('researchSources().length'),2);
  assert.equal(h.run('researchSourceKind(researchSources()[0])'),'Canvas 本地固定版本');
  assert.equal(h.run('researchSourceHost(researchSources()[0])'),'讲义');
  h.run('openResearchSources()');
  const html=h.document.getElementById('workModal').innerHTML;
  assert.match(html,/固定版本摘录/); assert.match(html,/第 3 页/);
  assert.match(html,/\/api\/courses\/A\/canvas-materials\/fixed%2Fone\/file#page=3/);
  assert.doesNotMatch(html,/courses\/other|material\/99\/latest|arbitrary\/local|canvas-materials\/lost\/file/);
  assert.match(html,/历史版本不可用/);
  const practice=h.run(`practiceSourcesHtml({origin:'adapted',sourceIds:['C1','C2']},{sources:activeCourse.research.sources})`);
  assert.match(practice,/固定版本摘录/); assert.match(practice,/fixed%2Fone\/file/); assert.match(practice,/历史版本不可用/);
  assert.doesNotMatch(practice,/courses\/other|material\/99\/latest/);
});

test('all cards are retained for history while homepage shows only latest versions', async () => {
  const h = harness();
  h.reply(() => [{ id: 'v1', title: '旧课程', version: 1 }, { id: 'v2', title: '新课程', version: 2, versionOf: 'v1' }]);
  await h.run('refreshCourseList()');
  assert.equal(h.run('savedCourses.length'), 1); assert.equal(h.run('allSavedCourses.length'), 2);
  await h.run(`openCourseHistory('v2')`);
  const html = h.document.getElementById('workModal').innerHTML;
  assert.match(html, /旧课程/); assert.match(html, /新课程/); assert.match(html, /data-history-course="v1"/);
});


test('legacy materials cancel migration, upload multiple PDFs and append jointly without changing the current lesson', async () => {
  const h = harness();
  h.run(`delete activeCourse.structureVersion; persistStudy=()=>Promise.resolve()`);
  h.context.confirm = () => false;
  const docs = [
    { id: 'd1', name: '一.pdf', status: 'ready', canRebuild: true },
    { id: 'd2', name: '二.pdf', status: 'ready', canRebuild: true },
  ];
  let completed = false;
  h.reply((path, method, data) => {
    if (path === '/courses/A/pdf-documents') return docs;
    if (path === '/courses/A/pdf-jobs') return completed
      ? [{ id: 'j-append', kind: 'append', status: 'completed', progress: 100, resultCourse: 'A', result: { lessonIds: ['l3'] } }]
      : [];
    if (path === '/courses/A/pdf-append') return { id: 'j-append', kind: 'append', status: 'queued', documentIds: data.documentIds };
    if (path === '/courses/A') {
      const updated = fixture(); delete updated.structureVersion;
      updated.units.push({ id: 'u3', title: '联合补充章', lessons: [{ id: 'l3', title: '新知识点', slides: [], quiz: [] }] });
      return updated;
    }
    if (path === '/courses?view=cards') return [];
    throw Error(path + method);
  });
  await h.run('openMaterials()');
  assert.equal(h.requests.some(request => request.path.includes('chapter-mode')), false);
  const modalHtml = h.document.getElementById('workModal').innerHTML;
  assert.match(modalHtml, /id="pdfFile"[^>]*multiple/);
  assert.match(modalHtml, /不会合并旧目录或改写已有知识点/);

  const first = h.node(), second = h.node();
  first.dataset.pdfAppendDocument = 'd1'; second.dataset.pdfAppendDocument = 'd2';
  h.selectors.set('pdfDocumentList:[data-pdf-append-document]', [first, second]);
  h.selectors.set('pdfDocumentList:[data-pdf-append-document]:checked', [first, second]);
  h.selectors.set('[data-pdf-append-document]:checked', [first, second]);
  first.checked = true; second.checked = true;
  h.run('renderPdfWorkflow(' + JSON.stringify(docs) + ',[])');
  first.listeners.change(); second.listeners.change();
  first.checked = false; second.checked = false;
  h.run('renderPdfWorkflow(' + JSON.stringify(docs) + ',[])');
  assert.deepEqual([...h.run('pdfAppendSelections.get(\'A\')')], ['d1', 'd2']);
  first.checked = true; second.checked = true;

  const files = [{ name: '坏文件.pdf', size: 3 }, { name: '第二份.pdf', size: 3 }];
  h.document.getElementById('pdfFile').files = files;
  h.document.getElementById('pdfConsent').checked = true;
  h.context.fetch = async (url, options) => {
    h.uploads.push({ url, options });
    if (h.uploads.length === 1) return { ok: false, async json() { return { error: '第一份上传失败' }; } };
    return { ok: true, async json() { return {}; } };
  };
  h.context.uploadButton = h.node('pdfUploadBtn');
  await h.run('uploadPdfTextbook(uploadButton)');
  assert.equal(h.uploads.length, 2);
  assert.equal(h.uploads[0].options.body, files[0]);
  assert.equal(h.uploads[1].options.body, files[1]);
  assert.equal(h.uploads[0].options.headers['X-Unit-Id'], undefined);
  assert.match(h.toasts.at(-1), /1\/2 份新接收/);

  h.document.getElementById('pdfChapterTitle').value = '联合补充章';
  h.context.appendButton = h.node('pdfAppendBtn');
  await h.run('startPdfAppend(appendButton)');
  const post = h.requests.find(request => request.path === '/courses/A/pdf-append');
  assert.equal(post.method, 'POST');
  assert.deepEqual([...post.data.documentIds], ['d1', 'd2']);
  assert.equal(post.data.title, '联合补充章'); assert.ok(post.data.requestKey);
  assert.equal(h.requests.some(request => request.path.includes('chapter-mode')), false);

  completed = true;
  await h.run('pollPdfWorkflow()');
  assert.equal(h.run('activeCourse.units.length'), 3);
  assert.equal(h.run('activeCourse.structureVersion'), undefined);
  assert.equal(h.run('appState.activeUnitId'), 'l1');
  assert.match(h.toasts.at(-1), /追加到原课程；已有内容未修改/);
});
