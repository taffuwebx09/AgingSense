import * as XLSX from "xlsx";
export function downloadReports(result){
 const rows=result?.enriched||[];
 if(!rows.length)throw new Error("No Enriched Projection rows are available to download.");
 const wb=XLSX.utils.book_new();
 const exportRows=rows.map(row=>{const copy={...row};if(Object.prototype.hasOwnProperty.call(copy,"PUT APP")){copy.Put_App=copy["PUT APP"];delete copy["PUT APP"];}for(const key of Object.keys(copy)){if(key.toLowerCase()==="waybill_number"){let value=String(copy[key]??"").replace(/,/g,"").trim();while(value&&[39,34,96,8216,8217,180].includes(value.charCodeAt(0)))value=value.slice(1);copy[key]=value;}}return copy;});
 const ws=XLSX.utils.json_to_sheet(exportRows);
 ws["!cols"]=Object.keys(rows[0]||{}).map(k=>({wch:Math.max(12,Math.min(36,k.length+4))}));
 ws["!autofilter"]={ref:ws["!ref"]};
 ws["!freeze"]={xSplit:0,ySplit:1};
 XLSX.utils.book_append_sheet(wb,ws,"Enriched Projection");
 XLSX.writeFile(wb,"AgingSense_Enriched_Projection.xlsx");
}
