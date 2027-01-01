import {addFloatActions} from './compare.mjs';
import {selectionClipboard,writeTableClipboard} from './clipboard.mjs';
import {hydrateText} from './vendor/text-blocks.mjs';
// Expensive renderers are mounted only in the focused reading drawer.
let engine,sequence=0;
const cache=new Map();
const diagramFont='TalkMapLato, "Microsoft YaHei", "Noto Sans SC", sans-serif';
async function mermaid(){
  if(!engine)engine=import('./vendor/mermaid/mermaid.esm.min.mjs').then(({default:m})=>{m.initialize({startOnLoad:false,securityLevel:'strict',theme:'neutral',suppressErrorRendering:true,maxTextSize:40000,maxEdges:300,htmlLabels:false,flowchart:{htmlLabels:false,useMaxWidth:false,wrappingWidth:260,padding:20,diagramPadding:24},fontFamily:diagramFont,themeVariables:{fontFamily:diagramFont,fontSize:'16px'}});return m;}).catch(e=>{engine=null;throw e;});
  return engine;
}
// Keep the complete measured graph, including labels beyond Mermaid's initial
// viewBox. Scroll at its natural size rather than squeezing every label to fit.
function sizeDiagram(svg){
  if(!svg)return;const view=svg.viewBox.baseVal;
  try{const b=svg.getBBox(),pad=16,x=Math.min(view.x,b.x-pad),y=Math.min(view.y,b.y-pad),right=Math.max(view.x+view.width,b.x+b.width+pad),bottom=Math.max(view.y+view.height,b.y+b.height+pad);svg.setAttribute('viewBox',[x,y,right-x,bottom-y].join(' '));}catch{/* Keep the native viewBox when a diagram has no measurable graphics. */}
  const bounds=svg.viewBox.baseVal;if(bounds.width>0&&bounds.height>0){svg.style.width=Math.ceil(bounds.width)+'px';svg.style.height=Math.ceil(bounds.height)+'px';svg.style.maxWidth='none';}
}
export function setupDetailRich({root,onCopy,onLayout}){
  let queue=Promise.resolve();
  const observer=new IntersectionObserver(entries=>{for(const {target,isIntersecting} of entries){if(!isIntersecting)continue;observer.unobserve(target);queue=queue.then(async()=>{
    if(!target.isConnected)return;const source=target.dataset.mermaidSource,status=target.querySelector('[role=status]');
    try{await Promise.all([document.fonts.load('16px TalkMapLato'),document.fonts.load('700 16px TalkMapLato')]);if(!target.isConnected)return;let svg=cache.get(source);if(!svg){const m=await mermaid();({svg}=await m.render('talk-diagram-'+(++sequence),source));cache.set(source,svg);if(cache.size>20)cache.delete(cache.keys().next().value);}
      if(!target.isConnected)return;const mount=target.querySelector('.diagram-render');mount.innerHTML=svg;sizeDiagram(mount.querySelector('svg'));mount.tabIndex=0;mount.setAttribute('role','region');mount.setAttribute('aria-label','流程图，可横向滚动查看完整内容');let hint=target.querySelector('.diagram-hint');if(!hint){hint=document.createElement('small');hint.className='diagram-hint';hint.textContent='宽图可左右滚动查看，文字保持原尺寸';mount.after(hint);}hint.hidden=mount.scrollWidth<=mount.clientWidth;status.hidden=true;target.dataset.rendered='true';onLayout?.();
    }catch{if(target.isConnected){status.textContent='图表语法无法渲染，可展开查看源码。';target.querySelector('details').open=true;}}
  });}}, {root,rootMargin:'200px'});
  function hydrate(){observer.disconnect();root.querySelectorAll('[data-mermaid-source]:not([data-rendered])').forEach(el=>observer.observe(el));
    hydrateText(root,onCopy);
    for(const table of root.querySelectorAll('table')){if(table.closest('.table-copy-wrap'))continue;const wrapper=document.createElement('div');wrapper.className='table-copy-wrap';const button=document.createElement('button');button.type='button';button.dataset.copyTable='';button.setAttribute('aria-label','复制表格');button.title='复制为表格，保留行列与单元格格式';table.before(wrapper);wrapper.append(button,table);
      if(table.closest('.message.assistant')){
        const pin=document.createElement('button');pin.type='button';pin.dataset.parkTable='';
        pin.setAttribute('aria-label','将表格移至顶栏');pin.title='将表格移至顶栏，可再拖到画布';
        button.before(pin);
      }}
    addFloatActions(root);
  }
  root.addEventListener('click',async event=>{const tableButton=event.target.closest('[data-copy-table]');if(tableButton){try{await writeTableClipboard(tableButton.parentElement.querySelector('table'));onCopy?.('已复制表格，可直接粘贴到 Word / WPS');}catch(e){onCopy?.(e.message);}return;}const button=event.target.closest('[data-copy-latex]');if(!button)return;try{await navigator.clipboard.writeText(button.closest('[data-latex]').dataset.latex);onCopy?.('已复制 LaTeX 代码');}catch{onCopy?.('复制失败，请选中公式后复制');}});
  root.addEventListener('copy',event=>{const selection=window.getSelection();if(!selection?.rangeCount||selection.isCollapsed)return;const range=selection.getRangeAt(0);if(!root.contains(range.commonAncestorContainer))return;
    const payload=selectionClipboard(range);if(!payload)return;event.clipboardData.setData('text/plain',payload.text);event.clipboardData.setData('text/html',payload.html);event.preventDefault();
  });
  return {hydrate};
}
