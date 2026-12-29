const assert=require("node:assert/strict");
const {test}=require("node:test");
const {processProjection}=require("../server/processor.cjs");
const types=["Surface"," surface ","Dispatch","Return Dispatch","","Surface","Virtual"];
const codes=["A","A","B","B","X","X","A"];
const ages=["0 days","1 days","1 days",">5 days","0 days","0 days","2 days"];
const expected=["Processing Pending","Processing Pending","Yogichowk","Yogichowk","R-TAG pending","Processing Pending","Punagam"];
const input=types.map((bag_type,i)=>({waybill_number:String(i+1),sr:"Added to bag",rtag:codes[i],flms:"F",bag_type,center_aging_bucket:ages[i]}));
const master=[{rtag:"A",Area:"Punagam"},{rtag:"B",Area:"Yogichowk"}],flms=[{flms:"F","PUT APP":"X"}];
test("Floor Pendency preserves mapped Area and puts Surface in Processing Pending",()=>{
 const {enriched}=processProjection(input,master,flms);
 assert.deepEqual(enriched.map(r=>r["Floor Pendency"]),expected);
 assert.deepEqual(enriched.map(r=>r.Area),["Punagam","Punagam","Yogichowk","Yogichowk","R-TAG pending","R-TAG pending","Punagam"]);
 assert.equal(input[0]["Floor Pendency"],undefined);
});
test("dashboard, XLSX and older saved results group by Floor Pendency",async()=>{
 const {floorPendencyFor,buildFloorPendencyPivot,buildPivotView,buildReportWorkbook}=await import("../src/processor.js");
 const result=processProjection(input,master,flms),rows=result.enriched;
 assert.deepEqual(rows.map(floorPendencyFor),expected);
 const table=buildFloorPendencyPivot(rows);
 assert.deepEqual(table[0],["Floor Pendency","0 days","1 days","2 days","3 days","4 days","5 days",">5 days","Grand Total"]);
 assert.deepEqual(table[1],["Processing Pending",2,1,0,0,0,0,0,3]);
 assert.equal(table.at(-1).at(-1),7);
 const view=buildPivotView(rows,"Floor Pendency","center_aging_bucket","waybill_number","count");
 assert.equal(view.rowKeys[0],"Processing Pending");
 assert.equal(view.grandTotal,7);
 const older=rows.map(({["Floor Pendency"]:unused,...row})=>row);
 assert.deepEqual(buildFloorPendencyPivot(older),table);
 const wb=buildReportWorkbook({enriched:older});
 assert.equal(wb.Sheets["Pivot Table"].A1.v,"Floor Pendency");
 assert.equal(wb.Sheets["Pivot Table"].A2.v,"Processing Pending");
 assert.equal(wb.Sheets["Pivot Table"].I2.v,3);
 const XLSX=(await import("xlsx-js-style")).default;
 const exported=XLSX.utils.sheet_to_json(wb.Sheets["Enriched Projection"]);
 assert.deepEqual(exported.map(r=>r["Floor Pendency"]),expected);
});

test("Weight captured SR overrides bag type and mapped area only for Floor Pendency",async()=>{
 const {floorPendencyFor,buildFloorPendencyPivot,buildPivotView,buildReportWorkbook}=await import("../src/processor.js");
 const cases=[
  ["Dispatch","Weight captured","A","Processing Pending","Punagam"],
  ["Virtual"," WEIGHT   CAPTURED ","B","Processing Pending","Yogichowk"],
  ["","Weight captured","X","Processing Pending","R-TAG pending"],
  ["Surface","Weight captured","A","Processing Pending","Punagam"],
  ["Dispatch","Weight captured again","B","Yogichowk","Yogichowk"],
  ["Dispatch","Added to bag","A","Punagam","Punagam"],
  ["Dispatch","","X","R-TAG pending","R-TAG pending"]
 ];
 const inputs=cases.map(([bag_type,sr,rtag],i)=>({waybill_number:String(i+101),sr,rtag,flms:"F",bag_type,center_aging_bucket:"0 days",Remark:"Other"}));
 const result=processProjection(inputs,master,flms),rows=result.enriched;
 const desired=cases.map(c=>c[3]);
 assert.deepEqual(rows.map(r=>r["Floor Pendency"]),desired);
 assert.deepEqual(rows.map(r=>r.Area),cases.map(c=>c[4]));
 assert.equal(rows[0].Remark,"Other");
 assert.equal(rows[5].Remark,"OPS");
 const older=rows.map(row=>({...row,"Floor Pendency":row.Area}));
 assert.deepEqual(older.map(floorPendencyFor),desired);
 assert.equal(floorPendencyFor({Area:"Punagam","SR Description":"Weight captured","Bag Type":"Dispatch"}),"Processing Pending");
 const table=buildFloorPendencyPivot(older);
 assert.deepEqual(table[1],["Processing Pending",4,0,0,0,0,0,0,4]);
 assert.equal(table.at(-1).at(-1),7);
 const view=buildPivotView(older,"Floor Pendency","center_aging_bucket","waybill_number","count");
 assert.equal(view.rows.get("Processing Pending").total,4);
 assert.equal(view.grandTotal,7);
 const wb=buildReportWorkbook({enriched:older});
 const XLSX=(await import("xlsx-js-style")).default;
 assert.deepEqual(XLSX.utils.sheet_to_json(wb.Sheets["Enriched Projection"]).map(r=>r["Floor Pendency"]),desired);
 assert.equal(wb.Sheets["Pivot Table"].I2.v,4);
});

