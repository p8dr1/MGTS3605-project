"use strict";
// Request epochs keep a result tied to the particular assignment or citation that started it.
let checkId="", checkEpoch=0, pageSession=null, pageEpoch=0, micEpoch=0, recorder=null, reader=null, answerAbort=null, voiceLoad=0;
function resetSubmission(id){
  checkId=id;checkEpoch++;
  $("submission").value="";$("checkStatus").textContent="";$("checkItems").replaceChildren();
  $("trialFiles").hidden=id!=="demo";
}
document.getElementById("submission").addEventListener("change", async e=>{
  const file=e.target.files[0], epoch=++checkEpoch;
  $("checkItems").replaceChildren();
  if(!file){$("checkStatus").textContent="";return;}
  $("checkStatus").textContent="正在本机核对 "+file.name+"…";
  try{
    if(file.size>128*1024**2 || !file.size)throw Error("请选择非空且不超过 128 MB 的文件。");
    const resp=await fetch("/api/canvas/preflight/"+encodeURIComponent(checkId),{method:"POST",headers:{"Content-Type":"application/octet-stream","X-Filename":encodeURIComponent(file.name)},body:file});
    const data=await resp.json();if(!resp.ok)throw Error(data.error);
    if(epoch!==checkEpoch)return;
    const labels={pass:"已核对",missing:"待补齐",review:"需人工核对"};
    $("checkStatus").textContent=file.name+" · "+Object.entries(labels).map(([k,v])=>v+" "+data.items.filter(i=>i.status===k).length+" 项").join("，");
    for(const r of data.items){
      const article=node("div","");article.className="checkItem";
      const tag=node("span",labels[r.status]);tag.className="outcome "+r.status;
      const original=node("details","");original.append(node("summary","题面依据 · "+r.origin),node("p",r.quote));
      article.append(node("strong",r.label),tag,node("p",r.detail),original);$("checkItems").append(article);
    }
  }catch(err){if(epoch===checkEpoch)$("checkStatus").textContent=err.message;}
});
function stopSpeaking(){
  voiceLoad++;
  if(reader){reader.pause();URL.revokeObjectURL(reader.src);reader=null;}
  window.speechSynthesis?.cancel();
}
function stopListening(){
  const r=recorder;recorder=null;if(!r)return;
  clearTimeout(r.timeout);r.stream?.getTracks().forEach(t=>t.stop());
  r.ctx?.close().catch(()=>{});$("mic").textContent="语音追问";
}
function leavePage(){
  pageEpoch++;micEpoch++;stopListening();stopSpeaking();answerAbort?.abort();answerAbort=null;pageSession=null;
}
function resetPageTurn(){
  if($("source").open)$("source").close();
  leavePage();$("lastTurn").hidden=true;
}
function returnToStep(){
  $("source").close();$("hint").disabled?$("question").focus():$("hint").focus();
}
function bindPageTurn(anchor,preview){
  leavePage();const epoch=pageEpoch;
  pageSession={anchor,history:[]};$("askTurns").replaceChildren();$("pagePrompt").value="";
  $("askStatus").textContent="";$("askSend").disabled=false;$("mic").disabled=false;
  $("askAnchor").textContent=anchor.title+" · "+anchor.locator+" · "+(anchor.step?"提示第 "+anchor.step+" 步":"尚未开始提示");
  $("backToHint").textContent=anchor.step?"回到第 "+anchor.step+" 步":"回到本题";
  $("askPrivacy").textContent="语音在本机转写，停顿后发送。"+(anchor.allowModel?"问题和本页片段可交给"+anchor.modelLabel+"。":"当前使用已定位的原文线索。");
  const img=$("pagePreview");img.hidden=true;img.removeAttribute("src");$("previewStatus").textContent="";
  if(preview){
    $("previewStatus").textContent="正在打开课件原页…";
    img.onload=()=>{if(epoch===pageEpoch){img.hidden=false;$("previewStatus").textContent="";}};
    img.onerror=()=>{if(epoch===pageEpoch){$("previewStatus").textContent="预览未能加载，可用下方链接打开 PDF。";$("sourceText").open=true;}};
    img.src=preview;
  }
}
document.getElementById("source").addEventListener("close",()=>{if(!$("source").open)leavePage();});
document.getElementById("backToHint").addEventListener("click",returnToStep);
async function speak(text,autoReturn=false){
  stopSpeaking();const epoch=pageEpoch,serial=voiceLoad;
  const live=()=>pageSession && pageEpoch===epoch && voiceLoad===serial;
  const done=()=>{if(live()&&autoReturn)returnToStep();};
  try{
    const r=await fetch("/api/canvas/speak",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text})});
    if(!r.ok)throw Error("朗读不可用");
    const blob=await r.blob();if(!live())return;
    const audio=new Audio(URL.createObjectURL(blob));reader=audio;
    audio.onended=()=>{if(reader===audio){URL.revokeObjectURL(audio.src);reader=null;}done();};
    await audio.play();
  }catch{
    if(!live())return;
    if(window.speechSynthesis && window.SpeechSynthesisUtterance){
      const voice=new SpeechSynthesisUtterance(text);voice.lang="zh-CN";voice.onend=done;
      voice.onerror=()=>{if(live())$("askStatus").textContent="文字回答已保留，可点下方按钮回到原步骤。";};
      window.speechSynthesis.speak(voice);
    }else $("askStatus").textContent="文字回答已保留，可点下方按钮回到原步骤。";
  }
}
async function submitTurn(byVoice=false){
  const session=pageSession,text=$("pagePrompt").value.trim();
  if(!session || !text){$("askStatus").textContent="先说出或输入你的问题。";return;}
  micEpoch++;stopListening();stopSpeaking();answerAbort?.abort();
  const controller=new AbortController();answerAbort=controller;$("askSend").disabled=true;
  $("askStatus").textContent="正在结合当前题目、原页和提示回答…";
  try{
    const r=await fetch("/api/canvas/page-question",{method:"POST",headers:{"Content-Type":"application/json"},signal:controller.signal,
      body:JSON.stringify({...session.anchor,text,history:session.history.slice(-2)})});
    const data=await r.json();if(!r.ok)throw Error(data.error);
    if(session!==pageSession || controller.signal.aborted)return;
    session.history.push({question:text,answer:data.answer});
    const dest=$("askTurns"), box=node("div","");box.className="turn";
    const play=node("button","朗读回答");play.className="quiet";play.onclick=()=>speak(data.answer);
    box.append(node("strong",text),node("p",data.answer),node("small",data.mode+" · "+data.citation.fileName+" · "+data.citation.locator),play);
    dest.prepend(box);dest.scrollTop=0;
    $("lastTurn").hidden=false;$("lastQuestion").textContent=text;$("lastAnswer").textContent=data.answer;
    $("askStatus").textContent=byVoice?"回答朗读结束后回到原提示步骤。":"回答已保留，可以继续追问或回到原提示步骤。";
    if(byVoice)await speak(data.answer,true);
  }catch(err){if(session===pageSession&&!controller.signal.aborted)$("askStatus").textContent=err.message;}
  finally{if(answerAbort===controller){answerAbort=null;$("askSend").disabled=false;}}
}
document.getElementById("askSend").addEventListener("click",()=>submitTurn());
document.getElementById("pagePrompt").addEventListener("input",()=>{
  if(!pageSession)return;
  micEpoch++;stopListening();stopSpeaking();answerAbort?.abort();$("askSend").disabled=false;
  $("askStatus").textContent="改好后点「发送问题」。";
});
document.getElementById("pagePrompt").addEventListener("keydown",e=>{if(e.key==="Enter"&&(e.metaKey||e.ctrlKey))submitTurn();});
function wavBase64(samples, rate) {
  const size = Math.floor(samples.length * 16000 / rate);
  const bytes = new Uint8Array(44 + size * 2), view = new DataView(bytes.buffer);
  for (const [at,label] of [[0,"RIFF"],[8,"WAVEfmt "],[36,"data"]]) {
    [...label].forEach((c,i)=>bytes[at+i]=c.charCodeAt(0));
  }
  view.setUint32(4,bytes.length-8,true); view.setUint32(16,16,true);
  view.setUint16(20,1,true); view.setUint16(22,1,true); view.setUint32(24,16000,true);
  view.setUint32(28,32000,true); view.setUint16(32,2,true); view.setUint16(34,16,true);
  view.setUint32(40,size*2,true);
  for (let j=0;j<size;j++) {
    const start=Math.floor(j*rate/16000), end=Math.max(start+1,Math.floor((j+1)*rate/16000));
    let total=0;
    for(let i=start;i<end;i++) total+=samples[i] || 0;
    view.setInt16(44+2*j,Math.round(32767*Math.max(-1,Math.min(1,total/(end-start)))),true);
  }
  let binary="";
  for(let i=0;i<bytes.length;i+=16000) binary+=String.fromCharCode(...bytes.subarray(i,i+16000));
  return btoa(binary);
}

