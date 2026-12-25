// The original workbook stays intact; ZIP is optional and lossless.
import {base64Blob} from "./chat-api.js";
export const XLSX_MIME="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const CHAT_MAX=200_000_000;
export const ZIP_THRESHOLD=20*1024*1024;
export const CHUNK_SIZE=1024*1024;
export function normalizeReport(r){
 if(!r||!Number.isInteger(r.rowCount)||r.rowCount<1)throw new Error("No processed report available. Process a Projection first.");
 const image=r.format==="binary-v1"?r.image:base64Blob(r.imageBase64,"image/png");
 const excel=r.format==="binary-v1"?r.excel:base64Blob(r.excelBase64,XLSX_MIME);
 if(!(image instanceof Blob)||!image.size||image.type!=="image/png"||!(excel instanceof Blob)||!excel.size||excel.type!==XLSX_MIME)throw new Error("Invalid report attachments.");
 return {image,excel,rowCount:r.rowCount};
}
const crcTable=Uint32Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=(i&1)?0xedb88320^(i>>>1):i>>>1;return i>>>0;});
function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function header(size,fields){const b=new Uint8Array(size),v=new DataView(b.buffer);for(const [offset,width,value] of fields)v[width===2?"setUint16":"setUint32"](offset,value,true);return b;}
export async function zipWorkbook(blob,filename){
 // Single file ZIP, raw DEFLATE, UTF-8 filename, standard CRC and central directory.
 if(blob.size>0xffffffff)throw new Error("Workbook too large for ZIP.");
 const bytes=new Uint8Array(await blob.arrayBuffer());
 const compressed=await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"))).blob();
 const name=new TextEncoder().encode(filename);
 const crc=crc32(bytes),n=compressed.size,u=bytes.length;
 const local=header(30,[[0,4,0x04034b50],[4,2,20],[6,2,0x800],[8,2,8],[12,2,33],[14,4,crc],[18,4,n],[22,4,u],[26,2,name.length]]);
 const central=header(46,[[0,4,0x02014b50],[4,2,20],[6,2,20],[8,2,0x800],[10,2,8],[14,2,33],[16,4,crc],[20,4,n],[24,4,u],[28,2,name.length]]);
 const end=header(22,[[0,4,0x06054b50],[8,2,1],[10,2,1],[12,4,central.length+name.length],[16,4,local.length+name.length+n]]);
 return new Blob([local,name,compressed,central,name,end],{type:"application/zip"});
}
export async function selectAttachment(excel,name,{threshold=ZIP_THRESHOLD,minSavings=1024*1024,ratio=0.05,max=CHAT_MAX}={}){
 const original={blob:excel,name:name+".xlsx",zipped:false};
 if(excel.size>=threshold||excel.size>max){
  try{
   const zip=await zipWorkbook(excel,name+".xlsx");
   if(zip.size<=max&&(excel.size>max||excel.size-zip.size>=Math.max(minSavings,excel.size*ratio)))return {blob:zip,name:name+".zip",zipped:true};
  }catch(e){if(excel.size>max)throw new Error("Excel exceeds the Google Chat attachment limit and ZIP compression failed.");}
 }
 if(excel.size>max)throw new Error("Excel exceeds Google Chat's 200 MB attachment limit even after checking ZIP compression. Download and share through an approved alternative.");
 return original;
}
export function attachmentSize(a,excel){const mb=n=>(n/1024/1024).toFixed(2)+" MiB";return a.zipped?mb(a.blob.size)+" ZIP · original "+mb(excel.size)+" · 2 worksheets":mb(excel.size)+" · 2 worksheets";}
export async function reportJobKey(space,name,excel){
 const hash=await crypto.subtle.digest("SHA-256",await excel.arrayBuffer());
 return "report:"+space+":"+name+":"+Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
}
// Standalone sender's Chrome runtime channel is JSON-only. Request small bounded chunks.
export async function prepareFromTab(send,progress=()=>{}){
 const response=await send({type:"AGINGSENSE_PREPARE_REPORT",transfer:"binary-v1"});
 if(response?.error)throw new Error(response.error);
 if(response?.report)return normalizeReport(response.report); // old local dashboard
 const t=response?.transfer;
 if(!t||typeof t.id!=="string"||!Number.isInteger(t.rowCount)||t.rowCount<1||![t.imageSize,t.excelSize].every(n=>Number.isSafeInteger(n)&&n>0))throw new Error("No processed report available.");
 try{
  let total=0;
  const read=async(kind,size,mime)=>{
   const parts=[];
   for(let offset=0;offset<size;offset+=CHUNK_SIZE){
    const r=await send({type:"AGINGSENSE_REPORT_CHUNK",id:t.id,kind,offset});
    if(r?.error)throw new Error(r.error);
    const blob=base64Blob(r?.base64,mime);
    if(blob.size!==Math.min(CHUNK_SIZE,size-offset))throw new Error("Incomplete report transfer. Prepare the preview again.");
    parts.push(blob);total+=blob.size;progress(Math.floor(total*100/(t.imageSize+t.excelSize)));
   }
   return new Blob(parts,{type:mime});
  };
  const image=await read("image",t.imageSize,"image/png"),excel=await read("excel",t.excelSize,XLSX_MIME);
  return normalizeReport({format:"binary-v1",image,excel,rowCount:t.rowCount});
 }finally{try{await send({type:"AGINGSENSE_REPORT_RELEASE",id:t.id});}catch{}}
}
