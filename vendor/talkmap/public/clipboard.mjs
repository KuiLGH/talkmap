import {escapeHTML,safeImage} from './renderer.mjs';

// TSV is the plain-text alternative to the rich table, never a stack of cells.
export function tableTSV(rows){return rows.map(row=>row.map(value=>String(value??'').replace(/[\t\r\n]+/g,' ').trim()).join('\t')).join('\n');}
const blocks=new Set(['P','DIV','SECTION','FIGURE','BLOCKQUOTE','PRE','LI','H1','H2','H3','H4','H5','H6']);
const allowed=new Set(['TABLE','THEAD','TBODY','TFOOT','TR','TD','TH','CAPTION','STRONG','EM','B','I','U','S','A','P','BR','CODE','PRE','BLOCKQUOTE','UL','OL','LI','SPAN','DIV','SUB','SUP','IMG','H1','H2','H3','H4','H5','H6']);
function plain(node){
  if(node.nodeType===3)return node.nodeValue||'';
  if(node.nodeType!==1&&node.nodeType!==11)return '';
  if(node.nodeName==='BR')return '\n';
  if(node.nodeName==='IMG')return node.getAttribute('alt')||'';
  if(node.nodeName==='TABLE')return '\n'+tableTSV([...node.rows].map(row=>[...row.cells].map(cell=>plainChildren(cell))))+'\n';
  const value=plainChildren(node);return blocks.has(node.nodeName)?'\n'+value+'\n':value;
}
const plainChildren=node=>[...node.childNodes].map(plain).join('');

function clean(fragment){
  fragment.querySelectorAll('[data-latex]').forEach(el=>el.replaceWith(document.createTextNode(el.dataset.latex)));
  fragment.querySelectorAll('button,script,style,iframe,svg,canvas,input,textarea,select').forEach(el=>el.remove());
  for(const el of [...fragment.querySelectorAll('*')]){
    if(!allowed.has(el.tagName)){el.replaceWith(...el.childNodes);continue;}
    const href=el.getAttribute('href'),src=el.getAttribute('src'),alt=el.getAttribute('alt'),colspan=el.getAttribute('colspan'),rowspan=el.getAttribute('rowspan'),start=el.getAttribute('start');
    [...el.attributes].forEach(a=>el.removeAttribute(a.name));
    if(el.tagName==='A'&&href){try{const url=new URL(href);if(['https:','http:','mailto:'].includes(url.protocol))el.setAttribute('href',url.href);}catch{}}
    if(el.tagName==='IMG'){const url=safeImage(src);if(!url){el.replaceWith(document.createTextNode(alt||''));continue;}el.setAttribute('src',url);el.setAttribute('alt',alt||'');}
    if(['TD','TH'].includes(el.tagName)){
      for(const [name,value] of [['colspan',colspan],['rowspan',rowspan]])if(/^[1-9]\d{0,2}$/.test(value||''))el.setAttribute(name,value);
      el.setAttribute('style','border:1px solid #b5b5b5;padding:8px 10px;vertical-align:top;text-align:left;'+(el.tagName==='TH'?'background-color:#f2f2f2;font-weight:bold;':''));
    }
    if(el.tagName==='TABLE'){el.setAttribute('border','1');el.setAttribute('cellpadding','8');el.setAttribute('cellspacing','0');el.setAttribute('style','border-collapse:collapse;font-family:Arial,sans-serif;font-size:11pt;color:#111;background-color:#fff;');}
    if(el.tagName==='OL'&&/^-?\d{1,6}$/.test(start||''))el.setAttribute('start',start);
  }
  return fragment;
}
export function fragmentClipboard(fragment){
  clean(fragment);const container=document.createElement('div');container.append(fragment);
  return {html:container.innerHTML,text:plainChildren(container).replace(/^\n+|\n+$/g,'').replace(/\n{3,}/g,'\n\n')};
}
export function tableClipboard(table){const fragment=document.createDocumentFragment();fragment.append(table.cloneNode(true));return fragmentClipboard(fragment);}
export function selectionClipboard(range){
  const ancestor=range.commonAncestorContainer.nodeType===1?range.commonAncestorContainer:range.commonAncestorContainer.parentElement,formula=ancestor.closest('[data-latex]');
  if(formula)return {text:formula.dataset.latex,html:escapeHTML(formula.dataset.latex)};
  let fragment=range.cloneContents(),parent=ancestor;
  // cloneContents omits its common ancestor: rebuild the table shell around rows.
  while(['TABLE','THEAD','TBODY','TFOOT','TR'].includes(parent?.tagName)){
    const wrapper=parent.cloneNode(false);wrapper.append(fragment);fragment=document.createDocumentFragment();fragment.append(wrapper);parent=parent.parentElement;
  }
  if(!fragment.querySelector('table,[data-latex]'))return null;
  return fragmentClipboard(fragment);
}
export async function writeTableClipboard(table){
  const payload=tableClipboard(table);
  try{
    if(!navigator.clipboard?.write||typeof ClipboardItem==='undefined')throw Error('Rich clipboard unavailable');
    await navigator.clipboard.write([new ClipboardItem({'text/html':new Blob([payload.html],{type:'text/html'}),'text/plain':new Blob([payload.text],{type:'text/plain'})})]);
  }catch{
    // Also works on hosts that only grant the browser's user-gesture copy command.
    const selection=window.getSelection(),ranges=Array.from({length:selection.rangeCount},(_,i)=>selection.getRangeAt(i).cloneRange()),range=document.createRange();range.selectNode(table);selection.removeAllRanges();selection.addRange(range);
    const listener=event=>{event.clipboardData.setData('text/html',payload.html);event.clipboardData.setData('text/plain',payload.text);event.preventDefault();};document.addEventListener('copy',listener);
    let copied=false;try{copied=document.execCommand('copy');}finally{document.removeEventListener('copy',listener);selection.removeAllRanges();for(const saved of ranges)selection.addRange(saved);}
    if(!copied)throw Error('复制失败，请选中表格后按 Ctrl+C');
  }
}
