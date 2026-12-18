// Remote metadata is scoped to the current binding. Never persist the remote catalog.
export function createAgenda({read, local, bound, now = Date.now}) {
  let last, job;
  const clear = () => { last = undefined; };
  async function snapshot(force = false) {
    const localRows = local();
    const offline = reason => ({
      mode: reason, courses: localRows.map(c => ({...c, imported:true}))
    });
    if (!bound()) { clear(); return offline("unbound"); }
    if (force || !last || now() - last.at >= 180000) {
      job ??= Promise.resolve().then(read).then(rows => {
        if (!Array.isArray(rows)) throw Error("课程列表不可用");
        last = {at:now(), rows};
      }).finally(()=>{job = null;});
      try { await job; } catch {
        if (!last) return offline("offline");
        return combine(last, localRows, "cached");
      }
    }
    return combine(last, localRows, "live");
  }
  return {snapshot,clear};
}

function combine({rows,at}, local, mode) {
  const index = new Map(local.map(c=>[c.id,c]));
  const courses = rows.map(c => {
    const imported = index.get(c.id);
    const saved = new Map((imported?.assignments || []).map(a=>[a.id,a]));
    const assignments = new Map((c.known ? c.assignments : []).map(a=>[a.id,{
      ...a, local:saved.get(a.id)?.local === true
    }]));
    // Preserve uploads, but don't revive deleted Canvas items on successful refresh.
    for (const a of saved.values()) if (!assignments.has(a.id) && (!c.known || a.id.startsWith("file-")))
      assignments.set(a.id,a);
    return {id:c.id,name:imported?.name || c.name, imported:!!imported,
      term:c.term ?? imported?.term, code:c.code || imported?.code,
      known:c.known, assignments:[...assignments.values()]};
  });
  return {courses,mode,syncedAt:at};
}
