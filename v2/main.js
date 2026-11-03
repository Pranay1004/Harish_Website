const $=s=>document.querySelector(s),img=n=>(window.IMG&&IMG[n])||`images/${n}.webp`;
const SITES={dv:['D-Mart, Vasai',6],ra:['Radisson Blue Hotel, Alibaug',4],sp:['Seven Apple Hotel, Pune',4],sl:['Seven Apple Hotel, Lonavala',8]};
const SERVICES=[
['Waterproofing',['Brick-bat terrace treatment','Membrane and APP membrane coating','Crystalline waterproofing','Chemical coating','Injection grouting, epoxy and polymer','Water tank, basement and overhead tank','Mangalore tile roofs','Anti-shrinkage crack filling','Silicone treatment'],1],
['Structural repair and RCC',['Column jacketing, epoxy and polymer','Micro concrete','Steel reinforcement','Corrosion-inhibitor treatment','Pneumatic guniting','Sand-blasting','Expansion and separation joints','Coping treatment','Ferrocement chajja','RCC grill and brick work','RCC construction: foundations, columns, beams, slabs']],
['Painting and coatings',['External and internal painting','Plastic, luster, velvet-touch, texture, metallic','Plaster of Paris and gypsum','Synthetic plaster coating','Anti-algae and anti-fungal coating','UV-reflective coating','Epoxy floor and anti-corrosive coating','Floor and road marking paint']],
['Flooring and tiling',['Interlocking paver blocks','Chequered and anti-slip tiling','Wall tiling','Staircase and passage flooring','Rubber flooring and sealing','Lobby renovation']],
['Plumbing and drainage',['Drainage, delivery and looping lines','Internal and external plumbing','Gutter line repair','Chamber line repair','A/C drainage lines']],
['Consultancy',['Structural auditing','Project management consultancy','Measurements','Estimation and costing']]];
/* Sample text: replace with real client quotes, then set draft:false */
const QUOTES=[
{q:'The terrace was handed over on schedule and stayed dry through the monsoon.',w:'Project head, Seven Apple Hotel, Pune',draft:1},
{q:'The crew works neatly and the engineer on site answers every question.',w:'Site engineer, Radisson Blue Hotel, Alibaug',draft:1},
{q:'We call Mr. Jawade directly and the problem gets sorted.',w:'Facilities manager, D-Mart, Vasai',draft:1}];
const root=document.documentElement,tb=$('#theme');
tb.onclick=()=>{const t=root.dataset.theme=='dark'?'light':'dark';root.dataset.theme=t;try{localStorage.setItem('theme',t)}catch(e){}};
$('#svc').innerHTML=SERVICES.map(([h,l,lead])=>`<section${lead?' class="lead-svc"':''}><h3>${h}</h3><ul>${l.map(i=>`<li>${i}</li>`).join('')}</ul></section>`).join('');
$('#quotes').innerHTML=QUOTES.map(o=>`<blockquote><p>${o.q}</p><footer>${o.w}</footer>${o.draft?'<span class="draft">Sample text. Replace with a real client quote.</span>':''}</blockquote>`).join('');
const photos=[];for(const k in SITES)for(let i=1;i<=SITES[k][1];i++)photos.push({n:`${k}-${i}`,k,s:SITES[k][0]});
const grid=$('#grid'),chips=$('#chips');let cur=photos,idx=0;
const chipHtml=[['all','All sites']].concat(Object.entries(SITES).map(([k,v])=>[k,v[0]]));
chips.innerHTML=chipHtml.map(([k,t],i)=>`<button data-k="${k}" aria-pressed="${!i}">${t}</button>`).join('');
function show(k){cur=k=='all'?photos:photos.filter(p=>p.k==k);grid.innerHTML=cur.map((p,i)=>`<button data-i="${i}" aria-label="Enlarge photo from ${p.s}"><img src="${img(p.n)}" alt="Terrace and repair work at ${p.s}" loading="lazy"><span>${p.s}</span></button>`).join('');}
chips.onclick=e=>{const b=e.target.closest('button');if(!b)return;chips.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',x==b));show(b.dataset.k)};
show('all');
const lb=$('#lb');function open(i){idx=(i+cur.length)%cur.length;const p=cur[idx];lb.querySelector('img').src=img(p.n);lb.querySelector('img').alt=`Work at ${p.s}`;lb.querySelector('p').textContent=`${p.s}, photo ${idx+1} of ${cur.length}`;if(!lb.open)lb.showModal()}
grid.onclick=e=>{const b=e.target.closest('button');if(b)open(+b.dataset.i)};
lb.querySelector('.x').onclick=()=>lb.close();lb.querySelector('.pv').onclick=()=>open(idx-1);lb.querySelector('.nx').onclick=()=>open(idx+1);
lb.onclick=e=>{if(e.target==lb)lb.close()};
lb.addEventListener('keydown',e=>{if(e.key=='ArrowLeft')open(idx-1);if(e.key=='ArrowRight')open(idx+1)});
$('#form').onsubmit=e=>{e.preventDefault();const f=e.target,v=n=>f.elements[n].value.trim(),err=$('#err');
if(!v('n')||!/^[+\d][\d\s-]{7,}$/.test(v('p'))){err.textContent='Enter your name and a phone number we can call.';return}
err.textContent='';const m=`Hello, I am ${v('n')} (${v('p')}). I need help with: ${v('t')}.${v('m')?' Details: '+v('m'):''}`;
open_wa('https://wa.me/919833035703?text='+encodeURIComponent(m))};
const open_wa=u=>window.open(u,'_blank','noopener');
