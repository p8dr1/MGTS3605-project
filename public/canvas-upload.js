"use strict";
document.addEventListener("DOMContentLoaded",()=>{
  const dialog=$("uploadDialog"), form=$("uploadForm"), results=$("uploadResults");
  $("manualUpload").onclick=()=>{form.reset();results.replaceChildren();dialog.showModal();};
  $("uploadClose").onclick=()=>dialog.close();
  form.onsubmit=async e=>{
    e.preventDefault();
    const files=Array.from($("uploadFiles").files),role=$("uploadRole").value;
    if(!files.length)return;
    form.inert=true;$("uploadClose").disabled=true;$("uploadSubmit").disabled=true;
    const cancel=e=>e.preventDefault();dialog.addEventListener("cancel",cancel);
    let added=false;
    results.replaceChildren();
    try{
      for(const file of files){
        const li=node("li",file.name+" · 正在识别…");results.append(li);
        try{
          if(!file.size || file.size>64*1024**2)throw Error("请选择非空且不超过 64 MB 的文件。");
          const r=await fetch("/api/canvas/upload/"+scopeId+"?role="+role,{method:"POST",headers:{"Content-Type":"application/octet-stream","X-Filename":encodeURIComponent(file.name)},body:file});
          const out=await r.json();if(!r.ok)throw Error(out.error || "上传失败");
          added=true;
          li.textContent=file.name+" · "+(out.duplicate?"本课程已有此文件":out.role==="assignment"?"已识别为作业":"已加入课程资料");
          if(out.assignmentId){
            const link=node("a","查看作业分析");link.href="/canvas.html?"+new URLSearchParams({course:scopeId,assignment:out.assignmentId});
            li.append("　",link);
          }
        }catch(error){li.textContent=file.name+" · "+error.message;}
      }
      if(added)await showImportedCourse();
    }catch(error){note(error.message);}
    finally{
      dialog.removeEventListener("cancel",cancel);form.inert=false;$("uploadClose").disabled=false;$("uploadSubmit").disabled=false;
    }
  };
});
