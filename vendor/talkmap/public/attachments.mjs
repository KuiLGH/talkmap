const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function attachmentMarkup(files=[],kind){
  if(kind==='draft'||kind==='waiting')return files.map(f=>{
    const url=esc(f.url),name=esc(f.name);
    const preview=f.isImage?`<button class="attachment-preview" data-preview-attachment="${url}" aria-label="预览 ${name}"><img src="${url}" draggable="false" alt="${name}"></button>`:
      `<a href="${url}" download="${name}" title="${name}"><b>${esc(f.name?.split('.').at(-1)?.slice(0,4).toUpperCase()||'FILE')}</b><span>${name}<small>${Math.max(1,Math.round(f.size/1024))} KB</small></span></a>`;
    const remove=kind==='draft'?`<button data-remove-attachment="${esc(f.id)}" data-attachment-kind="draft" aria-label="移除附件 ${name}">×</button>`:'';
    return '<div class="draft-file">'+preview+remove+'</div>';
  }).join('');
  return files.map(f=>`<div class="attachment-chip">${f.isImage?`<button class="attachment-preview" data-preview-attachment="${esc(f.url)}" aria-label="预览 ${esc(f.name)}"><img src="${esc(f.url)}" alt="${esc(f.name)}"></button>`:'<span class="file-symbol">▤</span>'}<a href="${esc(f.url)}" download="${esc(f.name)}" title="${esc(f.name)}">${esc(f.name)}<small>${Math.max(1,Math.round(f.size/1024))} KB</small></a><button data-remove-attachment="${esc(f.id)}" data-attachment-kind="${kind}" aria-label="移除附件 ${esc(f.name)}">×</button></div>`).join('');}
export function setupAttachments({token,getContext,onBusy,onError,onPreview}){
  const input=document.getElementById('attachment-picker');let chooserContext=null,pending=0;
  async function add(files,context){if(!context||!files.length)return;if(context.locked){onError('请等当前请求完成后再添加附件');return;}pending++;onBusy(pending);
    try{for(const file of files){if(context.files.length>=8)throw Error('每次最多添加 8 个附件');if(file.size>20*1024*1024)throw Error(file.name+' 超过 20 MB');
      const response=await fetch('/api/upload?projectId='+encodeURIComponent(context.projectId)+'&name='+encodeURIComponent(file.name),{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/octet-stream',...(token?{Authorization:'Bearer '+token}:{})},body:file});
      const data=await response.json();if(!response.ok)throw Error(data.error||'附件上传失败');context.files.push(data);context.save();
    }}catch(error){onError(error.message);}finally{pending--;onBusy(pending);}
  }
  document.addEventListener('click',e=>{
    const attach=e.target.closest('[data-attach]');if(attach){chooserContext=getContext(attach.dataset.attach,attach);if(!chooserContext)return;input.value='';input.click();return;}
    const remove=e.target.closest('[data-remove-attachment]');if(remove){const c=getContext(remove.dataset.attachmentKind,remove);if(c&&!c.locked){const i=c.files.findIndex(f=>f.id===remove.dataset.removeAttachment);if(i>=0)c.files.splice(i,1);c.save();}return;}
    const preview=e.target.closest('[data-preview-attachment]');if(preview)onPreview(preview.dataset.previewAttachment);
  });
  input.addEventListener('change',()=>{add([...input.files],chooserContext);});
  const kind=target=>target.closest('.draft-card')?'draft':target.closest('.composer')?'detail':null;
  document.addEventListener('dragover',e=>{if(kind(e.target)&&[...e.dataTransfer.types].includes('Files')){e.preventDefault();e.dataTransfer.dropEffect='copy';}});
  document.addEventListener('drop',e=>{const k=kind(e.target);if(k&&e.dataTransfer.files.length){e.preventDefault();add([...e.dataTransfer.files],getContext(k,e.target));}});
  document.addEventListener('paste',e=>{const k=kind(e.target);if(k&&e.clipboardData.files.length){e.preventDefault();add([...e.clipboardData.files],getContext(k,e.target));}});
}
