const selector='.message.assistant .rich-text pre > code:only-child';
function action(name,label){
  const el=document.createElement('button');
  el.type='button';el.dataset[name]='';el.title=label;el.setAttribute('aria-label',label);
  return el;
}
function copyButton(text,onCopy){
  const button=action('copyText','复制文本');
  button.onclick=async()=>{
    try{await navigator.clipboard.writeText(text());onCopy?.('已复制文本');}
    catch{onCopy?.('复制失败，请选中文字后复制');}
  };
  return button;
}
export function hydrateText(root,onCopy){
  for(const code of root.querySelectorAll(selector)){
    if(code.closest('.mermaid-preview,.document-mode,.text-block-wrap')||!code.textContent.trim())continue;
    const section=code.closest('.turn-detail[data-source-card][data-turn]');
    if(!section)continue;
    const pre=code.parentElement,wrap=document.createElement('div'),bar=document.createElement('div');
    wrap.className='text-block-wrap';bar.className='text-block-actions';
    const pin=action('parkText','将文本块移至顶栏');
    if(code.closest('.rich-text').querySelector('small.muted')){
      pin.disabled=true;pin.title='当前回答只显示节选，请先在客户端查看完整内容';
    }
    // No inline labels: quote offsets and copied code must not include controls.
    bar.append(pin,copyButton(()=>code.textContent,onCopy));
    pre.before(wrap);wrap.append(bar,pre);
  }
}
export function setupTextBlocks({project,api,refresh,open,lookup,notify}){
  document.addEventListener('click',async e=>{
    const source=e.target.closest('[data-text-source]');
    if(source){
      try{
        const id=source.dataset.textSource,scope=project();
        if(!lookup(id))throw Error('暂时找不到来源卡片，请先加载原对话');
        await open(id);
        if(scope!==project())return;
        const turn=[...document.querySelectorAll('.turn-detail[data-turn]')].find(t=>
          t.dataset.sourceCard===id&&t.dataset.turn===source.dataset.turnId&&t.getClientRects().length);
        const block=turn?.querySelectorAll('.text-block-wrap')[Number(source.dataset.blockIndex)];
        if(block)block.scrollIntoView({block:'center',inline:'nearest'});
      }catch(error){notify(error.message);}
      return;
    }
    const pin=e.target.closest('[data-park-text]');
    if(!pin||pin.disabled)return;
    const wrap=pin.closest('.text-block-wrap'),section=wrap?.closest('.turn-detail');
    if(!section)return;
    const scope=project(),{sourceCard:cardId,turn:turnId}=section.dataset;
    const text=wrap.querySelector('pre > code').textContent;
    const index=[...section.querySelectorAll('[data-park-text]')].indexOf(pin);
    pin.disabled=true;
    try{
      if(new Blob([text]).size>1048576)throw Error('文本块超过 1 MiB，请拆分后添加');
      const {id}=await api('parkText',{text,cardId,turnId,index,title:lookup(cardId)?.title},scope);
      if(project()!==scope)return;
      await refresh();
      if(project()!==scope)return;
      const tab=[...document.querySelectorAll('[data-left-reader]')].find(b=>b.dataset.leftReader===id);
      tab?.scrollIntoView({block:'nearest',inline:'nearest'});
      notify(tab?'文本已移至顶栏，可拖到画布':'文本已保存，等待同步顶栏');
    }catch(error){notify(error.message);}
    finally{pin.disabled=false;}
  });
}
export function showTextBlock(slot,c,text,notify){
  const pre=document.createElement('pre'),code=document.createElement('code');
  pre.className='text-block-paper';pre.tabIndex=0;code.textContent=text;pre.append(code);
  const bar=document.createElement('div');bar.className='text-block-actions text-block-origin';
  for(const item of c.textBlock?.sources||[]){
    const button=document.createElement('button');
    button.type='button';button.dataset.textSource=item.cardId;
    button.dataset.turnId=item.turnId;button.dataset.blockIndex=item.index;
    button.title=item.title+' · 第 '+(item.index+1)+' 个文本块';
    button.textContent='来源 ↗ '+item.title;bar.append(button);
  }
  bar.append(copyButton(()=>text,notify));
  slot.replaceChildren(bar,pre);
}
