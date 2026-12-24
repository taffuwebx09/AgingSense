const fs=require("node:fs");
const path=require("node:path");
const {randomUUID,createHash}=require("node:crypto");
const {parse}=require("csv-parse");
const yauzl=require("yauzl");
const {pipeline}=require("node:stream/promises");
const {Transform}=require("node:stream");

const MAX_CSV=1024*1024*1024;
const aliasHeader=v=>String(v??"").replace(/^\uFEFF/,"").trim().toLowerCase().replace(/[._-]+/g," ").replace(/\s+/g," ");
function cleanWaybill(v){
 return String(v??"").replace(/^\uFEFF/,"").replace(/,/g,"").trim().replace(/^[\x27"\x60\u2018\u2019\u00b4\s]+/,"").replace(/\s+/g,"");
}
const validAddress=v=>{const s=String(v??"").trim();return s&&!/^(?:#?n\/a|na|null|undefined|nan|address pending)$/i.test(s)?s:"";};
const wbAliases=["waybill number","waybill","wbn","awb","awb number"];
const waybillFor=row=>cleanWaybill(row[Object.keys(row).find(k=>wbAliases.includes(aliasHeader(k)))]);
const shardFor=k=>createHash("sha256").update(k).digest("hex").slice(0,2);
function atomicJSON(file,obj){
 const temp=file+"."+randomUUID()+".tmp";
 try{fs.writeFileSync(temp,JSON.stringify(obj));fs.renameSync(temp,file);}
 finally{fs.rmSync(temp,{force:true});}
}
const json=(p,fallback)=>fs.existsSync(p)?JSON.parse(fs.readFileSync(p,"utf8")):fallback;
function openZip(file){
 return new Promise((resolve,reject)=>yauzl.open(file,{lazyEntries:true,autoClose:false,validateEntrySizes:true},(err,zip)=>err?reject(err):resolve(zip)));
}
async function csvSource(file,name){
 if(!/\.zip$/i.test(name))return {stream:fs.createReadStream(file),close:()=>{}};
 const zip=await openZip(file);
 try{
  const entries=await new Promise((resolve,reject)=>{
   const found=[];zip.once("error",reject);
   zip.on("entry",e=>{if(!e.fileName.endsWith("/")&&/\.csv$/i.test(e.fileName)&&!e.fileName.startsWith("__MACOSX/"))found.push(e);zip.readEntry();});
   zip.once("end",()=>resolve(found));zip.readEntry();
  });
  if(entries.length!==1)throw new Error("ZIP must contain exactly one CSV file.");
  const e=entries[0];if(e.uncompressedSize>MAX_CSV)throw new Error("Extracted CSV exceeds the 1 GB limit.");
  const stream=await new Promise((resolve,reject)=>zip.openReadStream(e,(err,s)=>err?reject(err):resolve(s)));
  return {stream,close:()=>zip.close()};
 }catch(e){zip.close();throw e;}
}
async function readAddressRows(file,name,kind,visit){
 if(!/\.(csv|zip)$/i.test(name))throw new Error("Choose a CSV or ZIP containing one CSV file.");
 const {stream,close}=await csvSource(file,name);
 let bytes=0,headersSeen=false,rowCount=0,missing=0,invalid=0;
 const cap=new Transform({transform(chunk,enc,callback){bytes+=chunk.length;callback(bytes>MAX_CSV?new Error("CSV exceeds the 1 GB limit."):null,chunk);}});
 const parser=parse({bom:true,skip_empty_lines:true,max_record_size:2*1024*1024,columns:header=>{
  const normalized=header.map(aliasHeader);
  const w=kind==="master"?"wbn":"waybill",a=kind==="master"?"radd 0":"return address";
  if(normalized.filter(x=>x===w).length!==1||normalized.filter(x=>x===a).length!==1)throw new Error("Required columns: "+(kind==="master"?"wbn and radd_0":"Waybill and Return Address")+".");
  headersSeen=true;
  return normalized.map((v,i)=>v===w?"waybill":v===a?"address":"ignored_"+i);
 }});
 // pipeline propagates stream, ZIP and CSV parser failures without leaving a partial index.
 const task=pipeline(stream,cap,parser);
 // Attach a rejection handler immediately while the parser is consumed.
 task.catch(()=>{});
 try{
  for await(const row of parser){
   rowCount++;const key=cleanWaybill(row.waybill),address=validAddress(row.address);
   if(!key){invalid++;continue;}if(!address){missing++;continue;}
   visit(key,address);
  }
  await task;
  if(!headersSeen||!rowCount)throw new Error("The CSV has no data rows.");
  return {rowCount,missing,invalid};
 }finally{stream.destroy();parser.destroy();close();}
}
function merge(map,key,address){
 if(!map.has(key))map.set(key,address);
 else if(map.get(key)!==address)map.set(key,null);
}
function createAddressStore(dataDir){
 const root=path.join(dataDir,"address-index"),pointer=path.join(root,"current.json"),cachePath=path.join(root,"recovered.json");
 fs.mkdirSync(root,{recursive:true});
 const metadata=()=>json(pointer,null);
 const cache=()=>new Map(json(cachePath,[]));
 function recoveredMetadata(){
  if(!fs.existsSync(cachePath))return null;
  const entries=json(cachePath,[]),mtime=fs.statSync(cachePath).mtime.toISOString();let info=null;try{info=json(path.join(root,"recovered-meta.json"),null);}catch{}
  return {name:info?.cacheMtime===mtime?info.name:null,updatedAt:mtime,rowCount:entries.length};
 }
 async function importMaster(file,name){
  const id=randomUUID(),stage=path.join(root,id);fs.mkdirSync(stage);
  const buffers=new Map();let published=false;
  function flush(shard){
   const b=buffers.get(shard);if(!b)return;
   fs.appendFileSync(path.join(stage,shard+".jsonl"),b);buffers.delete(shard);
  }
  try{
   const stats=await readAddressRows(file,name,"master",(key,address)=>{
    const shard=shardFor(key);
    const b=(buffers.get(shard)||"")+JSON.stringify([key,address])+"\n";buffers.set(shard,b);
    if(b.length>=64*1024)flush(shard);
   });
   for(const shard of buffers.keys())flush(shard);
   let indexed=0,conflicts=0;
   for(const filename of fs.readdirSync(stage)){
    if(!filename.endsWith(".jsonl"))continue;
    const p=path.join(stage,filename),map=new Map();
    for(const line of fs.readFileSync(p,"utf8").split("\n"))if(line){const [k,a]=JSON.parse(line);merge(map,k,a);}
    for(const a of map.values())a?indexed++:conflicts++;
    fs.writeFileSync(p.replace(/\.jsonl$/,".json"),JSON.stringify([...map].filter(([,a])=>a)));
    fs.rmSync(p);
   }
   if(!indexed)throw new Error("No usable unique Waybill / address matches found. Existing master is unchanged.");
   const old=metadata(),next={name,updatedAt:new Date().toISOString(),id,...stats,indexed,conflicts};
   atomicJSON(pointer,next);published=true;
   // The old index is retired only after the new pointer is durable.
   if(old?.id&&old.id!==id&&/^[0-9a-f-]{36}$/i.test(old.id)){
    try{fs.rmSync(path.join(root,old.id),{recursive:true,force:true});}catch{}
   }
   return next;
  }finally{if(!published)fs.rmSync(stage,{recursive:true,force:true});}
 }
 function lookup(keys){
  const meta=metadata(),out=new Map(),groups=new Map();
  if(meta){
   for(const key of keys){const s=shardFor(key);if(!groups.has(s))groups.set(s,new Set());groups.get(s).add(key);}
   for(const [s,group] of groups){
    const pairs=json(path.join(root,meta.id,s+".json"),[]);
    for(const [k,a] of pairs)if(group.has(k))out.set(k,a);
   }
  }
  // Main master always takes priority over the recovered address cache.
  if(out.size<keys.size)for(const [k,a] of cache())if(keys.has(k)&&!out.has(k))out.set(k,a);
  return out;
 }
 function summarize(result){
  const rows=result.enriched||[],missingKeys=new Set();let matched=0,missingNoWaybill=0;
  for(const row of rows){if(validAddress(row.Address))matched++;else{const k=waybillFor(row);if(k)missingKeys.add(k);else missingNoWaybill++;}}
  result.stats={...result.stats,addressMatched:matched,addressPending:rows.length-matched,addressPendingWaybills:missingKeys.size,addressMissingNoWaybill:missingNoWaybill};
  return missingKeys;
 }
 function enrich(result,{fresh=false}={}){
  const rows=result.enriched||[],keys=new Set();
  for(const row of rows)if(fresh||!validAddress(row.Address)){const k=waybillFor(row);if(k)keys.add(k);}
  const found=lookup(keys);
  for(const row of rows)if(fresh||!validAddress(row.Address))row.Address=found.get(waybillFor(row))||"N/A";
  result.addressMasterVersion=metadata()?.id||null;summarize(result);return result;
 }
 async function recover(result,file,name){
  const targets=summarize(result),map=new Map();let ignored=0;
  const stats=await readAddressRows(file,name,"recovery",(k,a)=>{if(targets.has(k))merge(map,k,a);else ignored++;});
  const saved=cache();let recoveredWaybills=0,conflicts=0,recoveredRows=0;
  for(const [k,a] of map){if(!a){conflicts++;continue;}saved.set(k,a);recoveredWaybills++;}
  for(const row of result.enriched)if(!validAddress(row.Address)){
   const a=map.get(waybillFor(row));if(a){row.Address=a;recoveredRows++;}
  }
  if(recoveredWaybills){
   atomicJSON(cachePath,[...saved]);
   // Filename metadata is optional; older installers continue reading the original cache array.
   try{atomicJSON(path.join(root,"recovered-meta.json"),{name,cacheMtime:fs.statSync(cachePath).mtime.toISOString()});}catch{}
  }
  summarize(result);
  return {result,recoveredMaster:recoveredMetadata(),recovery:{...stats,ignored,conflicts,recoveredRows,recoveredWaybills}};
 }
 return {metadata,recoveredMetadata,importMaster,enrich,recover,summarize,lookup};
}
module.exports={createAddressStore,cleanWaybill,validAddress,waybillFor};
