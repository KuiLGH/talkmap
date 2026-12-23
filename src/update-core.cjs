const fs=require('node:fs');
const {join}=require('node:path');
const {verify,sign}=require('node:crypto');
const {gzipSync,gunzipSync}=require('node:zlib');

const parts=['assets','scripts','third_party','vendor','src','package.json'];
const repo='https://github.com/KuiLGH/talkmap/releases';
const maxBytes=32*1024*1024;
function version(s){
  const m=/^(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$/.exec(s);
  if(!m)throw Error('无法识别版本号');
  return [+m[1],+m[2],+m[3],m[4]===undefined?Infinity:+m[4]];
}
function newer(a,b){
  const left=version(a),right=version(b);
  for(let i=0;i<4;i++)if(left[i]!==right[i])return left[i]>right[i];
  return false;
}
function releaseInfo(r,current){
  const v=/^v([\d.]+(?:-beta\.\d+)?)-win$/.exec(r.tag_name)?.[1];
  if(!v||r.draft||r.prerelease)throw Error('未找到可用的 Windows 正式发布');
  if(!newer(v,current.version))return {current:current.version};
  const name='TalkMap-v'+v+'-'+current.talkMapRuntime+'.tmupdate';
  const asset=r.assets?.find(a=>a.name===name&&a.size>64&&a.size<=maxBytes);
  return {current:current.version,version:v,notes:String(r.body||'').slice(0,6000),
    size:asset?.size||0,url:asset?repo+'/download/'+r.tag_name+'/'+name:null};
}
function bundle(root,key){
  const files={};
  function add(path){
    const file=join(root,path),stat=fs.lstatSync(file);
    if(stat.isDirectory())for(const child of fs.readdirSync(file))add(path+'/'+child);
    else if(stat.isFile())files[path]=fs.readFileSync(file,'base64');
    else throw Error('不支持链接文件');
  }
  parts.forEach(add);
  const payload=gzipSync(JSON.stringify(files),{level:9});
  return Buffer.concat([sign(null,payload,key),payload]);
}
function unpack(bytes,current,expected,key){
  const payload=bytes.subarray(64);
  if(bytes.length>maxBytes||!verify(null,payload,key,bytes.subarray(0,64)))throw Error('更新签名无效，已停止安装');
  const files=JSON.parse(gunzipSync(payload,{maxOutputLength:96*1024*1024}));
  for(const path of Object.keys(files)){
    const names=path.split('/');
    if(!parts.includes(names[0])||names.some(n=>!n||/[\\:\x00-\x1f]|[. ]$/.test(n)))throw Error('更新文件路径无效');
  }
  for(const path of ['src/main.cjs','src/worker.mjs','src/update-public.pub','vendor/talkmap/public/index.html','package.json']){
    if(!files[path])throw Error('更新包不完整');
  }
  const pkg=JSON.parse(Buffer.from(files['package.json'],'base64'));
  if(pkg.name!==current.name||!current.talkMapRuntime||pkg.talkMapRuntime!==current.talkMapRuntime||
    pkg.version!==expected||!newer(pkg.version,current.version))throw Error('版本或运行库不兼容，请下载完整安装包');
  return files;
}
module.exports={parts,releaseInfo,bundle,unpack,maxBytes};
