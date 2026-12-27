// Shared title editor for the dashboard popup and standalone Chat Sender.
export const DEFAULT_TITLE="Morning Pendency Report";
export function reportTitle(base,date,includeDate=true){
 const name=String(base||"").trim().replace(/\s+/g," ");
 if(!name||name.length>160)throw new Error("Enter a report name (1–160 characters).");
 if(!includeDate)return name;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new Error("Choose a valid report date.");
 const [y,m,d]=date.split("-");
 return name+" ("+d+"-"+m+"-"+y.slice(-2)+")";
}
export function fileTitle(name){
 const safe=String(name).replace(/[<>:"/\\|?*\x00-\x1f]/g,"-").replace(/[. ]+$/g,"").trim()||"AgingSense Report";
 return /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(safe)?"Report - "+safe:safe;
}
export function chatTitle(name,style={}){
 // Use explicit Markdown mode; escape user input so a name cannot create mentions or links.
 let text=String(name).replace(/[\\`*_{}\[\]()#+.!~<>|\-]/g,"\\$&");
 if(style.bold)text="**"+text+"**";
 if(style.italic)text="*"+text+"*";
 if(style.underline)text="<u>"+text+"</u>";
 if(style.strike)text="~~"+text+"~~";
 return text;
}
export function validColor(color){return /^#[0-9a-f]{6}$/i.test(color)?color:"#1e293b";}
export function createTitleEditor($,onChange){
 const name=$("report-name"),dateOption=$("include-date");
 const fields=["report-name","include-date","title-color","title-bold","title-italic","title-underline","title-strike","image-heading"];
 const style=()=>({bold:$("title-bold").getAttribute("aria-pressed")==="true",italic:$("title-italic").getAttribute("aria-pressed")==="true",underline:$("title-underline").getAttribute("aria-pressed")==="true",strike:$("title-strike").getAttribute("aria-pressed")==="true",color:validColor($("title-color").value),imageHeading:$("image-heading").checked});
 const title=()=>reportTitle(name.value,$("date").value,dateOption.checked);
 const refresh=()=>{
  const t=$("title"),s=style();
  let value="";try{value=title();}catch{}
  t.textContent=value||"Enter report name";
  t.style.fontWeight=s.bold?"700":"400";t.style.fontStyle=s.italic?"italic":"normal";
  t.style.textDecoration=[s.underline?"underline":"",s.strike?"line-through":""].filter(Boolean).join(" ")||"none";
  t.style.color=s.imageHeading?s.color:"";
  $("title-format-note").textContent=s.imageHeading?"Color will appear on the heading within the sent pivot image.":"Chat title uses supported text formatting.";
  return value;
 };
 const changed=()=>{refresh();onChange();};
 name.addEventListener("input",changed);dateOption.addEventListener("change",changed);
 for(const id of ["title-bold","title-italic","title-underline","title-strike"]){const el=$(id);el.addEventListener("click",()=>{el.setAttribute("aria-pressed",String(el.getAttribute("aria-pressed")!=="true"));changed();});}
 $("title-color").addEventListener("input",()=>{$("image-heading").checked=true;changed();});
 $("image-heading").addEventListener("change",changed);
 return {title,style,refresh,setDisabled(disabled){for(const id of fields)$(id).disabled=disabled;},valid(){try{title();return true;}catch{return false;}}};
}
export async function addImageHeading(image,name,style){
 if(!style.imageHeading)return image; // Default report image is byte-for-byte unchanged.
 const bitmap=await createImageBitmap(image);
 try{
  const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d");
  if(!ctx)throw new Error("Could not render the report heading.");
  const fontSize=Math.min(34,Math.max(20,Math.round(bitmap.width/30)));
  const font=(style.italic?"italic ":"")+(style.bold?"bold ":"")+fontSize+"px Calibri, Arial, sans-serif";
  ctx.font=font;
  const maxWidth=Math.max(320,bitmap.width)-32,lines=[];let line="";
  for(const word of name.split(" ")){
   const candidate=line?line+" "+word:word;
   if(line&&ctx.measureText(candidate).width>maxWidth){lines.push(line);line=word;}else line=candidate;
  }
  if(line)lines.push(line);
  const headingHeight=lines.length*(fontSize+12)+24;
  canvas.width=Math.max(320,bitmap.width);canvas.height=bitmap.height+headingHeight;
  ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.font=font;ctx.fillStyle=validColor(style.color);ctx.textBaseline="middle";
  lines.forEach((line,i)=>{
   const y=20+fontSize/2+i*(fontSize+12);ctx.fillText(line,16,y,maxWidth);
   const width=Math.min(maxWidth,ctx.measureText(line).width);
   if(style.underline||style.strike){ctx.strokeStyle=ctx.fillStyle;ctx.lineWidth=2;for(const dy of [style.underline?fontSize*.45:null,style.strike?0:null].filter(v=>v!==null)){ctx.beginPath();ctx.moveTo(16,y+dy);ctx.lineTo(16+width,y+dy);ctx.stroke();}}
  });
  ctx.drawImage(bitmap,0,headingHeight);
  return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Could not create the heading image.")),"image/png"));
 }finally{bitmap.close();}
}
