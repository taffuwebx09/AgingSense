const assert=require("node:assert/strict");
const {test}=require("node:test");
const {randomBytes}=require("node:crypto");
const yauzl=require("yauzl");
const readZip=buffer=>new Promise((resolve,reject)=>{
 yauzl.fromBuffer(buffer,{lazyEntries:true},(err,zip)=>{
  if(err)return reject(err);
  zip.on("error",reject);
  zip.on("entry",entry=>zip.openReadStream(entry,(err,stream)=>{
   if(err)return reject(err);
   const parts=[];stream.on("data",d=>parts.push(d));stream.on("error",reject);
   stream.on("end",()=>{zip.close();resolve({name:entry.fileName,bytes:Buffer.concat(parts)});});
  }));zip.readEntry();
 });
});
test("binary export preserves original workbook and legacy report bytes",async()=>{
 const {buildChatReport}=await import("../src/processor.js");
 const XLSX=(await import("xlsx-js-style")).default;
 const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVQImWNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==","base64");
 const ctx={measureText:s=>({width:String(s).length*7}),scale(){},fillRect(){},strokeRect(){},fillText(){}};
 global.document={createElement:()=>({getContext:()=>ctx,toBlob:fn=>fn(new Blob([png],{type:"image/png"})),toDataURL:()=>"data:image/png;base64,"+png.toString("base64")})};
 try{
  const result={enriched:[{waybill_number:"0000000000000001",Area:"Punagam",bag_type:"Dispatch",sr:"Weight captured",center_aging_bucket:"2 days",Address:"Test address",Put_App:"A"}]};
  const binary=await buildChatReport(result,{binary:true}),legacy=await buildChatReport(result);
  assert.equal(binary.format,"binary-v1");assert.equal(binary.rowCount,1);
  assert.deepEqual(Buffer.from(await binary.image.arrayBuffer()),png);
  const buffer=Buffer.from(await binary.excel.arrayBuffer());
  assert.deepEqual(buffer,Buffer.from(legacy.excelBase64,"base64"));
  const wb=XLSX.read(buffer,{type:"buffer"});
  assert.deepEqual(wb.SheetNames,["Enriched Projection","Pivot Table"]);
  const rows=XLSX.utils.sheet_to_json(wb.Sheets["Enriched Projection"]);
  assert.equal(rows[0].waybill_number,"0000000000000001");
  assert.equal(rows[0]["Floor Pendency"],"Processing Pending");assert.equal(rows[0].Address,"Test address");
 }finally{delete global.document;}
});
test("smart ZIP is lossless, normal files are unchanged, and low savings stay XLSX",async()=>{
 const {selectAttachment,zipWorkbook,XLSX_MIME}=await import("../chrome-extension/report-transfer.js");
 const data=Buffer.alloc(21*1024*1024,65),original=new Blob([data],{type:XLSX_MIME});
 const zipped=await selectAttachment(original,"Morning Pendency Report (25-12-26)");
 assert.equal(zipped.zipped,true);
 const extracted=await readZip(Buffer.from(await zipped.blob.arrayBuffer()));
 assert.equal(extracted.name,"Morning Pendency Report (25-12-26).xlsx");assert.deepEqual(extracted.bytes,data);
 const small=new Blob([Buffer.from("xlsx")],{type:XLSX_MIME});assert.equal((await selectAttachment(small,"report")).blob,small);
 const noise=new Blob([randomBytes(2*1024*1024)],{type:XLSX_MIME});
 assert.equal((await selectAttachment(noise,"report",{threshold:1})).blob,noise);
 await assert.rejects(selectAttachment(noise,"report",{threshold:1,max:1000}),/exceeds/);
 const actual=await zipWorkbook(small,"report.xlsx");assert.deepEqual((await readZip(Buffer.from(await actual.arrayBuffer()))).bytes,Buffer.from("xlsx"));
});
test("standalone chunk transfer handles a report above the previous Base64 limit",async()=>{
 const {prepareFromTab,XLSX_MIME,CHUNK_SIZE}=await import("../chrome-extension/report-transfer.js");
 const excel=Buffer.alloc(36*1024*1024+11,65),image=Buffer.from("image");let released=false;const progress=[];
 const report=await prepareFromTab(async msg=>{
  if(msg.type==="AGINGSENSE_PREPARE_REPORT")return {transfer:{id:"test",rowCount:1,imageSize:image.length,excelSize:excel.length}};
  if(msg.type==="AGINGSENSE_REPORT_RELEASE"){released=true;return {ok:true};}
  const b=msg.kind==="excel"?excel:image;return {base64:b.subarray(msg.offset,msg.offset+CHUNK_SIZE).toString("base64")};
 },p=>progress.push(p));
 assert.equal(report.excel.type,XLSX_MIME);assert.deepEqual(Buffer.from(await report.excel.arrayBuffer()),excel);assert.equal(progress.at(-1),100);assert.equal(released,true);
 const legacy=await prepareFromTab(async()=>({report:{rowCount:1,imageBase64:"YWJj",excelBase64:"eHl6"}}));assert.equal(await legacy.excel.text(),"xyz");
});
test("failed chunk is rejected and released; existing message retry does not repost image",async()=>{
 const {prepareFromTab}=await import("../chrome-extension/report-transfer.js");
 const {sendReport}=await import("../chrome-extension/chat-api.js");
 let released=false;
 await assert.rejects(prepareFromTab(async msg=>msg.type==="AGINGSENSE_PREPARE_REPORT"?{transfer:{id:"x",rowCount:1,imageSize:4,excelSize:4}}:msg.type==="AGINGSENSE_REPORT_RELEASE"?(released=true,{}):{base64:"YQ=="}),/Incomplete/);assert.ok(released);
 const previousFetch=global.fetch,seen=[];
 global.fetch=async(url,opt)=>{seen.push(String(url));return new Response(JSON.stringify({name:"spaces/test/messages/excel"}),{status:200});};
 try{
  const job={image:{requestId:"image",attachment:{attachmentDataRef:{resourceName:"img"}},message:"image-message"},excel:{requestId:"excel",attachment:{attachmentDataRef:{resourceName:"excel"}}}};
  await sendReport({token:"test",space:"spaces/test",title:"Report",files:{},job,save:async()=>{},onProgress:()=>{}});
  assert.equal(seen.length,1);assert.match(seen[0],/requestId=excel/);assert.equal(job.image.message,"image-message");
 }finally{global.fetch=previousFetch;}
});
test("ZIP rejection falls back to original XLSX before posting, and reports upload progress",async()=>{
 const {sendReport}=await import("../chrome-extension/chat-api.js");
 const oldXHR=global.XMLHttpRequest,oldFetch=global.fetch,uploads=[],progress=[];
 global.XMLHttpRequest=class{
  constructor(){this.upload={};}
  open(){}setRequestHeader(){}
  send(body){body.text().then(text=>{
   uploads.push(text);
   this.upload.onprogress({lengthComputable:true,loaded:1,total:1});
   this.status=text.includes('"filename":"report.zip"')?415:200;
   this.responseText=JSON.stringify(this.status===415?{error:{message:"ZIP rejected"}}:{attachmentDataRef:{resourceName:"file"}});
   this.onload();
  });}
 };
 global.fetch=async()=>new Response(JSON.stringify({name:"spaces/test/messages/file"}),{status:200});
 try{
  const job={image:{requestId:"image",attachment:{attachmentDataRef:{resourceName:"img"}},message:"existing"},excel:{requestId:"excel"}};
  const file={name:"report.zip",blob:new Blob(["ZIP"],{type:"application/zip"}),fallback:{name:"report.xlsx",blob:new Blob(["XLSX"],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"})}};
  await sendReport({token:"test",space:"spaces/test",title:"Report",files:{excel:file},job,save:async()=>{},onProgress:s=>progress.push(s)});
  assert.equal(uploads.length,2);assert.match(uploads[1],/report.xlsx/);assert.equal(job.excel.filename,"report.xlsx");assert.ok(progress.some(s=>s.includes("100%")));
 }finally{global.XMLHttpRequest=oldXHR;global.fetch=oldFetch;}
});
test("report title editor supports custom names, dates, safe filenames and text styling",async()=>{
 const {reportTitle,fileTitle,chatTitle}=await import("../chrome-extension/report-title.js");
 assert.equal(reportTitle("Morning Pendency Report","2026-12-27"),"Morning Pendency Report (27-12-26)");
 assert.equal(reportTitle("Hourly Pendency Report - 4 PM","2026-12-27"),"Hourly Pendency Report - 4 PM (27-12-26)");
 assert.equal(reportTitle("EOD Pendency Report","",false),"EOD Pendency Report");
 assert.equal(fileTitle("Hourly 16:00 / Surat"),"Hourly 16-00 - Surat");
 assert.equal(fileTitle("CON"),"Report - CON");
 assert.equal(chatTitle("EOD Report",{bold:true,italic:true}),"***EOD Report***");
 assert.equal(chatTitle("EOD",{underline:true,strike:true}),"~~<u>EOD</u>~~");
 assert.equal(chatTitle("<users/all>",{}),"\\<users/all\\>");
 assert.throws(()=>reportTitle(" ","2026-12-27"),/report name/);
});
test("both sender screens have title-only formatting and forward the original pivot PNG",()=>{
 const fs=require("node:fs"),path=require("node:path");
 for(const name of ["embedded","sender"]){
  const js=fs.readFileSync(path.join(__dirname,"../chrome-extension/"+name+".js"),"utf8");
  const html=fs.readFileSync(path.join(__dirname,"../chrome-extension/"+name+".html"),"utf8");
  assert.match(js,/const image=report\.image;/);assert.match(js,/originalPivot:true/);assert.doesNotMatch(js,/addImageHeading/);
  assert.doesNotMatch(html,/id="(?:image-heading|title-color)"/);assert.match(html,/id="title-bold"/);
 }
});
test("retry with an unsent legacy image replaces it with the original PNG and keeps message IDs",async()=>{
 const {sendReport}=await import("../chrome-extension/chat-api.js");
 const oldFetch=global.fetch,requests=[];
 global.fetch=async(url,opt)=>{requests.push({url:String(url),body:opt.body});return new Response(JSON.stringify(String(url).includes("attachments:upload")?{attachmentDataRef:{resourceName:"original-image"}}:{name:"spaces/test/messages/ok"}),{status:200});};
 try{
  const job={image:{requestId:"image-id",attachment:{attachmentDataRef:{resourceName:"old-heading"}}},excel:{requestId:"excel-id",attachment:{attachmentDataRef:{resourceName:"excel"}}}};
  const pivot=new Blob(["ORIGINAL_PIVOT_BYTES"],{type:"image/png"});
  await sendReport({token:"test",space:"spaces/test",title:"EOD",messageText:"**EOD**",originalPivot:true,files:{image:{name:"EOD.png",blob:pivot}},job,save:async()=>{},onProgress:()=>{}});
  assert.equal(requests.length,3);assert.match(await requests[0].body.text(),/ORIGINAL_PIVOT_BYTES/);
  assert.match(requests[1].url,/requestId=image-id/);assert.equal(job.image.originalPivot,true);
  assert.equal(JSON.parse(requests[1].body).text,"**EOD**");
 }finally{global.fetch=oldFetch;}
});
test("custom formatted message uses explicit Markdown mode with the original attachment retry IDs",async()=>{
 const {sendReport}=await import("../chrome-extension/chat-api.js");
 const oldFetch=global.fetch,calls=[];
 global.fetch=async(url,options)=>{calls.push({url:String(url),body:JSON.parse(options.body)});return new Response(JSON.stringify({name:"spaces/test/messages/ok"}),{status:200});};
 try{
 const job={image:{requestId:"image-id",attachment:{attachmentDataRef:{resourceName:"image"}}},excel:{requestId:"excel-id",attachment:{attachmentDataRef:{resourceName:"excel"}}}};
 await sendReport({token:"test",space:"spaces/test",title:"EOD",messageText:"**EOD**",files:{},job,save:async()=>{},onProgress:()=>{}});
 assert.equal(calls.length,2);assert.equal(calls[0].body.text,"**EOD**");assert.equal(calls[0].body.markupSyntax,"MARKUP_SYNTAX_MARKDOWN");assert.match(calls[0].url,/requestId=image-id/);assert.equal(calls[1].body.text,undefined);
 }finally{global.fetch=oldFetch;}
});
