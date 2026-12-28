// What moves on nefas.app: the light that travels, figures that play when they come into view, tabs, folds and the theme.
(function(){
  var doc=document.documentElement, reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $=function(s,r){return (r||document).querySelector(s)}, $$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};

  /* the photo of the other theme is fetched when the page is there, or at once when it is wanted */
  function other(){$$('img[data-src]').forEach(function(i){i.sizes=i.sizes||'100vw';i.srcset=i.dataset.srcset;i.src=i.dataset.src;i.removeAttribute('data-src')})}
  if(doc.getAttribute('data-theme')==='dark')other();else addEventListener('load',function(){(window.requestIdleCallback||function(f){setTimeout(f,900)})(other)});

  /* theme */
  $('#theme').addEventListener('click',function(){
    other();var n=doc.getAttribute('data-theme')==='dark'?'light':'dark';
    doc.setAttribute('data-theme',n);try{localStorage.setItem('nefas-theme',n)}catch(e){}
  });

  /* the menu on a phone: a press outside, Escape or a link closes it, and the page behind stands still */
  (function(){
    var menu=$('#burger'); if(!menu)return;
    menu.addEventListener('toggle',function(){doc.classList.toggle('burger-open',menu.open)});
    document.addEventListener('click',function(e){if(menu.open&&(!menu.contains(e.target)||e.target.closest('nav a')))menu.open=false});
    document.addEventListener('keydown',function(e){if(e.key==='Escape'&&menu.open){menu.open=false;$('summary',menu).focus()}});
    addEventListener('resize',function(){if(menu.open&&innerWidth>1100)menu.open=false});
    addEventListener('pageshow',function(){menu.open=false});
  })();

  /* words that appear one after another */
  function prep(el){
    if(el._w)return; var out=[];
    (function walk(node){
      $$(':scope > *',node);
      Array.prototype.slice.call(node.childNodes).forEach(function(n){
        if(n.nodeType===3){var parts=n.textContent.split(/(\s+)/),f=document.createDocumentFragment();
          parts.forEach(function(p){if(!p)return;if(/^\s+$/.test(p)){f.appendChild(document.createTextNode(' '))}else{var s=document.createElement('span');s.className='w';s.textContent=p;f.appendChild(s);out.push(s)}});
          node.replaceChild(f,n)}
        else if(n.nodeType===1){out.push(n);n.classList.add('w');}
      });
    })(el);
    el._w=out;
  }
  function play(win){
    if(reduce)return;
    var els=$$('[data-type]',win), t=250;
    els.forEach(function(el){prep(el);el.classList.add('typing');el._w.forEach(function(w){w.classList.remove('on')})});
    (win._timers||[]).forEach(clearTimeout); win._timers=[];
    els.forEach(function(el){
      var prev=el.previousElementSibling;
      el.style.opacity=0; if(prev&&prev.classList.contains('you')&&el!==els[0]){prev.style.opacity=0;win._timers.push(setTimeout(function(){prev.style.transition='opacity .4s';prev.style.opacity=1},t));t+=500}
      win._timers.push(setTimeout(function(){el.style.transition='opacity .3s';el.style.opacity=1},t));
      el._w.forEach(function(w){t+=42;win._timers.push(setTimeout(function(){w.classList.add('on')},t))});
      t+=500;
    });
  }


  var page=document.body.getAttribute('data-page')||'';
  /* small parts every page can use */
  function tabsets(){
    $$('[data-tabs]').forEach(function(set){
      var bs=$$('[data-tab]',set),ps=$$('[data-panel]',set);
      set.classList.add('live');
      bs.forEach(function(b,i){b.addEventListener('click',function(){bs.forEach(function(x,k){x.classList.toggle('on',i===k)});ps.forEach(function(p,k){p.classList.toggle('on',i===k)})})});
    });
  }
  function folds(){ $$('.qa > li').forEach(function(li){var b=$('button',li);if(b)b.addEventListener('click',function(){var o=li.classList.toggle('open');b.setAttribute('aria-expanded',o)})}); }
  function copies(){ $$('[data-c]').forEach(function(b){b.addEventListener('click',function(){try{navigator.clipboard.writeText(b.dataset.c)}catch(e){}var t=b.textContent;b.textContent='Copied';setTimeout(function(){b.textContent=t},1600)})}); }
  function inView(){
    if(!('IntersectionObserver' in window)||reduce){$$('.zero').forEach(function(e){e.classList.remove('zero')});return}
    doc.classList.add('anim');
    var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}})},{rootMargin:'0px 0px -8% 0px',threshold:.08});
    $$('.rise').forEach(function(el){io.observe(el)});
    setTimeout(function(){$$('.rise').forEach(function(el){var r=el.getBoundingClientRect();if(r.top<innerHeight)el.classList.add('in')})},60);
    var io2=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){io2.unobserve(e.target);var el=e.target;el.classList.remove('zero');if(el.dataset.play==='type')play(el)}})},{threshold:.4});
    $$('[data-play="type"],.zero').forEach(function(el){io2.observe(el)});
  }
  function spy(){
    /* marks the link of the part you are reading, and moves the light on a floor plan if there is one */
    var links=$$('[data-spy] a[href^="#"]'); if(!links.length||!('IntersectionObserver' in window))return;
    var patch=$('#patch2'),map={};
    links.forEach(function(a){map[a.getAttribute('href').slice(1)]=a});
    var io=new IntersectionObserver(function(es){es.forEach(function(e){if(!e.isIntersecting)return;var a=map[e.target.id];if(!a)return;
      links.forEach(function(l){l.classList.toggle('on',l===a)});
      if(patch&&a.dataset.xy){var p=a.dataset.xy.split(',');patch.style.transform='translate('+p[0]+'px,'+p[1]+'px)'+(p[2]?' scale('+(p[3]||1)+','+p[2]+')':'');$$('.plan g[data-l]').forEach(function(g){g.classList.toggle('lit',g.dataset.l===a.dataset.room)})}
    })},{rootMargin:'-30% 0px -55% 0px'});
    Object.keys(map).forEach(function(id){var t=document.getElementById(id);if(t)io.observe(t)});
  }
  function shelf(){
    var slabs=$$('.slab'),cards=$$('.shelf-info > div'); if(!slabs.length)return;
    function pick(i){slabs.forEach(function(s,k){s.classList.toggle('on',i===k)});cards.forEach(function(c,k){c.classList.toggle('on',i===k)})}
    slabs.forEach(function(s,i){s.addEventListener('click',function(){pick(i)});s.addEventListener('mouseenter',function(){pick(i)})});
    doc.classList.add('shelf-live');pick(Math.max(0,slabs.findIndex(function(s){return s.classList.contains('on')})));
  }
  function voiceBars(){
    $$('.wave').forEach(function(wave){if(wave.children.length)return;
      var hs=[.2,.34,.5,.3,.62,.86,.56,.4,.7,.94,.6,.34,.48,.76,.52,.3,.44,.66,.9,.58,.36,.24,.46,.7,.5,.3,.2,.38,.56,.32,.22,.16];
      hs.forEach(function(h,i){var b=document.createElement('i');b.style.setProperty('--h',h);b.style.setProperty('--h2',Math.max(.12,1.1-h).toFixed(2));b.style.setProperty('--t',(0.8+((i*37)%9)/10)+'s');wave.appendChild(b)});
    });
  }
  function drift(){
    var ds=$$('[data-drift]').map(function(el){return {el:el,k:parseFloat(el.dataset.drift),host:el.tagName==='IMG'?el.parentNode:(el.closest('section')||el.parentNode)}}),tk=false;
    if(reduce||!ds.length)return;
    function run(){tk=false;var vh=innerHeight;ds.forEach(function(d){var r=d.host.getBoundingClientRect();if(r.bottom<-100||r.top>vh+100)return;var c=(r.top+r.height/2-vh/2);d.el.style.transform='translate3d('+(-c*d.k*.35).toFixed(1)+'px,'+(d.k<0?(c*d.k).toFixed(1):0)+'px,0)'})}
    addEventListener('scroll',function(){if(!tk){tk=true;requestAnimationFrame(run)}},{passive:true});run();
  }
  if(page!=='home'){doc.classList.add('tabs');voiceBars();tabsets();folds();copies();inView();spy();shelf();drift();return;}

  /* things that start when they come into view */
  var once=new WeakSet();
  if('IntersectionObserver' in window && !reduce){
    doc.classList.add('anim');
    var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}})},{rootMargin:'0px 0px -8% 0px',threshold:.08});
    $$('.rise').forEach(function(el){io.observe(el)});
    setTimeout(function(){$$('.rise').forEach(function(el){var r=el.getBoundingClientRect();if(r.top<innerHeight)el.classList.add('in')})},60);
    var io2=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting&&!once.has(e.target)){once.add(e.target);var el=e.target;
      if(el.id==='tokenwin'){el.classList.remove('zero')}
      else if(el.dataset.play==='type'&&!el.closest('.rv')&&!el.closest('.pane')){play(el)}
    }})},{threshold:.45});
    $$('[data-play="type"]').forEach(function(el){io2.observe(el)}); io2.observe($('#tokenwin'));
  } else { $('#tokenwin').classList.remove('zero'); }

  /* voice bars */
  var wave=$('#wave'),hs=[.2,.34,.5,.3,.62,.86,.56,.4,.7,.94,.6,.34,.48,.76,.52,.3,.44,.66,.9,.58,.36,.24,.46,.7,.5,.3,.2,.38,.56,.32,.22,.16];
  hs.forEach(function(h,i){var b=document.createElement('i');b.style.setProperty('--h',h);b.style.setProperty('--h2',Math.max(.12,1.1-h).toFixed(2));b.style.setProperty('--t',(0.8+((i*37)%9)/10)+'s');wave.appendChild(b)});

  /* tabs for the code */
  doc.classList.add('tabs');
  var cts=$$('#codetabs button'),cps=$$('#codes pre');
  cts.forEach(function(b,i){b.addEventListener('click',function(){cts.forEach(function(x,j){x.classList.toggle('on',i===j);cps[j].classList.toggle('on',i===j)})})});

  /* questions */
  $$('#qa > li').forEach(function(li){$('button',li).addEventListener('click',function(){var o=li.classList.toggle('open');this.setAttribute('aria-expanded',o)})});

  /* copy */
  copies();

  /* rooms: the light moves from room to room */
  var rt=innerWidth>720,played=new WeakSet();doc.classList.toggle('rtabs',rt);
  var rvs=$$('#roomview .rv'),rms=$$('.plan .rm'),labs=$$('.plan g[data-l]'),patch=$('#patch'),cur=-1,auto=null,userTook=false;
  var spots=[[72,118],[258,118],[404,118],[36,330+168],[188,330+168],[372,330+168]];
  function room(i,fromUser){
    if(i===cur)return; cur=i;
    if(rt)rvs.forEach(function(r,j){r.classList.toggle('on',i===j)});
    labs.forEach(function(g,j){g.classList.toggle('lit',i===j)});
    patch.style.transform='translate('+spots[i][0]+'px,'+spots[i][1]+'px)'+(spots[i][2]?' scale('+spots[i][2]+',1)':'');
    var r=rvs[i],w=$('[data-play="type"]',r),pic=$('#pic'),task=$('#task');
    if(!rt&&played.has(r))return; played.add(r);
    if(w)play(w);
    if(i===3&&!reduce){pic.classList.add('zero');void pic.offsetWidth;pic.classList.remove('zero')}
    if(i===5&&!reduce){task.classList.add('zero');void task.offsetWidth;task.classList.remove('zero');$$('.plan-steps li',task).forEach(function(li,k){li.style.transitionDelay=(.25+k*.3)+'s'})}
    if(fromUser){userTook=true;clearInterval(auto)}
  }
  rms.forEach(function(r){r.addEventListener('click',function(){if(rt)room(+r.dataset.r,true);else rvs[+r.dataset.r].scrollIntoView({behavior:reduce?'auto':'smooth',block:'start'})})});
  /* label positions sit inside the lit patch */
  spots=[[18,30],[246,30],[394,26],[18,410],[183,410,1.16],[346,410]];
  room(0);
  if('IntersectionObserver' in window && !reduce){
    new IntersectionObserver(function(es){es.forEach(function(e){
      clearInterval(auto);
      if(rt&&e.isIntersecting&&!userTook){auto=setInterval(function(){room((cur+1)%6)},5200)}
    })},{threshold:.35}).observe($('#roomview'));
    var rio=new IntersectionObserver(function(es){es.forEach(function(e){if(!rt&&e.isIntersecting)room(rvs.indexOf(e.target))})},{rootMargin:'-35% 0px -45% 0px'});
    rvs.forEach(function(r){rio.observe(r)});
  }

  /* ruler */
  var mark=$('#mark'),ruler=$('#ruler'),bars=$$('.mbar'),mt=$('#marktxt'),mi=1,names=['8 GB','16 GB','24 GB'];
  function setMark(i){mi=i;var w=ruler.clientWidth;mark.style.transform='translateX('+(w*[0.012,.345,.678][i])+'px)';mt.textContent='Your computer, '+names[i];bars.forEach(function(b){b.classList.toggle('fit',+b.dataset.min<=i)})}
  setMark(1); addEventListener('resize',function(){setMark(mi)});
  if('IntersectionObserver' in window && !reduce){
    var rti=null;new IntersectionObserver(function(es){es.forEach(function(e){clearInterval(rti);if(e.isIntersecting){rti=setInterval(function(){setMark((mi+1)%3)},3800)}})},{threshold:.4}).observe(ruler);
  }

  /* the start scene: sunlight lands on each step */
  var steps=$$('#steps .step'),panes=$('#panes'),sun=$('#sun'),start=$('#start'),active=-2,pinOK=false;
  var dlbar=$('#dlbar'),dlnum=$('#dlnum'),dlstate=$('#dlstate'),dlraf=null,size=parseFloat(dlnum.textContent);
  function download(){
    if(reduce)return; cancelAnimationFrame(dlraf);
    dlbar.classList.add('zero');void dlbar.offsetWidth;dlbar.classList.remove('zero');
    var t0=performance.now();dlstate.textContent='Downloading';
    (function tick(now){var p=Math.min(1,(now-t0)/2600),e=.04+.96*(1-Math.pow(1-p,2.2));dlnum.textContent=(size*e).toFixed(1);if(p<1){dlraf=requestAnimationFrame(tick)}else{dlnum.textContent=size.toFixed(1);dlstate.textContent='Done. Ready to use.'}})(t0);
  }
  function setStep(i){
    if(i===active)return; active=i;
    steps.forEach(function(s,j){s.classList.toggle('on',i===j)});
    $$('.pane',panes).forEach(function(p,j){p.classList.toggle('on',i===j||(i<0&&j===0))});
    if(i<0){sun.style.opacity=0;sun.style.transform='translateY(-420px)'}
    else{sun.style.opacity=1;sun.style.transform='translateY('+(i*112)+'px)'}
    if(i===2)download();
    if(i===3)play($('#askwin'));
  }
  function pinMode(){
    var want=innerWidth>1100&&innerHeight>=680&&!reduce&&CSS.supports('position','sticky');
    if(want===pinOK)return; pinOK=want;
    doc.classList.toggle('pin',want);
    if(want){steps.forEach(function(s){panes.appendChild($('.pane',s))});active=-2;onScroll()}
    else{$$('.pane',panes).forEach(function(p,j){steps[j].appendChild(p);p.classList.remove('on')});steps.forEach(function(s){s.classList.remove('on')})}
  }

  /* one scroll loop: start scene and drifting light */
  var drifters=$$('[data-drift]').map(function(el){return {el:el,k:parseFloat(el.dataset.drift),host:el.closest('section')}}),ticking=false,wire=$('#wire');
  function onScroll(){
    ticking=false; var vh=innerHeight;
    if(pinOK){var r=start.getBoundingClientRect(),total=r.height-vh,p=-r.top/total;
      if(r.top>vh*.45)setStep(-1); else setStep(Math.max(0,Math.min(3,Math.floor(p*4.2))));}
    if(!reduce){drifters.forEach(function(d){var r=d.host.getBoundingClientRect();if(r.bottom<-100||r.top>vh+100)return;var c=(r.top+r.height/2-vh/2);d.el.style.transform='translate3d('+(-c*d.k*.35).toFixed(1)+'px,'+(d.k<0?(c*d.k).toFixed(1):0)+'px,0)'})}
  }
  addEventListener('scroll',function(){if(!ticking){ticking=true;requestAnimationFrame(onScroll)}},{passive:true});
  addEventListener('resize',function(){pinMode();onScroll();sizeWire();var n=innerWidth>720;if(n!==rt){rt=n;doc.classList.toggle('rtabs',rt);rvs.forEach(function(r,j){r.classList.toggle('on',rt?j===Math.max(cur,0):j===0)})}});
  function sizeWire(){var w=wire.getBoundingClientRect().width;wire.style.setProperty('--len',Math.max(60,w-12)+'px')}
  pinMode();onScroll();sizeWire();

  /* phone layout: light lands on a step as it comes into view */
  if('IntersectionObserver' in window && !reduce){
    var seen=new WeakSet();
    new IntersectionObserver(function(es){es.forEach(function(e){if(!pinOK&&e.isIntersecting&&!seen.has(e.target)){seen.add(e.target);var j=steps.indexOf(e.target);if(j===2)download();if(j===3)play($('#askwin'))}})},{threshold:.6}).observe(steps[2]);
  }
})();
