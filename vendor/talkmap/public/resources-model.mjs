export function answerSignature(c){
  if(c.kind||c.loading||c.pending||c.unavailable||c.status!=='completed'||!c.turnId)return null;
  if(!c.answer?.trim()&&!c.processes?.some(p=>p.type==='imageGeneration'&&p.status==='completed'))return null;
  // Prefer a durable answer item id. Live text and the shorter history preview differ.
  return c.answerId?'item:'+c.answerId:'turn:'+c.turnId;
}
export function alreadyRead(c,saved){
  if(!saved)return false;
  const signature=answerSignature(c);
  return signature===saved||saved.startsWith('answer:'+c.turnId+':')||saved==='turn:'+c.turnId||
    (!c.answerId&&saved.startsWith('item:'));
}
export function canMergeCards(source,target){
  const ready=c=>c&&!c.draft&&!c.kind&&c.turnId&&!c.loading&&!c.unavailable&&!c.pending&&['completed','failed','interrupted'].includes(c.status);
  return !!(ready(source)&&ready(target)&&source.threadId!==target.threadId);
}
export function mergeDraftSources(source,target){
  if(!canMergeCards(source,target))return null;
  return {mergeSources:[{id:source.threadId,turnId:source.turnId},{id:target.threadId,turnId:target.turnId}],sourceTitles:[source.title,target.title],mergeLink:{from:source.id,to:target.id}};
}
export function documentKind(c){
  const ext=String(c.file?.name||c.title||'').split('.').at(-1).toLowerCase();
  return {pdf:{label:'PDF',unit:' 页',format:'pdf'},pptx:{label:'PPT',unit:' 张',format:'slides'},docx:{label:'Word',unit:' 段',format:'word'},xlsx:{label:'Excel',unit:' 段',format:'sheet'}}[ext]||{label:c.file?.isImage?'图片':ext.toUpperCase().slice(0,8)||'资料',unit:' 段',format:c.file?.isImage?'image':'text'};
}
export const clampZoom=value=>Math.max(.5,Math.min(2.5,Math.round((Number(value)||1)*100)/100));
export function readerState(saved,fallback,count){
  const page=Math.max(0,Math.min(count-1,Number.isInteger(saved?.page)?saved.page:Number(fallback)||0)),positions={};
  for(const [key,value] of Object.entries(saved?.positions||{}).slice(-100)){if(/^\d+$/.test(key)&&value&&Number.isFinite(value.top)&&Number.isFinite(value.left))positions[key]={top:Math.max(0,Math.min(1e7,value.top)),left:Math.max(0,Math.min(1e6,value.left))};}
  return {page,zoom:clampZoom(saved?.zoom),positions};
}
const escapeFile=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function fileCardMarkup(c){
  if(c.kind==='website')return '<div class="resource-cover"><span class="resource-cover-symbol">↗</span></div><p class="resource-excerpt">'+escapeFile(c.url)+'</p><div class="resource-meta">网页 · 点击阅读</div>';
  const kind=documentKind(c),url=/^\/api\/document-cover\/[a-f0-9-]{36}$/i.test(c.coverUrl||'')?c.coverUrl:null;
  return '<div class="resource-cover '+kind.format+'">'+(url?'<img src="'+escapeFile(url)+'" alt="资料封面" loading="lazy" decoding="async" draggable="false">':'<span class="resource-cover-symbol">▤</span>')+'</div><p class="resource-excerpt">'+escapeFile((c.summary||'').replace(/\s+/g,' ').slice(0,110))+'</p><div class="resource-meta"><span class="resource-type">'+kind.label+'</span><span>'+(c.pageCount?c.pageCount+kind.unit+' · ':'')+Math.max(1,Math.round((c.file?.size||0)/1024))+' KB</span></div>';
}
export function resourceCards(documents=[],views={},images=[]){return [...documents,...images].filter(d=>d.canvas!==false&&!views[d.id]?.hidden).map(d=>({...d,...views[d.id],id:d.id,threadId:d.id,threadTitle:d.title,title:views[d.id]?.title||d.title,turnId:null,width:views[d.id]?.width||360,height:views[d.id]?.height||320,answer:d.kind==='image'?'图片 · 点击阅读':(d.file?.name||d.title)+'\n\n文件阅读器 · 点击打开\n支持逐页阅读、划线与笔记',latest:true,status:'resource'}));}
export function projectResourceEdges(board,cards,edges){
  for(const e of board.edges||[]){
    if(!['link','file','next'].includes(e.kind)||e.kind==='next'&&(e.from!==e.to||!e.fromTurnId||!e.toTurnId||e.fromTurnId===e.toTurnId))continue;
    const a=e.fromTurnId?cards.find(c=>c.threadId===e.from&&c.turnId===e.fromTurnId):cards.findLast(c=>c.threadId===e.from),b=e.toTurnId?cards.find(c=>c.threadId===e.to&&c.turnId===e.toTurnId):cards.find(c=>c.threadId===e.to);
    if(a&&b&&!edges.some(v=>v.from===a.id&&v.to===b.id&&v.kind===e.kind))edges.push({...e,from:a.id,to:b.id});
  }
}
export function mergeEdgeIds(board,cards,edges,selected){
  const focused=cards.find(c=>c.id===selected),node=board.nodes.find(n=>n.id===focused?.threadId);if(!node?.mergeSources)return new Set();
  const sources=node.mergeSources.map(s=>cards.find(c=>c.threadId===s.id&&c.turnId===s.turnId)),b=sources.at(-1);if(sources.some(c=>!c))return new Set();
  const first=cards.find(c=>c.threadId===node.id);
  if(focused.id!==first?.id||node.mergeTurnId&&focused.turnId!==node.mergeTurnId)return new Set();
  return new Set(edges.filter(e=>(sources.slice(0,-1).some(a=>e.from===a.id)&&e.to===b.id)||(e.kind==='next'&&e.to===b.id)||(e.from===b.id&&e.to===first?.id)).map(e=>e.id));
}
