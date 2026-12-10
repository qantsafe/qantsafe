/* Kept outside any "use client" module: a constant exported from a client module is not readable in a server layout. */
/**
 * Runs before first paint: marks the page as JS-driven (motion classes hide content until it is revealed), unless reduced
 * motion is asked for or the tab is hidden. A fallback reveals everything after 1.2 s, so nothing stays hidden if the app
 * never boots.
 */
export const MOTION_BOOT =
  "(function(){try{if(matchMedia('(prefers-reduced-motion: reduce)').matches||document.visibilityState==='hidden')return;var d=document.documentElement;d.classList.add('js');setTimeout(function(){if(window.__qsMotion)return;document.querySelectorAll('[data-reveal],.qs-rise').forEach(function(e){e.classList.add('on')})},1200)}catch(e){}})();";
