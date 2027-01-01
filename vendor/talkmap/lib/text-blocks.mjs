import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';

const limit=1024*1024;
const validId=s=>typeof s==='string'&&s.length>0&&s.length<=512&&!/[\u0000-\u001f]/.test(s);
const isBlock=d=>d?.kind==='file'&&d.textBlock?.version===1&&Array.isArray(d.textBlock.sources)&&
  d.format==='text'&&typeof d.file?.name==='string'&&d.file.name.endsWith('.txt');
export function textBlocks(store,uploads,edit){
  async function park(p){
    const {text,cardId,turnId,index}=p;
    if(typeof text!=='string'||!text.trim())throw Error('文本块为空');
    if(Buffer.byteLength(text)>limit)throw Error('文本块超过 1 MiB，请拆分后添加');
    if(!validId(p.projectId)||!validId(cardId)||!validId(turnId)||!Number.isSafeInteger(index)||index<0)
      throw Error('无法确认文本来源');
    const project=store.project(p.projectId).id;
    return edit(project,async()=>{
      const bytes=Buffer.from(text,'utf8');
      const hash=createHash('sha256').update(bytes).digest('hex');
      const old=store.board(project).documents?.find(d=>isBlock(d)&&d.contentHash===hash);
      const source={cardId,turnId,index,title:String(p.title||'原回答').slice(0,140)};
      const same=s=>s.cardId===cardId&&s.turnId===turnId&&s.index===index;
      let fresh;
      if(old){
        await page(old,{page:0,projectId:project});
        if(old.textBlock.pinned&&old.textBlock.sources.some(same))return {id:old.id,reused:true};
      }else{
        const label=Array.from(text.trim().slice(0,64).split('\n',1)[0]).slice(0,32).join('').replace(/[\\/:*?"<>|]/g,'_');
        const file=await uploads.save(project,(label||'摘录')+' · 文本.txt',bytes);
        fresh={kind:'file',id:'file:'+file.id,uploadId:file.id,file,contentHash:hash,title:file.name,
          format:'text',pageCount:1,summary:text.slice(0,300),canvas:false,x:86,y:82,createdAt:Date.now(),
          textBlock:{version:1,pinned:true,sources:[]}};
      }
      const id=old?.id||fresh.id;
      await store.updateBoard(project,b=>{
        if(fresh)(b.documents??=[]).push(fresh);
        const meta=b.documents.find(d=>d.id===id).textBlock;
        if(!meta.sources.some(same))meta.sources.push(source);
        meta.pinned=true;
      });
      return {id,reused:!!old};
    });
  }
  async function unpark(p){
    if(!validId(p.projectId))throw Error('未选择项目');
    const project=store.project(p.projectId).id;
    return edit(project,async()=>{
      await store.updateBoard(project,b=>{
        const doc=b.documents?.find(d=>d.id===p.id);
        if(!isBlock(doc))throw Error('找不到当前项目的文本块');
        doc.textBlock.pinned=false;
      });
      return {id:p.id};
    });
  }
  async function page(d,p){
    if(p.page!==0)throw Error('页码无效');
    const f=await uploads.get(d.uploadId,p.projectId);
    if(f.size>limit||f.contentHash!==d.contentHash)throw Error('文本块文件不匹配');
    const raw=await readFile(f.path);
    if(createHash('sha256').update(raw).digest('hex')!==d.contentHash)throw Error('文本块文件已更改，请检查原文件');
    return {plainText:raw.toString('utf8')};
  }
  return {park,unpark,isBlock,page};
}
