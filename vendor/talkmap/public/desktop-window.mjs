import {tmMark} from './vendor/tm-mark.mjs';
export let desktopVersion='';
// Enable the window chrome only inside Electron; browser previews keep their layout.
if (window.talkmapDesktop) {
  document.body.classList.add('desktop-shell');
  const heading = document.querySelector('.workspace-heading small');
  if (heading) {
    heading.innerHTML = tmMark(25,true)+'Talk Map';
  }
  document.getElementById('workspace-header')?.setAttribute('aria-label', '窗口栏与项目操作');
}

if (window.talkmapDesktop) {
  try {
    const context = await window.talkmapDesktop.paths();
    desktopVersion=context.version||'';
    const version = document.querySelector('#settings-dialog .modal-footer small');
    if (version && context.version) version.textContent = 'Talk Map · 桌面版 ' + context.version;
    if (context.initialProjectId && context.migrationFingerprint &&
        localStorage.getItem('talk-map-desktop-migration') !== context.migrationFingerprint) {
      localStorage.setItem('talk-map-project', context.initialProjectId);
      localStorage.setItem('talk-map-desktop-migration', context.migrationFingerprint);
    }
  } catch { /* The local canvas remains usable if optional startup metadata is unavailable. */ }
}
