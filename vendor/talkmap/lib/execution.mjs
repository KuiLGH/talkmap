export function modelsFromSchema(schema){
  const description=schema?.properties?.model?.description||'',models=[];
  for(const match of description.matchAll(/([\w.-]+) \(([^()]*?); supported reasoning efforts: ([^()]+)\)/g)){
    const efforts=match[3].split(',').map(s=>s.trim()).filter(s=>/^(none|minimal|low|medium|high|xhigh|max|ultra)$/.test(s));
    if(efforts.length&&!models.some(m=>m.id===match[1]))models.push({id:match[1],label:match[1],description:match[2],efforts});
  }return models;
}
export function executionOptions(input,models=[]){
  const result={};if(input.model!==undefined){const model=models.find(m=>m.id===input.model);if(!model)throw Error('当前客户端不支持这个模型，请刷新模型列表');result.model=model.id;if(input.thinking!==undefined){if(!model.efforts.includes(input.thinking))throw Error('这个模型不支持所选推理强度');result.thinking=input.thinking;}}
  else if(input.thinking!==undefined)throw Error('请先选择模型，再选择推理强度');return result;
}
export function usageSummary(raw){
  const buckets=raw?.rateLimitsByLimitId&&Object.keys(raw.rateLimitsByLimitId).length?Object.values(raw.rateLimitsByLimitId):raw?.rateLimits?[raw.rateLimits]:[];
  const windows=[];for(const bucket of buckets.filter(Boolean))for(const kind of ['primary','secondary']){const value=bucket[kind];if(typeof value?.usedPercent!=='number'||!Number.isFinite(value.usedPercent))continue;const mins=value.windowDurationMins;const label=mins===10080?'每周':mins&&mins%60===0?mins/60+' 小时':mins?mins+' 分钟':kind==='primary'?'短期额度':'长期额度';windows.push({id:(bucket.limitId||'codex')+':'+kind,bucket:bucket.limitName||bucket.limitId||'Codex',label,remainingPercent:Math.max(0,Math.min(100,100-value.usedPercent)),resetsAt:typeof value.resetsAt==='number'?value.resetsAt:null});}
  return {windows,available:windows.length>0};
}
