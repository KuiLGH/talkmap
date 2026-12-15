import {localReference,webReference,referenceLabel,citationPath} from './reference-links.mjs';
import {Marked} from './vendor/marked.mjs';
import katex from './vendor/katex/katex.mjs';
export const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function safeImage(value){
  if(typeof value!=='string')return null;
  if(/^\/media\/[a-f0-9]{48}$/.test(value))return value;
  if(/^\/api\/attachment\/[a-f0-9-]{36}$/.test(value))return value;
  if(/^data:image\/(png|jpeg|gif|webp|avif);base64,[a-z0-9+/=\r\n]+$/i.test(value)&&value.length<12*1024*1024)return value;
  try{const url=new URL(value);return url.protocol==='https:'?url.href:null;}catch{return null;}
}
export function attachmentHTML(images=[]){return images.filter(i=>safeImage(i.url)).map(i=>`<figure class="chat-image"><img src="${escapeHTML(safeImage(i.url))}" alt="${escapeHTML(i.alt||'聊天图片')}" loading="lazy" referrerpolicy="no-referrer" data-zoom-image><figcaption>${escapeHTML(i.alt||'图片 · 点击放大')}</figcaption></figure>`).join('');}
const matrixEnvironment=/^\\begin\{(pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|matrix|smallmatrix|aligned|align\*?|gathered|cases|array)\}/;
function rawMatrix(src){
  const first=matrixEnvironment.exec(src);if(first){const stack=[];for(const token of src.slice(0,64000).matchAll(/\\(begin|end)\{([^}]+)\}/g)){if(token[1]==='begin')stack.push(token[2]);else if(stack.pop()!==token[2])return;else if(!stack.length)return src.slice(0,token.index+token[0].length);}return;}
  if(!src.startsWith('\\boxed{'))return;let depth=1;for(let i=7;i<Math.min(src.length,64000);i++){if(src[i]==='\\'){i++;continue;}if(src[i]==='{')depth++;else if(src[i]==='}'&&!--depth){const tex=src.slice(0,i+1);if(/\\begin\{(?:[pbBvV]?matrix|smallmatrix|array|cases)\}/.test(tex))return tex;return;}}
}
function bracketMatrix(src){
  if(src[0]!=='[')return;let depth=1;
  for(let i=1;i<Math.min(src.length,64000);i++){if(src[i]==='\\'){i++;continue;}if(src[i]==='[')depth++;else if(src[i]===']'&&!--depth){const text=src.slice(1,i);if(src[i+1]==='('||src[i+1]==='[')return;if(/^\s*(?:[A-Za-z0-9(+\-]|\\(?:begin|boxed|left))/.test(text)&&/\\begin\{(?:[pbBvV]?matrix|smallmatrix|array|cases|aligned|gathered)\}/.test(text))return {raw:src.slice(0,i+1),text};return;}}
}
export function renderMarkdown(text,{imageMap={},visualizationMap={}}={}){
  const visual=token=>{let path;try{path=JSON.parse(token.text).path;}catch{}const url=visualizationMap[path];const valid=typeof path==='string'&&path.length<4096&&/^(?:[a-z]:[\\/]|\/(?!\/))/i.test(path)&&/\.html?$/i.test(path)&&(url===undefined||/^\/visual\/[a-f0-9]{48}$/.test(url));
    return valid?`<figure class="visualization-preview"><span class="visualization-loading" role="status">正在加载图表…</span><iframe data-visual-url="${escapeHTML(url||'')}" data-visual-path="${escapeHTML(path)}" title="交互图表预览" sandbox="allow-scripts" referrerpolicy="no-referrer" tabindex="-1"></iframe><button type="button" class="visualization-open" data-zoom-visual="${escapeHTML(url||'')}" data-visual-path="${escapeHTML(path)}" aria-label="放大查看图表"><span>点击放大查看 ↗</span></button><button type="button" class="visualization-retry" data-retry-visual hidden>重新加载</button></figure>`:'<span class="image-unavailable">图表暂时无法加载，请确认本机文件仍然存在。</span>';};
  const reference=(value,label)=>'<a class="resource-reference" href="'+escapeHTML(localReference(value)?'#resource':value)+'" data-resource-reference="'+escapeHTML(value)+'" data-resource-title="'+escapeHTML(label)+'" title="'+escapeHTML(value)+'">'+escapeHTML(label)+'</a>';
  const math=(tex,display)=>'<span class="formula'+(display?' formula-block':'')+'" data-latex="'+escapeHTML(tex.trim())+'">'+katex.renderToString(tex.trim(),{displayMode:display,throwOnError:false,trust:false,strict:'ignore',maxExpand:1000,maxSize:20,output:'htmlAndMathml'})+'</span>';
  const parser=new Marked({gfm:true,breaks:false,renderer:{
    code({text,lang}){const language=(lang||'').split(/\s/)[0];if(language==='mermaid'||!language&&/^\s*(?:flowchart|graph)\s+(?:TB|TD|BT|RL|LR)\b/.test(text))return '<figure class="mermaid-preview" data-mermaid-source="'+escapeHTML(text)+'"><p role="status">正在绘制图表…</p><div class="diagram-render"></div><details><summary>图表源码</summary><pre><code>'+escapeHTML(text)+'</code></pre></details></figure>';return '<pre><code'+(language?' class="language-'+escapeHTML(language)+'"':'')+'>'+escapeHTML(text)+'</code></pre>';},
    // Chat content is untrusted. Raw HTML is text, and every URL is checked.
    html({text}){return escapeHTML(text);},
    link({href,title,tokens}){const local=localReference(href),web=webReference(href),plain=tokens.map(t=>t.text||'').join(''),label=this.parser.parseInline(tokens);if(local)return reference(href,plain&&!/^(?:[a-z]:[\\/]|file:|\/(?!\/))/i.test(plain)?plain:referenceLabel(href));if(web)return reference(web,plain&&plain!==href?plain:referenceLabel(web));return /^mailto:[^\s]+$/i.test(href)?'<a href="'+escapeHTML(href)+'">'+label+'</a>':label;},
    image({href,text,title}){const url=safeImage(imageMap[href]||href);return url?`<img class="markdown-image" src="${escapeHTML(url)}" alt="${escapeHTML(text)}"${title?` title="${escapeHTML(title)}"`:''} loading="lazy" referrerpolicy="no-referrer" data-zoom-image>`:`<span class="image-unavailable">图片不可用：${escapeHTML(text||'本地图片')}</span>`;}
  }});
  parser.use({extensions:[
    {name:'fileCitation',level:'inline',start:src=>src.indexOf(':codex-file-citation{'),tokenizer(src){const m=/^:codex-file-citation\{[^}\r\n]{1,6000}\}/.exec(src),path=m&&citationPath(m[0]);if(path)return {type:'fileCitation',raw:m[0],path};},renderer:token=>reference(token.path,referenceLabel(token.path))},
    {name:'visualizationBlock',level:'block',start:src=>src.indexOf('visualize'),tokenizer(src){const m=/^visualize(\{[^\r\n]*?\})(?:\s*\n)?/.exec(src);if(m)return {type:'visualizationBlock',raw:m[0],text:m[1]};},renderer:visual},
    {name:'visualizationInline',level:'inline',start:src=>src.indexOf('visualize'),tokenizer(src){const m=/^visualize(\{[^\r\n]*?\})/.exec(src);if(m)return {type:'visualizationInline',raw:m[0],text:m[1]};},renderer:visual},
    {name:'matrixBlock',level:'block',tokenizer(src){const bare=bracketMatrix(src);if(bare)return {type:'matrixBlock',...bare};const tex=rawMatrix(src);if(tex)return {type:'matrixBlock',raw:tex,text:tex};},renderer:token=>math(token.text,true)},
    {name:'rawMatrixInline',level:'inline',start:src=>src.search(/\\(?:begin\{|boxed\{)/),tokenizer(src){const tex=rawMatrix(src);if(tex)return {type:'rawMatrixInline',raw:tex,text:tex};},renderer:token=>math(token.text,false)},
    {name:'displayMath',level:'block',start(src){const m=/\n {0,3}(?:\\\[|\$\$)/.exec(src);return m?m.index+1:undefined;},tokenizer(src){const match=/^(?:\\\[([\s\S]*?)\\\]|\$\$([\s\S]*?)\$\$)(?:\s*\n)?/.exec(src);if(match)return {type:'displayMath',raw:match[0],text:match[1]??match[2]};},renderer:token=>math(token.text,true)},
    {name:'inlineMath',level:'inline',start:src=>src.search(/\\\(|\\\[|\$\$|\$(?=\S)/),tokenizer(src){const match=/^\\\(([\s\S]*?)\\\)|^\\\[([\s\S]*?)\\\]|^\$\$([\s\S]*?)\$\$|^\$(?!\s)([^$\n]+?)\$(?!\d)/.exec(src);if(match)return {type:'inlineMath',raw:match[0],text:match[1]??match[2]??match[3]??match[4],display:match[2]!==undefined||match[3]!==undefined};},renderer:token=>math(token.text,token.display)},
    {name:'bracketMatrixInline',level:'inline',start:src=>src.indexOf('['),tokenizer(src){const token=bracketMatrix(src);if(token)return {type:'bracketMatrixInline',...token};},renderer:token=>math(token.text,true)}
  ]});
  return parser.parse(String(text??''));
}

// Canvas previews deliberately contain no images, frames, math engines or diagrams.
// Canvas previews stay text-only: escape first, then add a small fixed vocabulary of markup.
// The full Markdown, math, media and file renderers run in the reader only.
export function renderCardPreview(text){
  if (!text && text !== 0) return '';
  const plain = escapeHTML(String(text??'')
    .replace(/:codex-file-citation\{[^}\r\n]*\}/g,v=>{const p=citationPath(v);return p?referenceLabel(p):v;})
    .replace(/visualize[^\r\n]*?/g,'[交互图表 · 在详情中查看]')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g,'[图片 · $1]')
    .replace(/\x60{3}[\s\S]*?(?:\x60{3}|$)/g,'[代码 / 图表 · 在详情中查看]')
    .replace(/\[([^\]]+)\]\([^)]*\)/g,'$1'));
  return plain.split(/\r?\n(?:[ \t]*\r?\n)+/).map(block => {
    const lines = block.split(/\r?\n/).map(line => {
      const value = line.replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>')
        .replace(/(^|[\s（(])__([^_]+)__(?!\w)/g,'$1<strong>$2</strong>')
        .replace(/\x60([^\x60]+)\x60/g,'<span class="preview-code">$1</span>');
      if (/^#{1,6}\s/.test(value)) return '<strong class="preview-heading">'+value.replace(/^#{1,6}\s+/,'')+'</strong>';
      return value.replace(/^(\s*)[-*+]\s+/, '$1<span class="preview-bullet">•</span> ')
        .replace(/^(\s*)(\d+[.)])\s+/,'$1<span class="preview-number">$2</span> ')
        .replace(/^&gt;\s*(.+)$/,'<span class="preview-quote">$1</span>');
    });
    return '<div class="preview-paragraph">'+lines.join('<br>')+'</div>';
  }).join('');
}
