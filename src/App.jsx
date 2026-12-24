import React,{useEffect,useMemo,useState,useRef} from "react";
import DownloadTools from "./DownloadTools.jsx";
import {downloadReports,buildPivotView,buildChatReport,floorPendencyFor,cleanWaybill} from "./processor.js";

const CHAT_ORIGIN="chrome-extension://clbcgkgflfeobpkfgekdljcikoocmbpp";
const CHAT_FRAME=(mode)=>CHAT_ORIGIN+"/embedded.html?mode="+mode+"&origin="+encodeURIComponent(window.location.origin);
const API_BASE="http://127.0.0.1:4317";
const apiFetch=(path,options)=>fetch(API_BASE+path,options);

function normalizeResult(result){
 if(!result || !Array.isArray(result.enriched)) return result;
 return {
  ...result,
  enriched: result.enriched.map(source=>{
   const row={...source};
   if(Object.prototype.hasOwnProperty.call(row,"PUT APP")){
    row.Put_App=row["PUT APP"];
    delete row["PUT APP"];
   }
   for(const key of Object.keys(row)){
    if(key.toLowerCase()==="waybill_number"){
     row[key]=cleanWaybill(row[key]);
    }
   }
   row["Floor Pendency"]=floorPendencyFor(row);
   return row;
  })
 };
}


