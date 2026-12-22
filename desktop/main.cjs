const {app,BrowserWindow,Tray,Menu,shell,dialog}=require("electron");
const {spawn}=require("node:child_process");
const path=require("node:path");
const http=require("node:http");
let backend=null,tray=null,quitting=false;
const PORT=4317,URL="http://127.0.0.1:"+PORT;
function health(){return new Promise(resolve=>{const req=http.get(URL+"/api/health",res=>resolve(res.statusCode===200));req.on("error",()=>resolve(false));req.setTimeout(700,()=>{req.destroy();resolve(false);});});}
async function waitReady(){for(let i=0;i<60;i++){if(await health())return true;await new Promise(r=>setTimeout(r,500));}return false;}
async function startBackend(){if(await health())return;const serverPath=path.join(process.resourcesPath,"server","index.cjs");backend=spawn(process.execPath,[serverPath],{env:{...process.env,ELECTRON_RUN_AS_NODE:"1"},windowsHide:true,stdio:"ignore",detached:false});backend.on("exit",code=>{backend=null;if(!quitting&&code!==0)dialog.showErrorBox("AgingSense","Local processing service stopped unexpectedly.");});}
function makeTray(){tray=new Tray(path.join(process.resourcesPath,"app.ico"));tray.setToolTip("AgingSense");tray.setContextMenu(Menu.buildFromTemplate([{label:"Open AgingSense",click:()=>shell.openExternal(URL)},{type:"separator"},{label:"Exit AgingSense",click:()=>{quitting=true;if(backend)backend.kill();app.quit();}}]));}
app.whenReady().then(async()=>{try{await startBackend();const ready=await waitReady();if(!ready)throw new Error("Local service did not start. Restart AgingSense.");makeTray();await shell.openExternal(URL);}catch(e){dialog.showErrorBox("AgingSense startup failed",e.message);app.quit();}});
app.on("window-all-closed",()=>{});
app.on("before-quit",()=>{quitting=true;if(backend)backend.kill();if(tray)tray.destroy();});
app.on("second-instance",()=>shell.openExternal(URL));
