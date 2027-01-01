// All percentages are integers in storage. The budget is an estimated input ceiling.
export const fields=[
  ['budget','输入上限 · Token',16384,1024,65536],
  ['trigger','压缩触发点 %',85,50,100],
  ['target','压缩后目标 %',60,20,95],
  ['recent','优先保留最近轮数',4,1,12],
  ['retain','旧段摘录保留 %',25,5,80],
  ['side','普通旁支占比 %',10,0,60],
  ['cap','普通旁支上限 · Token',512,0,8192],
  ['compare','比较多支占比 %',25,0,80],
  ['compareCap','比较多支上限 · Token',2048,0,16384],
  ['overviewCap','远亲线索上限 · Token',96,0,512],
  ['markedRetention','标记保留加成 %',60,0,200],
  ['thinking','DeepSeek 思考强度',0,0,3],
  ['marks','标记最大加成 %',30,0,80],
  ['minEvidence','最低召回证据分',55,1,100],
  ['coreCap','核心记忆上限 · Token',512,0,4096],
  ['power','共享衰减指数',2,0.1,5,0.1],
  ['share','理论共享上限 %',100,0,100],
  ['underline','下划线',1,0,100],
  ['highlight','高亮',1,0,100],
  ['note','笔记',1,0,100],
  ['favorite','收藏',2,0,100],
  ['bookmark','书签',2,0,100],
  ['wDistance','血缘距离',35,0,100],
  ['wTopic','主题差异',40,0,100],
  ['wBranch','分支差异',15,0,100],
  ['wEntity','实体差异',10,0,100]
];
export const defaults=Object.fromEntries(fields.map(([k,,v])=>[k,v]));
export const factors=['wDistance','wTopic','wBranch','wEntity'];
export function factorSum(opts){
  return factors.reduce((n,k)=>n+opts[k],0);
}
export function shareAt(d,opts){
  return opts.share/100*(1-d)**opts.power;
}
export function policy(input={}){
  const out={};
  for(const [key,label,value,min,max,step=1] of fields){
    const n=input[key]??value;
    if(!Number.isFinite(n)||!Number.isInteger(n*(1/step))||n<min||n>max)throw Error(label+' 应为 '+min+' 至 '+max+'，步长 '+step);
    out[key]=n;
  }
  if(!factorSum(out))throw Error('不相关系数的四项权重不能全为 0');
  if(out.target>=out.trigger)throw Error('压缩后目标须低于触发点');
  return out;
}
export function readingSignals(view={},opts=defaults){
  const sections=[];
  function add(quote,weight,start,scope){
    const text=quote?.trim();
    if(!text||!weight)return;
    const end=start+text.length;
    const prior=sections.find(m=>(scope==null||m.scope==null||scope===m.scope)&&(Number.isFinite(start)&&Number.isFinite(m.start)?start<m.end&&end>m.start:m.text===text||m.text.includes(text)||text.includes(m.text)));
    if(prior){
      prior.weight=Math.max(prior.weight,weight);
      if(text.length>prior.text.length)prior.text=text;
    }else sections.push({text,weight,start,end,scope});
  }
  for(const a of view.annotations||[]){
    const mark=a.kind==='highlight'?opts.highlight:a.kind==='underline'?opts.underline:0;
    add(a.quote,Math.max(mark,a.note?.trim()||a.kind==='note'?opts.note:0),a.start,a.scope);
  }
  for(const b of view.bookmarks||[])add(b.excerpt||b.quote,opts.bookmark);
  const score=sections.reduce((n,m)=>n+m.weight,view.favorite&&!view.autoFavorite?opts.favorite:0);
  return {score,quotes:sections.sort((a,b)=>b.weight-a.weight).map(m=>m.text)};
}
const stop=new Set('可以 如何 现在 什么 是否 一个 问题 这个 之前 刚才 继续 多少 一下 哪些 怎么 我们 请问 需要 还是 进行 时候 方案 内容 以及 还有 那个 这些 那些 的是 告诉 具体 帮我 情况 对于 为什么'.split(' '));
export function terms(text){
  const words=text.toLowerCase().match(/[a-z0-9_][a-z0-9_.-]*|[\u3400-\u9fff]+/g)||[];
  return new Set(words.flatMap(w=>/^[\da-z]/.test(w)||w.length<=2?[w]:Array.from({length:w.length-1},(_,i)=>w.slice(i,i+2))).filter(t=>!stop.has(t)));
}
const generic=new Set('hi hello hey test testing ok thanks the and of a in to is it this on for with an how what was that i we you do does are my our your from please or be about 当前 提问 模型 知道 一样 还是 结果 事情'.split(' '));
const concepts=[
  /收费|费用|定价|售价|价格|价钱|多少钱|花费|卖价|pricing|costs?\b|price\b/i,
  /会员|订阅|套餐|membership|subscription/i,
  /界面|页面|视觉设计|\bui\b|interface/i,
  /配色|用色|色调|颜色|色彩|主色|colou?rs?/i,
  /深色|夜间模式|暗色|黑暗模式|dark mode/i,
  /模型选型|选哪个模型|哪个大模型|选了什么模型|模型选择|选用的模型/,
  /缓存|cache\b|caching/i,
  /上下文|context\b/i,
  /压缩|精简|缩短|浓缩|compaction/i,
  /部署|发布上线|deploy(?:ment)?/i,
  /名字|姓名|叫啥|叫什么|怎么称呼/,
  /密码|口令|password/i
];
const subjects=['价格','会员','界面','配色','深色模式','模型选型','缓存','上下文','压缩','部署'];
// Only fixed topic labels may enter the weak context. No copied questions, names or values.
export function topicHints(text){
  return subjects.filter((_,i)=>concepts[i].test(text));
}
export const effortNames=['关闭','低','高','最高'];
export function markBoost(signal,opts){
  return opts.markedRetention/100*signal/(signal+3);
}
const hits=(q,set)=>[...q].filter(w=>set.has(w));
const meaningful=text=>new Set([...terms(text)].filter(t=>!generic.has(t)));
const conceptsOf=text=>new Set(concepts.flatMap((pattern,i)=>pattern.test(text)?[i]:[]));
export function queryEvidence(text){
  return {words:meaningful(text),concepts:conceptsOf(text)};
}
// Admission depends only on the evidence in this question and candidate. No D,
// graph distance, reading marks, quota or sharing exponent enters this function.
export function semanticMatch(card,query){
  const prompt=card.question||card.text.slice(0,card.answer?-card.answer.length:undefined);
  const words=query.words,body=card.answer||'';
  const matched=hits(words,meaningful(prompt));
  const answer=hits(words,meaningful(body));
  const shared=hits(query.concepts,conceptsOf(prompt));
  const entity=matched.some(w=>/^[a-z][a-z0-9_.-]+$/i.test(w));
  const dependency=[...words].some(w=>/^[a-z]\w{0,25}$/i.test(w)&&
    new RegExp('(?:^|[^a-z0-9_])'+w+'\\s*(?:=|＝|为|是|等于|：|:)\\s*[-+]?\\d','i').test(prompt+'\n'+body));
  const named=query.names?.some(n=>prompt.includes(n)||body.includes(n));
  const reference=dependency||named||query.latest===card.id;
  const overlap=matched.length/Math.max(1,words.size);
  const semantic=shared.length/Math.max(1,query.concepts.size);
  const theme=Math.min(1,Math.max(semantic,(matched.length+.25*answer.length)/Math.min(4,Math.max(1,words.size))));
  const phrase=matched.some(w=>w.length>=3&&/^[a-z]/i.test(w));
  let score=0,basis='无关联证据';
  function consider(points,why){if(points>score){score=points;basis=why}}
  if(reference)consider(100,dependency?'变量定义':named?'点名引用':'时间指代');
  if(entity)consider(phrase?85:62,'相同标识');
  if(shared.length>=2)consider(90,'多项概念吻合');
  else if(shared.length===1)consider(query.concepts.size===1?69:43,'同义概念');
  if(matched.length>=2)consider(Math.round(54+34*overlap),'问题词组重合');
  else if(matched.length===1&&!/^[a-z0-9]$/i.test(matched[0]))
    consider(words.size===1||answer.some(w=>!matched.includes(w))?62:38,'单个词组');
  if(answer.length>=4&&answer.length>=words.size*.6)consider(56,'回答内容吻合');
  return {entity,theme,reference,score,basis};
}
export function passesGate(match,opts){
  return match.score>=opts.minEvidence;
}
export function relevance(card,query,distance,opts){
  const match=semanticMatch(card,query);
  const {entity,theme,reference,score,basis}=match;
  const structural=1-Math.exp(-.25*(distance??20));
  const base=reference ? .05 : (opts.wDistance*structural+opts.wTopic*(1-theme)+opts.wBranch+opts.wEntity*(entity?0:1))/factorSum(opts);
  const signal=card.signals?.score||0;
  const d=base*(1-opts.marks/100*signal/(signal+10));
  return {d,score,basis,eligible:passesGate(match,opts),reference,weight:shareAt(d,opts),signal};
}
