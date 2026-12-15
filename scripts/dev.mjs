import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { electron, root, runtime } from './desktop-runtime.mjs';

const exe = join(electron, 'electron.exe');
if (!existsSync(exe) || !existsSync(join(runtime,'node.exe'))) {
  throw Error('缺少运行库，请先按照 README.md 执行 scripts/setup.mjs');
}
const args = process.argv.includes('--test-web') ? [join(import.meta.dirname, 'verify-web-isolation.cjs')] : [root, ...process.argv.slice(2)];
const child = spawn(exe, args, {cwd:root, stdio:'inherit', windowsHide:true});
child.on('exit', code => { process.exitCode = code ?? 1; });
