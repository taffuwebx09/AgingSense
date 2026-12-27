import {googleToken,listSpaces,sendReport,validSpace} from "./chat-api.js";
import {prepareFromTab,selectAttachment,attachmentSize,reportJobKey,CHAT_MAX} from "./report-transfer.js";
import {createTitleEditor,fileTitle,chatTitle,addImageHeading} from "./report-title.js";
const $=id=>document.getElementById(id);
let attachment=null,previewUrl=null,report=null,groups=[],busy=false,connected=false;
const sourceId=Number(new URL(location.href).searchParams.get("source"));
const localDate=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");};
$("date").value=localDate();
const editor=createTitleEditor($,()=>{refreshTitle();$("receipt").textContent="";controls();});
const title=()=>editor.title();
function refreshTitle(){
 const name=editor.refresh();if(attachment&&name)$("filename").textContent=fileTitle(name)+(attachment.zipped?".zip":".xlsx");
}
function status(message,error=false){$("status").textContent=message;$("status").classList.toggle("error",error);}
function controls(){
 $("connect").disabled=busy;$("group").disabled=busy||!connected;$("source").disabled=busy;$("date").disabled=busy;editor.setDisabled(busy);
 $("refresh").disabled=busy;$("prepare").disabled=busy||!$("source").value;
 $("send").disabled=busy||!connected||!report||!attachment||!validSpace($("group").value)||!editor.valid();
}
function clearReport(){report=null;attachment=null;if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=null;$("preview").hidden=true;$("empty").hidden=false;$("pivot").removeAttribute("src");$("rows").textContent="";$("receipt").textContent="";controls();}
async function refreshPreview(){
 if(!report)return;
 attachment=null;status("Checking attachment size…");
 attachment=await selectAttachment(report.excel,fileTitle(title()));
 refreshTitle();$("size").textContent=attachmentSize(attachment,report.excel);
 if(previewUrl)URL.revokeObjectURL(previewUrl);
 previewUrl=URL.createObjectURL(report.image);$("pivot").src=previewUrl;$("rows").textContent=report.rowCount.toLocaleString()+" records";$("preview").hidden=false;$("empty").hidden=true;
}
async function tabs(){
 const found=await chrome.tabs.query({url:["https://agingsense.vercel.app/*","http://127.0.0.1:4317/*"]});
 const current=$("source").value;const select=$("source");select.replaceChildren(new Option("Select AgingSense tab",""));
 for(const tab of found)select.add(new Option(tab.title||tab.url,String(tab.id)));
 const desired=found.find(t=>String(t.id)===current)||found.find(t=>t.id===sourceId)||found.find(t=>t.active)||found[0];if(desired)select.value=String(desired.id);
 if(current!==select.value)clearReport();controls();
}
async function loadGroups(interactive){
 const token=await googleToken(interactive);groups=await listSpaces(token);connected=true;
 const old=(await chrome.storage.local.get("selectedGroup")).selectedGroup;
 const select=$("group");select.replaceChildren(new Option("Choose a group",""));for(const group of groups)select.add(new Option(group.label+" · "+group.name.split("/")[1],group.name));
 if(groups.some(g=>g.name===old))select.value=old;
 $("connection").textContent=groups.length+" accessible groups · Google connected";
 status(groups.length?"Choose the correct group and prepare your report.":"No groups found for this account.");
}
async function busyRun(fn){if(busy)return;busy=true;controls();try{await fn();}catch(e){status(e.message||"Operation failed.",true);}finally{busy=false;controls();}}
$("connect").onclick=()=>busyRun(()=>loadGroups(true));
$("refresh").onclick=()=>busyRun(tabs);
$("source").onchange=clearReport;
$("group").onchange=async()=>{await chrome.storage.local.set({selectedGroup:$("group").value});$("receipt").textContent="";controls();};
$("date").onchange=()=>{refreshTitle();$("receipt").textContent="";controls();};
$("prepare").onclick=()=>busyRun(async()=>{
 clearReport();status("Preparing current report…");
 const tabId=Number($("source").value);
 report=await prepareFromTab(msg=>chrome.tabs.sendMessage(tabId,msg),percent=>status("Transferring report: "+percent+"%"));
 if(report.image.size>CHAT_MAX)throw new Error("Pivot image exceeds Google Chat attachment limit.");
 await refreshPreview();status("Preview ready. Verify report date, image and group before sending.");
});
$("send").onclick=()=>{
 const selected=groups.find(g=>g.name===$("group").value);if(!report||!attachment||!selected||busy||!editor.valid())return;
 const name=title(),style=editor.style(),safeName=fileTitle(name);if(!confirm("Send both the pivot image and full Excel report to "+selected.label+" ("+selected.name+")?"))return;
 busyRun(async()=>{
  const {excel}=report;
  const key=await reportJobKey(selected.name,name,excel);
  await navigator.locks.request(key,async()=>{
   let job=(await chrome.storage.local.get(key))[key];
   if(job?.image?.message&&job?.excel?.message){status("This report was already sent to the selected group; no duplicate posted.");$("receipt").textContent=job.image.message+"\n"+job.excel.message;return;}
   const token=await googleToken(false);
   // Recheck membership under the currently authorized Google account before upload.
   const current=await listSpaces(token);if(!current.some(g=>g.name===selected.name))throw new Error("The selected Google Chat group is not available to the currently connected account.");
   job=job||{image:{requestId:crypto.randomUUID()},excel:{requestId:crypto.randomUUID()},createdAt:new Date().toISOString()};
   const save=async value=>chrome.storage.local.set({[key]:value});await save(job);
   try{
    const expectedName=safeName+(attachment.zipped?".zip":".xlsx");
    const finalAttachment=attachment.zipped&&attachment.name!==expectedName?await selectAttachment(excel,safeName):{...attachment,name:expectedName};
    const image=job.image.attachment?report.image:await addImageHeading(report.image,name,style);
    await sendReport({token,space:selected.name,title:name,messageText:chatTitle(name,style),files:{image:{name:safeName+".png",blob:image},excel:{name:finalAttachment.name,blob:finalAttachment.blob,...(finalAttachment.zipped&&excel.size<=CHAT_MAX?{fallback:{name:safeName+".xlsx",blob:excel}}:{})}},job,save,onProgress:status});
    status("Report sent successfully: image + report to "+selected.label+". "+(job.excel.filename||""));
   }catch(e){throw new Error((job.image.message?"Image posted; Excel not confirmed. Retry the same report to resume without reposting the image. ":"")+e.message);}
   finally{$("receipt").textContent=[job.image.message,job.excel.message].filter(Boolean).join("\n");}
  });
 });
};
(async()=>{await tabs();try{await loadGroups(false);}catch(e){$("connection").textContent=e.message;}controls();})();
