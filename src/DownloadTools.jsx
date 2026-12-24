import React from "react";

const RELEASES="https://github.com/taffuwebx09/AgingSense/releases/latest";
const DOWNLOAD_BASE=RELEASES+"/download/";
function ToolIcon({type}){
 return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{type==="windows"?<><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/></>:<><path d="M4 4h6v3a2 2 0 1 0 4 0V4h6v6h-3a2 2 0 1 0 0 4h3v6h-6v-3a2 2 0 1 0-4 0v3H4v-6h3a2 2 0 1 0 0-4H4z"/></>}</svg>;
}
export default function DownloadTools({connected,checking,chatReady,onCheck,compact=false}){
 return <section className={"panel wide download-tools"+(compact?" downloads-compact":"")} aria-labelledby="download-tools-title">
  <div className="panel-head download-tools-head"><div><h3 id="download-tools-title">Download Tools</h3><p>Install the Windows backend and Chrome extension to use AgingSense on this PC.</p></div><a className="text-button release-link" href={RELEASES} target="_blank" rel="noreferrer">Release details ↗</a></div>
  <div className="download-tool-grid">
   <article className="download-tool-card"><div className="download-tool-top"><span className="download-tool-icon windows"><ToolIcon type="windows"/></span><span className={"connection-mark "+(connected?"connected":"")}>{checking?"Checking…":connected?"Connected":"Required"}</span></div>
    <h4>Local Backend</h4><p>Windows installer · keeps reports and master data on your PC.</p><a className="primary-btn download-tool-button" href={DOWNLOAD_BASE+"AgingSense-Windows-Setup.exe"}><span aria-hidden="true">↓</span> Download Windows Setup</a>
    <ol><li>Download and run the setup file.</li><li>Open AgingSense using its desktop shortcut.</li></ol>
   </article>
   <article className="download-tool-card"><div className="download-tool-top"><span className="download-tool-icon extension"><ToolIcon type="extension"/></span><span className={"connection-mark "+(chatReady?"connected":"")}>{chatReady?"Detected":"For Google Chat"}</span></div>
    <h4>Chrome Extension</h4><p>Chat Sender · sends your report image and Excel file to Google Chat.</p><a className="primary-btn chat-send-btn download-tool-button" href={DOWNLOAD_BASE+"AgingSense-Chrome-Extension.zip"}><span aria-hidden="true">↓</span> Download Chrome Extension</a>
    <ol><li>Extract the ZIP and open <code>chrome://extensions</code>.</li><li>Enable Developer mode, choose Load unpacked, then select the extracted <code>chrome-extension</code> folder.</li><li>Connect Google and select your group in AgingSense Settings.</li></ol>
   </article>
  </div>
  <div className="download-connection"><div><strong>{checking?"Checking local backend…":connected?"Local backend connected":"Local backend not connected"}</strong><p>{connected?"You can continue processing reports.":"After installing or starting AgingSense, check the connection again."}</p></div><button type="button" className="secondary-btn" disabled={checking} onClick={onCheck}>{checking?"Checking…":"Check Connection"}</button></div>
 </section>;
}
