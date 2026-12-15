import {Marked} from './vendor/marked.mjs';
// Shared by the untrusted Markdown renderer and the project-scoped file registry.
export function localReference(value){
  if(typeof value!=='string'||value.length>4096)return null;
  let path=value.trim().replace(/^<|>$/g,'');
  if(/^file:/i.test(path))try{const u=new URL(path);if(u.hostname&&u.hostname!=='localhost')return null;path=decodeURIComponent(u.pathname).replace(/^\/([a-z]:\/)/i,'$1');}catch{return null;}
  if(/^(?:\\\\|\/\/)/.test(path)||/[\x00-\x1f]/.test(path))return null;
  path=path.replace(/#(?:L\d+(?:C\d+)?(?:-L?\d+)?|page=\d+)$/i,'').replace(/:\d+(?::\d+)?$/,'');
  return /^(?:[a-z]:[\\/]|\/(?!\/))/i.test(path)?path:null;
}
export function webReference(value){try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:null;}catch{return null;}}
export function referenceLabel(value){const path=localReference(value);if(path)return path.replace(/\\/g,'/').split('/').at(-1)||'本地文件';const url=webReference(value);if(url){const u=new URL(url);let label=u.pathname.split('/').filter(Boolean).at(-1)||u.hostname;try{label=decodeURIComponent(label);}catch{}return label.length>80?label.slice(0,77)+'…':label;}return '文件';}
export function citationPath(raw){const m=/\bpath\s*=\s*"([^"\r\n]+)"/.exec(raw);return m&&localReference(m[1]);}
export function localReferences(text){
  const result=new Set();
  const parser=new Marked({gfm:true});
  parser.walkTokens(parser.lexer(String(text||'')),token=>{if(token.type==='link'){const p=localReference(token.href);if(p)result.add(p);}if(token.type==='text')for(const m of token.text.matchAll(/:codex-file-citation\{[^}\r\n]{1,6000}\}/g)){const p=citationPath(m[0]);if(p)result.add(p);}});
  return [...result];
}
