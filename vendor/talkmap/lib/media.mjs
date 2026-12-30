import {readFile,realpath,stat} from 'node:fs/promises';
import {isAbsolute,win32,join,relative} from 'node:path';
import {homedir} from 'node:os';
import {randomBytes} from 'node:crypto';

export function imageMime(bytes){
  if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'image/png';
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
  if(/^GIF8[79]a/.test(bytes.subarray(0,6).toString()))return 'image/gif';
  if(bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP')return 'image/webp';
  if(bytes.subarray(4,8).toString()==='ftyp'&&/^avif|avis$/.test(bytes.subarray(8,12).toString()))return 'image/avif';
  return null;
}
export function localImagePath(value){
  if(typeof value!=='string'||value.startsWith('\\\\')||value.startsWith('//'))return null;
  let path=value.trim().replace(/^<|>$/g,'');
  if(path.startsWith('file:')){try{const url=new URL(path);if(url.hostname&&url.hostname!=='localhost')return null;path=decodeURIComponent(url.pathname);if(/^\/[a-z]:\//i.test(path))path=path.slice(1);}catch{return null;}}
  else if(/%[0-9a-f]{2}/i.test(path)){
    try{path=decodeURIComponent(path);}catch{}
  }
  // Markdown paths emitted by Codex can have a leading slash before a Windows drive.
  path=path.replace(/^\/([a-z]:[\\/])/i,'$1');
  if(/^[\\/]{2}|[\0\r\n]/.test(path))return null;
  return (isAbsolute(path)||win32.isAbsolute(path))&&/\.(png|jpe?g|gif|webp|avif)$/i.test(path)?path:null;
}
export class MediaRegistry{
  constructor({visualizationRoot=join(homedir(),'.codex','visualizations')}={}){this.byPath=new Map();this.assets=new Map();this.visualizationRoot=visualizationRoot;this.visualizations=new Map();this.visualizationByPath=new Map();}
  async visualization(value){
    if(typeof value!=='string'||/^(?:\\\\|\/\/)/.test(value)||!isAbsolute(value)||! /\.html?$/i.test(value))return null;
    let full,root;try{[full,root]=await Promise.all([realpath(value),realpath(this.visualizationRoot)]);}catch{return null;}
    const inside=relative(root,full);if(!inside||inside==='..'||inside.startsWith('..\\')||inside.startsWith('../')||isAbsolute(inside))return null;
    const info=await stat(full);if(!info.isFile()||info.size>8*1024*1024)return null;
    if(this.visualizationByPath.has(full))return this.visualizationByPath.get(full);
    const id=randomBytes(24).toString('hex'),url='/visual/'+id;this.visualizations.set(id,full);this.visualizationByPath.set(full,url);return url;
  }
  async readVisualization(id){const path=this.visualizations.get(id);if(!path)return null;const checked=await this.visualization(path);if(!checked)return null;const bytes=await readFile(path);if(bytes.length>8*1024*1024)return null;
    return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>:root{color-scheme:light dark;--foreground:light-dark(#1a1c1f,#dfdfdf);--background:light-dark(#fff,#212121);--font-size-base:14px;--blue:#1677ff;--green:#22af48;--red:#ff334b;--orange:#f28c28;--yellow:#e5b021;--purple:#9460db;--pink:#e1539d;--teal:#139c96;--cyan:#0aa7cf;--gray:#888;--primary:var(--foreground);--primary-foreground:var(--background);--border:light-dark(#ebebeb,#454545);--border-strong:light-dark(#cdcdcd,#656565);--muted-foreground:light-dark(#828282,#aaa);--muted:light-dark(#f5f5f5,#353535);--secondary:var(--muted);--card:var(--background);--popover:var(--background);--input:var(--border-strong);--ring:var(--blue);--font-sans:system-ui,sans-serif;--font-size-small:12px;--font-size-normal:14px;--radius:8px;--radius-sm:6px;--radius-lg:12px;--radius-full:999px;--control-spacing:8px;--cursor-interaction:pointer;--viz-series-1:#3979cf;--viz-series-2:#d48724;--viz-series-3:#269677;--viz-series-4:#9c6bba}body{margin:0;padding:16px;box-sizing:border-box;font:14px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:var(--background);color:var(--foreground)}img,svg,canvas{max-width:100%}*{box-sizing:border-box}</style></head><body>'+bytes.toString('utf8')+'</body></html>';
  }
  async local(value){const path=localImagePath(value);if(!path)return null;let full;try{full=await realpath(path);}catch{return null;}if(this.byPath.has(full))return this.byPath.get(full);
    // Validate the image now; the route verifies again before returning bytes.
    const info=await stat(full);if(!info.isFile()||info.size>30*1024*1024)return null;const bytes=await readFile(full);if(!imageMime(bytes))return null;
    const id=randomBytes(24).toString('hex');const url='/media/'+id;this.assets.set(id,full);this.byPath.set(full,url);return url;
  }
  async resolve(value){if(typeof value!=='string')return null;if(/^https:\/\//i.test(value))return value;if(/^data:image\/(png|jpeg|gif|webp|avif);base64,[a-z0-9+/=\r\n]+$/i.test(value)&&value.length<12*1024*1024)return value;return this.local(value);}
  async read(id){const path=this.assets.get(id);if(!path)return null;const bytes=await readFile(path);const type=imageMime(bytes);if(!type||bytes.length>30*1024*1024)return null;return {bytes,type};}
  async prepare(turns){
    for(const turn of turns)for(const item of turn.items){
      item.imageMap={};item.visualizationMap={};const sources=new Set((item.images||[]).map(i=>i.source).filter(Boolean));
      for(const match of (item.text||'').matchAll(/visualize(\{[^\r\n]*?\})/g)){try{const path=JSON.parse(match[1]).path,url=await this.visualization(path);if(url)item.visualizationMap[path]=url;}catch{}}
      for(const match of (item.text||'').matchAll(/!\[[^\]]*\]\(\s*(?:<([^>]+)>|([^\n]+?))\s*\)/g))sources.add(match[1]||match[2]);
      for(const match of (item.text||'').matchAll(/^## [^\n]+?:\s*((?:[a-z]:[\\/]|\/)[^\r\n]+\.(?:png|jpe?g|gif|webp|avif))\s*$/gim))sources.add(match[1]);
      for(const source of sources){try{const url=await this.resolve(source);if(url)item.imageMap[source]=url;}catch{}}
      const attached=(item.images||[]).map(i=>({...i,url:item.imageMap[i.source]})).filter(i=>i.url);
      for(const source of sources){if(item.imageMap[source]&&!attached.some(i=>i.source===source)&&!item.text?.includes(']('+source+')'))attached.push({source,url:item.imageMap[source],alt:'聊天附件'});}
      item.images=attached;
    }return turns;
  }
}
