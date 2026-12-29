import XLSX from "xlsx-js-style";

const AGE_BUCKETS=["0 days","1 days","2 days","3 days","4 days","5 days",">5 days"];
const AREA_ORDER=["Yogichowk","LH_Road","Punagam","Main_Road","NDC","Simada","Processing","Polygons","ORC","Limbayat","Godadara"];
const normalizedHeader=value=>String(value??"").trim().toLowerCase().replace(/[._-]+/g," ").replace(/\s+/g," ");
const findColumn=(keys,aliases)=>aliases.map(alias=>keys.find(key=>normalizedHeader(key)===alias)).find(Boolean);
export const cleanWaybill=value=>String(value??"").replace(/^\uFEFF/,"").replace(/,/g,"").trim().replace(/^[\x27"\x60\u2018\u2019\u00b4\s]+/,"").replace(/\s+/g,"");
function normalizeAge(value){
 const raw=String(value??"").trim();
 if(!raw)return "(blank)";
 const text=raw.toLowerCase().replace(/\s+/g,"");
 if(/^(?:>5|5\+|6\+|>=6)(?:days?|d)?$/.test(text)||/^(?:morethan5|over5)(?:days?|d)?$/.test(text))return ">5 days";
 const match=text.match(/^(\d+)(?:days?|d)?$/);
 if(match){const n=Number(match[1]);return n>5?">5 days":n+" days";}
 return raw;
}
function normalizeArea(value){
 const raw=String(value??"").trim();
 if(!raw||/^(?:#n\/a|n\/a|r[- ]?tag pending)$/i.test(raw))return "R-TAG pending";
 const known=AREA_ORDER.find(label=>label.toLowerCase()===raw.toLowerCase());
 return known||raw;
}

const FLOOR_FIELDS=["floor pendency","floorpendancy","floor pendancy"];
// Recompute from the original facility type, bag type, SR and mapped Area; also supports older saved results.
export function floorPendencyFor(row){
 const keys=Object.keys(row||{});
 const facilityKey=Object.prototype.hasOwnProperty.call(row,"facility_type")?"facility_type":findColumn(keys,["facility type","facilitytype"]);
 if(String(row[facilityKey]??"").trim().replace(/\s+/g," ").toUpperCase()==="NOT RCN")return "NDC";
 const bagKey=Object.prototype.hasOwnProperty.call(row,"bag_type")?"bag_type":findColumn(keys,["bag type","bagtype"]);
 const areaKey=Object.prototype.hasOwnProperty.call(row,"Area")?"Area":findColumn(keys,["area","area name"]);
 const srKey=Object.prototype.hasOwnProperty.call(row,"sr")?"sr":findColumn(keys,["sr","sr name","sr description","shipment reason","reason"]);
 const sr=String(row[srKey]??"").replace(/^\uFEFF/,"").toLowerCase().replace(/[._\-\u2010-\u2015\u2212]+/g," ").replace(/\s+/g," ").trim();
 const processingPending=String(row[bagKey]??"").trim().toLowerCase()==="surface"||sr==="weight captured";
 return processingPending?"Processing Pending":String(row[areaKey]??"").trim()||"R-TAG pending";
}
const AGE_FIELDS=["center aging bucket","aging bucket","center aging"];
const AREA_FIELDS=["area","area name"];
const WAYBILL_FIELDS=["waybill number","waybill","wbn","awb","awb number"];
const textKey=value=>String(value??"").trim()||"(blank)";
const naturalOrder=(a,b)=>a.localeCompare(b,undefined,{numeric:true});
function resolvePivotField(records,field){
 const keys=Object.keys(records[0]||{});
 if(keys.includes(field))return field;
 const name=normalizedHeader(field);
 const aliases=[AGE_FIELDS,AREA_FIELDS,FLOOR_FIELDS,WAYBILL_FIELDS].find(list=>list.includes(name));
 return aliases?findColumn(keys,aliases)||field:field;
}
export function buildPivotView(records,pivotGroup,pivotColumn,pivotMetric,pivotOperation){
 const groupKey=resolvePivotField(records,pivotGroup),columnKey=resolvePivotField(records,pivotColumn),metricKey=resolvePivotField(records,pivotMetric);
 const normalize=(field,value)=>AGE_FIELDS.includes(normalizedHeader(field))?normalizeAge(value):(AREA_FIELDS.includes(normalizedHeader(field))||FLOOR_FIELDS.includes(normalizedHeader(field)))?normalizeArea(value):textKey(value);
 const agingColumns=AGE_FIELDS.includes(normalizedHeader(columnKey));
 const rows=new Map(),columnSet=new Set();let grandTotal=0;
 for(const row of records){
  const valueFor=field=>FLOOR_FIELDS.includes(normalizedHeader(field))?floorPendencyFor(row):row[field];
  const rowKey=normalize(groupKey,valueFor(groupKey)),colKey=normalize(columnKey,valueFor(columnKey));
  columnSet.add(colKey);if(!rows.has(rowKey))rows.set(rowKey,{values:new Map(),total:0});
  const bucket=rows.get(rowKey);
  const metricValue=row[metricKey];
  const value=pivotOperation==="count"?(WAYBILL_FIELDS.includes(normalizedHeader(metricKey))?Number(Boolean(cleanWaybill(metricValue))):Number(Boolean(String(metricValue??"").trim()))):(Number(String(metricValue??"").replace(/,/g,""))||0);
  bucket.values.set(colKey,(bucket.values.get(colKey)||0)+value);bucket.total+=value;grandTotal+=value;
 }
 const columnKeys=agingColumns&&records.length?[...AGE_BUCKETS,...[...columnSet].filter(key=>!AGE_BUCKETS.includes(key)).sort(naturalOrder)]:[...columnSet].sort(naturalOrder);
 const rowKeys=[...rows.keys()].sort((a,b)=>rows.get(b).total-rows.get(a).total||naturalOrder(a,b));
 const columnTotals=Object.fromEntries(columnKeys.map(key=>[key,0]));
 for(const row of rows.values())for(const [key,value] of row.values)columnTotals[key]=(columnTotals[key]||0)+value;
 return {rowKeys,columnKeys,rows,columnTotals,grandTotal};
}

export function buildFloorPendencyPivot(rows){
 const keySet=new Set();
 for(const row of rows)for(const key of Object.keys(row))keySet.add(key);
 const keys=[...keySet];
 const areaKey=keys.includes("Area")?"Area":findColumn(keys,["area","area name"]);
 const ageKey=findColumn(keys,["center aging bucket","aging bucket","center aging"]);
 const waybillKey=findColumn(keys,["waybill number","waybill","wbn","awb","awb number"]);
 if(!areaKey||!ageKey||!waybillKey)throw new Error("Pivot Table requires Area, center_aging_bucket and waybill_number columns in the Projection data.");
 const counts=new Map(),totals=new Map(),extraBuckets=new Set();
 let grandTotal=0;
 for(const row of rows){
  const area=normalizeArea(floorPendencyFor(row)),bucket=normalizeAge(row[ageKey]);
  if(!AGE_BUCKETS.includes(bucket))extraBuckets.add(bucket);
  if(!counts.has(area))counts.set(area,new Map());
  if(!cleanWaybill(row[waybillKey]))continue;
  const group=counts.get(area);
  group.set(bucket,(group.get(bucket)||0)+1);
  totals.set(bucket,(totals.get(bucket)||0)+1);
  grandTotal++;
 }
 const buckets=[...AGE_BUCKETS,...[...extraBuckets].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))];
 const areaTotals=new Map([...counts].map(([area,values])=>[area,[...values.values()].reduce((sum,value)=>sum+value,0)]));
 const areas=[...counts.keys()].sort((a,b)=>areaTotals.get(b)-areaTotals.get(a)||a.localeCompare(b,undefined,{numeric:true}));
 const table=[["Floor Pendency",...buckets,"Grand Total"]];
 for(const area of areas){
  const values=buckets.map(bucket=>counts.get(area).get(bucket)||0);
  table.push([area,...values,values.reduce((sum,value)=>sum+value,0)]);
 }
 table.push(["Grand Total",...buckets.map(bucket=>totals.get(bucket)||0),grandTotal]);
 return table;
}

function stylePivot(ws,table){
 const edge={style:"thin",color:{rgb:"000000"}};
 const border={top:edge,bottom:edge,left:edge,right:edge};
 const body={font:{name:"Calibri",sz:11,color:{rgb:"000000"}},alignment:{horizontal:"center",vertical:"center"},border};
 const band={...body,font:{...body.font,bold:true},fill:{patternType:"solid",fgColor:{rgb:"9DC3E6"}}};
 for(let r=0;r<table.length;r++)for(let c=0;c<table[0].length;c++){
  const cell=ws[XLSX.utils.encode_cell({r,c})];
  if(cell)cell.s=r===0||r===table.length-1?band:body;
 }
 // Fit every column to the widest displayed cell, including bold header/total.
 const ctx=typeof document!=="undefined"?document.createElement("canvas").getContext("2d"):null;
 if(ctx)ctx.font='11pt Calibri, Arial, sans-serif';
 const digitWidth=ctx?ctx.measureText("0").width:7.5;
 const measure=(value,bold)=>{
  const text=String(value??"");
  if(ctx){ctx.font=(bold?"bold ":"")+'11pt Calibri, Arial, sans-serif';return ctx.measureText(text).width;}
  return text.length*digitWidth*(bold?1.08:1);
 };
 ws["!cols"]=table[0].map((_,i)=>{
  const widest=table.reduce((width,row,r)=>Math.max(width,measure(row[i],r===0||r===table.length-1)),0);
  return {wch:Math.max(1,Math.ceil((widest/digitWidth+0.8)*10)/10)};
 });
 ws["!rows"]=table.map(()=>({hpt:19}));
}

export function buildReportWorkbook(result){
 const rows=result?.enriched||[];
 if(!rows.length)throw new Error("No Enriched Projection rows are available to download.");
 const wb=XLSX.utils.book_new();
 const exportRows=rows.map(row=>{
  const copy={...row};
  if(Object.prototype.hasOwnProperty.call(copy,"PUT APP")){copy.Put_App=copy["PUT APP"];delete copy["PUT APP"];}
  for(const key of Object.keys(copy)){
   if(["waybill number","waybill","wbn","awb","awb number"].includes(normalizedHeader(key)))copy[key]=cleanWaybill(copy[key]);
  }
  copy["Floor Pendency"]=floorPendencyFor(copy);
  return copy;
 });
 const ws=XLSX.utils.json_to_sheet(exportRows);
 ws["!cols"]=Object.keys(exportRows[0]||{}).map(k=>({wch:Math.max(12,Math.min(36,k.length+4))}));
 ws["!autofilter"]={ref:ws["!ref"]};
 ws["!freeze"]={xSplit:0,ySplit:1};
 XLSX.utils.book_append_sheet(wb,ws,"Enriched Projection");
 const table=buildFloorPendencyPivot(exportRows);
 const pivot=XLSX.utils.aoa_to_sheet(table);
 stylePivot(pivot,table);
 XLSX.utils.book_append_sheet(wb,pivot,"Pivot Table");
 return wb;
}

export function downloadReports(result){
 XLSX.writeFile(buildReportWorkbook(result),"AgingSense_Enriched_Projection.xlsx");
}

export async function buildChatReport(result,{binary=false}={}){
 const records=result?.enriched||[];
 if(!records.length)throw new Error("Process a Projection before preparing a Google Chat report.");
 const table=buildFloorPendencyPivot(records);
 const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d");
 if(!ctx)throw new Error("Could not create the report image.");
 const bodyFont="14px Calibri, Arial, sans-serif",boldFont="bold "+bodyFont;
 const widths=table[0].map((_,c)=>Math.ceil(table.reduce((max,row,r)=>{
  ctx.font=r===0||r===table.length-1?boldFont:bodyFont;
  return Math.max(max,ctx.measureText(String(row[c]??"")).width);
 },0)+16));
 const rowHeight=25,logicalWidth=widths.reduce((sum,width)=>sum+width,0)+1,logicalHeight=table.length*rowHeight+1;
 const scale=Math.min(2,8192/logicalWidth,8192/logicalHeight,Math.sqrt(24000000/(logicalWidth*logicalHeight)));
 if(scale<1)throw new Error("The pivot table is too large for a readable image. Download Excel instead.");
 canvas.width=Math.ceil(logicalWidth*scale);canvas.height=Math.ceil(logicalHeight*scale);
 ctx.scale(scale,scale);ctx.fillStyle="#fff";ctx.fillRect(0,0,logicalWidth,logicalHeight);
 ctx.textAlign="center";ctx.textBaseline="middle";ctx.strokeStyle="#333";ctx.lineWidth=0.8;
 for(let r=0;r<table.length;r++){
  const band=r===0||r===table.length-1;
  ctx.font=band?boldFont:bodyFont;
  let x=0;
  for(let c=0;c<widths.length;c++){
   const y=r*rowHeight,w=widths[c];ctx.fillStyle=band?"#9DC3E6":"#FFFFFF";ctx.fillRect(x,y,w,rowHeight);
   ctx.strokeRect(x+0.4,y+0.4,w,rowHeight);ctx.fillStyle="#000";ctx.fillText(String(table[r][c]??""),x+w/2,y+rowHeight/2);x+=w;
  }
 }
 if(binary){
  const image=await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Could not create the report image.")),"image/png"));
  const excelBytes=XLSX.write(buildReportWorkbook(result),{bookType:"xlsx",type:"array",compression:true});
  return {format:"binary-v1",image,excel:new Blob([excelBytes],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),rowCount:records.length};
 }
 const imageBase64=canvas.toDataURL("image/png").split(",")[1];
 const excelBase64=XLSX.write(buildReportWorkbook(result),{bookType:"xlsx",type:"base64",compression:true});
 if(!imageBase64||imageBase64.length+excelBase64.length>45*1024*1024)throw new Error("Report is too large for this older Chrome extension. Update AgingSense Chat Sender and refresh this page to send large reports.");
 return {imageBase64,excelBase64,rowCount:records.length};
}
