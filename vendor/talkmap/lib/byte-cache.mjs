export class ByteCache{
  constructor(limit=64*1048576){this.limit=limit;this.entries=new Map();this.bytes=0;}
  get size(){return this.entries.size;}
  has(key){return this.entries.has(key);}
  get(key){const e=this.entries.get(key);if(!e)return;this.entries.delete(key);this.entries.set(key,e);return e.value;}
  set(key,value,{projectId,bytes=JSON.stringify(value).length*2}={}){this.delete(key);if(bytes>this.limit)return this;this.entries.set(key,{value,bytes,projectId});this.bytes+=bytes;this.trim();return this;}
  delete(key){const e=this.entries.get(key);if(e)this.bytes-=e.bytes;return this.entries.delete(key);}
  trim(){while(this.bytes>this.limit&&this.entries.size)this.delete(this.entries.keys().next().value);}
  setLimit(bytes){this.limit=bytes;this.trim();}
  clear(projectId){for(const [k,e] of this.entries)if(!projectId||e.projectId===projectId)this.delete(k);}
  stats(){const projects={};for(const e of this.entries.values()){const p=projects[e.projectId]??={bytes:0,entries:0};p.bytes+=e.bytes;p.entries++;}return {bytes:this.bytes,entries:this.size,limit:this.limit,projects};}
}
