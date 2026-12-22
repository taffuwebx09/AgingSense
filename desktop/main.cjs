const {app,BrowserWindow,Tray,Menu,shell,dialog}=require("electron");
const {spawn}=require("node:child_process");
const path=require("node:path");
const http=require("node:http");
let backend=null,tray=null,quitting=false;
const hasLock=app.requestSingleInstanceLock();
if(!hasLock)app.quit();
const PORT=4317,URL="http://127.0.0.1:"+PORT,FRONTEND_URL="https://agingsense.vercel.app/";
function health(){return new Promise(resolve=>{const req=http.get(URL+"/api/health",res=>resolve(res.statusCode===200));req.on("error",()=>resolve(false));req.setTimeout(700,()=>{req.destroy();resolve(false);});});}
async function waitReady(){for(let i=0;i<60;i++){if(await health())return true;await new Promise(r=>setTimeout(r,500));}return false;}
async function startBackend(){if(await health())return;const serverPath=path.join(app.getAppPath(),"server","index.cjs");backend=spawn(process.execPath,[serverPath],{env:{...process.env,ELECTRON_RUN_AS_NODE:"1"},windowsHide:true,stdio:"ignore",detached:false});backend.on("exit",code=>{backend=null;if(!quitting&&code!==0)dialog.showErrorBox("AgingSense","Local processing service stopped unexpectedly.");});}
function makeTray(){const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect x="1" y="1" width="30" height="30" rx="9" fill="#d98f75"/><path d="M8 23V9h4l4 6 4-6h4v14h-4v-8l-4 5-4-5v8z" fill="#fff"/></svg>`;const icon=require("electron").nativeImage.createFromDataURL("data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg));tray=new Tray(icon);tray.setToolTip("AgingSense");tray.setContextMenu(Menu.buildFromTemplate([{label:"Open AgingSense",click:()=>shell.openExternal(FRONTEND_URL)},{type:"separator"},{label:"Exit AgingSense",click:()=>{quitting=true;if(backend)backend.kill();app.quit();}}]));}
if(hasLock)app.whenReady().then(async()=>{try{await startBackend();const ready=await waitReady();if(!ready)throw new Error("Local service did not start. Restart AgingSense.");makeTray();await shell.openExternal(FRONTEND_URL);}catch(e){dialog.showErrorBox("AgingSense startup failed",e.message);app.quit();}});
app.on("window-all-closed",()=>{});
app.on("before-quit",()=>{quitting=true;if(backend)backend.kill();if(tray)tray.destroy();});
app.on("second-instance",()=>shell.openExternal(FRONTEND_URL));