const steps=[
 {title:"Waybill cleanup",detail:"Clean WBN formatting; preserve exact text.",tag:"Data cleanup"},
 {title:"SR → Remark mapping",detail:"Apply the approved 11 SR mappings to OPS, CS and Security.",tag:"Classification"},
 {title:"Area lookup",detail:"Match Projection rtag against Area Master.",tag:"Master lookup"},
 {title:"PUT APP lookup",detail:"Match Projection flms against FLMS Master.",tag:"Master lookup"},
 {title:"Address lookup",detail:"Match exact WBN against the Address Master and recovered addresses.",tag:"Master lookup"}
];
const tabs=[["Enriched Projection","enriched"]];
const mappings=[["Added to bag","OPS"],["Re-attempt at RCN","OPS"],["On hold. Finance embargo","CS"],["On hold. Recipient unable to accept delivery","CS"],["Seller/CWH permanently closed","CS"],["Brand box","CS"],["Package missing in audit","Security"],["Short bag","Security"],["Short shipment","Security"],["Under security investigation","Security"],["Barcode/QR mismatch","Security"]];
function Icon({name}){const paths={download:"M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",grid:"M3 3h7v7H3z M14 3h7v7h-7z M14 14h7v7h-7z M3 14h7v7H3z",folder:"M3 6h7l2 2h9v11H3z",chart:"M4 19V5 M4 19h17 M8 16v-4 M13 16V8 M18 16V4",settings:"M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z M19 13a7 7 0 0 0 0-2l2-1-2-4-2 1a7 7 0 0 0-2-1l-.3-2h-5L9 6a7 7 0 0 0-2 1L5 6l-2 4 2 1a7 7 0 0 0 0 2l-2 1 2 4 2-1a7 7 0 0 0 2 1l.7 2h5L15 18a7 7 0 0 0 2-1l2 1 2-4Z"};return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name]||paths.grid}/></svg>;}
function App(){
 const [active,setActive]=useState("Overview");
 const [areaFile,setAreaFile]=useState(null),[flmsFile,setFlmsFile]=useState(null),[projectionFile,setProjectionFile]=useState(null);
 const [addressMaster,setAddressMaster]=useState(null),[addressBusy,setAddressBusy]=useState("");
 const recoveryInput=useRef(null);
 const [masterNames,setMasterNames]=useState({area:"",flms:""});
 const [processing,setProcessing]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [result,setResult]=useState(null),[activeReport,setActiveReport]=useState("enriched");
 const [restored,setRestored]=useState(false);
 const [backendConnected,setBackendConnected]=useState(false),[checkingBackend,setCheckingBackend]=useState(true);
 const [chatReady,setChatReady]=useState(false),[chatOpen,setChatOpen]=useState(false),[chatBusy,setChatBusy]=useState(false);
 const chatDialog=useRef(null),chatFrame=useRef(null);
 useEffect(()=>{if(chatOpen&&chatDialog.current&&!chatDialog.current.open)chatDialog.current.showModal();},[chatOpen]);
 const [deleting,setDeleting]=useState(false);
 const [projectionInputKey,setProjectionInputKey]=useState(0);
 const [reportView,setReportView]=useState("data");
 const [dataPage,setDataPage]=useState(0);
 const [pivotGroup,setPivotGroup]=useState("Floor Pendency");
 const [pivotColumn,setPivotColumn]=useState("center_aging_bucket");
 const [pivotMetric,setPivotMetric]=useState("waybill_number");
 const [pivotOperation,setPivotOperation]=useState("count");
 const restoreBackend=async()=>{
  setCheckingBackend(true);let connected=false;
  try{
   const health=await apiFetch("/api/health");
   if(!health.ok)throw new Error("Backend is not available.");
   const status=await health.json();if(status?.ok!==true)throw new Error("Backend is not ready.");
   connected=true;setBackendConnected(true);
   const [mastersResponse,savedResponse]=await Promise.all([apiFetch("/api/masters"),apiFetch("/api/result")]);
   if(!mastersResponse.ok||!savedResponse.ok)throw new Error("Could not load saved local data. Check the Memory section or restart AgingSense.");
   const [masters,saved]=await Promise.all([mastersResponse.json(),savedResponse.json()]);
   setMasterNames({area:masters.area?.name||"",flms:masters.flms?.name||""});setAreaFile(masters.area||null);setFlmsFile(masters.flms||null);
   setAddressMaster(masters.address||null);setResult(saved?.enriched?normalizeResult(saved):null);
   setError("");
  }catch(e){setBackendConnected(connected);if(connected)setError(e.message);}
  finally{setRestored(true);setCheckingBackend(false);}
 };
 useEffect(()=>{restoreBackend();},[]);
 const pickMaster=async(type,file)=>{if(!file||addressBusy||processing||deleting)return;setError("");try{const body=new FormData();body.append("file",file);const response=await apiFetch("/api/masters/"+type,{method:"POST",body});const data=await response.json();if(!response.ok)throw new Error(data.error||"Upload failed.");if(type==="area"){setAreaFile(data);setMasterNames(v=>({...v,area:data.name}));}else{setFlmsFile(data);setMasterNames(v=>({...v,flms:data.name}));}setNotice((type==="area"?"Area Master":"FLMS Master")+" saved on this Windows PC.");}catch(e){setError("Could not save master file: "+e.message);}};
 const uploadAddressMaster=async(file)=>{
  if(!file||!restored||addressBusy||processing||deleting)return;
  setAddressBusy("master");setError("");setNotice("");
  try{
   const body=new FormData();body.append("file",file);
   const response=await apiFetch("/api/masters/address",{method:"POST",body}),data=await response.json();
   if(!response.ok)throw new Error(data.error||"Address Master import failed.");
   setAddressMaster(data);setNotice("Address Master updated: "+data.indexed.toLocaleString()+" unique addresses indexed locally.");
   const latest=await apiFetch("/api/result");if(!latest.ok)throw new Error("Master saved; refresh to load the current report.");
   const saved=await latest.json();if(saved?.enriched)setResult(normalizeResult(saved));
  }catch(e){setError(e.message||"Address Master upload failed.");}
  finally{setAddressBusy("");}
 };
 const downloadMissing=async()=>{
  if(!result||addressBusy||processing||deleting)return;
  setError("");try{
   const response=await apiFetch("/api/address/missing");if(!response.ok){const e=await response.json();throw new Error(e.error||"Download failed.");}
   const url=URL.createObjectURL(await response.blob()),link=document.createElement("a");link.href=url;link.download="AgingSense_NA_Address_WBN.csv";document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){setError(e.message);}
 };
 const recoverAddresses=async(file)=>{
  if(!file||!result||!restored||addressBusy||processing||deleting)return;
  setAddressBusy("recover");setError("");setNotice("");
  try{
   const body=new FormData();body.append("file",file);
   const response=await apiFetch("/api/address/recover",{method:"POST",body}),data=await response.json();
   if(!response.ok)throw new Error(data.error||"Address recovery failed.");
   setResult(normalizeResult(data.result));
   setNotice(data.recovery.recoveredRows.toLocaleString()+" shipment addresses recovered. "+data.result.stats.addressPending.toLocaleString()+" N/A remaining."+(data.recovery.conflicts?" "+data.recovery.conflicts+" conflicting Waybills skipped.":""));
  }catch(e){setError(e.message||"Address recovery failed.");}
  finally{setAddressBusy("");if(recoveryInput.current)recoveryInput.current.value="";}
 };
 const run=async()=>{if(!restored||processing||deleting||addressBusy)return;if(!projectionFile)return setError("Please select the daily Projection file.");if(!areaFile||!flmsFile)return setError("Upload both Area Master and FLMS Master in Memory before processing.");setProcessing(true);setError("");setNotice("");try{const body=new FormData();body.append("projection",projectionFile);const response=await apiFetch("/api/process",{method:"POST",body});const processed=await response.json();if(!response.ok)throw new Error(processed.error||"Processing failed.");setResult(normalizeResult(processed));setDataPage(0);setActiveReport("enriched");setPivotGroup("Floor Pendency");setNotice("Processing complete on this Windows PC. Only the Enriched Projection is saved locally.");setActive("Report Studio");}catch(e){setError(e.message||"Processing failed.");}finally{setProcessing(false);}};
 const resetProjectionSelection=()=>{setProjectionFile(null);setProjectionInputKey(v=>v+1);};
 const removeProjectionFile=()=>{if(processing||deleting||addressBusy)return;resetProjectionSelection();setError("");setNotice("Selected Projection file removed. Any saved report is unchanged.");};
 const clearResults=async()=>{
  if(!restored||processing||deleting||addressBusy||!result)return;
  if(!window.confirm("Delete all saved Projection data and generated reports from this PC? Area, FLMS and Address Masters, recovered addresses and original files will not be deleted."))return;
  setDeleting(true);setError("");setNotice("");
  try{
   const response=await apiFetch("/api/result",{method:"DELETE"});
   const data=await response.json();
   if(!response.ok||!data?.ok)throw new Error(data?.error||"Delete request failed.");
   setResult(null);resetProjectionSelection();setDataPage(0);setActiveReport("enriched");setReportView("data");
   setNotice("Projection data deleted from this PC. Master files are unchanged.");
  }catch(e){setError("Could not delete Projection data: "+(e.message||"Please try again."));}
  finally{setDeleting(false);}
 };
 useEffect(()=>{
  const onMessage=event=>{
   const embedded=event.origin===CHAT_ORIGIN&&event.source===chatFrame.current?.contentWindow;
   if(!embedded&&(event.source!==window||event.origin!==window.location.origin))return;
   const data=event.data;
   if(embedded&&data?.source==="agingsense-extension"){
    if(data.type==="AGINGSENSE_SEND_BUSY"){setChatBusy(data.busy===true);return;}
    if(data.type==="AGINGSENSE_SENT"){setNotice("Google Chat: "+String(data.message||"Report sent."));return;}
   }
   if(data?.source!=="agingsense-extension")return;
   if(!embedded&&data.type==="AGINGSENSE_CHAT_READY"){setChatReady(data.version==="1.1.0"||Number(data.version?.split(".")[0])>1||Number(data.version?.split(".")[1])>=1);return;}
   if(data.type!=="AGINGSENSE_EXPORT_REQUEST"||typeof data.id!=="string")return;
   const reply=payload=>(embedded?event.source:window).postMessage({source:"agingsense-web",type:"AGINGSENSE_EXPORT_RESPONSE",id:data.id,...payload},embedded?CHAT_ORIGIN:window.location.origin);
   if(!restored||processing||deleting||addressBusy){reply({error:"Wait for report processing or deletion to finish."});return;}
   try{reply({report:buildChatReport(result)});}catch(e){reply({error:e.message||"Report preparation failed."});}
  };
  window.addEventListener("message",onMessage);
  window.postMessage({source:"agingsense-web",type:"AGINGSENSE_PING"},window.location.origin);
  return ()=>window.removeEventListener("message",onMessage);
 },[result,restored,processing,deleting,addressBusy]);
 const currentRows=result?.[activeReport]||[];
 const columns=useMemo(()=>currentRows.length?Object.keys(currentRows[0]):[],[currentRows]);
 const pageSize=100;
 const pageCount=Math.max(1,Math.ceil(currentRows.length/pageSize));
 const preview=currentRows.slice(dataPage*pageSize,(dataPage+1)*pageSize);
 const pivotData=useMemo(()=>buildPivotView(currentRows,pivotGroup,pivotColumn,pivotMetric,pivotOperation),[currentRows,pivotGroup,pivotColumn,pivotMetric,pivotOperation]);
 const fileInput=(label,file,onChange,hint,inputKey,disabled=false,accept=".csv,.xlsx,.xls")=><label className="upload-box"><span className="upload-icon">↑</span><span className="upload-title">{file?.name||label}</span><span className="upload-hint">{hint}</span><input key={inputKey} disabled={disabled} type="file" accept={accept} onChange={e=>{onChange(e.target.files?.[0]||null);if(accept.includes(".zip"))e.target.value="";}}/></label>;
 const projectionBusy=!restored||!backendConnected||checkingBackend||processing||deleting||Boolean(addressBusy);
 const removeSelectedButton=projectionFile&&<button type="button" className="remove-btn" disabled={projectionBusy} onClick={removeProjectionFile}>Remove selected file</button>;
 const deleteProjectionButton=result&&<button type="button" className="remove-btn" disabled={projectionBusy} onClick={clearResults}>{deleting?"Deleting…":"Delete Projection Data"}</button>;
 const nav=[["Overview","grid"],["Report Studio","chart"],["Memory","folder"],["Settings","settings"],["Download Tools","download"]];
 return <div className="app-shell">
  <aside className="sidebar"><div className="brand"><div className="brand-mark">A</div><div><strong>AgingSense</strong><small>REPORT AUTOMATION</small></div></div><div className="workspace-label">WORKSPACE</div><nav>{nav.map(([label,icon])=><button key={label} className={active===label?"nav-item active":"nav-item"} onClick={()=>setActive(label)}><Icon name={icon}/>{label}</button>)}</nav><div className="sidebar-bottom"><div className={"local-pill"+(backendConnected?"":" disconnected")}><span/> {checkingBackend?"Checking local backend":backendConnected?"Local Windows backend active":"Local backend not connected"}</div><small>Morning Pendency Reports</small><small>Version 1.0 · Processing</small></div></aside>
  <main className="main-area"><header className="topbar"><div className="crumb">Workspace <span>/</span> {active}</div><div className="topbar-credit">Made BY TAFAJJUL</div><div className="top-actions"><span className="status"><i/> {checkingBackend?"Checking connection":!backendConnected?"Setup required":result?"Reports generated":"Ready to process"}</span><div className="avatar">T</div></div></header>
   <div className="page">
    {error&&<div className="alert error">{error}</div>}{notice&&<div className="alert success">{notice}</div>}
    {active==="Overview"&&<>
     <section className="welcome"><div><div className="eyebrow">MORNING PENDENCY WORKSPACE</div><h1>Good morning. Let's get your reports ready.</h1><p>Clean, enrich and organize shipment data in one guided workflow.</p></div><div className="welcome-art"><div className="art-card"><span>{new Date().toLocaleDateString("en-IN",{day:"2-digit",month:"short",year:"numeric"})}</span><strong>{String(steps.length).padStart(2,"0")}</strong><small>processing stages</small><div className="art-bars"><i/><i/><i/><i/></div></div><div className="sparkle">✦</div></div></section>
     {!backendConnected&&<DownloadTools connected={backendConnected} checking={checkingBackend} chatReady={chatReady} onCheck={restoreBackend} compact/>}
     {backendConnected&&<>
     <div className="section-heading"><div><h2>Processing workflow</h2><p>Five stages, including exact Waybill address lookup.</p></div><span className="soft-badge">WORKFLOW OVERVIEW</span></div>
     <div className="step-grid">{steps.map((s,i)=><article className="step-card" key={s.title}><div className="step-top"><span className={"step-number n"+i}>{String(i+1).padStart(2,"0")}</span><span className="step-tag">{s.tag}</span></div><h3>{s.title}</h3><p>{s.detail}</p><div className="step-line"><span style={{width:(i+1)/steps.length*100+"%"}}/></div></article>)}</div>
     {backendConnected&&<div className="download-overview-link"><div><b>Download Tools</b><small>Windows setup and Chrome extension</small></div><button className="secondary-btn" onClick={()=>setActive("Download Tools")}>View downloads ↗</button></div>}
     <div className="section-heading lower"><div><h2>Quick start</h2><p>Upload today's Projection file and generate the reports.</p></div><button className="text-button" onClick={()=>setActive("Memory")}>Manage master files ↗</button></div>
     <div className="quick-grid"><section className="panel"><div className="panel-head"><div><h3>Projection file</h3><p>Daily shipment data to process</p></div><span className="file-badge">CSV / Excel</span></div>{fileInput("Choose Projection File",projectionFile,setProjectionFile,"Select the latest daily projection file",projectionInputKey,projectionBusy)}<button className="primary-btn" disabled={!projectionFile||projectionBusy} onClick={run}>{processing?"Processing…":"Process Projection file"} <span>→</span></button><div className="report-actions">{removeSelectedButton}{deleteProjectionButton}</div></section><section className="panel"><div className="panel-head"><div><h3>Master files</h3><p>Saved on this Windows PC until replaced or removed</p></div><span className="saved-badge">MEMORY</span></div><div className="master-mini"><span className="mini-icon peach">A</span><div><b>Area Master</b><small>{masterNames.area||"Not uploaded yet"}</small></div><button onClick={()=>setActive("Memory")}>Manage</button></div><div className="master-mini"><span className="mini-icon mint">F</span><div><b>FLMS Master</b><small>{masterNames.flms||"Not uploaded yet"}</small></div><button onClick={()=>setActive("Memory")}>Manage</button></div><div className="master-mini"><span className="mini-icon mint">AD</span><div><b>Address Master</b><small>{addressMaster?.name||"Not uploaded yet"}</small></div><button onClick={()=>setActive("Memory")}>Manage</button></div></section></div>
     {result&&<div className="stats-grid"><div className="stat-card"><small>Projection rows</small><strong>{result.stats.total.toLocaleString()}</strong></div><div className="stat-card"><small>R-TAG pending</small><strong>{result.stats.areaPending.toLocaleString()}</strong></div><div className="stat-card"><small>FLMS pending</small><strong>{result.stats.flmsPending.toLocaleString()}</strong></div><div className="stat-card"><small>Area matched</small><strong>{(result.stats.areaMatched??0).toLocaleString()}</strong></div></div>}
     <section className="panel wide address-recovery"><div className="panel-head"><div><h3>Address Recovery</h3><p>Download missing Waybills, fetch their Return Address in Delhivery HQ, and upload the CSV here.</p></div></div>
      <div className="address-stats"><div className="stat-card"><small>Total shipments</small><strong>{result?result.stats.total.toLocaleString():"—"}</strong></div><div className="stat-card address-matched"><small>Address matched</small><strong>{result?(result.stats.addressMatched??0).toLocaleString():"—"}</strong></div><div className="stat-card address-pending"><small>N/A Address</small><strong>{result?(result.stats.addressPending??result.stats.total).toLocaleString():"—"}</strong></div></div>
      <div className="address-actions"><button className="primary-btn" disabled={projectionBusy||!result||!(result.stats.addressPendingWaybills>0)} onClick={downloadMissing}>↓ Download N/A Address</button><button className="primary-btn chat-send-btn" disabled={projectionBusy||!result||!(result.stats.addressPendingWaybills>0)} onClick={()=>recoveryInput.current?.click()}>{addressBusy==="recover"?"Recovering addresses…":"↑ Upload Address Data"}</button><input ref={recoveryInput} type="file" accept=".csv,.zip" hidden onChange={e=>recoverAddresses(e.target.files?.[0])}/></div>
      <p className="address-hint">{!result?"Process a Projection to start address recovery.":(result.stats.addressPendingWaybills??0).toLocaleString()+" unique missing Waybills available to download."+(result.stats.addressMissingNoWaybill?" "+result.stats.addressMissingNoWaybill+" rows have no usable Waybill.":"")+" Upload HQ CSV with Waybill and Return Address columns. Use the downloaded CSV directly in HQ; avoid resaving WBNs as Excel numbers."}</p>
      {!addressMaster&&<p className="address-hint">Address Master not loaded. <button className="text-button" onClick={()=>setActive("Memory")}>Upload master in Memory ↗</button></p>}
     </section>
     <div className="note-strip"><span>✦</span><p><b>Persistent local memory.</b> Master files and generated reports are saved under your Windows AppData folder. Processing runs in the local Node.js backend; no report email is sent.</p></div>
     </>}
    </>}
    {active==="Download Tools"&&<>
     <div className="page-title"><div className="eyebrow">WORKSPACE SETUP</div><h1>Download Tools</h1><p>Everything you need to run AgingSense on your Windows PC.</p></div>
     <DownloadTools connected={backendConnected} checking={checkingBackend||processing||deleting||Boolean(addressBusy)||chatBusy} chatReady={chatReady} onCheck={restoreBackend}/>
    </>}
    {!backendConnected&&!checkingBackend&&active!=="Overview"&&active!=="Download Tools"&&<div className="alert error">Local backend not connected. <button className="text-button" onClick={()=>setActive("Download Tools")}>Download Tools ↗</button></div>}
    {active==="Memory"&&<>
     <div className="page-title"><div className="eyebrow">MASTER DATA MEMORY</div><h1>Your reference files, in one place</h1><p>Upload and maintain the master data used to enrich every Projection file.</p></div>
     <div className="quick-grid"><section className="panel"><div className="panel-head"><div><h3>Area Master</h3><p>Lookup key: rtag → Area</p></div><span className="saved-badge">MEMORY</span></div>{fileInput("Upload Area Master",areaFile,f=>pickMaster("area",f),"CSV or Excel · must contain rtag and Area columns",undefined,projectionBusy)}{masterNames.area&&<button className="remove-btn" disabled={projectionBusy} onClick={async()=>{await apiFetch("/api/masters/area",{method:"DELETE"});setAreaFile(null);setMasterNames(v=>({...v,area:""}));}}>Remove saved Area Master</button>}</section>
     <section className="panel"><div className="panel-head"><div><h3>FLMS Master</h3><p>Lookup: first column code → second column PUT APP</p></div><span className="saved-badge">MEMORY</span></div>{fileInput("Upload FLMS Master",flmsFile,f=>pickMaster("flms",f),"CSV or Excel · code in column 1, PUT APP in column 2",undefined,projectionBusy)}{masterNames.flms&&<button className="remove-btn" disabled={projectionBusy} onClick={async()=>{await apiFetch("/api/masters/flms",{method:"DELETE"});setFlmsFile(null);setMasterNames(v=>({...v,flms:""}));}}>Remove saved FLMS Master</button>}</section></div>
     <section className="panel wide address-master"><div className="panel-head"><div><h3>Surat Open Data – Address Master</h3><p>Exact lookup: wbn → radd_0. Stored locally.</p></div>{addressMaster&&<span className="saved-badge">SAVED</span>}</div>
      {addressMaster&&<div className="address-master-details"><b>{addressMaster.name}</b><small>Updated {new Date(addressMaster.updatedAt).toLocaleString("en-IN")} · {addressMaster.rowCount.toLocaleString()} rows · {addressMaster.indexed.toLocaleString()} indexed addresses{addressMaster.conflicts?" · "+addressMaster.conflicts+" conflicting WBNs skipped":""}</small></div>}
      {fileInput(addressBusy==="master"?"Importing master…":addressMaster?"Update Address Master":"Upload Address Master",null,uploadAddressMaster,"ZIP (one CSV) or CSV · wbn and radd_0",addressMaster?.updatedAt||"address-master",projectionBusy,".zip,.csv")}
      <p className="address-hint">The previous master stays available until the new import succeeds. Recovered HQ addresses remain saved for future reports.</p>
     </section>
     <div className="panel wide"><h3>SR → Remark rules</h3><p className="muted">The following mappings are applied automatically during processing. Unmatched SR values retain their existing Remark.</p><div className="mapping-grid">{mappings.map(([sr,remark])=><div className="mapping-row" key={sr}><span>{sr}</span><b className={"remark-"+remark.toLowerCase()}>{remark}</b></div>)}</div></div>
     <div className="note-strip"><span>i</span><p>Master files and reports are saved on this Windows PC under %LOCALAPPDATA%\\AgingSense\\data.</p></div>
    </>}
    {active==="Report Studio"&&<>
     <div className="page-title"><div className="eyebrow">REPORT STUDIO</div><h1>Review enriched Projection</h1><p>Run the approved cleanup, SR Remark mapping and master lookups. Download the Enriched Projection and Floor Pendency pivot summary in one Excel file.</p></div>
     <div className="panel wide"><div className="panel-head"><div><h3>Daily Projection</h3><p>Select the source CSV or Excel file.</p></div><span className="file-badge">SOURCE FILE</span></div>{fileInput("Choose Projection File",projectionFile,setProjectionFile,"CSV, XLSX or XLS",projectionInputKey,projectionBusy) }<div className="projection-actions"><button className="primary-btn" disabled={!projectionFile||projectionBusy} onClick={run}>{processing?"Processing…":"Process Projection file"} <span>→</span></button><button className="primary-btn chat-send-btn" disabled={!result||projectionBusy||!chatReady} onClick={()=>{setChatBusy(false);setChatOpen(true);}}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l2-4a7.5 7.5 0 1 1 13-3.5Z"/><path d="M9 11h7M9 14h4"/></svg>Send to Google Chat <span>→</span></button></div><div className="projection-chat-hint">{!chatReady?<button className="text-button" onClick={()=>setActive("Settings")}>Set up / update Chat Sender in Settings ↗</button>:result?<span>Review the report before sharing. <button className="text-button" onClick={()=>setActive("Settings")}>Manage group ↗</button></span>:<span>Process a Projection to enable Google Chat sharing.</span>}</div><div className="report-actions">{removeSelectedButton}</div></div>
     {result&&<><div className="stats-grid"><div className="stat-card"><small>Total rows</small><strong>{result.stats.total.toLocaleString()}</strong></div><div className="stat-card"><small>Area pending</small><strong>{result.stats.areaPending.toLocaleString()}</strong></div><div className="stat-card"><small>PUT APP pending</small><strong>{result.stats.flmsPending.toLocaleString()}</strong></div><div className="stat-card"><small>FLMS matched</small><strong>{(result.stats.flmsMatched??0).toLocaleString()}</strong></div></div>
      <div className="report-toolbar"><div className="report-tabs">{tabs.map(([label,key])=><button key={key} className={activeReport===key?"report-tab selected":"report-tab"} onClick={()=>setActiveReport(key)}>{label}</button>)}</div><div className="report-actions"><button className="secondary-btn" disabled={projectionBusy} onClick={()=>{setError("");try{downloadReports(result);}catch(e){setError(e.message||"Excel download failed.");}}}>Download Excel (2 Sheets)</button>{deleteProjectionButton}</div></div>
      <div className="view-switch"><button className={reportView==="data"?"view-btn active":"view-btn"} onClick={()=>setReportView("data")}>Data View</button><button className={reportView==="pivot"?"view-btn active":"view-btn"} onClick={()=>setReportView("pivot")}>Pivot Table</button></div>
      {reportView==="data"?<div className="panel table-panel"><div className="table-heading"><div><h3>{tabs.find(t=>t[1]===activeReport)?.[0]}</h3><p>Previewing {Math.min(currentRows.length,100)} of {currentRows.length.toLocaleString()} rows.</p></div><span className="soft-badge">GENERATED</span></div><div className="table-scroll"><table><thead><tr>{columns.map(col=><th key={col}>{col}</th>)}</tr></thead><tbody>{preview.map((row,i)=><tr key={i}>{columns.map(col=><td key={col}>{String(row[col]??"")}</td>)}</tr>)}</tbody></table></div>{currentRows.length>0&&<div className="table-pagination"><span>Showing {(dataPage*pageSize+1).toLocaleString()}–{Math.min((dataPage+1)*pageSize,currentRows.length).toLocaleString()} of {currentRows.length.toLocaleString()} rows</span><div><button disabled={dataPage===0} onClick={()=>setDataPage(v=>Math.max(0,v-1))}>Previous</button><b>Page {dataPage+1} / {pageCount}</b><button disabled={dataPage+1>=pageCount} onClick={()=>setDataPage(v=>Math.min(pageCount-1,v+1))}>Next</button></div></div>}</div>:<div className="panel table-panel"><div className="table-heading"><div><h3>Pivot Table</h3><p>Summarize all {currentRows.length.toLocaleString()} records by a selected field.</p></div><span className="soft-badge">PIVOT VIEW</span></div><div className="pivot-controls"><label>Rows<select value={pivotGroup} onChange={e=>setPivotGroup(e.target.value)}>{columns.map(c=><option key={c} value={c}>{c}</option>)}</select></label><label>Columns<select value={pivotColumn} onChange={e=>setPivotColumn(e.target.value)}>{columns.map(c=><option key={c} value={c}>{c}</option>)}</select></label><label>Values<select value={pivotMetric} onChange={e=>setPivotMetric(e.target.value)}>{columns.map(c=><option key={c} value={c}>{c}</option>)}</select></label><label>Calculation<select value={pivotOperation} onChange={e=>setPivotOperation(e.target.value)}><option value="count">Count</option><option value="sum">Sum</option></select></label></div><div className="pivot-summary">Rows: {pivotData.rowKeys.length.toLocaleString()} · Columns: {pivotData.columnKeys.length.toLocaleString()} · Source records: {currentRows.length.toLocaleString()}</div><div className="table-scroll"><table className="pivot-grid"><thead><tr><th>{pivotGroup}</th>{pivotData.columnKeys.map(key=><th key={key}>{key}</th>)}<th>Grand Total</th></tr></thead><tbody>{pivotData.rowKeys.map(rowKey=>{const row=pivotData.rows.get(rowKey);return <tr key={rowKey}><td>{rowKey}</td>{pivotData.columnKeys.map(colKey=><td key={colKey}>{(row.values.get(colKey)||0).toLocaleString()}</td>)}<td>{row.total.toLocaleString()}</td></tr>;})}<tr className="pivot-grand-total"><th>Grand Total</th>{pivotData.columnKeys.map(key=><th key={key}>{(pivotData.columnTotals[key]||0).toLocaleString()}</th>)}<th>{pivotData.grandTotal.toLocaleString()}</th></tr></tbody></table></div></div>}
     </>}
     {!result&&<div className="empty-state"><b>No reports generated yet</b><p>Upload a Projection file and both master files, then run processing.</p></div>}
    </>}
    {active==="Settings"&&<>
     <div className="page-title"><div className="eyebrow">APPLICATION SETTINGS</div><h1>Settings</h1><p>Manage Google Chat sharing and report processing preferences.</p></div>
     <section className="panel wide chat-settings"><div className="panel-head"><div><h3>Google Chat connection</h3><p>Connect your company account and choose the default report destination.</p></div></div>{chatReady?<iframe title="Google Chat connection and group" className="chat-settings-frame" src={CHAT_FRAME("settings")}/>:<div className="chat-setup"><b>Chat Sender extension required (v1.1 or later)</b><p>Install or update the AgingSense Chrome extension, then refresh this page.</p><button className="secondary-btn" onClick={()=>setActive("Download Tools")}>Download extension ↗</button></div>}</section><div className="panel wide"><h3>Report processing</h3><div className="setting-row"><div><b>Waybill cleanup</b><small>Strip leading quotes/backticks, commas and extra spaces. Keep exact Waybill text.</small></div><span className="saved-badge">ACTIVE</span></div><div className="setting-row"><div><b>SR → Remark mapping</b><small>11 approved rules; case-insensitive matching.</small></div><span className="saved-badge">ACTIVE</span></div><div className="setting-row"><div><b>Area & PUT APP lookup</b><small>Exact trimmed, case-insensitive master-key matching; duplicate keys are marked pending.</small></div><span className="saved-badge">ACTIVE</span></div><div className="setting-row"><div><b>Address lookup</b><small>Exact cleaned WBN: Surat Open Data first, recovered HQ addresses second, otherwise N/A.</small></div><span className="saved-badge">ACTIVE</span></div><div className="setting-row"><div><b>Floor Pendency</b><small>Surface bag type or SR Weight captured → Processing Pending; otherwise → mapped Area. Morning report groups by Floor Pendency.</small></div><span className="saved-badge">ACTIVE</span></div><div className="setting-row"><div><b>Report persistence</b><small>Generated reports are retained on this Windows PC until cleared or replaced.</small></div><span className="saved-badge">ACTIVE</span></div></div>
    </>}
   </div>
    {chatOpen&&<dialog className="chat-dialog" ref={chatDialog} onCancel={e=>{e.preventDefault();if(!chatBusy)setChatOpen(false);}} aria-labelledby="chat-dialog-title"><div className="chat-dialog-header"><div><h2 id="chat-dialog-title">Send to Google Chat</h2><p>Review your Morning Pendency Report.</p></div><button type="button" className="chat-close" aria-label="Close report preview" disabled={chatBusy} onClick={()=>setChatOpen(false)}>×</button></div><iframe ref={chatFrame} title="Review and send report to Google Chat" className="chat-report-frame" src={CHAT_FRAME("report")}/><div className="chat-dialog-footer"><button className="text-button" disabled={chatBusy} onClick={()=>{setChatOpen(false);setActive("Settings");}}>Manage connection & group ↗</button><button className="secondary-btn" disabled={chatBusy} onClick={()=>setChatOpen(false)}>Close</button></div></dialog>}
  </main>
 </div>;
}
export default App;
