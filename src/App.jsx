import React, { useState } from "react";

const steps = [
  { title: "Waybill cleanup", detail: "Remove commas from waybill_number values.", tag: "Data cleanup" },
  { title: "SR → Remark mapping", detail: "Apply the approved 11 SR mappings to OPS, CS and Security.", tag: "Classification" },
  { title: "Area lookup", detail: "Match Projection rtag against the Area Master.", tag: "Master lookup" },
  { title: "PUT APP lookup", detail: "Match Projection flms against the FLMS Master.", tag: "Master lookup" },
];
const mappings = [
  ["Added to bag", "OPS"], ["Re-attempt at RCN", "OPS"],
  ["On hold. Finance embargo", "CS"], ["On hold. Recipient unable to accept delivery", "CS"],
  ["Seller/CWH permanently closed", "CS"], ["Brand box", "CS"],
  ["Package missing in audit", "Security"], ["Short bag", "Security"],
  ["Short shipment", "Security"], ["Under security investigation", "Security"],
  ["Barcode/QR mismatch", "Security"],
];
function Icon({name}) {
  const paths = {grid:"M3 3h7v7H3z M14 3h7v7h-7z M14 14h7v7h-7z M3 14h7v7H3z",settings:"M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-1.7 2.94-.08-.02a1.7 1.7 0 0 0-1.82.5l-.06.06h-3.4l-.03-.08a1.7 1.7 0 0 0-1.5-1.15l-.08-.01-1.7-2.94.06-.06A1.7 1.7 0 0 0 9.1 14.3l-.08-.03v-3.4l.08-.03a1.7 1.7 0 0 0 1.15-1.5l.01-.08 2.94-1.7.06.06a1.7 1.7 0 0 0 1.88.34l.06-.03 2.94 1.7-.02.08a1.7 1.7 0 0 0 .5 1.82l.06.06v3.4z",folder:"M3 6h7l2 2h9v11H3z",file:"M6 3h8l4 4v14H6z M14 3v5h5 M9 12h6 M9 16h6",chart:"M4 19V5 M4 19h17 M8 16v-4 M13 16V8 M18 16V4"};
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name] || paths.grid}/></svg>;
}
function App() {
  const [active, setActive] = useState("Overview");
  const [projection, setProjection] = useState("");
  const [areaMaster, setAreaMaster] = useState("");
  const [flmsMaster, setFlmsMaster] = useState("");
  const [running, setRunning] = useState(false);
  const [mailProvider, setMailProvider] = useState("Gmail");
  const [selectedGroup, setSelectedGroup] = useState("");
  const [mailNotice, setMailNotice] = useState("Email connection is not configured yet.");
  const nav = [{label:"Overview",icon:"grid"},{label:"Report Studio",icon:"chart"},{label:"Memory",icon:"folder"},{label:"Settings",icon:"settings"}];
  const fileInput = (label, value, setValue, hint) => <label className="upload-box"><span className="upload-icon">↑</span><span className="upload-title">{value || label}</span><span className="upload-hint">{hint}</span><input type="file" accept=".csv,.xlsx,.xls" onChange={e=>setValue(e.target.files?.[0]?.name || "")}/></label>;
  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark">A</div><div><strong>AgingSense</strong><small>REPORT AUTOMATION</small></div></div>
      <div className="workspace-label">WORKSPACE</div>
      <nav>{nav.map(item=><button key={item.label} className={active===item.label?"nav-item active":"nav-item"} onClick={()=>setActive(item.label)}><Icon name={item.icon}/>{item.label}{item.label==="Report Studio"&&<span className="nav-dot"/>}</button>)}</nav>
      <div className="sidebar-bottom"><div className="local-pill"><span/> Local processing planned</div><small>Morning Pendency Reports</small><small>Version 0.1.0 · Setup</small></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div className="crumb">Workspace <span>/</span> {active}</div><div className="topbar-credit">Made BY TAFAJJUL</div><div className="top-actions"><span className="status"><i/> Ready to configure</span><div className="avatar">T</div></div></header>
      <div className="page">
        {active==="Overview" && <>
          <section className="welcome"><div><div className="eyebrow">MORNING PENDENCY WORKSPACE</div><h1>Good morning. Let's get your reports ready.</h1><p>Clean, enrich and organize shipment data in one guided workflow.</p></div><div className="welcome-art"><div className="art-card"><span>{new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</span><strong>04</strong><small>processing stages</small><div className="art-bars"><i/><i/><i/><i/></div></div><div className="sparkle">✦</div></div></section>
          <div className="section-heading"><div><h2>Processing workflow</h2><p>Four steps, in the exact order defined for AgingSense.</p></div><span className="soft-badge">WORKFLOW OVERVIEW</span></div>
          <div className="step-grid">{steps.map((s,i)=><article className="step-card" key={s.title}><div className="step-top"><span className={"step-number n"+i}>{String(i+1).padStart(2,"0")}</span><span className="step-tag">{s.tag}</span></div><h3>{s.title}</h3><p>{s.detail}</p><div className="step-line"><span style={{width:(i+1)*25+"%"}}/></div></article>)}</div>
          <div className="section-heading lower"><div><h2>Quick start</h2><p>Choose your files before running the report workflow.</p></div><button className="text-button" onClick={()=>setActive("Settings")}>Manage master files ↗</button></div>
          <div className="quick-grid"><section className="panel"><div className="panel-head"><div><h3>Projection file</h3><p>Daily shipment data to process</p></div><span className="file-badge">CSV / Excel</span></div>{fileInput("Choose Projection File",projection,setProjection,"Select the latest daily projection file")}</section><section className="panel"><div className="panel-head"><div><h3>Master files</h3><p>Saved locally for future processing</p></div><span className="saved-badge">MASTER DATA</span></div><div className="master-mini"><span className="mini-icon peach">A</span><div><b>Area Master</b><small>{areaMaster||"Not uploaded yet"}</small></div><button onClick={()=>setActive("Memory")}>Manage</button></div><div className="master-mini"><span className="mini-icon mint">F</span><div><b>FLMS Master</b><small>{flmsMaster||"Not uploaded yet"}</small></div><button onClick={()=>setActive("Memory")}>Manage</button></div></section></div>
          <div className="note-strip"><span>✦</span><p><b>Local-first by design.</b> Heavy file processing will run on your Windows computer through the local backend; Vercel will host the web interface.</p></div>
        </>}
        {active==="Report Studio" && <><div className="page-title"><div className="eyebrow">REPORT STUDIO</div><h1>Build your morning reports</h1><p>Upload the daily Projection file and run the four-stage processing sequence.</p></div><div className="panel wide"><h3>01 · Daily Projection</h3><p className="muted">Select the source file for this report run.</p>{fileInput("Choose Projection File",projection,setProjection,"CSV or Excel file")}</div><div className="panel wide workflow-list"><h3>Processing sequence</h3>{steps.map((s,i)=><div className="workflow-row" key={s.title}><span className={"step-number n"+i}>{i+1}</span><div><b>{s.title}</b><small>{s.detail}</small></div><span className="pending-label">Not run</span></div>)}<button className="primary-btn" disabled={!projection||running} onClick={()=>setRunning(true)}>{running?"Workflow setup preview":"Process Projection file"} <span>→</span></button><p className="disclaimer">Processing is not connected yet. This screen is the initial UI shell; local engine and report generation will be wired in next.</p></div></>}
        {active==="Memory" && <><div className="page-title"><div className="eyebrow">MASTER DATA MEMORY</div><h1>Your reference files, in one place</h1><p>Upload and maintain the master data used to enrich every Projection file.</p></div><div className="quick-grid"><section className="panel"><div className="panel-head"><div><h3>Area Master</h3><p>Lookup key: rtag → Area</p></div><span className="saved-badge">MEMORY</span></div>{fileInput("Upload Area Master",areaMaster,setAreaMaster,"Master file containing rtag and Area columns")}</section><section className="panel"><div className="panel-head"><div><h3>FLMS Master</h3><p>Lookup key: flms → PUT APP</p></div><span className="saved-badge">MEMORY</span></div>{fileInput("Upload FLMS Master",flmsMaster,setFlmsMaster,"Master file containing FLMS code and PUT APP")}</section></div><div className="note-strip"><span>i</span><p>Persistent local storage and master-file preview will be implemented with the local backend. This first version only provides the upload interface.</p></div></>}
        {active==="Settings" && <>
          <div className="page-title"><div className="eyebrow">APPLICATION SETTINGS</div><h1>Mail & group settings</h1><p>Connect the mailbox used for report communication and choose the group for this workflow.</p></div>
          <div className="panel wide">
            <div className="panel-head"><div><h3>Email account connection</h3><p>Connect the mailbox AgingSense will use.</p></div><span className="soft-badge">MAIL INTEGRATION</span></div>
            <div className="setting-row"><div><b>Mail provider</b><small>Select your email provider.</small></div><select className="settings-select" value={mailProvider} onChange={e=>setMailProvider(e.target.value)}><option>Gmail</option><option>Microsoft Outlook</option></select></div>
            <div className="mail-connect-row"><div className="mail-provider-icon">{mailProvider==="Gmail"?"G":"O"}</div><div className="mail-connect-copy"><b>{mailProvider} account</b><small>{mailNotice}</small></div><button className="primary-btn" onClick={()=>setMailNotice("Account authorization will be connected when OAuth integration is configured.")}>Connect {mailProvider}</button></div>
          </div>
          <div className="panel wide">
            <div className="panel-head"><div><h3>Group selection</h3><p>Choose the group associated with this report workflow.</p></div><span className="soft-badge">GROUP SETTINGS</span></div>
            <label className="field-label" htmlFor="group-select">Select group</label>
            <select id="group-select" className="group-select" value={selectedGroup} onChange={e=>setSelectedGroup(e.target.value)}><option value="">Select a group</option><option value="morning-pendency">Morning Pendency</option><option value="operations">Operations</option><option value="custom">Other / configure later</option></select>
            <p className="disclaimer">Live group discovery will be enabled after the email account integration is connected.</p>
          </div>
          <div className="panel wide"><h3>Processing environment</h3><div className="setting-row"><div><b>Execution mode</b><small>Local Windows backend (planned)</small></div><span className="soft-badge">PLANNED</span></div><div className="setting-row"><div><b>Frontend hosting</b><small>Vercel · AgingSense</small></div><span className="soft-badge">WEB UI</span></div><div className="setting-row"><div><b>Desktop launcher</b><small>Silent startup, browser launch and single-instance check</small></div><span className="soft-badge">PLANNED</span></div></div>
        </>}
      </div>
    </main>
  </div>;
}
export default App;
