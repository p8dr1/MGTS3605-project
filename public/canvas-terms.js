// Use Canvas enrollment-term dates rather than inferring semester boundaries from the month.
function describeTerm(course) {
  const term = course.term ?? {};
  const name = (term.name || "").trim();
  const semester = /^(\d{4})[-–](\d{4})\s+(Fall|Autumn|Spring|Summer|Winter)$/i.exec(name);
  const code = /\((\d{4})-(\d{4})-([12])\)/.exec(course.code || "");
  const seasons = {fall:"秋季", autumn:"秋季", spring:"春季", summer:"夏季", winter:"冬季"};
  const fromCode = code && code[1]+"–"+code[2]+" 学年 · "+(code[3]==="1"?"秋季":"春季");
  const label = semester ? semester[1]+"–"+semester[2]+" 学年 · "+seasons[semester[3].toLowerCase()]
    : name || fromCode || "未标明学期";
  const key = term.id != null ? "id:"+term.id : "name:"+label;
  return {key, label, start:Date.parse(term.start_at), end:Date.parse(term.end_at)};
}

export function groupCanvasTerms(courses, now=Date.now()) {
  const byKey = new Map();
  for (const course of courses) {
    const term = describeTerm(course);
    if (!byKey.has(term.key)) byKey.set(term.key, {...term, courses:[]});
    byKey.get(term.key).courses.push(course);
  }
  const groups = [...byKey.values()].sort((a,b) =>
    (Number.isFinite(b.start)?b.start:-Infinity) - (Number.isFinite(a.start)?a.start:-Infinity)
      || b.label.localeCompare(a.label,"zh-CN"));
  // SJTU can open spring before the previous autumn term closes. Show the later-starting term.
  const current = groups.find(t => t.start<=now && now<t.end) ?? null;
  return {groups, current};
}

// The planner also works with older local imports that only carry an SJTU course code.
export function currentSemester(courses, now=Date.now()) {
  const {groups,current}=groupCanvasTerms(courses,now);
  const beijing=new Date(now+8*3600000);
  const month=beijing.getUTCMonth()+1;
  const first=beijing.getUTCFullYear()-(month<9?1:0);
  const label=current?.label ?? (first+"–"+(first+1)+" 学年 · "+(month>=9 || month===1?"秋季":"春季"));
  const matches=groups.flatMap(group=>group.courses.filter(c=>{
    if (group===current) return true;
    if (Number.isFinite(group.start) && Number.isFinite(group.end)) return false;
    if (group.start>now || group.end<=now) return false;
    return describeTerm(c).label===label || describeTerm({code:c.code||c.name}).label===label;
  }));
  return {label, courses:matches};
}
