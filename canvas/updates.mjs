import {randomUUID} from "node:crypto";

function timeValue(value) {
  if (value == null) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : value;
}
function byId(items) {
  return new Map(items.map(item => [item.id, item]));
}
function paths(files) {
  const result = new Map();
  for (const file of files) {
    if (file.folderId == null) continue;
    const key = JSON.stringify([file.folderId, file.name]);
    const matches = result.get(key) || [];
    matches.push(file);
    result.set(key, matches);
  }
  return result;
}
function fileChanges(previous, current, complete) {
  const before = byId(previous), after = byId(current);
  const oldPaths = paths(previous), newPaths = paths(current);
  const changes = [];
  for (const file of current) {
    let old = before.get(file.id);
    if (!old && file.folderId != null) {
      const key = JSON.stringify([file.folderId, file.name]);
      const candidates = oldPaths.get(key);
      if (candidates?.length === 1 && newPaths.get(key).length === 1 && !after.has(candidates[0].id))
        old = candidates[0];
    }
    if (!old) {
      if (complete) changes.push({kind:"added", after:file});
      continue;
    }
    const replaced = old.id !== file.id || (old.size != null && file.size != null && old.size !== file.size);
    const modified = old.updatedAt && file.updatedAt && timeValue(old.updatedAt) !== timeValue(file.updatedAt);
    if (replaced || modified || old.name !== file.name || (old.folderId ?? null) !== (file.folderId ?? null)) {
      changes.push({kind:replaced ? "replaced" : "updated", before:old, after:file});
    }
  }
  return changes;
}
export function diffSnapshot(previous, current, complete = true) {
  const changes = fileChanges(previous.files, current.files, complete);
  const assignments = byId(previous.assignments || []);
  for (const assignment of current.assignments || []) {
    const old = assignments.get(assignment.id);
    if (old && timeValue(old.dueAt) !== timeValue(assignment.dueAt))
      changes.push({kind:"rescheduled", before:old, after:assignment});
  }
  return changes;
}

// Follow observed file changes in order so only the latest version is selectable.
function fileChoices(pending, remote, imported) {
  const saved = byId(imported), visible = byId(remote), chains = new Map();
  for (const event of pending) {
    if (event.kind === "rescheduled") continue;
    const id = event.after.id, prior = event.before?.id ?? id;
    const chain = chains.get(prior) || [];
    if (prior !== id) chains.delete(prior);
    chain.push(event);
    chains.set(id, chain);
  }
  const choices = [];
  for (const [id, events] of chains) {
    const latest = events.at(-1), current = visible.get(id);
    if (!current) continue;
    // Imported IDs are authoritative. Never replace a second file that still exists on Canvas.
    const oldId = latest.originId || events[0].before?.id;
    const old = saved.get(id) || (!visible.has(oldId) && saved.get(oldId));
    if (old) {
      if (old.id === id && old.name === current.name && old.size === current.size &&
          timeValue(old.updatedAt) === timeValue(current.updatedAt)) continue;
    } else if (!events.some(e=>e.kind==="added")) continue;
    choices.push({eventId:latest.eventId, fileId:id, previousId:old?.id ?? null,
      events:events.map(e=>e.eventId)});
  }
  return choices;
}

