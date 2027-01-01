import {DatabaseSync} from 'node:sqlite';
import {join,resolve,relative,isAbsolute} from 'node:path';
import {mkdirSync} from 'node:fs';
export function assertIsolated(directory,pluginDirectory){const a=resolve(directory),b=resolve(pluginDirectory);for(const [x,y] of [[a,b],[b,a]]){const r=relative(x,y);if(!r||!r.startsWith('..')&&!isAbsolute(r))throw Error('测试版数据目录必须与插件目录完全分开');}return a;}
export function cleanEngineEnvironment(source,home){const env={...source};for(const k of Object.keys(env))if(/^(CODEX_|OPENAI_|AZURE_OPENAI_)/i.test(k))delete env[k];env.CODEX_HOME=home;return env;}
import {publicQuestions} from '../vendor/talkmap/public/vendor/ordinary-questions.mjs';
export function publicTurn(turn){return {...turn,items:(turn.items||[]).filter(i=>['userMessage','agentMessage','imageView'].includes(i.type)).map(i=>i.type==='userMessage'?{id:i.id,type:i.type,content:(i.content||[]).filter(c=>['text','image','localImage'].includes(c.type))}:i.type==='agentMessage'?{id:i.id,type:i.type,phase:i.phase,text:i.text||'',...(i.questions?.length?{questions:publicQuestions(i.questions)}:{})}:{id:i.id,type:i.type,path:i.path})};}
export function nativeTurn(t){if(t.items?.some(i=>i.role))return {id:t.id,status:t.status||'completed',startedAt:t.startedAt,items:t.items.map(i=>i.role==='user'?{type:'userMessage',content:[{type:'text',text:i.text||''}]}:{type:'agentMessage',phase:i.phase||'final_answer',text:i.text||'',...(i.questions?.length?{questions:publicQuestions(i.questions)}:{})})};return publicTurn(t);}
export class ChatCache{
  constructor(directory){mkdirSync(directory,{recursive:true});this.db=new DatabaseSync(join(directory,'talkmap.sqlite'));this.db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS threads(id TEXT PRIMARY KEY, meta TEXT NOT NULL);CREATE TABLE IF NOT EXISTS turns(thread_id TEXT,id TEXT,ordinal INTEGER,data TEXT NOT NULL,PRIMARY KEY(thread_id,id));CREATE TABLE IF NOT EXISTS bindings(id TEXT PRIMARY KEY,native_id TEXT UNIQUE NOT NULL);CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);CREATE TABLE IF NOT EXISTS outbox(id TEXT PRIMARY KEY,data TEXT NOT NULL);');}
  setThread(meta){this.db.prepare('INSERT INTO threads VALUES(?,?) ON CONFLICT(id) DO UPDATE SET meta=excluded.meta').run(meta.id,JSON.stringify({...this.thread(meta.id),...meta}));}
  thread(id){if(typeof id!=='string')return null;const r=this.db.prepare('SELECT meta FROM threads WHERE id=?').get(id);return r?JSON.parse(r.meta):null;}
  threads(){return this.db.prepare('SELECT meta FROM threads').all().map(r=>JSON.parse(r.meta));}
  saveTurn(id,turn){const old=this.db.prepare('SELECT ordinal FROM turns WHERE thread_id=? AND id=?').get(id,turn.id),ordinal=old?.ordinal??this.db.prepare('SELECT COALESCE(MAX(ordinal),-1)+1 AS n FROM turns WHERE thread_id=?').get(id).n;this.db.prepare('INSERT INTO turns VALUES(?,?,?,?) ON CONFLICT(thread_id,id) DO UPDATE SET data=excluded.data').run(id,turn.id,ordinal,JSON.stringify(publicTurn(turn)));}
  replaceTurns(id,turns){this.db.exec('BEGIN IMMEDIATE');try{this.db.prepare('DELETE FROM turns WHERE thread_id=?').run(id);for(const t of turns)this.saveTurn(id,t);this.db.exec('COMMIT');}catch(e){this.db.exec('ROLLBACK');throw e;}}
  turns(id){return this.db.prepare('SELECT data FROM turns WHERE thread_id=? ORDER BY ordinal').all(id).map(r=>JSON.parse(r.data));}
  bind(id,nativeId){this.db.prepare('INSERT INTO bindings VALUES(?,?) ON CONFLICT(id) DO UPDATE SET native_id=excluded.native_id').run(id,nativeId);}
  binding(id){if(typeof id!=='string')return;return this.db.prepare('SELECT native_id FROM bindings WHERE id=?').get(id)?.native_id;}
  logical(nativeId){if(typeof nativeId!=='string')return;return this.db.prepare('SELECT id FROM bindings WHERE native_id=?').get(nativeId)?.id;}
  setting(key,fallback=null){const r=this.db.prepare('SELECT value FROM settings WHERE key=?').get(key);return r?JSON.parse(r.value):fallback;}
  setSetting(key,value){this.db.prepare('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,JSON.stringify(value));}
  record(id,data){this.db.prepare('INSERT INTO outbox VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(id,JSON.stringify(data));}
  nativeThreadIds(){return this.db.prepare('SELECT native_id FROM bindings').all().map(r=>r.native_id);}
  protectedIds(){const ids=new Set();for(const r of this.db.prepare('SELECT data FROM turns').all())for(const id of r.data.match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/gi)||[])ids.add(id);return [...ids];}
  close(){this.db.close();}
}
