import { spawn, execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { EventEmitter } from 'node:events';
import { statSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';

const executable=file=>{try{return statSync(file).isFile();}catch{return false;}};
function installedCodexLocations(){
  try{return execFileSync(join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-WindowStyle','Hidden','-Command',"Get-AppxPackage -Name OpenAI.Codex | Select-Object -ExpandProperty InstallLocation"],{windowsHide:true,encoding:'utf8',timeout:8000}).trim().split(/\r?\n/).filter(Boolean);}catch{return [];}
}
// Desktop launchers need not inherit the terminal's PATH. Resolve the registered
// installation afresh for each short-lived branch worker, including after updates.
export function resolveCodexCommand({env=process.env,platform=process.platform,exists=executable,locations=installedCodexLocations}={}){
  const override=env.TALK_MAP_CODEX?.trim();
  if(override&&(isAbsolute(override)||/[\\/]/.test(override))){if(exists(override))return override;throw Error('TALK_MAP_CODEX 指向的 Codex 程序不存在，请更新该路径');}
  if(platform!=='win32')return override||'codex';
  if(!override||override==='codex'||override==='codex.exe')for(const folder of locations()){const file=join(folder,'app','resources','codex.exe');if(exists(file))return file;}
  const name=override||'codex.exe',names=/\.exe$/i.test(name)?[name]:[name+'.exe',name];
  for(const folder of (env.PATH||env.Path||'').split(';').filter(Boolean))for(const name of names){const file=join(folder.replace(/^"|"$/g,''),name);if(exists(file)&&/\.exe$/i.test(file))return file;}
  throw Object.assign(Error('未找到 Codex 可执行程序，请启动 Codex 客户端后重连地图，或设置 TALK_MAP_CODEX 为 codex.exe 的完整路径'),{code:'CODEX_NOT_FOUND'});
}

export function codexEnvironment() {
  const env={...process.env};
  // Windows desktop networking uses the user's system proxy. Rust CLI clients
  // need explicit proxy environment variables; apply them only to this child.
  if(process.platform==='win32'&&!env.HTTPS_PROXY&&!env.https_proxy&&!env.HTTP_PROXY&&!env.http_proxy){
    try{
      const key='HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
      const enabled=execFileSync('reg.exe',['query',key,'/v','ProxyEnable'],{windowsHide:true,encoding:'utf8',timeout:3000});
      if(/REG_DWORD\s+0x1\b/.test(enabled)){
        const output=execFileSync('reg.exe',['query',key,'/v','ProxyServer'],{windowsHide:true,encoding:'utf8',timeout:3000});
        const value=output.match(/REG_SZ\s+(.+)/)?.[1]?.trim();
        if(value){const parts=Object.fromEntries(value.split(';').filter(s=>s.includes('=')).map(s=>s.split('=')));const endpoint=parts.https||parts.http||(!value.includes('=')?value:null);
          if(endpoint){const proxy=endpoint.includes('://')?endpoint:`http://${endpoint}`;const url=new URL(proxy);if(['http:','https:','socks5:','socks5h:'].includes(url.protocol)){env.HTTPS_PROXY=proxy;env.HTTP_PROXY=proxy;env.NO_PROXY=[env.NO_PROXY||env.no_proxy,'127.0.0.1','localhost','::1'].filter(Boolean).join(',');}}
        }
      }
    }catch{/* An unavailable registry or system proxy leaves the caller's network unchanged. */}
  }
  return env;
}

export class CodexRPC extends EventEmitter {
  constructor({ command, args = ['app-server', 'proxy'], cwd = process.cwd(), timeout = 30000, env } = {}) {
    super(); this.pending = new Map(); this.sequence = 0; this.timeout = timeout; this.stderr = '';
    command??=resolveCodexCommand({env:env||process.env});
    this.child = spawn(command, args, { cwd, env:env||codexEnvironment(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    this.child.stderr.on('data', chunk => { this.stderr = (this.stderr + chunk.toString()).slice(-6000); });
    createInterface({ input: this.child.stdout, crlfDelay: Infinity }).on('line', line => {
      let msg; try { msg = JSON.parse(line); } catch { return; }
      if (msg.id !== undefined && !msg.method) {
        const request = this.pending.get(String(msg.id)); if (!request) return;
        clearTimeout(request.timer); this.pending.delete(String(msg.id));
        if (msg.error) request.reject(Object.assign(new Error(msg.error.message), { code: msg.error.code }));
        else request.resolve(msg.result);
      } else if (msg.method) this.emit(msg.id !== undefined ? 'request' : 'notification', msg);
    });
    const fail = error => { this.failure=error;for (const req of this.pending.values()) { clearTimeout(req.timer); req.reject(error); } this.pending.clear(); this.emit('disconnect', error.message); };
    this.child.on('error', fail);
    this.child.on('exit', code => fail(new Error(`Codex connection closed (${code}). ${this.stderr}`)));
  }
  send(message) { if (!this.child.stdin.writable) throw new Error('Codex 连接已关闭'); this.child.stdin.write(JSON.stringify(message) + '\n'); }
  call(method, params = {}, timeout = this.timeout) {
    if(this.failure)return Promise.reject(this.failure);
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(String(id)); reject(new Error(`${method} 请求超时`)); }, timeout);
      this.pending.set(String(id), { resolve, reject, timer });
      try { this.send({ id, method, params }); } catch (error) { clearTimeout(timer); this.pending.delete(String(id)); reject(error); }
    });
  }
  async initialize() {
    const result = await this.call('initialize', { clientInfo: { name: 'codex_talk_map', title: 'Codex Talk Map', version: '0.1.0' }, capabilities: { experimentalApi: true } }, 45000);
    this.send({ method: 'initialized' }); return result;
  }
  close() { this.child.stdin.end(); this.child.kill(); }
}
