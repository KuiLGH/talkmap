import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { constants, copyFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

export const root = resolve(import.meta.dirname, '..');
export const localElectron = join(root, '.local', 'electron');
export const electron = existsSync(join(localElectron, 'electron.exe'))
  ? localElectron : join(root, 'node_modules', 'electron', 'dist');
export const runtime = join(root, 'runtime');
const lock = JSON.parse(await readFile(join(import.meta.dirname, 'runtime-lock.json'), 'utf8'));

async function digest(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

// Only copy known distribution files, even when the donor was already launched.
export async function copyDistribution(group, from, to, { fromApp=false, toApp=false }={}) {
  for (const [path, sha] of Object.entries(lock[group])) {
    if (path.split('/').some(s => !s || s==='..' || /[\\:]/.test(s))) throw Error('运行库清单路径无效');
    const source = join(from, fromApp && path==='electron.exe' ? 'TalkMapBeta.exe' : path);
    const dest = join(to, toApp && path==='electron.exe' ? 'TalkMapBeta.exe' : path);
    const matches=async file=>{
      const actual=await digest(file);
      return actual===sha || (group==='electron' && path==='electron.exe' && actual===lock.talkMapExe);
    };
    if (existsSync(dest)) {
      if (await matches(dest)) continue;
      throw Error('已有文件版本不符，未覆盖，请检查 ' + dest);
    }
    if (!await matches(source)) throw Error('运行库文件校验失败 ' + source);
    await mkdir(dirname(dest), {recursive:true});
    await copyFile(source, dest, constants.COPYFILE_EXCL);
  }
}
