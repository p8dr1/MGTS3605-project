import {unzipSync} from './vendor/unzip.js';
const MB=1048576;
const suffix=name=>name.split('.').at(-1).toLowerCase();
export const supported=name=>/\.(pdf|pptx|docx|txt|md)$/i.test(name);
const stop=reason=>{throw new Error(reason)};
const decode=bytes=>new TextDecoder('utf-8').decode(bytes);
function unpack(bytes,allow,limit){
  let size=0,count=0;
  try{
    return unzipSync(bytes,{filter:entry=>{
      const {name,originalSize,compression}=entry;
      if(++count>3500)stop('压缩包条目过多');
      if(!allow(name)||/(^|\/)(?:__MACOSX|\.[^/]*|~\$[^/]*)(\/|$)/i.test(name))return false;
      if(!Number.isSafeInteger(originalSize)||originalSize<0||originalSize>32*MB||
        (compression===0 && originalSize!==entry.size)||(size+=originalSize)>limit)
        stop('解压后过大或格式异常');
      return true;
    }});
  }catch(e){stop(/[\u4e00-\u9fff]/.test(e.message)?e.message:'文件已损坏、加密或不是有效压缩包')}
}
export async function candidates(input){
  const files=[],notices=[];
  let total=0;
  function add(file){
    if(!supported(file.name)||file.name.startsWith('~$')||!file.size||file.size>32*MB){
      notices.push(file.name+'（不支持、为空或超过 32 MB）');return;
    }
    if((total+=file.size)>120*MB||files.length>=120)stop('解压后的课件合计最多 120 MB、120 份，请分批选择。');
    files.push({name:file.name.slice(-240),size:file.size,load:()=>file.arrayBuffer()});
  }
  for(const file of input){
    if(suffix(file.name)!=='zip'){add(file);continue;}
    if(file.size>100*MB){notices.push(file.name+' 超过 100 MB');continue;}
    const map=unpack(new Uint8Array(await file.arrayBuffer()),supported,120*MB-total);
    const paths=Object.keys(map).sort((a,b)=>a.localeCompare(b,'zh',{numeric:true}));
    if(!paths.length)notices.push(file.name+' 中没有支持的课件');
    for(const path of paths)add(new File([map[path]],path.split('/').at(-1)));
  }
  return {files,notices};
}
function xmlText(bytes){
  const raw=decode(bytes);
  if(/<!DOCTYPE|<!ENTITY/i.test(raw))stop('不支持含外部声明的文档');
  const doc=new DOMParser().parseFromString(raw,'application/xml');
  if(doc.querySelector('parsererror'))stop('文件结构有误');
  return Array.from(doc.getElementsByTagNameNS('*','p'),p=>
    Array.from(p.getElementsByTagNameNS('*','t'),t=>t.textContent).join(''));
}
export async function extract(file,maxPages,maxChars,progress){
  const type=suffix(file.name), pages=[];
  let excerpt=false,empty=0,left=maxChars;
  const add=(n,s)=>{
    let text=s.replace(/[\x00-\x08\x0b-\x1f\x7f]/g,' ').replace(/[ \t]+/g,' ').replace(/\n{3,}/g,'\n\n').trim();
    if(!text){empty++;return;}
    if(pages.length>=maxPages||left<1){excerpt=true;return;}
    const slice=Array.from(text.slice(0,1601)).slice(0,Math.min(1550,left)).join('');
    const clipped=slice.length<text.length;
    if(clipped)excerpt=true;
    pages.push({n,text:clipped?slice.slice(0,-1)+'…':slice});
    left-=pages.at(-1).text.length;
  };
  const bytes=new Uint8Array(await file.load());
  if(!bytes.length||bytes.length>32*MB)stop('文件为空或超过 32 MB');
  if(type==='pdf'){
    const pdfjs=await import('./vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf.worker.min.mjs',import.meta.url).href;
    const job=pdfjs.getDocument({data:bytes,isEvalSupported:false,useWasm:false,enableXfa:false,
      cMapUrl:new URL('./vendor/cmaps/',import.meta.url).href,cMapPacked:true,
      standardFontDataUrl:new URL('./vendor/standard_fonts/',import.meta.url).href});
    try{
      const doc=await job.promise;
      for(let i=1;i<=doc.numPages;i++){
        if(i>400||pages.length>=maxPages||left<1){excerpt=true;break}
        progress(i,doc.numPages);
        const page=await doc.getPage(i);
        const {items}=await page.getTextContent();
        const text=items.map(t=>(t.str||'')+(t.hasEOL?'\n':' ')).join('').replace(/([\u3400-\u9fff]) +(?=[\u3400-\u9fff])/g,'$1');
        add(i,text);page.cleanup();
      }
    }catch(err){if(err.name==='PasswordException')stop('请先解除 PDF 密码保护');throw err}
    finally{await job.destroy()}
  }else if(type==='pptx'){
    const map=unpack(bytes,key=>/^ppt\/slides\/slide\d+\.xml$/i.test(key)||['ppt/presentation.xml','ppt/_rels/presentation.xml.rels'].includes(key),24*MB);
    const num=k=>Number(k.match(/slide(\d+)\.xml$/i)[1]);
    let keys=Object.keys(map).filter(k=>/^ppt\/slides\//.test(k)).sort((a,b)=>num(a)-num(b));
    if(map['ppt/presentation.xml']&&map['ppt/_rels/presentation.xml.rels']){
      const parse=key=>{
        const xml=decode(map[key]);if(/<!DOCTYPE|<!ENTITY/i.test(xml))stop('课件包含无效声明');
        return new DOMParser().parseFromString(xml,'application/xml');
      };
      const rels=new Map(Array.from(parse('ppt/_rels/presentation.xml.rels').getElementsByTagNameNS('*','Relationship'),r=>[r.getAttribute('Id'), 'ppt/'+r.getAttribute('Target')]));
      const ordered=Array.from(parse('ppt/presentation.xml').getElementsByTagNameNS('*','sldId'),n=>rels.get(n.getAttribute('r:id')));
      if(ordered.length===keys.length&&ordered.every(k=>keys.includes(k)))keys=ordered;
    }
    for(const [i,key] of keys.entries())add(i+1,xmlText(map[key]).join('\n'));
  }else {
    let paras;
    if(type==='docx'){
      const xml=unpack(bytes,k=>k==='word/document.xml',12*MB)['word/document.xml'];
      if(!xml)stop('Word 正文不可用');
      paras=xmlText(xml);
    }else{
      let s=decode(bytes);
      if(s.includes('\uFFFD'))s=new TextDecoder('gb18030').decode(bytes);
      paras=s.split(/\r?\n/);
    }
    let text='',index=0;
    for(const [i,para] of paras.entries()){
      if(!para.trim())continue;
      if(text.length+para.length>900&&text){add(index,text);text=''}
      if(!text)index=i+1;
      text+=(text?'\n':'')+para;
      if(pages.length>=maxPages||left<1){excerpt=true;break}
    }
    if(text)add(index,text);
  }
  if(!pages.length)stop('没有可提取的文字，扫描件请先做 OCR');
  return {file:{name:file.name,pages},excerpt,empty};
}
