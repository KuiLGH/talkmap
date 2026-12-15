const curve='cubic-bezier(.22,1,.36,1)';
export function motionMode(preference='light',reduced=false,cardCount=0){
  if(reduced||preference==='off')return {name:'off',duration:0,distance:0};
  if(preference==='standard'&&cardCount<=120)return {name:'standard',duration:280,distance:30};
  return {name:'light',duration:160,distance:12};
}
// Only animate the incoming pane; never clone document bodies, images or iframes.
export function setupReaderMotion({getMode=()=> 'light',getCardCount=()=>0}={}){
  const detail=document.getElementById('detail'),reduced=matchMedia('(prefers-reduced-motion: reduce)');let active=null;
  function clear(){active?.cancel();active=null;}
  function snapshot(){clear();return null;}
  function enter(){clear();const mode=motionMode(getMode(),reduced.matches,getCardCount());if(!mode.duration||document.hidden)return;
    const animation=detail.animate([{transform:'translateX('+mode.distance+'px)',opacity:mode.name==='light'?.86:.65},{transform:'translateX(0)',opacity:1}],{duration:mode.duration,easing:curve});active=animation;
    animation.finished.catch(()=>{}).finally(()=>{if(active===animation){animation.cancel();active=null;}});
  }
  reduced.addEventListener('change',clear);document.addEventListener('visibilitychange',()=>{if(document.hidden)clear();});
  return {snapshot,enter,clear};
}
