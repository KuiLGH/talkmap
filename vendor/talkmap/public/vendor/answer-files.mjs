import {localReferences,referenceLabel} from '../reference-links.mjs';
const escapeHTML=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const types={pptx:['PowerPoint','slides','P'],ppt:['PowerPoint','slides','P'],docx:['Word','word','W'],doc:['Word','word','W'],xlsx:['Excel','sheet','X'],xls:['Excel','sheet','X'],csv:['表格','sheet','X'],pdf:['PDF','pdf','PDF'],html:['网页文件','web','H'],htm:['网页文件','web','H'],png:['图片','image','图'],jpg:['图片','image','图'],jpeg:['图片','image','图'],webp:['图片','image','图'],svg:['图片','image','图'],gif:['图片','image','图'],txt:['文本文件','text','T'],md:['Markdown','text','M'],json:['JSON','text','{}']};

// Uses public answer links only. Never fetch files, inspect directories or run a model.
export function answerFiles(items=[]){
  const files=[],seen=new Set();
  for(const item of items){for(const path of localReferences(item.text||'')){
    const name=referenceLabel(path),extension=name.split('.').at(-1).toLowerCase(),type=types[extension];if(!type)continue;
    const key=/^[a-z]:/i.test(path)?path.replace(/\\/g,'/').toLowerCase():path;if(seen.has(key))continue;seen.add(key);
    files.push({path,name,label:type[0],kind:type[1],symbol:type[2]});
  }}return files;
}
export function answerFileMarkup(items=[]){
  const files=answerFiles(items);if(!files.length)return '';
  return '<section class="answer-outputs" aria-label="产出文件"><div class="answer-outputs-label">产出</div><div class="answer-output-list">'+files.map(file=>'<a class="answer-output-file resource-reference" href="#resource" data-resource-reference="'+escapeHTML(file.path)+'" data-resource-title="'+escapeHTML(file.name)+'" title="'+escapeHTML(file.path)+'"><span class="answer-output-icon output-'+file.kind+'" aria-hidden="true">'+escapeHTML(file.symbol)+'</span><span class="answer-output-info"><strong>'+escapeHTML(file.name)+'</strong><small>'+escapeHTML(file.label)+'</small></span><span class="answer-output-open" aria-hidden="true">查看 <span>↗</span></span></a>').join('')+'</div></section>';
}
