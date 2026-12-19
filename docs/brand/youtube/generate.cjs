const { chromium } = require('playwright');
const fs = require('fs');
const INK='#2B2A28',SUN='#FFC53D',TEAL='#2EC4B6',CORAL='#FF7A50',LILAC='#7C6CF0',SKY='#3BA9FF',CREAM='#FAF6EF',NIGHT='#1B1830';
const sp=(cx,cy,r,f,o=1)=>{const k=r*.18;return `<path opacity="${o}" d="M${cx},${cy-r} C${cx+k},${cy-k} ${cx+k},${cy-k} ${cx+r},${cy} C${cx+k},${cy+k} ${cx+k},${cy+k} ${cx},${cy+r} C${cx-k},${cy+k} ${cx-k},${cy+k} ${cx-r},${cy} C${cx-k},${cy-k} ${cx-k},${cy-k} ${cx},${cy-r} Z" fill="${f}"/>`};
function face(m){const x=100,y=128;const ch=`<ellipse cx="${x-33}" cy="${y+16}" rx="8" ry="5" fill="#FF5C8A" opacity=".45"/><ellipse cx="${x+33}" cy="${y+16}" rx="8" ry="5" fill="#FF5C8A" opacity=".45"/>`;
 if(m==='joy')return `<path d="M${x-25},${y+2} Q${x-17},${y-10} ${x-9},${y+2} M${x+9},${y+2} Q${x+17},${y-10} ${x+25},${y+2}" fill="none" stroke="${INK}" stroke-width="5.5" stroke-linecap="round"/><path d="M${x-16},${y+13} Q${x},${y+36} ${x+16},${y+13} Z" fill="${INK}"/>`+ch;
 const eye=(ex)=>`<ellipse cx="${ex}" cy="${y}" rx="7" ry="10" fill="${INK}"/><circle cx="${ex+2}" cy="${y-4}" r="2.6" fill="#fff"/>`;
 return eye(x-17)+eye(x+17)+`<path d="M${x-13},${y+17} Q${x},${y+29} ${x+13},${y+17}" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>`+ch;}
