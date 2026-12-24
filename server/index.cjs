const express=require("express");
const multer=require("multer");
const fs=require("node:fs");
const path=require("node:path");
const os=require("node:os");
const XLSX=require("xlsx");
const {createRequire}=require("node:module");
const requireFromHere=createRequire(path.join(__dirname,"..","package.json"));
const processor=requireFromHere("./server/processor.cjs");
const {createAddressStore}=require("./address.cjs");
const app=express();
const PORT=process.env.NODE_ENV==="test"&&process.env.AGINGSENSE_TEST_PORT?Number(process.env.AGINGSENSE_TEST_PORT):4317;
const DATA_DIR=path.join(process.env.LOCALAPPDATA||path.join(os.homedir(),"AppData","Local"),"AgingSense","data");
const MASTER_DIR=path.join(DATA_DIR,"masters");
const RESULT_PATH=path.join(DATA_DIR,"latest-result.json");
fs.mkdirSync(MASTER_DIR,{recursive:true});
const addressStore=createAddressStore(DATA_DIR);
const addressUploadDir=path.join(DATA_DIR,"address-uploads");
fs.mkdirSync(addressUploadDir,{recursive:true});
const addressUpload=multer({dest:addressUploadDir,limits:{fileSize:750*1024*1024,files:1}});
let addressBusy=false;
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:150*1024*1024}});
app.disable("x-powered-by");
const ALLOWED_ORIGINS=new Set(["https://agingsense.vercel.app","https://www.agingsense.vercel.app"]);
app.use((req,res,next)=>{const origin=req.headers.origin;if(origin&&ALLOWED_ORIGINS.has(origin)){res.setHeader("Access-Control-Allow-Origin",origin);res.setHeader("Vary","Origin");res.setHeader("Access-Control-Allow-Methods","GET,POST,DELETE,OPTIONS");res.setHeader("Access-Control-Allow-Headers","Content-Type");if(req.headers["access-control-request-private-network"]==="true"){res.setHeader("Access-Control-Allow-Private-Network","true");res.setHeader("Vary","Origin, Access-Control-Request-Private-Network");}}if(origin&&!ALLOWED_ORIGINS.has(origin)&&origin!=="http://127.0.0.1:"+PORT&&origin!=="http://localhost:"+PORT&&["POST","DELETE"].includes(req.method))return res.status(403).json({error:"Open AgingSense from its Windows shortcut."});if(req.method==="OPTIONS")return res.sendStatus(204);next();});

