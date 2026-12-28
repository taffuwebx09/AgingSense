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
export function createTitleEditor($,onChange){
 const name=$("report-name"),dateOption=$("include-date");
 const fields=["report-name","include-date","title-bold","title-italic","title-underline","title-strike"];
 const style=()=>({bold:$("title-bold").getAttribute("aria-pressed")==="true",italic:$("title-italic").getAttribute("aria-pressed")==="true",underline:$("title-underline").getAttribute("aria-pressed")==="true",strike:$("title-strike").getAttribute("aria-pressed")==="true"});
 const title=()=>reportTitle(name.value,$("date").value,dateOption.checked);
 const refresh=()=>{
  const t=$("title"),s=style();
  let value="";try{value=title();}catch{}
  t.textContent=value||"Enter report name";
  t.style.fontWeight=s.bold?"700":"400";t.style.fontStyle=s.italic?"italic":"normal";
  t.style.textDecoration=[s.underline?"underline":"",s.strike?"line-through":""].filter(Boolean).join(" ")||"none";
  return value;
 };
 const changed=()=>{refresh();onChange();};
 name.addEventListener("input",changed);dateOption.addEventListener("change",changed);
 for(const id of ["title-bold","title-italic","title-underline","title-strike"]){const el=$(id);el.addEventListener("click",()=>{el.setAttribute("aria-pressed",String(el.getAttribute("aria-pressed")!=="true"));changed();});}
 return {title,style,refresh,setDisabled(disabled){for(const id of fields)$(id).disabled=disabled;},valid(){try{title();return true;}catch{return false;}}};
}
