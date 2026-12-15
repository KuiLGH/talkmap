const formulaSelector='.formula,[data-latex],.katex,math,mjx-container';
// Count all text for existing note anchors, but never split or wrap math DOM.
export function annotationParts(root,start,end){
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),parts=[];let pos=0,node;
 while((node=walker.nextNode())){const next=pos+node.length;if(next>start&&pos<end&&!node.parentElement?.closest(formulaSelector))parts.push({node,from:Math.max(0,start-pos),to:Math.min(node.length,end-pos)});pos=next;}
 return parts;
}
export function annotationFormulas(root,start,end){
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),formulas=new Set();let pos=0,node;
 while((node=walker.nextNode())){const next=pos+node.length;if(next>start&&pos<end){let formula=node.parentElement?.closest(formulaSelector),outer;while(formula&&(outer=formula.parentElement?.closest(formulaSelector)))formula=outer;if(formula)formulas.add(formula);}pos=next;}return [...formulas];
}
export function annotationRange(root,range,{includeFormulas=false}={}){
 // Selection.toString() is rendered text and can omit KaTeX's hidden MathML.
 // Anchors and paint both use DOM text, so every offset must use Range text.
 const quote=range.toString();if(!quote.trim()||quote.length>4000)return null;
 const before=range.cloneRange();before.selectNodeContents(root);before.setEnd(range.startContainer,range.startOffset);const start=before.toString().length,text=root.textContent;
 if(!annotationParts(root,start,start+quote.length).some(p=>p.node.data.slice(p.from,p.to).trim())&&!(includeFormulas&&annotationFormulas(root,start,start+quote.length).length))return null;
 return {start,quote,prefix:text.slice(Math.max(0,start-40),start),suffix:text.slice(start+quote.length,start+quote.length+40)};
}
export function setupAnnotations({getContext,save,onError,onFollow,onBookmark}){
  const toolbar=document.createElement('div');toolbar.className='annotation-toolbar';toolbar.hidden=true;toolbar.setAttribute('role','toolbar');toolbar.setAttribute('aria-label','文字标注');
  toolbar.innerHTML='<button data-kind="highlight">高亮</button><button data-kind="highlight" data-include-formulas="true">含公式高亮</button><button data-kind="underline">下划线</button><button data-kind="bookmark">加书签</button>';document.body.append(toolbar);
  const glyphs={
    bookmark:'<path d="M6 20V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v15l-6-4-6 4Z"/>',
    pen:'<path d="m14 5 5 5M5 15 16.7 3.3a2.1 2.1 0 0 1 3 0l1 1a2.1 2.1 0 0 1 0 3L9 19l-6 2Z"/>',
    note:'<path d="M14 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M9 15l1-4 8-8a2.1 2.1 0 0 1 3 3l-8 8Z"/>',
    follow:'<path d="M6 7v10m0-3c8 0 12-2 12-7"/><circle cx="6" cy="5" r="2.3"/><circle cx="6" cy="19" r="2.3"/><circle cx="18" cy="5" r="2.3"/>',
    trash:'<path d="M3 6h18M9 6V3h6v3M5 6l1 13a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-13M10 10v7m4-7v7"/>',
    close:'<path d="M6 6l12 12M18 6 6 18"/>',
    check:'<path d="m4 12 5 5L20 6"/>'
  };
  const icon=key=>'<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">'+glyphs[key]+'</svg>';
  const popup=document.createElement('div');
  popup.className='annotation-popup';popup.hidden=true;popup.setAttribute('role','dialog');popup.setAttribute('aria-labelledby','excerpt-title');
  popup.innerHTML=`<div class="excerpt-head">
    <span class="excerpt-emblem">${icon('pen')}</span><strong id="excerpt-title"></strong>
    <button type="button" data-note-action="bookmark" title="将这句话加入书签">${icon('bookmark')}加书签</button>
    <button type="button" data-note-action="delete" title="删除标记和笔记" aria-label="删除标记和笔记">${icon('trash')}</button>
    <button type="button" data-note-action="cancel" title="关闭 · Esc" aria-label="关闭标注">${icon('close')}</button>
  </div>
  <blockquote></blockquote>
  <p class="excerpt-saved" hidden></p>
  <textarea aria-label="句子笔记" maxlength="6000" rows="4" placeholder="写下对这句话的理解…" hidden></textarea>
  <div class="excerpt-actions">
    <button type="button" data-note-action="note">${icon('note')}<span>记笔记</span></button>
    <button type="button" data-note-action="follow">${icon('follow')}<span>从这句追问</span></button>
    <button type="button" data-note-action="clear">取消高亮</button>
  </div>
  <div class="excerpt-edit" hidden>
    <small>Ctrl + Enter 保存</small>
    <button type="button" data-note-action="back">取消</button>
    <button type="button" data-note-action="save" hidden>${icon('check')}保存笔记</button>
  </div>
  <div class="excerpt-confirm" hidden>
    <small>删除标记和这条笔记？</small>
    <button type="button" data-note-action="back">保留</button>
    <button type="button" data-note-action="remove">删除</button>
  </div>`;
  document.body.append(popup);
  const btn=key=>popup.querySelector('[data-note-action="'+key+'"]');
  const area=popup.querySelector('textarea'),saved=popup.querySelector('.excerpt-saved');
  const drafts=new Map();
  function rememberDraft(){
    if(!editing||area.hidden)return;
    const {key,record}=editing;
    if(area.value===(record.note||''))drafts.delete(key);
    else drafts.set(key,area.value);
    if(drafts.size>12)drafts.delete(drafts.keys().next().value);
  }
  let pending=null,editing=null,paintSignature='',paintRoots=[];
  const scopes=()=>[...document.querySelectorAll('[data-reader-root] .message .rich-text')];
  const scopeKind=el=>el.closest('.message.user')?'question':'answer';
  function place(el,rect,anchor){
    const top=(parseFloat(getComputedStyle(document.body).getPropertyValue('--desktop-titlebar-height'))||0)+10;
    const height=el.offsetHeight,width=el.offsetWidth;
    const bounds=anchor?.closest('[data-reader-root]')?.getBoundingClientRect();
    let x=rect.left+Math.min(160,rect.width/2)-width/2;
    if(bounds&&bounds.width>=width+32)x=Math.max(bounds.left+16,Math.min(bounds.right-width-16,x));
    const below=innerHeight-rect.bottom-20,above=rect.top-top-10;
    const y=below>=height||below>=above?rect.bottom+10:rect.top-height-10;
    el.style.left=Math.max(10,Math.min(innerWidth-width-10,x))+'px';
    el.style.top=Math.max(top,Math.min(innerHeight-height-10,y))+'px';
  }
  function hide(){
    rememberDraft();toolbar.hidden=true;popup.hidden=true;pending=null;editing=null;
  }

  document.addEventListener('selectionchange',()=>{
    const selection=window.getSelection();if(!selection||selection.isCollapsed){toolbar.hidden=true;return;}
    const element=selection.anchorNode?.parentElement?.closest('[data-reader-root] .message .rich-text'),range=selection.getRangeAt(0);
    if(!element||!element.contains(range.startContainer)||!element.contains(range.endContainer)){toolbar.hidden=true;return;}
    const context=getContext(element);if(!context)return;const anchor=annotationRange(element,range,{includeFormulas:true});
    if(!anchor){toolbar.hidden=true;pending=null;return;}
    const prose=annotationParts(element,anchor.start,anchor.start+anchor.quote.length).some(p=>p.node.data.slice(p.from,p.to).trim());toolbar.querySelectorAll('[data-kind]:not([data-include-formulas])').forEach(b=>b.disabled=!prose);toolbar.querySelector('[data-include-formulas]').hidden=!annotationFormulas(element,anchor.start,anchor.start+anchor.quote.length).length;
    pending={element,range:range.cloneRange(),context,record:{id:crypto.randomUUID(),scope:scopeKind(element),...anchor,note:''},rect:range.getBoundingClientRect()};toolbar.hidden=false;place(toolbar,pending.rect,element);
  });
  toolbar.addEventListener('pointerdown',e=>e.preventDefault());
  async function commit(context,records){try{await save(context,records);paintSignature='';paint();return true;}catch(e){onError(e.message);return false;}}
  function showMode(mode){
    const {record,rect}=editing;
    const writing=mode==='edit',deleting=mode==='delete';
    popup.dataset.mode=mode;
    popup.querySelector('strong').textContent=writing?'句子笔记':deleting?'删除标记':
      record.kind==='underline'?'下划线摘录':record.kind==='plain'?'句子笔记':'高亮摘录';
    popup.querySelector('.excerpt-actions').hidden=mode!=='view';
    popup.querySelector('.excerpt-edit').hidden=!writing;
    popup.querySelector('.excerpt-confirm').hidden=!deleting;
    popup.querySelector('.excerpt-confirm small').textContent=record.note?'删除标记和笔记？':'删除这处标记？';
    btn('save').hidden=!writing;btn('delete').hidden=btn('bookmark').hidden=mode!=='view';
    btn('clear').hidden=record.kind==='plain';
    btn('clear').textContent=record.kind==='underline'?'取消下划线':'取消高亮';
    btn('follow').querySelector('span').textContent=record.branchThreadId?'查看追问':'从这句追问';
    btn('note').querySelector('span').textContent=record.note?'编辑笔记':'记笔记';
    saved.hidden=writing||!record.note;saved.textContent=record.note;
    area.hidden=!writing;popup.hidden=false;
    place(popup,rect,editing.anchor);
    (writing?area:deleting?btn('back'):btn('note')).focus({preventScroll:true});
  }
  function openEditor(context,record,anchor){
    hide();
    const key=context.key+':'+record.id;
    editing={context,record,anchor,rect:anchor.getBoundingClientRect(),key};
    popup.querySelector('blockquote').textContent=record.quote;
    area.readOnly=false;area.value=drafts.get(key)??record.note??'';
    showMode(drafts.has(key)?'edit':'view');
  }
  toolbar.addEventListener('click',async e=>{const button=e.target.closest('[data-kind]'),kind=button?.dataset.kind;if(!kind||button.disabled||!pending)return;const snapshot=pending;if(kind==='bookmark'){toolbar.hidden=true;pending=null;onBookmark(snapshot.element,snapshot.range);window.getSelection()?.removeAllRanges();return;}const record={...snapshot.record,kind,...(button.dataset.includeFormulas==='true'?{includeFormulas:true}:{})};toolbar.hidden=true;window.getSelection()?.removeAllRanges();await commit(snapshot.context,[...snapshot.context.annotations,record]);});
  popup.addEventListener('click',async e=>{
    const action=e.target.closest('[data-note-action]')?.dataset.noteAction;
    if(!action||!editing||editing.busy)return;
    const session=editing,{context,record,key}=session;
    if(action==='cancel')return hide();
    if(action==='back'){
      drafts.delete(key);area.value=record.note||'';return showMode('view');
    }
    if(action==='note')return showMode('edit');
    if(action==='delete')return showMode('delete');
    if(action==='bookmark'){
      const scope=session.anchor.closest('.rich-text');
      const first=scope?.querySelector('[data-annotation-id="'+CSS.escape(record.id)+'"]');
      if(!first){hide();return onError('原文已更新，请重新点击标注');}
      const range=new Range();range.selectNodeContents(first);
      hide();await onBookmark(first,range,record.quote);
      return;
    }
    if(action==='follow'){
      hide();
      try{await onFollow(context,record);}catch(error){onError(error.message);}
      return;
    }
    const records=context.annotations.filter(a=>a.id!==record.id);
    if(action==='clear'){
      // Keep a note/link anchor only when there is still something attached.
      if(record.note?.trim()||record.branchThreadId)records.push({...record,kind:'plain'});
      window.getSelection()?.removeAllRanges();
    }else if(action!=='remove')records.push({...record,note:area.value});
    session.busy=true;area.readOnly=true;
    const ok=await commit(context,records);
    session.busy=false;
    if(ok)drafts.delete(key);
    if(editing===session){
      area.readOnly=false;
      if(ok){area.hidden=true;hide();}
    }
  });
  area.addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.isComposing){
      e.preventDefault();e.stopPropagation();btn('save').click();
    }
  });
  document.addEventListener('keydown',e=>{
    if(e.isComposing)return;
    if(e.key==='Escape'&&!popup.hidden){
      e.stopImmediatePropagation();e.preventDefault();
      if(popup.dataset.mode==='delete')showMode('view');else hide();
    }else if(e.key==='Enter'&&e.target.matches?.('mark[data-annotation-id]')){
      e.preventDefault();e.target.click();
    }
  },true);
  document.addEventListener('pointerdown',e=>{
    if(editing&&!popup.contains(e.target))hide();
  },true);
  document.addEventListener('scroll',e=>{
    if(editing&&popup.dataset.mode==='view'&&e.target===editing.anchor.closest('[data-reader-root]'))hide();
  },true);
  window.addEventListener('resize',()=>{
    if(editing)place(popup,editing.rect=editing.anchor.getBoundingClientRect(),editing.anchor);
    if(pending&&!toolbar.hidden)place(toolbar,pending.rect,pending.element);
  });
  document.addEventListener('click',async e=>{const mark=e.target.closest('[data-annotation-id]');if(!mark)return;e.preventDefault();e.stopPropagation();const context=getContext(mark.closest('.rich-text')),record=context?.annotations.find(a=>a.id===mark.dataset.annotationId);if(record?.branchThreadId)try{await onFollow(context,record);}catch(e){onError(e.message);}else if(record)openEditor(context,record,mark);});
  document.addEventListener('contextmenu',e=>{const mark=e.target.closest('[data-annotation-id]');if(!mark)return;e.preventDefault();const context=getContext(mark.closest('.rich-text')),record=context?.annotations.find(a=>a.id===mark.dataset.annotationId);if(record)openEditor(context,record,mark);});

  function paint(){
    const regions=scopes(),contexts=regions.map(root=>getContext(root)),signature=JSON.stringify(regions.map((r,i)=>[contexts[i]?.key,contexts[i]?.annotations,r.textContent]));if(signature===paintSignature&&regions.length===paintRoots.length&&regions.every((root,i)=>root===paintRoots[i]))return;paintSignature=signature;paintRoots=regions;
    for(const [index,root] of regions.entries()){const context=contexts[index];for(const mark of [...root.querySelectorAll('[data-annotation-id]')].reverse())if(mark.tagName==='MARK')mark.replaceWith(...mark.childNodes);else{delete mark.dataset.annotationId;mark.classList.remove('annotation-formula-highlight');}root.normalize();if(!context)continue;const text=root.textContent;
      for(const a of context.annotations.filter(a=>a.scope===scopeKind(root))){if(a.kind==='plain'&&!a.note?.trim()&&!a.branchThreadId)continue;let start=a.start;if(text.slice(start,start+a.quote.length)!==a.quote){const matches=[];let from=0;while(from<text.length){const at=text.indexOf(a.quote,from);if(at<0)break;matches.push(at);from=at+a.quote.length;}start=matches.find(at=>(!a.prefix||text.slice(Math.max(0,at-a.prefix.length),at)===a.prefix)&&(!a.suffix||text.slice(at+a.quote.length,at+a.quote.length+a.suffix.length)===a.suffix))??(matches.length===1?matches[0]:-1);}if(start<0)continue;
        const end=start+a.quote.length,parts=annotationParts(root,start,end);
        if(a.includeFormulas&&['highlight','note','plain'].includes(a.kind))for(const formula of annotationFormulas(root,start,end)){if(a.kind!=='plain')formula.classList.add('annotation-formula-highlight');formula.dataset.annotationId=a.id;}
        for(const part of parts.reverse()){let selected=part.node;if(part.to<selected.length)selected.splitText(part.to);if(part.from)selected=selected.splitText(part.from);const mark=document.createElement('mark');mark.className='annotation-mark annotation-'+a.kind;mark.dataset.annotationId=a.id;mark.tabIndex=0;mark.title=recordTitle(a);selected.replaceWith(mark);mark.append(selected);}
      }
    }
  }
  return {paint,hide};
}
function recordTitle(a){return a.branchThreadId?'点击查看追问；右键编辑或取消高亮':a.note||'点击编辑标注或从这句追问';}
