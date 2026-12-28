const ROOT="https://chat.googleapis.com";
export const SCOPES=["https://www.googleapis.com/auth/chat.spaces.readonly","https://www.googleapis.com/auth/chat.messages.create"];
export const validSpace=space=>/^spaces\/[A-Za-z0-9_-]+$/.test(space||"");
export async function googleToken(interactive=false){
 const client=chrome.runtime.getManifest().oauth2?.client_id||"";
 if(client.startsWith("REPLACE_"))throw new Error("OAuth setup is required. Follow the extension README and replace the OAuth client ID in manifest.json, then reload the extension.");
 const auth=await chrome.identity.getAuthToken({interactive,scopes:SCOPES,enableGranularPermissions:true});
 const token=typeof auth==="string"?auth:auth?.token;
 if(!token)throw new Error("Google authorization required. Click Connect Google Account.");
 if(auth?.grantedScopes&&SCOPES.some(scope=>!auth.grantedScopes.includes(scope)))throw new Error("Both Google Chat permissions are required. Approve the missing permission or contact your Workspace administrator.");
 return token;
}
export async function chatRequest(token,url,options={}){
 const response=await fetch(url,{...options,headers:{...options.headers,Authorization:"Bearer "+token}});
 const raw=await response.text();let data={};try{data=JSON.parse(raw);}catch{}
 if(!response.ok){
  const detail=data.error?.message||response.statusText||"Request failed";
  throw new Error((response.status===403?"Google Chat access denied. Verify the company Workspace authorization and group membership. ":response.status===401?"Google authorization expired. Reconnect the correct account. ":"")+"("+response.status+") "+detail);
 }
 return data;
}
export async function listSpaces(token){
 const groups=[];let page="";
 do{
  const url=new URL(ROOT+"/v1/spaces");url.searchParams.set("pageSize","100");if(page)url.searchParams.set("pageToken",page);
  const result=await chatRequest(token,url);
  groups.push(...(result.spaces||[]).filter(s=>validSpace(s.name)&&["SPACE","GROUP_CHAT"].includes(s.spaceType||s.type)));
  page=result.nextPageToken||"";
 }while(page);
 return groups.map(s=>({name:s.name,label:s.displayName||s.name})).sort((a,b)=>a.label.localeCompare(b.label));
}
export function base64Blob(base64,mime){
 if(typeof base64!=="string"||!base64)throw new Error("Missing report attachment.");
 const chunks=[];for(let i=0;i<base64.length;i+=32768){const data=atob(base64.slice(i,i+32768));chunks.push(Uint8Array.from(data,c=>c.charCodeAt(0)));}
 return new Blob(chunks,{type:mime});
}
export async function uploadAttachment(token,space,filename,blob,onProgress){
 if(!validSpace(space))throw new Error("Choose a valid Google Chat group.");
 if(blob.size>200_000_000)throw new Error("Google Chat attachment exceeds 200 MB.");
 const boundary="agingsense_"+crypto.randomUUID();
 const body=new Blob(["--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n",JSON.stringify({filename}),"\r\n--"+boundary+"\r\nContent-Type: "+blob.type+"\r\n\r\n",blob,"\r\n--"+boundary+"--\r\n"]);
 const url=ROOT+"/upload/v1/"+space+"/attachments:upload?uploadType=multipart";
 const result=onProgress&&typeof XMLHttpRequest!=="undefined"?await new Promise((resolve,reject)=>{
  const xhr=new XMLHttpRequest();xhr.open("POST",url);xhr.timeout=600000;
  xhr.setRequestHeader("Authorization","Bearer "+token);
  xhr.setRequestHeader("Content-Type","multipart/related; boundary="+boundary);
  xhr.upload.onprogress=e=>{if(e.lengthComputable)onProgress(Math.min(100,Math.floor(e.loaded*100/e.total)));};
  xhr.onload=()=>{let data={};try{data=JSON.parse(xhr.responseText);}catch{}
   if(xhr.status>=200&&xhr.status<300)resolve(data);else reject(Object.assign(new Error("("+xhr.status+") "+(data.error?.message||xhr.statusText||"Upload failed")),{httpStatus:xhr.status}));
  };
  xhr.onerror=()=>reject(new Error("Network error during upload. Retry this report."));
  xhr.ontimeout=()=>reject(new Error("Upload timed out. Retry this report."));
  xhr.onabort=()=>reject(new Error("Upload cancelled. Retry this report."));
  xhr.send(body);
 }):await chatRequest(token,url,{method:"POST",headers:{"Content-Type":"multipart/related; boundary="+boundary},body});
 if(!result.attachmentDataRef?.resourceName&&!result.attachmentDataRef?.attachmentUploadToken)throw new Error("Google Chat did not confirm the file upload.");
 return {attachmentDataRef:result.attachmentDataRef};
}
export async function createAttachmentMessage(token,space,attachment,text,requestId,markupSyntax){
 if(!validSpace(space))throw new Error("Invalid group.");
 const url=new URL(ROOT+"/v1/"+space+"/messages");url.searchParams.set("requestId",requestId);
 const result=await chatRequest(token,url,{method:"POST",headers:{"Content-Type":"application/json; charset=UTF-8"},body:JSON.stringify({...(text?{text,...(markupSyntax?{markupSyntax}:{})}:{}),attachment:[attachment]})});
 if(!result.name)throw new Error("Google Chat did not confirm that the message was posted. Retry through this same report.");
 return result.name;
}
export async function sendReport({token,space,title,messageText,originalPivot=false,files,job,save,onProgress}){
 // Replace a legacy unsent decorated attachment, but retain the request ID and any already-posted message.
 if(originalPivot&&job.image.attachment&&!job.image.message&&!job.image.originalPivot){
  delete job.image.attachment;await save(job);
 }
 // Upload both first. Persist attachment references and stable per-message request IDs for safe retry.
 for(const key of ["image","excel"]){
  if(!job[key].attachment){
   onProgress("Uploading "+key+"…");
   let f=files[key];
   const upload=()=>uploadAttachment(token,space,f.name,f.blob,percent=>onProgress("Uploading "+key+": "+percent+"%"));
   try{job[key].attachment=await upload();}
   catch(e){
    // If Chat explicitly refuses ZIP, preserve the workflow by trying the original XLSX (within the size limit).
    if(!f.fallback||![400,413,415].includes(e.httpStatus))throw e;
    f=f.fallback;onProgress("ZIP rejected by Google Chat. Uploading original Excel…");job[key].attachment=await upload();
   }
   job[key].filename=f.name;if(key==="image"&&originalPivot)job.image.originalPivot=true;await save(job);
  }
 }
 for(const key of ["image","excel"]){
  if(!job[key].message){
   onProgress("Posting "+key+" to Google Chat…");
   job[key].message=await createAttachmentMessage(token,space,job[key].attachment,key==="image"?(messageText??"*"+title+"*"):"",job[key].requestId,key==="image"&&messageText!==undefined?"MARKUP_SYNTAX_MARKDOWN":undefined);await save(job);
  }
 }
 return job;
}
