// One monogram for the title bar, Windows launcher and tray.
export function tmMark(size=25,compact=false){
  const tiny=size<=24;
  const fill=compact?'#c0f5dd':'url(#pine)';
  const ink=compact?'#103f35':'#fcfffa';
  const mint=compact?'#166e57':'#a2f3ce';
  return `<svg xmlns="http://www.w3.org/2000/svg" class="studio-mark" aria-hidden="true"
       width="${size}" height="${size}" viewBox="0 0 100 100" fill="none">
    <defs>
      <linearGradient id="pine" x1="0" y1="0" x2=".8" y2="1">
        <stop stop-color="#20856a"/><stop offset=".53" stop-color="#0c604e"/><stop offset="1" stop-color="#073c37"/>
      </linearGradient>
    </defs>
    <rect x="1" y="1" width="98" height="98" rx="24" fill="${fill}"/>
    ${compact||tiny?'':'<rect x="2.5" y="2.5" width="95" height="95" rx="22.5" stroke="#ffffff" stroke-opacity=".19" stroke-width="1.4"/>'}
    <path d="M15 31H40M27.5 31V70" stroke="${ink}" stroke-width="${tiny?11:10}" stroke-linecap="round"/>
    <path d="M52 70V31L68.5 53L85 31V70" stroke="${mint}" stroke-width="${tiny?10:9.5}" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
}
