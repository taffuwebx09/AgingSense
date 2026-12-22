// Only the dedicated extension can request report data; website messages never authorize sending.
let pending=null;
chrome.runtime.onMessage.addListener((msg,sender,respond)=>{
 if(sender.id!==chrome.runtime.id||msg?.type!=="AGINGSENSE_PREPARE_REPORT")return;
 if(pending){respond({error:"Another report is being prepared."});return;}
 const id=crypto.randomUUID();
 const timer=setTimeout(()=>{pending=null;respond({error:"Report preparation timed out. Refresh AgingSense and try again."});},120000);
 pending={id,timer,respond};
 window.postMessage({source:"agingsense-extension",type:"AGINGSENSE_EXPORT_REQUEST",id},location.origin);
 return true;
});
window.addEventListener("message",event=>{
 if(event.source!==window||event.origin!==location.origin)return;
 const data=event.data;
 if(data?.source!=="agingsense-web")return;
 if(data.type==="AGINGSENSE_PING"){window.postMessage({source:"agingsense-extension",type:"AGINGSENSE_CHAT_READY",version:chrome.runtime.getManifest().version},location.origin);return;}
 if(data.type==="AGINGSENSE_OPEN_SENDER"){
  chrome.runtime.sendMessage({type:"AGINGSENSE_OPEN_SENDER"});
  return;
 }
 if(data.type==="AGINGSENSE_EXPORT_RESPONSE"&&pending&&data.id===pending.id){
  const {timer,respond}=pending;pending=null;clearTimeout(timer);
  respond(data.error?{error:data.error}:{report:data.report});
 }
});

window.postMessage({source:"agingsense-extension",type:"AGINGSENSE_CHAT_READY",version:chrome.runtime.getManifest().version},location.origin);
