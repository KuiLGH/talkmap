// Match the reader's heading ranks, including answers starting at ## or ###.
export function cardOutline(text){
  if(!text||!/(?:^|\n) {0,3}(?:#{1,6}\s|\*\*|__)/.test(text))return '';
  const rows=[];
  let fence='',base=6,paragraph=true;
  for(const line of text.split(/\r?\n/)){
    const token=line.match(/^ {0,3}(\x60{3,}|~{3,})/)?.[1];
    if(fence){
      if(token?.startsWith(fence)&&line.trim()===token){fence='';paragraph=true;}
      continue;
    }
    if(token){fence=token;continue;}
    const h=line.match(/^ {0,3}(#{1,6})[ \t]+(.+?)\s*$/);
    if(h){
      base=Math.min(base,h[1].length);
      rows.push([h[1].length,h[2].replace(/\s+#+$/,'')]);
    }else if(paragraph){
      const bold=line.match(/^ {0,3}(\*\*|__)(.{1,79}?)\1/);
      if(bold)rows.push([0,bold[2]]);
    }
    paragraph=!!h||!line.trim();
  }
  let depth=0;
  const outline=[];
  for(const [level,raw] of rows){
    if(level)depth=level-base+1;
    const rank=level?depth:raw.match(/^(\d+(?:\.\d+)+)(?:\D|$)/)?.[1].split('.').length??depth+1;
    if(rank>2)continue;
    const title=raw.replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').replace(/\*\*|__|\x60/g,'').trim();
    if(title)outline.push('#'.repeat(rank)+' '+title.slice(0,240));
    if(outline.length>=160)break;
  }
  return outline.some(line=>line.startsWith('# '))?outline.join('\n'):'';
}