import React from "react";
const count=value=>typeof value==="number"&&Number.isFinite(value)?value.toLocaleString("en-IN"):"—";
const date=value=>value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"}):"—";
function rowCount(master,stat,result){
 if(!master)return {value:null,note:""};
 if(typeof master.rowCount==="number")return {value:master.rowCount,note:""};
 const safeSnapshot=master.updatedAt&&result?.generatedAt&&Date.parse(master.updatedAt)<=Date.parse(result.generatedAt);
 return safeSnapshot&&typeof result?.stats?.[stat]==="number"?{value:result.stats[stat],note:"At last processing"}:{value:null,note:"Update local backend"};
}
export default function MemorySummary({connected,area,flms,address,recovered,result,projectionFile,onRefresh,busy}){
 const stats=result?.stats;
 const masters=[area,flms,address].filter(Boolean).length;
 const inventory=[
  {label:"Area Master",file:area,...rowCount(area,"areaMasterRows",result)},
  {label:"FLMS Master",file:flms,...rowCount(flms,"flmsMasterRows",result)},
  {label:"Address Master",file:address,value:address?.rowCount,note:typeof address?.indexed==="number"?count(address.indexed)+" addresses indexed":""},
  {label:"Recovered HQ Addresses",file:recovered,value:recovered?.rowCount,note:recovered===undefined?"Update local backend":recovered?"Unique saved Waybills":"",cache:true},
  {label:"Processed Projection",file:result?{name:result.sourceName||"Filename not recorded",updatedAt:result.generatedAt}:null,value:stats?.total,note:projectionFile?"Selected: "+projectionFile.name:"",report:true}
 ];
 return <section className="panel wide memory-summary">
  <div className="panel-head"><div><h3>Data &amp; Memory Summary</h3><p>Uploaded files, stored records and current report coverage on this PC.</p></div><button className="secondary-btn" disabled={!connected||busy} onClick={onRefresh}>Refresh ↻</button></div>
  {!connected?<div className="memory-empty">Connect the local backend to view your stored data.</div>:<>
   <div className="memory-metrics">
    <div className="stat-card"><small>Masters loaded</small><strong>{masters}<span className="metric-denominator"> / 3</span></strong></div>
    <div className="stat-card"><small>Processed shipments</small><strong>{stats?count(stats.total):"—"}</strong></div>
    <div className="stat-card address-matched"><small>Address matched</small><strong>{count(stats?.addressMatched)}</strong></div>
    <div className="stat-card address-pending"><small>N/A Address</small><strong>{count(stats?.addressPending)}</strong></div>
   </div>
   <div className="memory-inventory-scroll"><table className="memory-inventory"><thead><tr><th>Dataset</th><th>File / source</th><th>Records</th><th>Last updated</th><th>Status</th></tr></thead><tbody>
    {inventory.map(row=><tr key={row.label}><td><b>{row.label}</b></td><td className="memory-filename">{row.file?.name||(row.file&&row.cache?"Saved address cache":"—")}</td><td className="memory-count"><b>{count(row.value)}</b>{row.note&&<small>{row.note}</small>}</td><td>{date(row.file?.updatedAt)}</td><td><span className={"memory-status "+(row.file?"is-saved":"")}>{row.file?row.report?"Processed":"Saved":row.cache&&recovered===undefined?"Not reported":row.report?"Not processed":"Not uploaded"}</span></td></tr>)}
   </tbody></table></div>
   {stats&&<div className="memory-coverage"><div><b>Area lookup</b><span>{count(stats.areaMatched)} matched · {count(stats.areaPending)} pending</span></div><div><b>PUT APP lookup</b><span>{count(stats.flmsMatched)} matched · {count(stats.flmsPending)} pending</span></div><div><b>Address lookup</b><span>{count(stats.addressMatched)} matched · {count(stats.addressPending)} N/A</span></div></div>}
  </>}
 </section>;
}