const vohnyk=(m,sparks=true,id='g')=>`<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><defs><radialGradient id="${id}" cx="38%" cy="30%" r="80%"><stop offset="0" stop-color="${SUN}"/><stop offset=".45" stop-color="${CORAL}"/><stop offset="1" stop-color="${LILAC}"/></radialGradient></defs><path d="M104,14 C112,40 128,52 146,72 C162,90 168,108 168,126 A68,68 0 0 1 32,126 C32,100 46,82 62,68 C64,84 72,92 82,96 C76,70 84,40 104,14 Z" fill="url(#${id})"/><ellipse cx="72" cy="104" rx="14" ry="20" fill="#fff" opacity=".28" transform="rotate(-25 72 104)"/>${face(m)}${sparks?sp(160,40,16,SUN)+sp(178,70,7,TEAL):''}</svg>`;
const fonts=`<link href="https://fonts.googleapis.com/css2?family=Unbounded:wght@600;700;800&family=Nunito:wght@700;800&display=block" rel="stylesheet">`;
const base=`*{margin:0;box-sizing:border-box}body{overflow:hidden}`;
const word=(c1,c2)=>`<span style="color:${c1}">AI</span><span style="color:${c2}">-TUTOR</span>`;
// scattered decorative sparks/dots in svg layer
function deco(w,h,cols,seed,n){let s=seed;const r=()=>(s=(s*9301+49297)%233280)/233280;let o='';for(let i=0;i<n;i++){const x=r()*w,y=r()*h,c=cols[i%cols.length];if(w>2000&&x>440&&x<2120&&y>440&&y<1000)continue;o+= i%3===0?sp(x,y,10+r()*26,c,.85):`<circle cx="${x}" cy="${y}" r="${6+r()*18}" fill="${c}" opacity="${.25+r()*.4}"/>`;}return `<svg width="${w}" height="${h}" style="position:absolute;inset:0">${o}</svg>`;}
const pages={
 'ua-avatar.png':[800,800,`<body style="width:800px;height:800px;background:radial-gradient(circle at 50% 45%,#FFF3D6 0%,${CREAM} 55%,#FFE2D3 100%);position:relative">
  <svg width="800" height="800" style="position:absolute;inset:0">${[0,30,60,90,120,150,180,210,240,270,300,330].map(a=>`<rect x="392" y="40" width="16" height="90" rx="8" fill="${SUN}" opacity=".35" transform="rotate(${a} 400 400)"/>`).join('')}</svg>
  <div style="position:absolute;left:110px;top:95px;width:580px;height:580px">${vohnyk('joy',true,'a')}</div></body>`],
 'edu-avatar.png':[800,800,`<body style="width:800px;height:800px;background:radial-gradient(circle at 50% 42%,#2C2750 0%,${NIGHT} 70%);position:relative">
  <svg width="800" height="800" style="position:absolute;inset:0"><circle cx="400" cy="400" r="330" fill="none" stroke="${TEAL}" stroke-width="10" opacity=".9"/></svg>
  <div style="position:absolute;left:150px;top:120px;width:500px;height:500px">${vohnyk('calm',true,'b')}</div></body>`],
 'edu-watermark.png':[300,300,`<body style="width:300px;height:300px;background:transparent;position:relative">
  <svg width="300" height="300" style="position:absolute;inset:0"><circle cx="150" cy="150" r="146" fill="${NIGHT}"/><circle cx="150" cy="150" r="136" fill="none" stroke="${TEAL}" stroke-width="8"/></svg>
  <div style="position:absolute;left:48px;top:40px;width:204px;height:204px">${vohnyk('calm',false,'w')}</div></body>`],
 'ua-banner.png':[2560,1440,`<body style="width:2560px;height:1440px;position:relative;background:linear-gradient(115deg,${CORAL} 0%,#FF8F6B 30%,#A07AF0 70%,${LILAC} 100%)">
  ${deco(2560,1440,[SUN,"#fff",TEAL,SKY,"#fff"],7,110)}
  <div style="position:absolute;left:507px;top:508px;width:1546px;height:423px;display:flex;align-items:center;gap:56px;padding:0 60px">
   <div style="width:360px;height:360px;flex:none;filter:drop-shadow(0 16px 30px rgba(43,42,40,.25))">${vohnyk('joy',true,'c')}</div>
   <div style="font-family:Unbounded;color:#fff">
    <div style="font-size:120px;font-weight:800;letter-spacing:-.03em;line-height:1">${word(SUN,'#fff')}</div>
    <div style="font-size:64px;font-weight:700;margin-top:22px;line-height:1.1;letter-spacing:-.01em">Вчимося з Вогником</div>
    <div style="font-family:Nunito;font-size:37px;font-weight:800;margin-top:22px;line-height:1.3;white-space:nowrap;opacity:.97">Тато створює уроки для доньки<br>і ділиться ними з дітьми України по всьому світу</div>
   </div></div></body>`],
 'edu-banner.png':[2560,1440,`<body style="width:2560px;height:1440px;position:relative;background:radial-gradient(ellipse at 30% 50%,#2E2856 0%,${NIGHT} 65%)">
  ${deco(2560,1440,[TEAL,LILAC,SUN,CORAL],11,80)}
  <div style="position:absolute;left:507px;top:508px;width:1546px;height:423px;display:flex;align-items:center;gap:56px;padding:0 70px">
   <div style="width:330px;height:330px;flex:none">${vohnyk('calm',true,'d')}</div>
   <div style="font-family:Unbounded;color:#fff">
    <div style="font-size:112px;font-weight:800;letter-spacing:-.03em;line-height:1">${word(CORAL,'#fff')} <span style="color:${TEAL}">EDU</span></div>
    <div style="font-family:Nunito;font-size:46px;font-weight:800;margin-top:28px;line-height:1.25;color:#E9E6FF">AI and online safety, made simple.<br>Courses for adults</div><div style="font-family:Nunito;font-size:34px;font-weight:700;margin-top:18px;line-height:1.3;color:#B9B3E6">Штучний інтелект і цифрова безпека простими словами</div>
   </div></div></body>`],
};
(async()=>{const b=await chromium.launch();fs.mkdirSync('out',{recursive:true});
 for(const [f,[w,h,body]] of Object.entries(pages)){const p=await b.newPage({viewport:{width:w,height:h}});
  await p.setContent(`<!doctype html><html><head><meta charset="utf-8">${fonts}<style>${base}</style></head>${body}</html>`,{waitUntil:'networkidle'});
  await p.evaluate(()=>document.fonts.ready);console.log(f,await p.evaluate(()=>document.fonts.check('800 40px Unbounded')));
  await p.screenshot({path:'out/'+f,omitBackground:f.includes('watermark')});await p.close();}
 await b.close();})();
