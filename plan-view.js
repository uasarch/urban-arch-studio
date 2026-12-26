// the floor plan on a project page: tap a room, or use the arrows, to walk through its photos
(() => {
  const root=document.querySelector('.pv'); if(!root) return;
  const $=s=>root.querySelector(s), S=JSON.parse($('script').textContent), box=$('.pv-photo'); let at=0;
  const make=i=>{ const s=S[i], im=new Image(); if(s.set){ im.sizes='(max-width: 1100px) 94vw, 40vw'; im.srcset=s.set; } im.src=s.src; im.alt=s.name; return im; };
  const show=i=>{ at=(i+S.length)%S.length; const s=S[at], mine=S.filter(x=>x.room===s.room), now=at, im=make(at);
    root.querySelectorAll('.pv-room').forEach(r=>{ const on=r.dataset.room===s.room; r.classList.toggle('on',on); r.setAttribute('aria-pressed',on); });
    $('.pv-cam').style.transform=`translate(${s.x}px,${s.y}px) rotate(${s.a}deg)`;
    $('.pv-bar b').textContent=s.name; $('.pv-bar small').textContent=mine.length>1?`Photo ${mine.indexOf(s)+1} of ${mine.length}`:'1 photo';
    const put=()=>{ if(now!==at) return; const old=[...box.children]; box.append(im); im.offsetWidth; im.classList.add('on'); setTimeout(()=>old.forEach(o=>o.remove()),360); make((at+1)%S.length); };
    (im.decode?im.decode():Promise.resolve()).then(put,put); };
  const go=r=>{ const k=r.dataset.room, i=S.findIndex(x=>x.room===k), n=S.filter(x=>x.room===k).length; show(S[at].room===k ? i+(at-i+1)%n : i); };
  root.addEventListener('click',e=>{ const r=e.target.closest('.pv-room'), b=e.target.closest('[data-step]'); if(r) go(r); else if(b) show(at+ +b.dataset.step); });
  root.addEventListener('keydown',e=>{ const r=e.target.closest('.pv-room'); if(r&&(e.key==='Enter'||e.key===' ')){ e.preventDefault(); go(r); } });
  let x0=null; box.addEventListener('touchstart',e=>{ x0=e.touches[0].clientX; },{passive:true}); box.addEventListener('touchend',e=>{ const d=e.changedTouches[0].clientX-x0; if(Math.abs(d)>40) show(at+(d<0?1:-1)); });
  show(Math.max(0, S.findIndex(x=>x.room===root.dataset.start)));
})();
