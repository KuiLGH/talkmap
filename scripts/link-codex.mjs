// Run explicitly from the user's own Codex chat. No prompts are submitted.
import { join, resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { assertIsolated } from '../src/cache.mjs';
import { dataDirectory } from '../src/data-paths.cjs';
import { DesktopTools } from '../vendor/talkmap/lib/desktop.mjs';

const root = resolve(import.meta.dirname, '..');
const packaged = process.argv.includes('--portable');
const executable = packaged ? resolve(root, '../..', 'TalkMapBeta.exe') : null;
const directory = assertIsolated(dataDirectory({root, executable}),join(homedir(),'.codex','talk-map'));
if (!/^[a-f0-9-]{36}$/i.test(process.env.CODEX_THREAD_ID || '') || !process.env.CODEX_APP_TOOLS_PIPE_PATH) {
  throw Error('请在自己的 Codex 桌面聊天中运行此脚本，普通终端没有当前会话上下文。');
}
const tools = new DesktopTools({contextDirectory:directory});
try {
  if (!await tools.ensureConnected(true)) throw Error(tools.reason);
  const saved = JSON.parse(await readFile(join(directory,'desktop-context.json'),'utf8'));
  if (saved.ownerThread !== process.env.CODEX_THREAD_ID) throw Error('连接记录保存失败，请检查数据目录是否可写。');
  console.log('已验证当前 Codex 会话。请在 TalkMap 客户端菜单选择“连接 / 刷新”。');
} finally {
  tools.close();
}