async function beginRecording(){
  const session=pageSession;
  if(!session)return;
  if(recorder){if(recorder.input)recorder.input.port.postMessage("finish");else stopListening();return;}
  const epoch=++micEpoch;
  answerAbort?.abort();stopSpeaking();$("askSend").disabled=false;
  const r={};recorder=r;
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw Error("这个浏览器无法录音。可用 Chrome 或 Safari 打开本机网址，或输入问题。");
    $("mic").textContent="取消录音";$("askStatus").textContent="正在请求麦克风…";
    const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
    if(recorder!==r){stream.getTracks().forEach(t=>t.stop());return;}
    r.stream=stream;r.ctx=new AudioContext();await r.ctx.resume();await r.ctx.audioWorklet.addModule("/canvas-voice-input.js");
    if(recorder!==r)return;
    r.input=new AudioWorkletNode(r.ctx,"classroom-input");
    const mute=r.ctx.createGain();mute.gain.value=0;
    r.ctx.createMediaStreamSource(stream).connect(r.input);r.input.connect(mute).connect(r.ctx.destination);
    stream.getAudioTracks()[0].onended=()=>{if(recorder===r){stopListening();$("askStatus").textContent="麦克风已断开。";}};
    $("mic").textContent="结束录音";$("askStatus").textContent="正在听，请说问题，停顿后会自动转写。";
    r.timeout=setTimeout(()=>r.input.port.postMessage("finish"),30000);
    r.input.port.onmessage=async({data})=>{
      if(recorder!==r)return;
      if(data.type==="onset"){$("askStatus").textContent="听到了，继续说…";return;}
      stopListening();
      if(data.type!=="utterance"){$("askStatus").textContent="没有听到问题，可以重录或打字。";return;}
      try{
        $("askStatus").textContent="正在本机转写…";
        const result=await api("transcribe",{audio:wavBase64(data.pcm,data.rate),vocabulary:session.anchor.title+"。"+$("pageQuote").textContent.slice(0,75)});
        if(session!==pageSession || micEpoch!==epoch)return;
        if(!result.text){$("askStatus").textContent="没有识别出文字，可以重录或打字。";return;}
        $("pagePrompt").value=result.text;await submitTurn(true);
      }catch(err){if(session===pageSession&&micEpoch===epoch)$("askStatus").textContent=err.message;}
    };
  }catch(err){
    if(recorder===r){stopListening();$("askStatus").textContent=err.name==="NotAllowedError"?"未获得麦克风权限。可以允许麦克风后重试，或直接打字提问。":err.message;}
  }
}
document.getElementById("mic").addEventListener("click",beginRecording);
