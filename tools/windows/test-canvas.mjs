// Isolated desktop install. Only the upstream HTTPS transport is replaced.
import assert from "node:assert/strict";
import {execFileSync, spawn, spawnSync} from "node:child_process";
import {once} from "node:events";
import {cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {DatabaseSync} from "node:sqlite";

assert.equal(process.platform, "win32");
const root = path.resolve(import.meta.dirname, "../..");
const app = await mkdtemp(path.join(tmpdir(), "学习助手 测试-"));
const data = path.join(app, "个人资料");
const system = path.join(process.env.SystemRoot, "System32");
const url = "http://127.0.0.1:18779/api/";
const token = "synthetic-windows-fixture";
const env = {...process.env, LOCALAPPDATA:path.join(app, "缓存"), DATA_DIR:data,
  PORT:"18779", HYPERKNOW_NO_BROWSER:"1", CANVAS_PYTHON:"", LLM_API_KEY:""};
for (const key of Object.keys(env)) if (key.toLowerCase() === "path") delete env[key];
env.PATH = system;
let child;
async function start() {
  child = spawn(path.join(system, "cmd.exe"), ["/d", "/c", "start.bat"], {cwd:app, env, windowsHide:true});
  await new Promise((resolve,reject) => {
    const timer = setTimeout(() => reject(Error("Portable launcher did not start")), 25000);
    let output = "";
    child.stdout.on("data", chunk => {
      output += chunk;
      if (output.includes("HyperLearn local:")) { clearTimeout(timer); resolve(); }
    });
    child.stderr.on("data", chunk => process.stderr.write(chunk));
    child.once("exit", code => { clearTimeout(timer); reject(Error("Launcher exit " + code)); });
    child.once("error", reject);
  });
}
async function stop() {
  if (child && child.exitCode === null) {
    const exited = once(child, "exit");
    execFileSync(path.join(system, "taskkill.exe"), ["/PID", String(child.pid), "/T", "/F"], {stdio:"ignore"});
    await exited;
  }
  child = undefined;
}
async function api(route, body, expected=200) {
  const response = await fetch(url + route, body === undefined ? {} : {
    method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)
  });
  const result = await response.json();
  assert.equal(response.status, expected, JSON.stringify(result));
  assert(!JSON.stringify(result).includes(token));
  return result;
}
async function checkFixtureCredential(expected) {
  const cache = path.join(env.LOCALAPPDATA,"HyperKnow","runtime");
  const runtime = (await readdir(cache)).find(name=>/^[a-f0-9]{64}$/.test(name));
  assert(runtime);
  const db = new DatabaseSync(path.join(data,"app.sqlite"),{readOnly:true});
  const {credential_id} = db.prepare("SELECT credential_id FROM canvas_binding WHERE id=1").get();
  db.close();
  assert(credential_id);
  const probe = spawnSync(path.join(cache,runtime,"python.exe"),
    ["-X","utf8",path.join(app,"tools/canvas/canvas.py"),"profile"],
    {env:{...env,HYPERKNOW_CANVAS_SLOT:credential_id},encoding:"utf8",timeout:15000});
  assert.ifError(probe.error);
  if (expected) {
    assert.equal(probe.status,0,probe.stderr);
    assert.equal(JSON.parse(probe.stdout).id,11);
  } else {
    assert.equal(probe.status,1);
    assert.match(probe.stderr,/当前 Windows 用户未保存该 Canvas 凭据/);
  }
}
try {
  await mkdir(data);
  for (const file of await readdir(root)) {
    if (file.endsWith(".mjs") || ["start.bat","presets.json","package.json"].includes(file))
      await cp(path.join(root,file),path.join(app,file));
  }
  for (const dir of ["runtime","node_modules","public"])
    await symlink(path.join(root, dir), path.join(app, dir), "junction");
  for (const dir of ["canvas","tools/canvas"])
    await cp(path.join(root,dir),path.join(app,dir),{recursive:true});
  const cli = path.join(app,"tools/canvas/canvas.py");
  await cp(path.join(import.meta.dirname,"fixture_transport.py"),path.join(app,"tools/canvas/fixture_transport.py"));
  const original = await readFile(cli,"utf8");
  assert(original.includes("def validate_url(url):"));
  await writeFile(cli,original.replace("def validate_url(url):",
    "from fixture_transport import FixtureTransport\nurllib.request.build_opener = lambda *args: FixtureTransport()\n\ndef validate_url(url):"));
  await start();
  const wrong = await fetch(url+"canvas/connect", {method:"POST", headers:{"Content-Type":"application/json"},
    body:JSON.stringify({token:"synthetic-invalid"})});
  assert(!wrong.ok);
  assert.match((await wrong.json()).error,/401/);
  assert.equal((await api("canvas/binding")).bound,false);
  await checkFixtureCredential(false);
  assert.equal((await api("canvas/connect",{token})).courses[0].name,"统计学测试课");
  await stop();
  await start();
  await checkFixtureCredential(true);
  assert.equal((await api("canvas/courses"))[0].id,"42");
  const files = (await api("canvas/course-files/42")).files;
  assert.deepEqual(files.map(f => f.id), ["7","8","10"]);
  assert.equal(files[0].name,"抽样 讲义.pdf");
  assert(!JSON.stringify(files).includes("fixture-only"));
  const imported = await api("canvas/import-course",{courseId:"42",selectedFileIds:["8","7"]});
  assert.deepEqual([imported.fileCount,imported.lessonCount,imported.assignmentCount],[2,2,1]);
  const lookups = await readFile(path.join(data,"file-list-reads"),"utf8");
  assert.equal(lookups.trim().split(/\s+/).length,2, "One catalog for the picker and one for the entire import");
  assert((await api("courses")).some(course=>course.id===imported.id));
  const work = await api("canvas/course-work",{courseId:"42"});
  const resource = "canvas/source/"+work.assignments[0].contextId+"/7?section=0";
  const page = await api(resource);
  assert.equal(page.page,1);
  assert.match(page.text,/Sampling variance/);
  const preview = await fetch(url+resource+"&format=preview");
  assert.equal(preview.headers.get("Content-Type"),"image/png");
  assert.equal(Buffer.from(await preview.arrayBuffer()).subarray(1,4).toString(),"PNG");
  assert.equal((await api("canvas/disconnect",{})).bound,false);
  await stop();
  await start();
  assert.equal((await api("canvas/courses",undefined,409)).code,"CANVAS_UNBOUND");
  assert((await api("courses")).some(course=>course.id===imported.id));
  await checkFixtureCredential(false);
  console.log("Passed: portable binding, persisted credential, Chinese paths, PDF import, lesson, source page, preview and disconnect.");
} finally {
  await stop();
  await rm(app,{recursive:true,force:true,maxRetries:5,retryDelay:250});
}
