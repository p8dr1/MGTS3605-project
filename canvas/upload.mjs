import {createHash} from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

const limit=64*1024**2;
export async function receiveFile(req,base,courseId,identify){
  const name=decodeURIComponent(req.headers["x-filename"] || "").normalize("NFC");
  const suffix=path.extname(name).toLowerCase();
  if(!name.trim() || name.length>240 || /[\x00-\x1f/\\]/.test(name))throw Error("文件名无效。");
  if(![".pdf",".pptx",".docx",".txt",".md",".ipynb",".zip"].includes(suffix))throw Error("暂不支持这种格式。");
  if(Number(req.headers["content-length"])>limit)throw Error("单个文件不能超过 64 MB。");
  const directory=path.join(base,"files");
  await fs.mkdir(directory,{recursive:true,mode:0o700});
  const stage=await fs.mkdtemp(path.join(directory,".upload-"));
  const temp=path.join(stage,"source"), hash=createHash("sha256");
  let size=0;
  try{
    const handle=await fs.open(temp,"wx",0o600);
    try{
      for await(const chunk of req.iterator({destroyOnReturn:false})){
        size+=chunk.length;
        if(size>limit){req.resume();throw Error("单个文件不能超过 64 MB。");}
        hash.update(chunk);await handle.writeFile(chunk);
      }
    } finally {await handle.close();}
    if(!size)throw Error("请选择有内容的文件。");
    const cacheKey=hash.digest("hex")+suffix;
    const id="local-"+createHash("sha256").update(name).digest("hex").slice(0,24);
    const file=await identify({id,name,cacheKey,size,origin:"local",updatedAt:new Date().toISOString(),
      url:"/api/canvas/material/"+courseId+"/"+id},temp);
    await fs.rename(temp,path.join(directory,cacheKey));
    return file;
  } finally {await fs.rm(stage,{recursive:true,force:true});}
}
