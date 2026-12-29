const {cleanWaybill}=require("./address.cjs");
// Normalize both configured SR reasons and incoming values using the same rules.
const normSR=v=>String(v??"").replace(/^\uFEFF/,"").toLowerCase().replace(/[._\-\u2010-\u2015\u2212]+/g," ").replace(/\s+/g," ").trim();
const SR_REMARK=new Map([
 ["added to bag","OPS"],["re-attempt at rcn","OPS"],
 ["on hold. finance embargo","CS"],["on hold. recipient unable to accept delivery","CS"],
 ["seller/cwh permanently closed","CS"],["brand box","CS"],
 ["package missing in audit","Security"],["short bag","Security"],["short shipment","Security"],
 ["under security investigation","Security"],["barcode/qr mismatch","Security"]
].map(([reason,remark])=>[normSR(reason),remark]));
const normHeader=v=>String(v??"").replace(/^\uFEFF/,"").trim().toLowerCase().replace(/[._-]+/g," ").replace(/\s+/g," ");
const normKey=v=>String(v??"").replace(/^\uFEFF/,"").trim().toUpperCase().replace(/\s+/g,"").replace(/[^A-Z0-9]/g,"");
const ALIASES={
 waybill_number:["waybill number","waybill","wbn","awb","awb number"],
 sr:["sr","sr name","sr description","shipment reason","reason"],
 rtag:["rtag","r tag","r tag code","rtag code"],
 flms:["flms","flms code","flms id","flms identifier"],
 area:["area","area name"],
 put_app:["put app","putapp","put app name","put app locality"],
 facility_type:["facility type","facilitytype"],
 bag_type:["bag type","bagtype"],
 remark:["remark"]
};
function headers(row){
 const out={};
 for(const k of Object.keys(row||{}))out[normHeader(k)]=k;
 for(const [canonical,aliases] of Object.entries(ALIASES)){
  const found=[canonical.replace(/_/g," "),...aliases].find(x=>out[normHeader(x)]);
  if(found)out[canonical]=out[normHeader(found)];
 }
 return out;
}
const get=(row,h,name)=>row?.[h[name]];
function makeLookup(rows,keyColumn,valueColumn){
 const map=new Map(),conflicts=new Set();
 for(const row of rows||[]){
  const k=normKey(row?.[keyColumn]),v=String(row?.[valueColumn]??"").trim();
  if(!k||!v)continue;
  if(!map.has(k))map.set(k,v);
  else if(String(map.get(k)).trim().toLowerCase()!==v.toLowerCase())conflicts.add(k);
 }
 for(const k of conflicts)map.delete(k);
 return {map,conflicts};
}
function resolveMasterColumns(rows,type){
 const first=rows?.[0]||{},h=headers(first),keys=Object.keys(first);
 if(type==="area"){
  if(!h.rtag||!h.area)throw new Error("Area Master must contain columns named rtag and Area. Detected: "+keys.join(", "));
  return {key:h.rtag,value:h.area};
 }
 const key=h.flms||keys[0];
 const value=h.put_app||keys.find(k=>k!==key)||keys[1];
 if(!key||!value)throw new Error("FLMS Master must contain FLMS code in column 1 and PUT APP in column 2. Detected: "+keys.join(", "));
 return {key,value};
}
function processProjection(projection,areaRows,flmsRows){
 if(!projection?.length)throw new Error("Projection file has no data rows.");
 const h=headers(projection[0]),keys=Object.keys(projection[0]||{});
 for(const col of ["waybill_number","sr","rtag","flms"])if(!h[col])throw new Error("Projection file missing required column: "+col+". Detected headers: "+keys.join(", "));
 const areaCols=resolveMasterColumns(areaRows,"area"),flmsCols=resolveMasterColumns(flmsRows,"flms");
 const area=makeLookup(areaRows,areaCols.key,areaCols.value);
 const flms=makeLookup(flmsRows,flmsCols.key,flmsCols.value);
 const rows=projection.map(src=>{
  const sh=headers(src),row={...src};
  const wb=sh.waybill_number;row[wb]=cleanWaybill(row[wb]);
  const sr=String(get(src,sh,"sr")??"").trim(),mapped=SR_REMARK.get(normSR(sr));
  if(mapped)row[sh.remark||"Remark"]=mapped;
  const rtagKey=normKey(get(src,sh,"rtag")),flmsKey=normKey(get(src,sh,"flms"));
  row.Area=rtagKey&&!area.conflicts.has(rtagKey)?String(area.map.get(rtagKey)??"").trim()||"R-TAG pending":"R-TAG pending";
  row["Put_App"]=flmsKey&&!flms.conflicts.has(flmsKey)?String(flms.map.get(flmsKey)??"").trim()||"FLMS pending":"FLMS pending";
  // NOT RCN has highest priority; otherwise preserve the established Floor Pendency rules.
  const isNotRcn=String(get(src,sh,"facility_type")??"").trim().replace(/\s+/g," ").toUpperCase()==="NOT RCN";
  const processingPending=String(get(src,sh,"bag_type")??"").trim().toLowerCase()==="surface"||normSR(sr)==="weight captured";
  row["Floor Pendency"]=isNotRcn?"NDC":processingPending?"Processing Pending":row.Area;
  return row;
 });
 const areaMatched=rows.filter(r=>r.Area!=="R-TAG pending").length;
 const flmsMatched=rows.filter(r=>r["Put_App"]!=="FLMS pending").length;
 return {enriched:rows,stats:{
  total:rows.length,waybills:rows.filter(r=>String(r[h.waybill_number]??"").trim()).length,
  areaMatched,areaPending:rows.length-areaMatched,flmsMatched,flmsPending:rows.length-flmsMatched,
  blankRtag:rows.filter(r=>!normKey(get(r,headers(r),"rtag"))).length,
  blankFlms:rows.filter(r=>!normKey(get(r,headers(r),"flms"))).length,
  duplicateAreaKeys:area.conflicts.size,duplicateFlmsKeys:flms.conflicts.size,
  areaMasterRows:areaRows.length,flmsMasterRows:flmsRows.length
 }};
}
module.exports={processProjection};
