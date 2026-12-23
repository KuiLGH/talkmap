import {ByteCache} from './byte-cache.mjs';
import {spawn} from 'node:child_process';
import {access,readdir,readFile,writeFile,rename} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

let runtime;
async function python(config){
  if(runtime)return runtime;
  if(process.env.TALK_MAP_PYTHON){await access(process.env.TALK_MAP_PYTHON);return runtime=process.env.TALK_MAP_PYTHON;}
  try{const saved=JSON.parse(await readFile(config,'utf8'));if(saved.python){await access(saved.python);return runtime=saved.python;}}catch{}
  const root='C:/Program Files/WindowsApps';
  for(const name of (await readdir(root).catch(()=>[])).filter(n=>n.startsWith('OpenAI.CodexPrimaryRuntime.')).sort().reverse()){
    const path=join(root,name,'dependencies/python/python.exe');try{await access(path);return runtime=path;}catch{}
  }
  throw Error('找不到本机文档阅读运行环境');
}
export class DocumentPreview{
  constructor(uploads,{cacheLimit=64*1048576}={}){this.uploads=uploads;this.cache=new ByteCache(cacheLimit);this.running=new Map();this.metadataJobs=new Map();}
  async info(id,projectId){
    const file=await this.uploads.get(id,projectId),folder=dirname(file.path),path=join(folder,'reader-info-v2.json');
    if(this.metadataJobs.has(id))return this.metadataJobs.get(id);
    const job=(async()=>{
      try{const saved=JSON.parse(await readFile(path,'utf8'));if((! /\.html?$/i.test(file.path)||saved.format==='html')&&saved.version===3&&saved.count>0&&Array.isArray(saved.labels)){await access(join(folder,'reader-cover-v2.jpg'));return saved;}}catch{}
      const raw=await this.read(id,projectId);if(!raw.count||!raw.thumbnail)throw Error('文件没有可阅读内容');
      const {thumbnail,...info}=raw,bytes=Buffer.from(thumbnail,'base64');if(bytes.length>120000)throw Error('资料封面过大');
      const result={...info,version:3,coverUrl:'/api/document-cover/'+id};
      await writeFile(join(folder,'reader-cover-v2.jpg'),bytes);await writeFile(path+'.tmp',JSON.stringify(result));await rename(path+'.tmp',path);return result;
    })();this.metadataJobs.set(id,job);try{return await job;}finally{this.metadataJobs.delete(id);}
  }
  async cover(id,projectId){const file=await this.uploads.get(id,projectId);await this.info(id,projectId);return readFile(join(dirname(file.path),'reader-cover-v2.jpg'));}
  async read(id,projectId,page=null){
    const file=await this.uploads.get(id,projectId),key=id+':'+page;
    if(this.cache.has(key))return this.cache.get(key);
    if(this.running.has(key))return this.running.get(key);
    if(this.running.size>=3)throw Error('正在读取其他文件，请稍后再试');
    if(page!==null&&(!Number.isInteger(page)||page<0||page>200000))throw Error('页码无效');
    const job=(async()=>{
      const executable=await python(join(dirname(this.uploads.directory),'document-runtime.json'));
      return new Promise((resolve,reject)=>{
        const child=spawn(executable,[join(dirname(fileURLToPath(import.meta.url)),'document-preview.py'),file.path,page===null?'info':'page',String(page??0)],{windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
        let output='',error='',settled=false;
        const finish=(err,value)=>{if(settled)return;settled=true;clearTimeout(timer);err?reject(err):resolve(value);};
        const timer=setTimeout(()=>{child.kill();finish(Error('文件预览超时，请拆分文件后重试'));},45000);
        child.stdout.on('data',b=>{output+=b.toString();if(output.length>24e6){child.kill();finish(Error('本页内容过大'));}});
        child.stderr.on('data',b=>error=(error+b.toString()).slice(-2500));
        child.on('error',e=>finish(e));child.on('close',code=>{if(code!==0)return finish(Error(error.split('\n').filter(Boolean).at(-1)||'文件读取失败'));try{const value=JSON.parse(output);this.cache.set(key,value,{projectId:file.projectId,bytes:output.length*2});finish(null,value);}catch{finish(Error('文件预览返回格式无效'));}});
      });
    })();this.running.set(key,job);try{return await job;}finally{this.running.delete(key);}
  }
}
