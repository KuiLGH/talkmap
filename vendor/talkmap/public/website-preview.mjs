// Website resources stay in the map without running remote pages in a reader.
export function websiteAddress(value){
  try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password?url:null;}catch{return null;}
}
export function showWebsitePreview(root,card){
  const doc=root.ownerDocument,url=websiteAddress(card.url),panel=doc.createElement('section');
  root.classList.add('website-mode');panel.className='website-preview';
  const label=doc.createElement('small');label.textContent=url?.hostname||'网站链接';
  const title=doc.createElement('h3');title.textContent=card.title||url?.hostname||'网站';
  const note=doc.createElement('p');note.textContent='网页在系统浏览器中打开，Talk Map 不自动加载网站脚本。链接卡片与笔记仍保存在地图里。';
  panel.append(label,title,note);
  if(url){const link=doc.createElement('a');link.className='website-open';link.textContent='在系统浏览器中打开 ↗';link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';const address=doc.createElement('p');address.className='website-address';address.textContent=url.href;panel.append(link,address);}
  else{const error=doc.createElement('p');error.textContent='此链接地址不受支持。';panel.append(error);}
  root.replaceChildren(panel);
}
