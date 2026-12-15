const escapeHTML=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function setupFrameNavigation(tabs,{onFocus,colorOf}){
  const doc=tabs.ownerDocument,menu=doc.createElement('div');
  menu.id='region-child-views';menu.className='region-view-popover';menu.setAttribute('popover','manual');menu.setAttribute('role','dialog');doc.body.append(menu);
  let groups=[],opened=null,selected=null,isVisible=()=>true,lastTabs=null,lastMenu=null;
  const group=()=>groups.find(g=>g.root.id===opened);
  function expanded(){
    for(const button of tabs.querySelectorAll('[data-frame-children]')){
      const active=button.dataset.frameChildren===opened&&menu.matches(':popover-open');
      button.setAttribute('aria-expanded',String(active));
      button.setAttribute('aria-label',(active?'收起 ':'展开 ')+button.previousElementSibling.textContent+' 的子框');
    }
  }
  function close(){if(menu.matches(':popover-open'))menu.hidePopover();opened=null;expanded();}
  function position(){const button=[...tabs.querySelectorAll('[data-frame-children]')].find(b=>b.dataset.frameChildren===opened);if(!button)return close();const r=button.getBoundingClientRect(),view=doc.defaultView,width=Math.min(340,view.innerWidth-24);menu.style.width=width+'px';menu.style.left=Math.max(12,Math.min(r.right-width,view.innerWidth-width-12))+'px';menu.style.top=(r.bottom+6)+'px';menu.style.maxHeight=Math.max(100,view.innerHeight-r.bottom-18)+'px';}
  function menuContent(){const item=group();if(!item)return close();menu.setAttribute('aria-label',item.root.name+'的子框视角');
    const html='<div class="region-menu-caption">'+escapeHTML(item.root.name)+'</div>'+item.children.map(f=>'<button type="button" data-frame-focus="'+escapeHTML(f.id)+'" aria-pressed="'+(f.id===selected)+'" class="'+(isVisible(f)?'':'frame-view-muted')+'" style="--frame-color:'+colorOf(f.color)+';--frame-depth:'+Math.max(0,f.depth-1)+'"><span aria-hidden="true" class="region-menu-branch">↳</span><span>'+escapeHTML(f.name)+'</span>'+(f.id===selected?'<span aria-hidden="true" class="region-menu-check">✓</span>':'')+'</button>').join('');
    if(html!==lastMenu){menu.innerHTML=html;lastMenu=html;}
  }
  function open(id){if(opened===id&&menu.matches(':popover-open'))return close();close();opened=id;menuContent();if(!group()?.children.length)return close();position();menu.showPopover();expanded();(menu.querySelector('[aria-pressed="true"]')||menu.querySelector('button'))?.focus();}
  // Use a single dismissal path. Native light-dismiss would hide the menu on
  // pointerdown before the same trigger's click fires, opening it again.
  function dismissOutside(event){
    if(!opened||menu.contains(event.target))return;
    if(tabs.contains(event.target)&&event.target.closest('[data-frame-children]'))return;
    close();
  }
  doc.addEventListener('pointerdown',dismissOutside,true);
  doc.addEventListener('focusin',dismissOutside,true);
  doc.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||!opened)return;
    event.preventDefault();event.stopPropagation();
    const trigger=tabs.querySelector('[data-frame-children][aria-expanded="true"]');
    close();trigger?.focus({preventScroll:true});
  },true);
  menu.addEventListener('toggle',()=>{if(!menu.matches(':popover-open'))opened=null;expanded();});
  tabs.addEventListener('click',event=>{const toggle=event.target.closest('[data-frame-children]');if(toggle)return open(toggle.dataset.frameChildren);const button=event.target.closest('[data-frame-focus]');if(button){close();onFocus(button.dataset.frameFocus);}});
  tabs.addEventListener('keydown',event=>{const toggle=event.target.closest('[data-frame-children]');if(toggle&&event.key==='ArrowDown'){event.preventDefault();open(toggle.dataset.frameChildren);}});
  menu.addEventListener('click',event=>{const button=event.target.closest('[data-frame-focus]');if(!button)return;const id=button.dataset.frameFocus;close();onFocus(id);});
  menu.addEventListener('keydown',event=>{const buttons=[...menu.querySelectorAll('button')],index=buttons.indexOf(doc.activeElement);let next;if(event.key==='ArrowDown')next=(index+1)%buttons.length;else if(event.key==='ArrowUp')next=(index-1+buttons.length)%buttons.length;else if(event.key==='Home')next=0;else if(event.key==='End')next=buttons.length-1;else return;event.preventDefault();buttons[next]?.focus();});
  // A top-layer popover is not clipped by the horizontally scrolling toolbar.
  tabs.parentElement.addEventListener('scroll',close,{passive:true});doc.defaultView.addEventListener('resize',close);doc.getElementById('hide-topbar')?.addEventListener('click',close);doc.getElementById('scope-all')?.addEventListener('click',close);
  return {
    reset(){close();groups=[];lastTabs=lastMenu=null;tabs.replaceChildren();menu.replaceChildren();},
    render(hierarchy,active,visible){selected=active;isVisible=visible;groups=[];let current;
      for(const frame of hierarchy){if(!frame.parentId){current={root:frame,children:[]};groups.push(current);}else current?.children.push(frame);}
      const html=groups.map(({root,children})=>'<div class="region-tab-group" style="--frame-color:'+colorOf(root.color)+'"><button type="button" data-frame-focus="'+escapeHTML(root.id)+'" class="'+(isVisible(root)?'':'frame-view-muted')+'" aria-pressed="'+(root.id===selected)+'" title="'+escapeHTML(root.name)+(isVisible(root)?'':'（当前隐藏，点击切换）')+'">'+escapeHTML(root.name)+'</button>'+(children.length?'<button type="button" class="region-child-toggle" data-frame-children="'+escapeHTML(root.id)+'" aria-label="展开 '+escapeHTML(root.name)+' 的子框" aria-expanded="false" aria-controls="'+menu.id+'"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg></button>':'')+'</div>').join('');
      if(html!==lastTabs){tabs.innerHTML=html;lastTabs=html;}
      if(opened){if(!group()?.children.length)close();else{menuContent();position();}}expanded();
    }
  };
}
