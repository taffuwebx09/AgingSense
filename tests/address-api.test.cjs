const assert=require("node:assert/strict");
const {test}=require("node:test");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawn}=require("node:child_process");
const net=require("node:net");
let base;
async function freePort(){const s=net.createServer();await new Promise((resolve,reject)=>{s.once("error",reject);s.listen(0,"127.0.0.1",resolve);});const port=s.address().port;await new Promise(resolve=>s.close(resolve));return port;}
const post=async(endpoint,field,name,content)=>{
 const data=new FormData();data.append(field,new Blob([content]),name);
 const res=await fetch(base+endpoint,{method:"POST",body:data});
 const body=await res.json();assert.equal(res.status,200,JSON.stringify(body.error||res.status));return body;
};
test("local address endpoints preserve Projection and masters while recovering N/A WBNs",{timeout:30000},async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"aging-api-"));
 const port=await freePort();base="http://127.0.0.1:"+port;
 const child=spawn(process.execPath,[path.join(__dirname,"../server/index.cjs")],{env:{...process.env,LOCALAPPDATA:dir,NODE_ENV:"test",AGINGSENSE_TEST_PORT:String(port)},stdio:"ignore"});
 try{
  let ready=false;for(let i=0;i<100;i++){try{const r=await fetch(base+"/api/health");if(r.ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}
  assert.equal(ready,true);assert.equal(child.exitCode,null);
  const preflight=origin=>fetch(base+"/api/process",{method:"OPTIONS",headers:{Origin:origin,"Access-Control-Request-Method":"POST","Access-Control-Request-Private-Network":"true"}});
  const trusted=await preflight("https://agingsense.vercel.app");
  assert.equal(trusted.headers.get("access-control-allow-origin"),"https://agingsense.vercel.app");
  assert.equal(trusted.headers.get("access-control-allow-private-network"),"true");
  const untrusted=await preflight("https://untrusted.example");
  assert.equal(untrusted.headers.get("access-control-allow-origin"),null);
  assert.equal(untrusted.headers.get("access-control-allow-private-network"),null);
  await post("/api/masters/area","file","area.csv","rtag,Area\nR,Punagam\n");
  await post("/api/masters/flms","file","flms.csv","F,X\n");
  await post("/api/masters/address","file","master.csv","wbn,radd_0\n1234567890123456,Matched\n");
  const processed=await post("/api/process","projection","projection.csv","waybill_number,sr,rtag,flms,bag_type,center_aging_bucket\n\x271234567890123456,Weight captured,R,F,Dispatch,0 days\n\x601234567890123457,Added to bag,R,F,Dispatch,1 days\n0000000000000001,Added to bag,R,F,Surface,0 days\n");
  assert.deepEqual(processed.enriched.map(r=>r.waybill_number),["1234567890123456","1234567890123457","0000000000000001"]);
  assert.deepEqual(processed.enriched.map(r=>r.Address),["Matched","N/A","N/A"]);
  assert.equal(processed.enriched[0]["Floor Pendency"],"Processing Pending");
  assert.equal(processed.sourceName,"projection.csv");
  const sourceMasters=await (await fetch(base+"/api/masters")).json();assert.equal(sourceMasters.area.rowCount,1);assert.equal(sourceMasters.flms.rowCount,1);assert.equal(sourceMasters.address.rowCount,1);assert.equal(sourceMasters.recovered,null);
  const missing=await fetch(base+"/api/address/missing");assert.equal(missing.status,200);
  assert.equal(await missing.text(),'Waybill\r\n"1234567890123457"\r\n"0000000000000001"\r\n');
  const recovered=await post("/api/address/recover","file","hq.csv","Waybill,Return Address\n1234567890123456,Must not overwrite\n\x271234567890123457,Recovered\n0000000000000001,Leading zero\n");
  assert.equal(recovered.recovery.recoveredRows,2);assert.equal(recovered.result.stats.addressPending,0);assert.equal(recovered.recoveredMaster.rowCount,2);assert.equal(recovered.recoveredMaster.name,"hq.csv");
  const restored=await (await fetch(base+"/api/result")).json();assert.deepEqual(restored.enriched.map(r=>r.Address),["Matched","Recovered","Leading zero"]);
  assert.deepEqual(restored.enriched.map(({Address,...r})=>r),processed.enriched.map(({Address,...r})=>r));
  const deletion=await fetch(base+"/api/result",{method:"DELETE"});assert.equal(deletion.status,200);
  const masters=await (await fetch(base+"/api/masters")).json();assert.ok(masters.area&&masters.flms&&masters.address);assert.equal(masters.recovered.rowCount,2);assert.equal(masters.recovered.name,"hq.csv");
  const rerun=await post("/api/process","projection","projection.csv","waybill_number,sr,rtag,flms,bag_type,center_aging_bucket\n1234567890123457,Added to bag,R,F,Dispatch,1 days\n");
  assert.equal(rerun.enriched[0].Address,"Recovered");
 }finally{child.kill();await new Promise(r=>{if(child.exitCode!==null||child.signalCode!==null)return r();child.once("exit",r);});fs.rmSync(dir,{recursive:true,force:true});}
});
