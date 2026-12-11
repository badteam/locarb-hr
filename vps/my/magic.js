/* LoCarb portal - Magic UI layer JS. ES5, no deps, idempotent. Off switch: open /my/?fx=0 (stays off on that device), /my/?fx=1 turns it back on. */
(function(){
  if(window.__mfx)return; window.__mfx=1;
  var S={app:'.app',badge:'.bdg,#bell-dot',card:'#f-login',btn:'#login-btn',desk:'#s-desk'};
  try{var q=/[?&]fx=([01])/.exec(location.search); if(q)localStorage.setItem('locarb-fx',q[1]); if(localStorage.getItem('locarb-fx')==='0')return;}catch(e){}
  var reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.documentElement.classList.add('fx');
  function ready(f){document.readyState==='loading'?document.addEventListener('DOMContentLoaded',f):f();}
  ready(function(){
    /* grid */
    if(!reduce){var g=document.createElement('div');g.className='mgrid';g.setAttribute('aria-hidden','true');
      function place(s){var c=Math.ceil(innerWidth/44),r=Math.ceil(innerHeight*.75/44);s.style.left=(Math.floor(Math.random()*c)*44+1)+'px';s.style.top=(Math.floor(Math.random()*r)*44+1)+'px';}
      for(var i=0;i<10;i++){var s=document.createElement('span');s.className='sq'+(i%3===0?' g':'');s.style.animationDelay=(i*.55)+'s';place(s);s.addEventListener('animationiteration',function(e){place(e.target)});g.appendChild(s);}
      var w=document.querySelector('.wall');if(w&&w.parentNode===document.body)document.body.insertBefore(g,w.nextSibling);else document.body.insertBefore(g,document.body.firstChild);}
    /* login card beam + shimmer button */
    var card=document.querySelector(S.card); if(card&&!card.querySelector('.mfx-beam')){if(getComputedStyle(card).position==='static')card.style.position='relative';var b=document.createElement('span');b.className='mfx-beam';b.setAttribute('aria-hidden','true');card.appendChild(b);}
    var btn=document.querySelector(S.btn); if(btn)btn.classList.add('mfx-btn');
    /* desk: watch for re-renders */
    var desk=document.querySelector(S.desk); if(!desk)return;
    function decorate(){
      var apps=desk.querySelectorAll(S.app);
      for(var i=0;i<apps.length;i++){var a=apps[i]; if(a.__mfx)continue; a.__mfx=1; a.style.setProperty('--i',i);
        if(!reduce){a.classList.add('mfx-in');}
        (function(el){function mv(x,y){var r=el.getBoundingClientRect();el.style.setProperty('--mx',(x-r.left)+'px');el.style.setProperty('--my',(y-r.top)+'px');}
          el.addEventListener('pointermove',function(e){mv(e.clientX,e.clientY)});
          el.addEventListener('pointerdown',function(e){mv(e.clientX,e.clientY);el.classList.add('mfx-lit')});
          ['pointerup','pointercancel','pointerleave'].forEach(function(ev){el.addEventListener(ev,function(){el.classList.remove('mfx-lit')})});})(a);}
      var bs=desk.querySelectorAll(S.badge);
      for(var j=0;j<bs.length;j++){var d=bs[j],to=parseInt((d.textContent||'').replace(/[^\d]/g,''),10);
        if(d.__mfxRun||d.__mfxv===to||isNaN(to)||to<1||d.hidden||reduce)continue; d.__mfxv=to; tick(d,to);}
    }
    function tick(el,to){el.__mfxRun=1;var t0=null,dur=900+Math.min(to,40)*40;
      el.style.setProperty('--mfxc',getComputedStyle(el).color);el.style.setProperty('--mfxn','0');el.classList.add('mfx-count');
      function step(t){if(!t0)t0=t;var p=Math.min(1,(t-t0)/dur),e=1-Math.pow(1-p,3);el.style.setProperty('--mfxn',String(Math.round(e*to)));
        if(p<1)requestAnimationFrame(step);else{el.classList.remove('mfx-count');el.__mfxRun=0;}}
      setTimeout(function(){requestAnimationFrame(step)},350);}
    decorate();
    if(window.MutationObserver){var pend=0;new MutationObserver(function(){if(pend)return;pend=1;requestAnimationFrame(function(){pend=0;decorate();});}).observe(desk,{childList:true,subtree:true});}
  });
})();
