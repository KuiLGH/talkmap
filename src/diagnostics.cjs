const {appendFileSync,statSync,renameSync,mkdirSync}=require('node:fs');
const {join}=require('node:path');
// Bounded, local-only diagnostics. Call sites supply process counters, never URLs or chat text.
function createDiagnostics(directory,{limit=1024*1024}={}){
  mkdirSync(directory,{recursive:true});const path=join(directory,'desktop-health.jsonl');
  return function record(event,fields={}){try{let size=0;try{size=statSync(path).size;}catch{}if(size>=limit)renameSync(path,path+'.previous');appendFileSync(path,JSON.stringify({time:new Date().toISOString(),event,...fields})+'\n');}catch{/* Diagnostics must never prevent normal use. */}};
}
function isRemoteFrameRequest(details,origin){
  if(!['mainFrame','subFrame'].includes(details.resourceType))return false;
  try{return new URL(details.url).origin!==origin;}catch{return true;}
}
module.exports={createDiagnostics,isRemoteFrameRequest};
