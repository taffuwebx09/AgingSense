import {googleToken,listSpaces,base64Blob,sendReport,validSpace} from "./chat-api.js";
const $=id=>document.getElementById(id);
let report=null,groups=[],busy=false,connected=false;
const sourceId=Number(new URL(location.href).searchParams.get("source"));
const localDate=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");};
$("date").value=localDate();
function dateTag(){const date=$("date").value;if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new Error("Choose the report date.");const [y,m,d]=date.split("-");return d+"-"+m+"-"+y.slice(-2);}
const title=()=>"Morning Pendency Report ("+dateTag()+")";
function status(message,error=false){$("status").textContent=message;$("status").classList.toggle("error",error);}
function controls(){
 $("connect").disabled=busy;$("group").disabled=busy||!connected;$("source").disabled=busy;$("date").disabled=busy;
 $("refresh").disabled=busy;$("prepare").disabled=busy||!$("source").value;
 $("send").disabled=busy||!connected||!report||!validSpace($("group").value)||!$("date").value;
}
function clearReport(){report=null;$("preview").hidden=true;$("empty").hidden=false;$("pivot").removeAttribute("src");$("rows").textContent="";$("receipt").textContent="";controls();}
function refreshPreview(){
 if(!report)return;
 $("title").textContent=title();$("filename").textContent=title()+".xlsx";$("size").textContent=(report.excelBase64.length*0.75/1024/1024).toFixed(2)+" MB · 2 worksheets";
 $("pivot").src="data:image/png;base64,"+report.imageBase64;$("rows").textContent=report.rowCount.toLocaleString()+" records";$("preview").hidden=false;$("empty").hidden=true;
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
$("date").onchange=()=>{try{refreshPreview();$("receipt").textContent="";controls();}catch(e){status(e.message,true);}};
$("prepare").onclick=()=>busyRun(async()=>{
 clearReport();status("Preparing current report…");
 let response;try{response=await chrome.tabs.sendMessage(Number($("source").value),{type:"AGINGSENSE_PREPARE_REPORT"});}catch{throw new Error("Cannot reach AgingSense. Refresh the selected AgingSense tab after installing this extension.");}
 if(response?.error)throw new Error(response.error);
 const r=response?.report;if(!r||!r.imageBase64||!r.excelBase64||!Number.isInteger(r.rowCount)||r.rowCount<1)throw new Error("No processed report available. Process a Projection first.");
 report=r;refreshPreview();status("Preview ready. Verify report date, image and group before sending.");
});
async function jobKey(space,name,excel){
 const hash=await crypto.subtle.digest("SHA-256",await excel.arrayBuffer());
 return "report:"+space+":"+name+":"+Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
}
$("send").onclick=()=>{
 const selected=groups.find(g=>g.name===$("group").value);if(!report||!selected||busy)return;
 const name=title();if(!confirm("Send both the pivot image and full Excel report to "+selected.label+" ("+selected.name+")?"))return;
 busyRun(async()=>{
  const excel=base64Blob(report.excelBase64,"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),image=base64Blob(report.imageBase64,"image/png");
  const key=await jobKey(selected.name,name,excel);
  await navigator.locks.request(key,async()=>{
   let job=(await chrome.storage.local.get(key))[key];
   if(job?.image?.message&&job?.excel?.message){status("This report was already sent to the selected group; no duplicate posted.");$("receipt").textContent=job.image.message+"\n"+job.excel.message;return;}
   const token=await googleToken(false);
   // Recheck membership under the currently authorized Google account before upload.
   const current=await listSpaces(token);if(!current.some(g=>g.name===selected.name))throw new Error("The selected Google Chat group is not available to the currently connected account.");
   job=job||{image:{requestId:crypto.randomUUID()},excel:{requestId:crypto.randomUUID()},createdAt:new Date().toISOString()};
   const save=async value=>chrome.storage.local.set({[key]:value});await save(job);
   try{
    await sendReport({token,space:selected.name,title:name,files:{image:{name:name+".png",blob:image},excel:{name:name+".xlsx",blob:excel}},job,save,onProgress:status});
    status("Report sent successfully: image + Excel to "+selected.label+".");
   }catch(e){throw new Error((job.image.message?"Image posted; Excel not confirmed. Retry the same report to resume without reposting the image. ":"")+e.message);}
   finally{$("receipt").textContent=[job.image.message,job.excel.message].filter(Boolean).join("\n");}
  });
 });
};
(async()=>{await tabs();try{await loadGroups(false);}catch(e){$("connection").textContent=e.message;}controls();})();
