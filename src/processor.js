import * as XLSX from "xlsx";

const SR_REMARK = new Map([
  ["added to bag","OPS"],["re-attempt at rcn","OPS"],
  ["on hold. finance embargo","CS"],["on hold. recipient unable to accept delivery","CS"],
  ["seller/cwh permanently closed","CS"],["brand box","CS"],
  ["package missing in audit","Security"],["short bag","Security"],["short shipment","Security"],
  ["under security investigation","Security"],["barcode/qr mismatch","Security"],
]);
const BUCKETS=["0 days","1 days","2 days","3 days","4 days","5 days",">5 days"];
const cleanKey=v=>String(v??"").trim().toLowerCase().replace(/\\s+/g," ");
const headerMap=row=>Object.fromEntries(Object.keys(row||{}).map(k=>[cleanKey(k),k]));
const get=(row,map,name)=>row?.[map[cleanKey(name)]];
const normBucket=value=>{
 const s=cleanKey(value).replace(/\s+/g," ");
 if(["0","0 day","0 days"].includes(s))return "0 days";
 if(["1","1 day","1 days"].includes(s))return "1 days";
 if(["2","2 day","2 days"].includes(s))return "2 days";
 if(["3","3 day","3 days"].includes(s))return "3 days";
 if(["4","4 day","4 days"].includes(s))return "4 days";
 if(["5","5 day","5 days"].includes(s))return "5 days";
 if([">5 days","> 5 days","more than 5 days"].includes(s))return ">5 days";
 return "";
};
function makeLookup(rows,keyNames,valueNames){
 const map=new Map(), duplicates=new Set();
 for(const row of rows){const h=headerMap(row);const key=String(get(row,h,keyNames[0])??"").trim();if(!key)continue;const k=cleanKey(key);const value=get(row,h,valueNames[0]);if(map.has(k))duplicates.add(k);else map.set(k,value);}
 for(const k of duplicates)map.delete(k);
 return {map,duplicates};
}
function normalizeRemark(value){const s=String(value??"").trim();if(/^ops$/i.test(s))return "OPS";if(/^cs$/i.test(s))return "CS";if(/^security$/i.test(s))return "Security";return value??"";}
function countRows(rows){return rows.filter(r=>String(r.waybill_number??"").trim()!=="").length;}
function pivotByArea(rows){
 const areas=[...new Set(rows.map(r=>String(r.Area??"R-TAG pending")))].sort((a,b)=>a.localeCompare(b));
 const out=areas.map(area=>{const row={Area:area};let total=0;for(const b of BUCKETS){const n=rows.filter(r=>String(r.Area??"R-TAG pending")===area&&r._bucket===b).length;row[b]=n;total+=n;}row["Grand Total"]=total;return row;});
 const total={Area:"Grand Total"};for(const b of BUCKETS)total[b]=out.reduce((n,r)=>n+(r[b]||0),0);total["Grand Total"]=out.reduce((n,r)=>n+r["Grand Total"],0);out.push(total);return out;
}
function morningReport(rows){
 const groups=["OPS","CS","Security",...new Set(rows.map(r=>String(r.Remark||"")).filter(x=>x&&!["OPS","CS","Security"].includes(x)))];
 const output=[];
 for(const group of groups){const subset=rows.filter(r=>String(r.Remark||"")===group);if(!subset.length)continue;
  const subtotal={Remark:group,SR:"Subtotal"};for(const b of BUCKETS)subtotal[b]=0;
  for(const sr of [...new Set(subset.map(r=>String(r.SR??"")))].sort()){
   const srRows=subset.filter(r=>String(r.SR??"")===sr);const line={Remark:"",SR:sr};for(const b of BUCKETS){line[b]=srRows.filter(r=>r._bucket===b).length;subtotal[b]+=line[b];}line["Grand Total"]=countRows(srRows);output.push(line);
  }
  subtotal["Grand Total"]=countRows(subset);output.push(subtotal);
 }
 const total={Remark:"Grand Total",SR:""};for(const b of BUCKETS)total[b]=output.filter(r=>r.SR==="Subtotal").reduce((n,r)=>n+(r[b]||0),0);total["Grand Total"]=countRows(rows);output.push(total);
 return output;
}
function csReport(rows){
 const subset=rows.filter(r=>String(r.Remark??"")==="CS");const clients=[...new Set(subset.map(r=>String(r.client??"")))].sort();const out=clients.map(client=>({client,Count:countRows(subset.filter(r=>String(r.client??"")===client))}));out.push({client:"Grand Total",Count:countRows(subset)});return out;
}
function securityReport(rows){
 const subset=rows.filter(r=>String(r.Remark??"")==="Security");const out=[];
 for(const sr of [...new Set(subset.map(r=>String(r.SR??"")))].sort()){const part=subset.filter(r=>String(r.SR??"")===sr);const line={SR:sr};for(const b of BUCKETS)line[b]=part.filter(r=>r._bucket===b).length;line["Grand Total"]=countRows(part);out.push(line);}
 const total={SR:"Security Total"};for(const b of BUCKETS)total[b]=out.reduce((n,r)=>n+(r[b]||0),0);total["Grand Total"]=countRows(subset);out.push(total);return out;
}
export function processProjection(projectionRows,areaRows,flmsRows){
 if(!projectionRows.length)throw new Error("Projection file has no data rows.");
 const ph=headerMap(projectionRows[0]);
 for(const required of ["waybill_number","SR","rtag","flms","center_aging_bucket"]){if(!ph[required])throw new Error("Projection file missing required column: "+required);}
 const ah=headerMap(areaRows[0]||{}), fh=headerMap(flmsRows[0]||{});
 const areaKey=ah.rtag, areaVal=ah.area, flmsKey=Object.keys(fh)[0], flmsVal=Object.keys(fh)[1];
 if(!areaKey||!areaVal)throw new Error("Area Master must contain rtag and Area columns.");
 if(!flmsKey||!flmsVal)throw new Error("FLMS Master must contain code in first column and PUT APP in second column.");
 const areaLookup=makeLookup(areaRows,[areaKey],[areaVal]);const flmsLookup=makeLookup(flmsRows,[flmsKey],[flmsVal]);
 const rows=projectionRows.map(original=>{
  const row=Object.fromEntries(Object.entries(original).filter(([key])=>!["area","put app"].includes(cleanKey(key))));const h=headerMap(original);
  const wbKey=h.waybill_number;let wb=String(row[wbKey]??"");row[wbKey]=wb.replace(/,/g,"");
  const sr=String(get(original,h,"SR")??"").trim();const mapped=SR_REMARK.get(cleanKey(sr));const remarkKey=h.remark;
  if(mapped)row[remarkKey||"Remark"]=mapped;else if(remarkKey)row[remarkKey]=normalizeRemark(row[remarkKey]);
  const rtag=String(get(original,h,"rtag")??"").trim();const flms=String(get(original,h,"flms")??"").trim();
  row.Area=areaLookup.duplicates.has(cleanKey(rtag))?"R-TAG pending":String(areaLookup.map.get(cleanKey(rtag))??"").trim()||"R-TAG pending";
  row["PUT APP"]=flmsLookup.duplicates.has(cleanKey(flms))?"FLMS pending":String(flmsLookup.map.get(cleanKey(flms))??"").trim()||"FLMS pending";
  const bucket=normBucket(get(original,h,"center_aging_bucket"));row._bucket=bucket;
  return row;
 });
 const invalidBucket=rows.filter(r=>!r._bucket).length;
 const enriched=rows.map(({_bucket,...r})=>r);
 return {enriched, morning:morningReport(rows), areaPivot:pivotByArea(rows), cs:csReport(rows), security:securityReport(rows),stats:{total:rows.length,waybills:countRows(rows),areaPending:rows.filter(r=>r.Area==="R-TAG pending").length,flmsPending:rows.filter(r=>r["PUT APP"]==="FLMS pending").length,invalidBucket,duplicateAreaKeys:areaLookup.duplicates.size,duplicateFlmsKeys:flmsLookup.duplicates.size},buckets:BUCKETS};
}
export function readWorkbook(file){
 return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=e=>{try{const wb=XLSX.read(e.target.result,{type:"array",cellDates:true});const name=wb.SheetNames[0];resolve(XLSX.utils.sheet_to_json(wb.Sheets[name],{defval:""}));}catch(err){reject(err);}};reader.onerror=()=>reject(reader.error);reader.readAsArrayBuffer(file);});
}
export function downloadReports(result,style={}) {
 const wb=XLSX.utils.book_new();
 const add=(name,rows)=>{const ws=XLSX.utils.json_to_sheet(rows);ws["!cols"]=Object.keys(rows[0]||{}).map(k=>({wch:Math.max(12,Math.min(32,k.length+4))}));ws["!autofilter"]={ref:ws["!ref"]};ws["!freeze"]={xSplit:0,ySplit:1};XLSX.utils.book_append_sheet(wb,ws,name);};
 add("Enriched Projection",result.enriched);add("Morning Aging",result.morning);add("Area Pivot",result.areaPivot);add("CS Aging",result.cs);add("Security Aging",result.security);
 XLSX.writeFile(wb,"AgingSense_Morning_Reports.xlsx");
}
