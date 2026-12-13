// Explicit alternative to web research. Never run automatically on missing sources.
export async function directCourse({body,call,validate,save,event,progress}) {
  const title=String(body.title||"").trim().slice(0,160);
  const objective=String(body.plan?.objective||"").trim().slice(0,500);
  if(!title||!objective)throw Error("请填写课程主题和学习目标。");
  const goals=Array.isArray(body.plan.steps)?body.plan.steps.slice(0,6).map(s=>String(s?.goal||"").slice(0,300)):[];
  const update=(status,stage,detail)=>progress(body.progressId,{status,stage,detail,step:status==="completed"?5:3});
  update("running","正在用订阅模型生成课程","这次不联网检索，课程不会附上外部来源。");
  try {
    const generated=await call([
      {role:"system",content:'你是大学课程设计师。仅依据已有知识写一门中文入门课。未检索网页，不得声称已核验，不附来源、链接或引用编号。示例标明为自编，注明适用条件。按目标设计 1 至 3 个单元，每个单元 1 至 2 讲，每讲 2 至 4 页板书和 1 至 2 道单选题。每页 narration 是约 150 字的完整中文讲解，结合原理和具体示例。返回严格 JSON，answer 是从 0 开始的正确选项索引。结构为 {"title":"课程名","description":"简介","units":[{"title":"单元名","lessons":[{"title":"讲次","slides":[{"title":"标题","bullets":["要点"],"formula":"","narration":"正文"}],"quiz":[{"question":"题干","options":["选项一","选项二"],"answer":0,"explanation":"解释"}]}]}]}'},
      {role:"user",content:"创建中文课程："+JSON.stringify({title,objective,goals})}
    ],true);
    const data=validate(generated,null);
    // Keep only presentation fields, without model-provided evidence or external assets.
    for(const unit of data.units)for(const lesson of unit.lessons) {
      lesson.slides=lesson.slides.map(({title,bullets,narration,formula})=>({title,bullets,narration,formula:typeof formula==="string"?formula:""}));
      lesson.quiz=lesson.quiz.map(({question,options,answer,explanation})=>({question,options,answer,explanation}));
    }
    const course={...data,description:"仅用订阅模型生成，未联网核验。"+String(data.description||"").slice(0,600),
      id:crypto.randomUUID(),created:new Date().toISOString(),demo:false,progress:{},notes:{},
      research:{kind:"model-only",searchExecuted:false,sources:[],status:"not-requested"}};
    save(course);
    event(course.id,"创建课程","订阅模型生成，未联网核验");
    update("completed","课程已保存","仅用订阅模型生成，未联网核验。");
    return Response.json(course,{status:201});
  } catch(e) {
    update("failed","课程生成未完成",e.message);
    throw e;
  }
}
