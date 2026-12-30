import {readdir,access,readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {CodexRPC} from './rpc.mjs';
import {modelsFromSchema} from './execution.mjs';

// Use the installed first-party MCP adapter, including its host metadata and
// approval handling. Never emulate the desktop's private UI/IPC protocol.
class McpRPC extends CodexRPC {send(message){super.send({jsonrpc:'2.0',...message});}}
const ALLOWED=new Set(['list_projects','list_threads','read_thread','create_thread','send_message_to_thread','navigate_to_codex_page','set_thread_archived','set_thread_title']);
const REQUIRED=[...ALLOWED];ALLOWED.add('get_usage_limits');ALLOWED.add('set_thread_read_state');
export async function desktopPipes(){if(process.platform!=='win32')return [];try{return (await readdir('\\\\.\\pipe\\')).filter(name=>/^codex-app-tools-[a-f0-9-]{36}$/i.test(name)).slice(0,4).map(name=>'\\\\.\\pipe\\'+name);}catch{return [];}}
export class DesktopTools {
  constructor({ownerThread=process.env.CODEX_THREAD_ID,pipePath=process.env.CODEX_APP_TOOLS_PIPE_PATH,contextDirectory=process.env.TALK_MAP_DATA||join(process.env.CODEX_HOME||join(homedir(),'.codex'),'talk-map')}={}){this.fixedOwner=ownerThread;this.ownerThread=ownerThread;this.pipePath=pipePath;this.contextDirectory=contextDirectory;this.available=false;this.reason='尚未连接桌面客户端';this.rpc=null;this.catalog=new Set();this.connecting=null;this.lastAttempt=-Infinity;}
  initialize(){if(this.connecting)return this.connecting;this.lastAttempt=Date.now();this.connecting=this.connect().finally(()=>this.connecting=null);return this.connecting;}
  ensureConnected(force=false){if(this.available)return Promise.resolve(true);if(!force&&Date.now()-this.lastAttempt<5000)return Promise.resolve(false);return this.initialize();}
  async connect(){
    let saved={};try{saved=JSON.parse(await readFile(join(this.contextDirectory,'desktop-context.json'),'utf8'));}catch{}
    // A binding script may have replaced a stale session while the app was open.
    this.ownerThread=this.fixedOwner||saved.ownerThread;
    if(!this.ownerThread||!/^[a-f0-9-]{36}$/i.test(this.ownerThread)){this.reason='尚未绑定会话，请在 Codex 桌面聊天中完成首次连接。';return false;}
    const candidates=[...new Set([this.pipePath,saved.pipePath,...await desktopPipes()].filter(Boolean))];
    if(!candidates.length){this.reason='Codex 尚未运行，请点击“启动 / 重连 Codex”';return false;}
    try{
      const directory=join(process.env.CODEX_HOME||join(homedir(),'.codex'),'plugins','cache','openai-bundled','codex-app-tools');
      const versions=(await readdir(directory)).sort((a,b)=>b.localeCompare(a,undefined,{numeric:true}));let server;
      for(const version of versions){const file=join(directory,version,'server.mjs');try{await access(file);server=file;break;}catch{}}
      if(!server)throw Error('未找到已安装的 Codex 客户端连接组件');
      for(const pipePath of candidates){
        this.close();
        try{
          this.rpc=new McpRPC({command:process.execPath,args:[server],env:{...process.env,CODEX_APP_TOOLS_PIPE_PATH:pipePath},timeout:60000});
          await this.rpc.call('initialize',{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'talk_map_desktop',version:'0.1.0'}},3000);
          this.rpc.send({method:'notifications/initialized'});
          const result=await this.rpc.call('tools/list',{},3000);this.catalog=new Set(result.tools.map(t=>t.name));
          this.modelOptions=modelsFromSchema(result.tools.find(t=>t.name==='send_message_to_thread')?.inputSchema);
          this.modelInputs=new Map(result.tools.filter(t=>['create_thread','send_message_to_thread'].includes(t.name))
            .map(t=>[t.name,t.inputSchema?.properties||{}]));
          if(!REQUIRED.every(name=>this.catalog.has(name)))throw Error('当前客户端缺少地图需要的聊天管理接口');
          const probe=await this.rpc.call('tools/call',{name:'read_thread',arguments:{threadId:this.ownerThread,turnLimit:1,includeOutputs:false,maxOutputCharsPerItem:100},_meta:{'openai/threadId':this.ownerThread}},5000);
          const value=JSON.parse((probe.content||[]).filter(c=>c.type==='text').map(c=>c.text).join('\n'));
          if(probe.isError||value.thread?.id!==this.ownerThread)throw Error('客户端尚未准备好读取已连接的聊天');
          this.pipePath=pipePath;const rpc=this.rpc;
          rpc.on('disconnect',()=>{if(this.rpc===rpc){this.available=false;this.reason='桌面连接已关闭，正在等待自动重连';}});
          this.available=true;this.reason='';
          try{await mkdir(this.contextDirectory,{recursive:true});await writeFile(join(this.contextDirectory,'desktop-context.json'),JSON.stringify({version:1,ownerThread:this.ownerThread,pipePath}),{mode:0o600});}catch{}
          return true;
        }catch(e){this.reason=e.message;this.close();}
      }
      this.reason='Codex 尚未连接；请点击“启动 / 重连 Codex”或使用桌面启动器';return false;
    }catch(e){this.reason=e.message;this.close();return false;}
  }
  async call(name,args={}){
    if(!ALLOWED.has(name))throw Error('此桌面操作不在地图许可范围内');
    if(!this.available)throw Error(this.reason||'Codex 桌面连接不可用');
    try{const result=await this.rpc.call('tools/call',{name,arguments:args,_meta:{'openai/threadId':this.ownerThread}},60000);
      const output=(result.content||[]).filter(c=>c.type==='text').map(c=>c.text).join('\n');
      if(result.isError)throw Error(output||'客户端未完成操作');
      try{return JSON.parse(output);}catch{return {text:output};}
    }catch(e){if(/pipe|ECONN|ENOENT|connection (?:closed|refused)|请求超时/i.test(e.message)){this.reason='与 Codex 的连接已断开，稍后自动重连';this.close();}throw e;}
  }
  close(){this.available=false;this.rpc?.close();this.rpc=null;}
}
