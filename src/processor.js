import * as XLSX from "xlsx";
export function downloadReports(result){
 const rows=result?.enriched||[];
 if(!rows.length)throw new Error("No Enriched Projection rows are available to download.");
 const wb=XLSX.utils.book_new();
 const ws=XLSX.utils.json_to_sheet(rows);
 ws["!cols"]=Object.keys(rows[0]||{}).map(k=>({wch:Math.max(12,Math.min(36,k.length+4))}));
 ws["!autofilter"]={ref:ws["!ref"]};
 ws["!freeze"]={xSplit:0,ySplit:1};
 XLSX.utils.book_append_sheet(wb,ws,"Enriched Projection");
 XLSX.writeFile(wb,"AgingSense_Enriched_Projection.xlsx");
}
