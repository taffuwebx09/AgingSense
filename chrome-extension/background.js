const allowed=url=>{try{return ["https://agingsense.vercel.app","http://127.0.0.1:4317"].includes(new URL(url).origin);}catch{return false;}};
chrome.action.onClicked.addListener(tab=>{
 const source=allowed(tab.url)&&Number.isInteger(tab.id)?"?source="+tab.id:"";
 chrome.tabs.create({url:chrome.runtime.getURL("sender.html"+source)});
});
chrome.runtime.onMessage.addListener((msg,sender)=>{
 if(msg?.type==="AGINGSENSE_OPEN_SENDER"&&allowed(sender.url)&&Number.isInteger(sender.tab?.id)){
  chrome.tabs.create({url:chrome.runtime.getURL("sender.html?source="+sender.tab.id)});
 }
});
