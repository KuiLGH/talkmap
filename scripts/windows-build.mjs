import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { mkdir, readFile, readdir, writeFile, mkdtemp } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { root } from './desktop-runtime.mjs';

const tools=join(root,'artifacts','windows-tools');
const run=(cmd,args)=>execFileSync(cmd,args,{windowsHide:true,stdio:'inherit'});
const checksum=async file=>createHash('sha256').update(await readFile(file)).digest('hex');

async function tool(name,url,sha){
  await mkdir(tools,{recursive:true});
  const file=join(tools,name);
  if(await checksum(file).catch(()=>null)!==sha){
    run('curl.exe',['--fail','--location','--retry','3','--proto','=https','-o',file,url]);
    if(await checksum(file)!==sha)throw Error('工具校验失败 '+name);
  }
  return file;
}

export async function brandWindowsExe(out){
  const exe=join(out,'TalkMapBeta.exe');
  const lock=JSON.parse(await readFile(join(import.meta.dirname,'runtime-lock.json'),'utf8'));
  if(await checksum(exe)===lock.talkMapExe)return;
  const edit=await tool('rcedit-x64.exe','https://github.com/electron/rcedit/releases/download/v2.0.0/rcedit-x64.exe',
    '3e7801db1a5edbec91b49a24a094aad776cb4515488ea5a4ca2289c400eade2a');
  const strings={ProductName:'TalkMap',FileDescription:'TalkMap',InternalName:'TalkMap',
    OriginalFilename:'TalkMapBeta.exe',CompanyName:'TalkMap',LegalCopyright:'TalkMap contributors'};
  run(edit,[exe,'--set-icon',join(root,'assets','talkmap.ico'),
    ...Object.entries(strings).flatMap(([k,v])=>['--set-version-string',k,v]),
    '--set-file-version','0.3.2.2','--set-product-version','0.3.2.2']);
  const actual=await checksum(exe);
  if(actual!==lock.talkMapExe)throw Error('请核验生成的 TalkMapBeta.exe 并更新 runtime-lock.json '+actual);
}

export async function buildInstaller(out,version){
  const archive=await tool('nsis.7z','https://github.com/electron-userland/electron-builder-binaries/releases/download/nsis-3.0.4.1/nsis-3.0.4.1.7z',
    '9877df902530f96357d13a7a31ae2b9df67f48b11ffc9a1700a7c961574ec5fa');
  const work=await mkdtemp(join(tools,'build-'));
  run('tar.exe',['-xf',archive,'-C',work]);
  // Only remove files that were shipped. Keep TalkMapData and user additions.
  const deletes=[];
  async function walk(dir){
    for(const item of await readdir(join(out,dir),{withFileTypes:true})){
      const file=join(dir,item.name);
      if(item.isDirectory())await walk(file);
      deletes.push((item.isDirectory()?'RMDir':'Delete')+' "$INSTDIR\\'+file.replaceAll('$','$$$$')+'"');
    }
  }
  await walk('');
  await writeFile(join(work,'remove.nsh'),'\ufeff'+deletes.join('\r\n'));
  const setup=join(dirname(out),'TalkMap-v'+version+'-Setup.exe');
  run(join(work,'Bin','makensis.exe'),['/V2','/INPUTCHARSET','UTF8','/DAPP='+out,'/DOUTPUT='+setup,
    '/DVERSION='+version,'/DREMOVE_LIST='+join(work,'remove.nsh'),join(import.meta.dirname,'talkmap.nsi')]);
  console.log(setup);
}
