import { resolve, join } from 'node:path';
import { copyDistribution, localElectron, runtime } from './desktop-runtime.mjs';

if (!process.argv[2]) throw Error('请提供解压后的 TalkMap 程序目录，例如 node scripts/setup.mjs ..\\TalkMap');
const app = resolve(process.argv[2]);
console.log('正在校验并还原 Windows x64 运行库…');
await copyDistribution('runtime', join(app,'resources','app','runtime'), runtime);
await copyDistribution('electron', app, localElectron, {fromApp:true});
console.log('完成。运行 .\\runtime\\node.exe scripts/dev.mjs --offline 启动开发版。');
