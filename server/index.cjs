const express=require("express");
const multer=require("multer");
const fs=require("node:fs");
const path=require("node:path");
const os=require("node:os");
const XLSX=require("xlsx");
const {createRequire}=require("node:module");
const requireFromHere=createRequire(path.join(__dirname,"..","package.json"));
const processor=requireFromHere("./server/processor.cjs");
const app=express();
const PORT=4317;
const DATA_DIR=path.join(process.env.LOCALAPPDATA||path.join(os.homedir(),"AppData","Local"),"AgingSense","data");
const MASTER_DIR=path.join(DATA_DIR,"masters");
const RESULT_PATH=path.join(DATA_DIR,"latest-result.json");
fs.mkdirSync(MASTER_DIR,{recursive:true});
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:150*1024*1024}});
app.disable("x-powered-by");
const ALLOWED_ORIGINS=new Set(["https://agingsense.vercel.app","https://www.agingsense.vercel.app"]);
app.use((req,res,next)=>{const origin=req.headers.origin;if(origin&&ALLOWED_ORIGINS.has(origin)){res.setHeader("Access-Control-Allow-Origin",origin);res.setHeader("Vary","Origin");res.setHeader("Access-Control-Allow-Methods","GET,POST,DELETE,OPTIONS");res.setHeader("Access-Control-Allow-Headers","Content-Type");}if(req.method==="OPTIONS")return res.sendStatus(204);next();});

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
function projectionRowsFromBuffer(buffer){
 const wb=XLSX.read(buffer,{type:"buffer",cellDates:true});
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
 return rowsFromBuffer(buffer);
}
const masterPath=type=>path.join(MASTER_DIR,type+".json");
app.get("/api/masters",(req,res)=>{const data={};for(const type of ["area","flms"]){const file=masterPath(type);if(fs.existsSync(file)){const saved=JSON.parse(fs.readFileSync(file,"utf8"));data[type]={name:saved.name,updatedAt:saved.updatedAt};}else data[type]=null;}res.json(data);});
app.post("/api/masters/:type",upload.single("file"),(req,res)=>{const type=req.params.type;if(!["area","flms"].includes(type))return res.status(400).json({error:"Unknown master type."});if(!req.file)return res.status(400).json({error:"Select a master file."});try{const rows=masterRowsFromBuffer(req.file.buffer,type);if(!rows.length)throw new Error("Master file contains no usable mapping rows. Check the first two columns.");const saved={name:req.file.originalname,updatedAt:new Date().toISOString(),rows};fs.writeFileSync(masterPath(type),JSON.stringify(saved));res.json({ok:true,name:saved.name,updatedAt:saved.updatedAt,rowCount:rows.length});}catch(e){res.status(400).json({error:e.message});}});
app.delete("/api/masters/:type",(req,res)=>{const type=req.params.type;if(!["area","flms"].includes(type))return res.status(400).json({error:"Unknown master type."});try{fs.rmSync(masterPath(type),{force:true});res.json({ok:true});}catch(e){res.status(500).json({error:e.message});}});
app.get("/api/result",(req,res)=>{if(!fs.existsSync(RESULT_PATH))return res.json(null);try{res.json(JSON.parse(fs.readFileSync(RESULT_PATH,"utf8")));}catch(e){res.status(500).json({error:"Saved report data is damaged: "+e.message});}});
app.delete("/api/result",(req,res)=>{fs.rmSync(RESULT_PATH,{force:true});res.json({ok:true});});
app.post("/api/process",upload.single("projection"),(req,res)=>{try{if(!req.file)return res.status(400).json({error:"Select the daily Projection file."});const areaFile=masterPath("area"),flmsFile=masterPath("flms");if(!fs.existsSync(areaFile)||!fs.existsSync(flmsFile))return res.status(400).json({error:"Upload both Area Master and FLMS Master in Memory first."});const projection=projectionRowsFromBuffer(req.file.buffer);const area=JSON.parse(fs.readFileSync(areaFile,"utf8")).rows;const flms=JSON.parse(fs.readFileSync(flmsFile,"utf8")).rows;const result=processor.processProjection(projection,area,flms);result.generatedAt=new Date().toISOString();fs.writeFileSync(RESULT_PATH,JSON.stringify(result));res.json(result);}catch(e){res.status(400).json({error:e.message||"Processing failed."});}});
app.use(express.static(path.join(__dirname,"..","dist")));
app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"..","dist","index.html")));
app.listen(PORT,"127.0.0.1",()=>{console.log("AgingSense local server ready on 127.0.0.1:"+PORT);});
