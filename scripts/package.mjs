import { brandWindowsExe, buildInstaller } from './windows-build.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { copyDistribution, electron, root, runtime } from './desktop-runtime.mjs';

const out=resolve(process.argv[2] || join(root,'dist','TalkMap'));
const app=join(out,'resources','app');
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true}).trimEnd();
if (resolve(git('rev-parse','--show-toplevel'))!==root) throw Error('请在 TalkMap 独立 Git 仓库中打包');
const files=git('ls-files','-z','--','src','assets','vendor','third_party','scripts/link-codex.mjs').split('\0').filter(Boolean);
if (!files.includes('src/main.cjs') || !files.includes('vendor/talkmap/server.mjs')) throw Error('请先将应用源码纳入 Git');
await mkdir(dirname(out),{recursive:true});
try { await mkdir(out); } catch (e) {
  if(e.code==='EEXIST') throw Error('目录已存在，未覆盖。请使用 node scripts/package.mjs 新输出目录');
  throw e;
}
await copyDistribution('electron',electron,out,{toApp:true});
await copyDistribution('runtime',runtime,join(app,'runtime'));
for (const name of files) {
  await mkdir(dirname(join(app,name)),{recursive:true});
  await copyFile(join(root,name),join(app,name));
}
for (const name of ['LICENSE','README.txt','README.md','RELEASE-NOTES.zh-CN.md','CONTRIBUTING.md','examples/first-map.json',
  'assets/talkmap.png','docs/design.md','docs/images/map.png','docs/images/reading.png','docs/images/group-meeting.png',
  'docs/images/study-map.png','docs/images/interview-notes.png']) {
  await mkdir(dirname(join(out,name)),{recursive:true});
  await copyFile(join(root,name),join(out,name));
}
const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
pkg.talkMapBuild=randomUUID();
pkg.talkMapRuntime=createHash('sha256').update(JSON.stringify(JSON.parse(await readFile(join(root,'scripts/runtime-lock.json'))))).digest('hex').slice(0,16);
delete pkg.devDependencies;
delete pkg.scripts;
await writeFile(join(app,'package.json'),JSON.stringify(pkg,null,2)+'\n');
await brandWindowsExe(out);
if(process.argv.includes('--setup'))await buildInstaller(out,pkg.version);
if(process.argv.includes('--update')){
  const {default:updates}=await import('../src/update-core.cjs');
  const key=await readFile(process.env.TALKMAP_SIGNING_KEY||join(root,'.local/update-signing.pem'));
  const bytes=updates.bundle(app,key);
  // Check the public key shipped to users before writing any distribution file.
  updates.unpack(bytes,{...pkg,version:'0.0.0'},pkg.version,await readFile(join(app,'src/update-public.pub')));
  const name='TalkMap-v'+pkg.version+'-'+pkg.talkMapRuntime+'.tmupdate';
  await writeFile(join(dirname(out),name),bytes,{flag:'wx'});
  console.log(name);
}
console.log(out);