app.use(express.json({limit:"10mb"}));
app.get("/api/health",(req,res)=>res.json({ok:true,app:"AgingSense",version:"1.0.0"}));
function rowsFromBuffer(buffer){const wb=XLSX.read(buffer,{type:"buffer",cellDates:true});const sheet=wb.Sheets[wb.SheetNames[0]];return XLSX.utils.sheet_to_json(sheet,{defval:""});}
function masterRowsFromBuffer(buffer,type){
 const wb=XLSX.read(buffer,{type:"buffer",cellDates:true});
 const sheet=wb.Sheets[wb.SheetNames[0]];
 if(type==="flms"){
  // FLMS master is a two-column, headerless mapping file: column A = FLMS code, column B = PUT APP.
  const matrix=XLSX.utils.sheet_to_json(sheet,{header:1,defval:"",blankrows:false});
  return matrix.map(row=>({FLMS:String(row?.[0]??"").trim(),"PUT APP":String(row?.[1]??"").trim()}))
   .filter(row=>row.FLMS&&row["PUT APP"]);
 }
 return rowsFromBuffer(buffer);
}
function projectionRowsFromBuffer(buffer,name=""){
 // CSV values must remain text, especially 16-digit and zero-prefixed Waybills.
 const wb=XLSX.read(buffer,{type:"buffer",cellDates:true,raw:/\.csv$/i.test(name)});
 const sheet=wb.Sheets[wb.SheetNames[0]];
 const matrix=XLSX.utils.sheet_to_json(sheet,{header:1,defval:"",blankrows:false});
 const norm=v=>(String(v??"").charCodeAt(0)===0xFEFF?String(v).slice(1):String(v)).trim().toLowerCase().replace(/[._-]+/g," ").replace(/\s+/g," ");
 const aliases={
  waybill_number:["waybill number","waybill","wbn","awb","awb number"],
  sr:["sr","sr name","sr description","shipment reason","reason"],
  rtag:["rtag","r tag"],
  flms:["flms","flms code"],
  center_aging_bucket:["center aging bucket","aging bucket","center aging"]
 };
 const isHeader=(value,canonical)=>[canonical.replace(/_/g," "),...(aliases[canonical]||[])].includes(norm(value));
 let headerIndex=-1,bestScore=0;
 for(let i=0;i<Math.min(matrix.length,30);i++){
  const cells=matrix[i]||[];
  const found=Object.keys(aliases).filter(name=>cells.some(cell=>isHeader(cell,name)));
  const score=found.length+(found.includes("sr")?2:0);
  if(found.includes("sr")&&score>bestScore){bestScore=score;headerIndex=i;}
 }
 if(headerIndex>=0)return XLSX.utils.sheet_to_json(sheet,{range:headerIndex,defval:""});
 return XLSX.utils.sheet_to_json(sheet,{defval:""});
}
const masterPath=type=>path.join(MASTER_DIR,type+".json");
app.get("/api/masters",(req,res)=>{const data={};for(const type of ["area","flms"]){const file=masterPath(type);if(fs.existsSync(file)){const saved=JSON.parse(fs.readFileSync(file,"utf8"));data[type]={name:saved.name,updatedAt:saved.updatedAt,rowCount:saved.rows.length};}else data[type]=null;}data.address=addressStore.metadata();data.recovered=addressStore.recoveredMetadata();res.json(data);});
function readResult(){return fs.existsSync(RESULT_PATH)?JSON.parse(fs.readFileSync(RESULT_PATH,"utf8")):null;}
function saveResult(result){const temp=RESULT_PATH+".tmp";try{fs.writeFileSync(temp,JSON.stringify(result));fs.renameSync(temp,RESULT_PATH);}finally{fs.rmSync(temp,{force:true});}}
function latestResult(){
 const result=readResult();if(!result)return null;
 if(result.addressMasterVersion!==(addressStore.metadata()?.id||null)||typeof result.stats?.addressPending!=="number"){
  addressStore.enrich(result);saveResult(result);
 }
 return result;
}
function addressFileRoute(handler){return async(req,res)=>{
 const file=req.file;
 if(!file)return res.status(400).json({error:"Select a CSV or ZIP file."});
 if(addressBusy){fs.rmSync(file.path,{force:true});return res.status(409).json({error:"Another address operation is running. Please wait."});}
 addressBusy=true;
 try{await handler(req,res,file);}catch(e){res.status(400).json({error:e.message||"Address operation failed."});}
 finally{addressBusy=false;fs.rmSync(file.path,{force:true});}
};}
app.post("/api/masters/address",addressUpload.single("file"),addressFileRoute(async(req,res,file)=>{
 const meta=await addressStore.importMaster(file.path,file.originalname);
 res.json({ok:true,...meta});
}));
app.get("/api/address/missing",(req,res)=>{
 if(addressBusy)return res.status(409).json({error:"Wait for the address operation to finish."});
 try{
  const result=latestResult();if(!result)return res.status(400).json({error:"Process a Projection file first."});
  const keys=addressStore.summarize(result);
  const field=k=>'"'+(/^[=+@-]/.test(k)?"'"+k:k).replace(/"/g,'""')+'"';
  const csv=["Waybill",...[...keys].map(field)].join("\r\n")+"\r\n";
  res.setHeader("Content-Disposition",'attachment; filename="AgingSense_NA_Address_WBN.csv"');
  res.type("text/csv").send(csv);
 }catch(e){res.status(400).json({error:e.message});}
});
app.post("/api/address/recover",addressUpload.single("file"),addressFileRoute(async(req,res,file)=>{
 const result=latestResult();if(!result)throw new Error("Process a Projection file first.");
 const updated=await addressStore.recover(result,file.path,file.originalname);saveResult(updated.result);res.json(updated);
}));
app.post("/api/masters/:type",upload.single("file"),(req,res)=>{if(addressBusy)return res.status(409).json({error:"Wait for the address operation to finish."});const type=req.params.type;if(!["area","flms"].includes(type))return res.status(400).json({error:"Unknown master type."});if(!req.file)return res.status(400).json({error:"Select a master file."});try{const rows=masterRowsFromBuffer(req.file.buffer,type);if(!rows.length)throw new Error("Master file contains no usable mapping rows. Check the first two columns.");const saved={name:req.file.originalname,updatedAt:new Date().toISOString(),rows};fs.writeFileSync(masterPath(type),JSON.stringify(saved));res.json({ok:true,name:saved.name,updatedAt:saved.updatedAt,rowCount:rows.length});}catch(e){res.status(400).json({error:e.message});}});
app.delete("/api/masters/:type",(req,res)=>{if(addressBusy)return res.status(409).json({error:"Wait for the address operation to finish."});const type=req.params.type;if(!["area","flms"].includes(type))return res.status(400).json({error:"Unknown master type."});try{fs.rmSync(masterPath(type),{force:true});res.json({ok:true});}catch(e){res.status(500).json({error:e.message});}});
app.get("/api/result",(req,res)=>{try{if(addressBusy)return res.status(409).json({error:"Wait for the address operation to finish."});res.json(latestResult());}catch(e){res.status(500).json({error:"Saved report data could not be read: "+e.message});}});
app.delete("/api/result",(req,res)=>{if(addressBusy)return res.status(409).json({error:"Wait for the address operation to finish."});fs.rmSync(RESULT_PATH,{force:true});res.json({ok:true});});
app.post("/api/process",upload.single("projection"),(req,res)=>{try{if(addressBusy)return res.status(409).json({error:"Wait for the address operation to finish."});if(!req.file)return res.status(400).json({error:"Select the daily Projection file."});const areaFile=masterPath("area"),flmsFile=masterPath("flms");if(!fs.existsSync(areaFile)||!fs.existsSync(flmsFile))return res.status(400).json({error:"Upload both Area Master and FLMS Master in Memory first."});const projection=projectionRowsFromBuffer(req.file.buffer,req.file.originalname);const area=JSON.parse(fs.readFileSync(areaFile,"utf8")).rows;const flms=JSON.parse(fs.readFileSync(flmsFile,"utf8")).rows;const result=processor.processProjection(projection,area,flms);addressStore.enrich(result,{fresh:true});result.generatedAt=new Date().toISOString();result.sourceName=req.file.originalname;saveResult(result);res.json(result);}catch(e){res.status(400).json({error:e.message||"Processing failed."});}});
app.use((err,req,res,next)=>{if(err instanceof multer.MulterError)return res.status(400).json({error:err.code==="LIMIT_FILE_SIZE"?"File exceeds the upload size limit.":err.message});next(err);});
app.use(express.static(path.join(__dirname,"..","dist")));
app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"..","dist","index.html")));
app.listen(PORT,"127.0.0.1",()=>{console.log("AgingSense local server ready on 127.0.0.1:"+PORT);});
