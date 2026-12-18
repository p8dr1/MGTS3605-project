// Build a course strictly from text. No API keys, URLs, raw files or executable markup.
const allowed = /\.(?:pdf|pptx|docx|txt|md)$/i;
const clean = x => typeof x==='string'?x.replace(/[\x00-\x08\x0B-\x1F\x7F\u202a-\u202e\u2066-\u2069]/g,' ').trim():'';
const invalid = msg=>{throw Error(msg)};
function selfCheck(pages){
  // Only make cloze questions when the passage gives an unambiguous answer.
  const choices=new Set(),examples=[];
  for(const p of pages){
    const lines=p.text.split(/[\n。！？；]+/).filter(s=>s.trim().length>=8);
    for(const line of lines){
      const match=/^([\u3400-\u9fffA-Za-z][\u3400-\u9fffA-Za-z0-9 -]{1,14}?)(?:是指|指的是|是|表示|用于|可以|等于|通过|[:：]| is | are )/.exec(line.trim());
      if(!match||choices.has(match[1]))continue;
      choices.add(match[1]);examples.push({term:match[1],line:line.trim().slice(0,150),label:p.locator});
      if(choices.size>=16)break;
    }
    if(choices.size>=16)break;
  }
  if(choices.size<3)return [];
  return examples.slice(0,4).map(({term,line,label},i)=>{
    const options=Array.from(choices).filter(t=>t!==term).slice(0,2);
    options.splice((i+1)%3,0,term);
    return {question:'对照课件，原句「____'+line.slice(term.length)+'」中缺少哪个词？',
      options,answer:options.indexOf(term),explanation:label+'原文：'+line};
  });
}
export function buildImport(body){
  const title=clean(body.title);
  if(!title || title.length>120)invalid('请输入 1 到 120 个字的课程名称。');
  if(!Array.isArray(body.files)||body.files.length<1||body.files.length>40)invalid('每门课程请选择 1 到 40 份课件。');
  const course={id:crypto.randomUUID(),title,webMaterials:true,created:new Date().toISOString(),
    units:[],progress:{},study:{},notes:{},conversations:{},attempts:[]};
  let chars=0,count=0;
  for(const file of body.files){
    const name=clean(file?.name);
    if(!allowed.test(name)||name.length>240||!Array.isArray(file.pages)||!file.pages.length)invalid('课件格式或文本无效。');
    const unit={id:crypto.randomUUID(),title:name.replace(allowed,'' )||name,lessons:[]};
    const pages=file.pages.map(p=>{
      const text=clean(p?.text),n=p?.n;
      if(!text||text.length>1600||!Number.isInteger(n)||n<1||n>100000)invalid('课件中有无效页。');
      chars+=text.length;
      if(chars>140000||++count>400)invalid('一次最多整理 400 个片段、14 万字，请分批导入。');
      const locator=/\.pdf$/i.test(name)?'第 '+n+' 页':/\.pptx$/i.test(name)?'第 '+n+' 张幻灯片':'第 '+n+' 段';
      return {text,locator};
    });
    for(let start=0;start<pages.length;start+=10){
      const chunk=pages.slice(start,start+10);
      const lessonTitle=unit.title+(pages.length>10?' · '+(1+start/10):'');
      const slides=chunk.map(p=>({title:p.locator+' · '+p.text.split(/\n/)[0].slice(0,32),narration:p.text,
        sourceLabel:name+' · '+p.locator,bullets:[],formula:''}));
      const deepSlides=chunk.map((p,i)=>({title:'回顾 · '+p.locator,sourceLabel:slides[i].sourceLabel,
        narration:'合上课件，试着用自己的话说明「'+p.text.split(/\n/)[0].slice(0,36)+'」。\n\n再回到原文，找出一个关键条件，想一想改变它会有什么影响。',bullets:[],formula:''}));
      unit.lessons.push({id:crypto.randomUUID(),title:lessonTitle,slides,deepSlides,quiz:selfCheck(chunk)});
    }
    course.units.push(unit);
  }
  course.defaultUnitId=course.units[0].lessons[0].id;
  course.description=course.units.length+' 份课件 · '+count+' 个原文片段'+(body.excerpt===true?' · 已节选':'');
  if(new TextEncoder().encode(JSON.stringify(course)).length>1250000)invalid('资料过多，请分批导入。');
  return course;
}
