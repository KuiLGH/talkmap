// Match the reader's heading ranks, including answers starting at ## or ###.
export function cardOutline(text,offsets){
  if(!text||!/(?:^|\n) {0,3}(?:#{1,6}\s|\*\*|__)/.test(text))return '';
  const rows=[];
  let fence='',base=6,paragraph=true,offset=0;
  for(const line of text.split(/\r?\n/)){
    const at=offset;
    offset+=line.length+(text[offset+line.length]==='\r'?2:1);
    const token=line.match(/^ {0,3}(\x60{3,}|~{3,})/)?.[1];
    if(fence){
      if(token?.startsWith(fence)&&line.trim()===token){fence='';paragraph=true;}
      continue;
    }
    if(token){fence=token;continue;}
    const h=line.match(/^ {0,3}(#{1,6})[ \t]+(.+?)\s*$/);
    if(h){
      base=Math.min(base,h[1].length);
      rows.push([h[1].length,h[2].replace(/\s+#+$/,''),at+line.indexOf(h[2])]);
    }else if(paragraph){
      const bold=line.match(/^ {0,3}(\*\*|__)(.{1,79}?)\1/);
      if(bold)rows.push([0,bold[2],at+line.indexOf(bold[2])]);
    }
    paragraph=!!h||!line.trim();
  }
  let depth=0;
  const outline=[];
  for(const [level,raw,at] of rows){
    if(level)depth=level-base+1;
    const rank=level?depth:raw.match(/^(\d+(?:\.\d+)+)(?:\D|$)/)?.[1].split('.').length??depth+1;
    if(rank>2)continue;
    const title=raw.replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').replace(/\*\*|__|\x60/g,'').trim();
    if(title)offsets?.push(at);
    if(title)outline.push('#'.repeat(rank)+' '+title.slice(0,240));
    if(outline.length>=160)break;
  }
  return outline.some(line=>line.startsWith('# '))?outline.join('\n'):'';
}
// Share the reader's original anchors (also for fused answers). Only the display
// text is shortened. A mark on a heading decorates the heading itself.
export function markedOutline(outline,text,records,escape,offsets=[]){
  const lines=outline?outline.split('\n'):[];
  let cursor=0;
  const headings=lines.map((line,i)=>{
    const title=line.replace(/^#+ /,'');
    const at=offsets[i]??text.indexOf(title,cursor);
    if(at>=0)cursor=at+title.length;
    return {title,at,cls:line.startsWith('## ')?'subhead':'chapter',marks:[],children:[]};
  });
  const intro=[];
  for(const link of records||[]){
    if(link.type==='mark'&&link.kind==='plain')continue;
    const quote=(link.excerpt||link.quote||'').trim();
    const anchor=link.start??Math.round((link.ratio||0)*(offsets.at(-1)||text.length));
    const before=quote?text.lastIndexOf(quote,anchor):-1,after=quote?text.indexOf(quote,anchor):-1;
    const pos=before<0&&after<0?anchor:before<0?after:after<0||anchor-before<=after-anchor?before:after;
    const heading=headings.findLast(h=>h.at>=0&&h.at<=pos);
    const same=quote&&headings.find(h=>h.title===quote&&(
      Math.abs(h.at-pos)<=3||(before<0&&after<0&&headings.filter(x=>x.title===quote).length===1)
    ));
    const cls=link.type==='bookmark'?'bookmark':link.type==='note'?'note':link.kind==='underline'?'underline':'highlight';
    const label=link.label||link.caption||quote;
    const symbol={bookmark:'🔖',note:'✎',underline:'U',highlight:'▰'}[cls];
    const record={pos,cls,label,symbol,key:link.type+':'+link.id};
    if(same&&cls!=='note')same.marks.push(record);
    else (heading?.children||intro).push(record);
  }
  const button=(rows,title=rows[0].label)=>'<button type="button" class="outline-record '+rows.map(r=>r.cls).join(' ')+'" data-record="'+escape(rows[0].key)+'" title="'+escape(title.slice(0,240))+'"><i aria-hidden="true">'+rows.map(r=>r.symbol).join('')+'</i><span>'+escape(title.slice(0,120))+'</span></button>';
  const children=rows=>rows.sort((a,b)=>a.pos-b.pos).map(r=>button([r])).join('');
  return '<div class="card-outline">'+children(intro)+headings.map(h=>{
    const title=h.marks.length?button(h.marks,h.title):escape(h.title);
    return '<div class="'+h.cls+'">'+title+'</div>'+children(h.children);
  }).join('')+'</div>';
}
