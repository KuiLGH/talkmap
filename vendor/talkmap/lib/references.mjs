import {createHash} from 'node:crypto';
import {realpath,stat,readFile} from 'node:fs/promises';
import {basename,dirname} from 'node:path';
import {spawn} from 'node:child_process';
import {localReference,localReferences} from '../public/reference-links.mjs';
import {MAX_UPLOAD} from './uploads.mjs';
const key=value=>process.platform==='win32'?value.replace(/\\/g,'/').toLowerCase():value;
// Markdown links sometimes encode literal spaces in an absolute local path.
// Preserve an existing literal %20 name and never decode separators or other escapes.
async function realReferencePath(path){
  try{return await realpath(path);}
  catch(error){
    if(error.code!=='ENOENT'||!path.includes('%20'))throw error;
    return realpath(path.replace(/%20/g,' '));
  }
}
export class ReferenceRegistry{
  constructor(){this.projects=new Map();this.parsed=new Map();}
  prepare(projectId,turns){let set=this.projects.get(projectId);if(!set)this.projects.set(projectId,set=new Set());for(const t of turns)for(const i of t.items||[]){const hash=createHash('sha256').update(String(i.text||'')).digest('hex');let paths=this.parsed.get(hash);if(!paths){paths=localReferences(i.text);if(this.parsed.size>=256)this.parsed.delete(this.parsed.keys().next().value);this.parsed.set(hash,paths);}for(const p of paths){if(set.size>=5000)set.delete(set.values().next().value);set.add(key(p));}}}
  async read(projectId,value){const path=localReference(value);if(!path||!this.projects.get(projectId)?.has(key(path)))throw Error('该文件或文件夹尚未在当前项目的问答中引用，请重新打开来源问答');const full=await realReferencePath(path),s=await stat(full);if(s.isDirectory())return {kind:'directory',path:full,name:basename(full)};if(!s.isFile())throw Error('链接不是文件或文件夹');if(s.size>MAX_UPLOAD)throw Error('单个资料最多 20 MB');const bytes=await readFile(full);if(bytes.length>MAX_UPLOAD)throw Error('单个资料最多 20 MB');return {kind:'file',path:full,name:basename(full),bytes};}
}
export async function openDirectory(path,{launch=spawn,platform=process.platform}={}){
  const full=await realpath(path);if(!(await stat(full)).isDirectory())throw Error('文件夹已移动或不存在');
  const executable=platform==='win32'?'explorer.exe':platform==='darwin'?'open':'xdg-open';
  await new Promise((resolve,reject)=>{const child=launch(executable,[full],{shell:false,windowsHide:false,stdio:'ignore',detached:true});child.once('error',reject);child.once('spawn',()=>{child.unref();resolve();});});
}
export async function revealFile(path,{launch=spawn,platform=process.platform}={}){
  const full=await realpath(path),s=await stat(full);if(!s.isFile())throw Error('原文件已移动或不存在');
  // No shell command or user-supplied command line is evaluated.
  const executable=platform==='win32'?'explorer.exe':platform==='darwin'?'open':'xdg-open';
  const args=platform==='win32'?['/select,',full]:process.platform==='darwin'?['-R',full]:[dirname(full)];
  await new Promise((resolve,reject)=>{const child=launch(executable,args,{shell:false,windowsHide:true,stdio:'ignore',detached:true});child.once('error',reject);child.once('spawn',()=>{child.unref();resolve();});});
}
