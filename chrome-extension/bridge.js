// Only the dedicated extension can request report data; website messages never authorize sending.
let pending=null,transfer=null;
const CHUNK=1024*1024;
function clearTransfer(){if(transfer)clearTimeout(transfer.timer);transfer=null;}
chrome.runtime.onMessage.addListener((msg,sender,respond)=>{
 if(sender.id!==chrome.runtime.id)return;
 if(msg?.type==="AGINGSENSE_REPORT_RELEASE"){if(transfer?.id===msg.id&&transfer.sender===sender.url)clearTransfer();respond({ok:true});return;}
 if(msg?.type==="AGINGSENSE_REPORT_CHUNK"){
  const t=transfer;
  if(!t||t.id!==msg.id||t.sender!==sender.url||!["image","excel"].includes(msg.kind)||!Number.isSafeInteger(msg.offset)||msg.offset<0||msg.offset>=t[msg.kind].size||msg.offset%CHUNK!==0){respond({error:"Report transfer expired. Prepare the preview again."});return;}
  t[msg.kind].slice(msg.offset,msg.offset+CHUNK).arrayBuffer().then(buffer=>{
   const bytes=new Uint8Array(buffer);let binary="";
   for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
   respond({base64:btoa(binary)});
  }).catch(()=>respond({error:"Report chunk could not be read."}));return true;
 }
 if(msg?.type!=="AGINGSENSE_PREPARE_REPORT")return;
 if(pending||transfer){respond({error:"Another report is being prepared."});return;}
 const id=crypto.randomUUID();
 const timer=setTimeout(()=>{pending=null;respond({error:"Report preparation timed out. Refresh AgingSense and try again."});},300000);
 pending={id,timer,respond,sender:sender.url,binary:msg.transfer==="binary-v1"};
 window.postMessage({source:"agingsense-extension",type:"AGINGSENSE_EXPORT_REQUEST",id,...(pending.binary?{transfer:"binary-v1"}:{})},location.origin);
 return true;
});
window.addEventListener("message",event=>{
 if(event.source!==window||event.origin!==location.origin)return;
 const data=event.data;
 if(data?.source!=="agingsense-web")return;
 if(data.type==="AGINGSENSE_PING"){window.postMessage({source:"agingsense-extension",type:"AGINGSENSE_CHAT_READY",version:chrome.runtime.getManifest().version},location.origin);return;}
 if(data.type==="AGINGSENSE_OPEN_SENDER"){chrome.runtime.sendMessage({type:"AGINGSENSE_OPEN_SENDER"});return;}
 if(data.type==="AGINGSENSE_EXPORT_RESPONSE"&&pending&&data.id===pending.id){
  const p=pending;pending=null;clearTimeout(p.timer);
  if(data.error){p.respond({error:data.error});return;}
  const r=data.report;
  if(p.binary&&r?.format==="binary-v1"&&r.image instanceof Blob&&r.excel instanceof Blob){
   transfer={id:p.id,sender:p.sender,image:r.image,excel:r.excel,timer:setTimeout(clearTransfer,300000)};
   p.respond({transfer:{id:p.id,rowCount:r.rowCount,imageSize:r.image.size,excelSize:r.excel.size}});
  }else p.respond({report:r});
 }
});
window.postMessage({source:"agingsense-extension",type:"AGINGSENSE_CHAT_READY",version:chrome.runtime.getManifest().version},location.origin);