export function createUpdateTracker(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS canvas_updates (
    course TEXT PRIMARY KEY REFERENCES courses(id) ON DELETE CASCADE,
    state TEXT NOT NULL
  )`);
  db.exec("CREATE TABLE IF NOT EXISTS canvas_analyses (context_id TEXT PRIMARY KEY, detail TEXT NOT NULL)");
  const cached = db.prepare("SELECT detail FROM canvas_analyses WHERE context_id=?");
  const saveAnalysis = db.prepare("INSERT INTO canvas_analyses VALUES (?,?) ON CONFLICT(context_id) DO UPDATE SET detail=excluded.detail");
  const select = db.prepare("SELECT state FROM canvas_updates WHERE course=?");
  const put = db.prepare("INSERT INTO canvas_updates VALUES(?,?) ON CONFLICT(course) DO UPDATE SET state=excluded.state");
  function load(id) {
    const row = select.get(id);
    return row ? JSON.parse(row.state) : null;
  }
  function publicState(state, imported=[]) {
    const visible = new Set(state?.snapshot?.files.map(f=>f.id));
    const pending = (state?.pending || []).map(event =>
      event.kind==="added" && !visible.has(event.after.id) ? {...event, unavailable:true} : event);
    return {checkedAt:state?.checkedAt ?? null, pending,
      choices:fileChoices(pending,state?.snapshot?.files || [],imported)};
  }
  return {
    get(id, imported) { return publicState(load(id),imported); },
    hasAssignmentList(id) { return load(id)?.snapshot?.assignments != null; },
    needsWork(id) {const state=load(id);return state?.work==null || Boolean(state.needsWork);},
    setLocalWork(id,work,legacyFiles) {
      const state=load(id) || {snapshot:{files:legacyFiles,assignments:null},pending:[]};
      state.needsWork=state.work==null || Boolean(state.needsWork);
      state.work=work;
      put.run(id,JSON.stringify(state));
    },
    setStatuses(id,statuses) {
      const state=load(id);
      if(!state)return;
      for(const rows of [state.work,state.snapshot.assignments]){
        for(const row of rows || [])if(typeof statuses[row.id]==="boolean")row.submitted=statuses[row.id];
      }
      put.run(id,JSON.stringify(state));
    },
    work(id) { return load(id)?.work ?? null; },
    assignments(id) {
      const state=load(id);
      return (state?.work ?? state?.snapshot.assignments ?? []).map(({id,name,dueAt,contextId,locked,submitted,localCopy}) => ({id,name,dueAt,contextId,locked,submitted,localCopy}));
    },
    calendar(includeAvailability = false) {
      return db.prepare(`SELECT c.id, json_extract(c.body,'$.title') AS title,
        json_extract(c.body,'$.canvas.term') AS term, json_extract(c.body,'$.canvas.code') AS code, u.state FROM courses c
        LEFT JOIN canvas_updates u ON c.id=u.course WHERE c.id GLOB 'canvas-[0-9]*' ORDER BY title`).all().map(row => {
        const state=JSON.parse(row.state);
        return {id:row.id.slice(7), name:row.title, ...(includeAvailability ? {term:JSON.parse(row.term || "null"),code:row.code} : {}), assignments:(state?.work ?? state?.snapshot.assignments ?? [])
          .map(({id,name,dueAt,locked,submitted,contextId,localCopy})=>({
            id,name,dueAt,locked,submitted,
            ...(includeAvailability ? {local: Boolean(contextId && (!locked || localCopy)) || id.startsWith("file-")} : {})
          })), known:state?.snapshot.assignments != null};
      });
    },
    analysis(id) { const row=cached.get(id); return row ? JSON.parse(row.detail) : null; },
    saveAnalysis(id,detail) { saveAnalysis.run(id,JSON.stringify(detail)); },
    record(id, snapshot, legacyFiles = [], work = undefined) {
      const previous = load(id);
      const baseline = previous?.snapshot ?? {
        files:legacyFiles.map(({id,name,size,folderId,updatedAt}) => ({id,name,size,folderId,updatedAt})),
        assignments:null
      };
      const checkedAt = new Date().toISOString();
      const saved = byId(legacyFiles), visible = byId(snapshot.files);
      // Keep the last uniquely named copy across a check between deletion and re-upload.
      const candidates = [...baseline.files,...(previous?.missingFiles || [])];
      const oldPaths = paths(candidates), newPaths = paths(snapshot.files);
      const origins = {...previous?.origins};
      const originOf = key => saved.has(key) ? key : origins[key];
      const found = diffSnapshot({...baseline,files:candidates}, snapshot, Boolean(previous));
      for (const event of found) {
        if (event.kind !== "replaced" && event.kind !== "updated") continue;
        const origin = originOf(event.before.id);
        if (origin && saved.has(origin)) {
          event.originId = origin;
          origins[event.after.id] = origin;
        }
      }
      const missingFiles = candidates.filter(f=>{
        const key = JSON.stringify([f.folderId,f.name]);
        return f.folderId != null && !visible.has(f.id) && saved.has(originOf(f.id)) &&
          oldPaths.get(key)?.length===1 && !newPaths.has(key);
      });
      const tracked = new Set([...visible.keys(),...missingFiles.map(f=>f.id)]);
      const pending = [...(previous?.pending || []), ...found.map(change => ({...change, eventId:randomUUID(), detectedAt:checkedAt}))];
      const state = {checkedAt, work:work === undefined ? previous?.work : work,
        origins:Object.fromEntries(Object.entries(origins).filter(([key,origin])=>tracked.has(key) && saved.has(origin))),
        missingFiles,snapshot:{files:snapshot.files, assignments:snapshot.assignments ?? baseline.assignments}, pending};
      put.run(id, JSON.stringify(state));
      return {...publicState(state,legacyFiles), found:found.length, firstFiles:!previous, firstDates:baseline.assignments == null && snapshot.assignments != null};
    },
    acknowledge(id, ids, imported) {
      const state = load(id);
      if (state) {
        const read = new Set(ids);
        state.pending = state.pending.filter(item => !read.has(item.eventId));
        put.run(id, JSON.stringify(state));
      }
      return publicState(state,imported);
    }
  };
}
