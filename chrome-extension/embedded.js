import {googleToken,listSpaces,sendReport,validSpace} from "./chat-api.js";
import {normalizeReport,selectAttachment,attachmentSize,reportJobKey,CHAT_MAX} from "./report-transfer.js";
import {createTitleEditor,fileTitle,chatTitle,addImageHeading} from "./report-title.js";
const $=id=>document.getElementById(id);
const query=new URLSearchParams(location.search),origin=query.get("origin"),mode=query.get("mode");
const allowed=["https://agingsense.vercel.app","http://127.0.0.1:4317"];
// Never authorize from a nested or unrelated site. The embedding page cannot invoke send.
if(parent===window||parent!==top||!allowed.includes(origin)||location.ancestorOrigins[0]!==origin||!["settings","report"].includes(mode))throw new Error("Unsupported AgingSense report frame.");
const post=(type,payload={})=>parent.postMessage({source:"agingsense-extension",type,...payload},origin);
let report=null,groups=[],selected=null,busy=false,connected=false,finished=false,pending=null,attachment=null,previewUrl=null;
function status(message,error=false){$("status").hidden=false;$("status").textContent=message;$("status").classList.toggle("error",error);}
function controls(){
 $("connect").disabled=busy;$("group").disabled=busy||!connected;
 editor.setDisabled(busy||finished);$("date").disabled=busy||finished;$("verify").disabled=busy||finished;
 $("send").disabled=busy||finished||!connected||!selected||!report||!attachment||!$("verify").checked||!editor.valid();
}
function localDate(){const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");}
$("date").value=localDate();
const editor=createTitleEditor($,()=>{$("verify").checked=false;refreshTitle();controls();});
const title=()=>editor.title();
function refreshTitle(){
 const name=editor.refresh();if(attachment&&name)$("filename").textContent=fileTitle(name)+(attachment.zipped?".zip":".xlsx");
}
async function refreshPreview(){
 if(!report)return;
 attachment=null;status("Checking attachment size…");
 attachment=await selectAttachment(report.excel,fileTitle(title()));
 refreshTitle();
 $("size").textContent=attachmentSize(attachment,report.excel);
 $("preview").querySelector(".file-icon").textContent=attachment.zipped?"ZIP":"XLSX";
 if(previewUrl)URL.revokeObjectURL(previewUrl);
 previewUrl=URL.createObjectURL(report.image);$("pivot").src=previewUrl;
 $("rows").textContent=report.rowCount.toLocaleString()+" records";
 $("preview").hidden=false;$("empty").hidden=true;
}
async function loadGroups(interactive){
 const token=await googleToken(interactive);groups=await listSpaces(token);connected=true;
 const saved=(await chrome.storage.local.get("selectedGroup")).selectedGroup;
 selected=groups.find(g=>g.name===saved)||null;
 if(mode==="settings"){
  const select=$("group");select.replaceChildren(new Option("Choose a group",""));
  for(const group of groups)select.add(new Option(group.label+" · "+group.name.split("/")[1],group.name));
  select.value=selected?.name||"";
  $("connect").textContent="Reconnect / refresh groups";
  $("connection").textContent="Connected · "+groups.length+" accessible groups";
  $("saved").textContent=selected?"Saved destination: "+selected.label:"Choose the default group. It will be saved automatically.";
  $("status").hidden=true;
 }else{
  $("destination").textContent=selected?selected.label+" · "+selected.name.split("/")[1]:"No saved group";
  if(!selected)status("Choose a destination in AgingSense Settings before sending.",true);
 }
}
async function run(fn,send=false){
 if(busy)return;busy=true;controls();if(send)post("AGINGSENSE_SEND_BUSY",{busy:true});
 try{await fn();}catch(e){status(e.message||"Operation failed.",true);}
 finally{busy=false;controls();if(send)post("AGINGSENSE_SEND_BUSY",{busy:false});}
}
$("connect").onclick=event=>{if(!event.isTrusted||mode!=="settings")return;run(async()=>{status("Connecting Google account…");try{await loadGroups(true);}catch(e){connected=false;$("connection").textContent="Not connected";throw e;}});};
$("group").onchange=event=>{
 if(!event.isTrusted||mode!=="settings")return;
 run(async()=>{selected=groups.find(g=>g.name===$("group").value)||null;await chrome.storage.local.set({selectedGroup:selected?.name||""});$("saved").textContent=selected?"Saved destination: "+selected.label:"No default group selected.";});
};
function prepare(){
 return new Promise((resolve,reject)=>{
  const id=crypto.randomUUID();const timer=setTimeout(()=>{pending=null;reject(new Error("Report preparation timed out. Close this preview and try again."));},300000);
  pending={id,resolve,reject,timer};post("AGINGSENSE_EXPORT_REQUEST",{id,transfer:"binary-v1"});
 });
}
window.addEventListener("message",event=>{
 if(event.source!==parent||event.origin!==origin||!pending)return;
 const data=event.data;if(data?.source!=="agingsense-web"||data.type!=="AGINGSENSE_EXPORT_RESPONSE"||data.id!==pending.id)return;
 const p=pending;pending=null;clearTimeout(p.timer);data.error?p.reject(new Error(data.error)):p.resolve(data.report);
});
$("date").onchange=()=>{$("verify").checked=false;refreshTitle();controls();};
$("verify").onchange=controls;
$("send").onclick=event=>{
 if(!event.isTrusted||mode!=="report"||busy||finished||!connected||!report||!attachment||!selected||!$("verify").checked||!editor.valid())return;
 const group=selected,name=title(),style=editor.style(),safeName=fileTitle(name);
 run(async()=>{
  status("Checking destination and attachments…");
  const saved=(await chrome.storage.local.get("selectedGroup")).selectedGroup;
  if(saved!==group.name)throw new Error("The saved group changed. Close and reopen this report preview.");
  const {excel}=report;
  const key=await reportJobKey(group.name,name,excel);
  await navigator.locks.request(key,async()=>{
   let job=(await chrome.storage.local.get(key))[key];
   if(job?.image?.message&&job?.excel?.message){finished=true;status("Already sent to "+group.label+". No duplicate posted.");$("receipt").hidden=false;$("receipt").textContent=job.image.message+"\n"+job.excel.message;post("AGINGSENSE_SENT",{message:"This report was already sent to "+group.label+"."});return;}
   const token=await googleToken(false);
   const current=await listSpaces(token);if(!current.some(g=>g.name===group.name))throw new Error("The saved group is unavailable to the connected account. Check Settings.");
   job=job||{image:{requestId:crypto.randomUUID()},excel:{requestId:crypto.randomUUID()},createdAt:new Date().toISOString()};
   const save=async value=>chrome.storage.local.set({[key]:value});await save(job);
   try{
    const expectedName=safeName+(attachment.zipped?".zip":".xlsx");
    const finalAttachment=attachment.zipped&&attachment.name!==expectedName?await selectAttachment(excel,safeName):{...attachment,name:expectedName};
    const image=job.image.attachment?report.image:await addImageHeading(report.image,name,style);
    await sendReport({token,space:group.name,title:name,messageText:chatTitle(name,style),files:{image:{name:safeName+".png",blob:image},excel:{name:finalAttachment.name,blob:finalAttachment.blob,...(finalAttachment.zipped&&excel.size<=CHAT_MAX?{fallback:{name:safeName+".xlsx",blob:excel}}:{})}},job,save,onProgress:status});
    finished=true;status("✓ Image and report successfully sent to "+group.label+". "+(job.excel.filename||""));post("AGINGSENSE_SENT",{message:"Image + report sent to "+group.label+"."});
   }catch(e){throw new Error((job.image.message?"Image posted; Excel not confirmed. Retry the same report to resume without duplicate image. ":"")+e.message);}
   finally{$("receipt").textContent=[job.image.message,job.excel.message].filter(Boolean).join("\n");$("receipt").hidden=!$("receipt").textContent;}
  });
 },true);
};
$("root").hidden=false;$(mode).hidden=false;controls();
run(async()=>{
 try{await loadGroups(false);}catch(e){
  connected=false;if(mode==="settings"){$("connection").textContent="Not connected";status("Connect your authorized company Google account to load groups.",true);}
  else{$("destination").textContent="Google connection required";status("Open Settings to connect your Google account and select a group.",true);}
 }
 if(mode==="report"){
  const r=await prepare();
  report=normalizeReport(r);if(report.image.size>CHAT_MAX)throw new Error("Pivot image exceeds Google Chat attachment limit.");
  await refreshPreview();if(connected&&selected)status("Ready to send. Verify the report before sharing.");
 }
});
chrome.storage.onChanged.addListener((changes,area)=>{
 if(mode==="report"&&area==="local"&&changes.selectedGroup&&changes.selectedGroup.newValue!==selected?.name&&!busy&&!finished){selected=null;$("destination").textContent="Saved group changed";$("verify").checked=false;status("Close and reopen the report preview to load the new group.",true);controls();}
});