test("facility_type NOT RCN overrides all Floor Pendency rules while retaining mapped Area and existing logic",async()=>{
 const {floorPendencyFor,buildFloorPendencyPivot,buildPivotView,buildReportWorkbook}=await import("../src/processor.js");
 const cases=[
  ["NOT RCN","Dispatch","Added to bag","A","NDC","Punagam"],
  [" not   rcn ","Surface","Weight captured","B","NDC","Yogichowk"],
  ["NOT RCN","Surface","Added to bag","X","NDC","R-TAG pending"],
  ["NOT RCN","Dispatch","Weight captured","N","NDC","NDC"],
  ["RCN","Dispatch","Added to bag","N","NDC","NDC"],
  ["RCN","Surface","Added to bag","N","Processing Pending","NDC"],
  ["RCN","Dispatch","Weight captured","A","Processing Pending","Punagam"],
  ["","Dispatch","Added to bag","B","Yogichowk","Yogichowk"],
  ["NOT RCN other","Dispatch","Added to bag","A","Punagam","Punagam"],
  ["RCN","Dispatch","Added to bag","X","R-TAG pending","R-TAG pending"]
 ];
 const inputs=cases.map(([facility_type,bag_type,sr,rtag],i)=>({waybill_number:String(i+200),facility_type,bag_type,sr,rtag,flms:"F",center_aging_bucket:"0 days",Remark:"Other"}));
 const result=processProjection(inputs,[...master,{rtag:"N",Area:"NDC"}],flms);
 const expected=cases.map(c=>c[4]);
 assert.deepEqual(result.enriched.map(r=>r["Floor Pendency"]),expected);
 assert.deepEqual(result.enriched.map(r=>r.Area),cases.map(c=>c[5]));
 assert.equal(result.stats.areaPending,2);
 assert.ok(result.enriched.every(r=>r["Put_App"]==="X"));
 const old=result.enriched.map(r=>({...r,"Floor Pendency":r.Area}));
 assert.deepEqual(old.map(floorPendencyFor),expected);
 assert.equal(floorPendencyFor({"Facility Type":"not rcn","Bag Type":"Surface","SR":"Weight captured",Area:"Punagam"}),"NDC");
 assert.equal(processProjection([{...inputs[0],facility_type:undefined,"Facility Type":"NOT RCN"}].map(({facility_type,...r})=>r),master,flms).enriched[0]["Floor Pendency"],"NDC");
 const table=buildFloorPendencyPivot(old);
 assert.deepEqual(table[1],["NDC",5,0,0,0,0,0,0,5]);
 assert.equal(table.at(-1).at(-1),cases.length);
 const view=buildPivotView(old,"Floor Pendency","center_aging_bucket","waybill_number","count");
 assert.equal(view.rows.get("NDC").total,5);
 assert.equal(view.grandTotal,cases.length);
 const wb=buildReportWorkbook({enriched:old});
 const XLSX=(await import("xlsx-js-style")).default;
 assert.deepEqual(XLSX.utils.sheet_to_json(wb.Sheets["Enriched Projection"]).map(r=>r["Floor Pendency"]),expected);
 assert.equal(wb.Sheets["Pivot Table"].I2.v,5);
});
