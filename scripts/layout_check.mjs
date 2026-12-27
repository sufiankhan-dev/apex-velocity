import * as THREE from 'three';
const layouts = {
  desert: [[-220,-434],[60,-440],[340,-432],[560,-410],[720,-310],[790,-120],[760,80],[640,200],[470,250],[430,420],[280,560],[40,565],[-140,450],[-310,500],[-520,470],[-680,330],[-740,110],[-690,-90],[-560,-270],[-440,-360],[-330,-405]],
  alpine: [[-200,-430],[-40,-445],[150,-425],[330,-360],[420,-230],[360,-80],[210,-20],[160,130],[280,250],[450,330],[440,500],[260,570],[90,490],[-20,360],[-170,400],[-330,540],[-520,500],[-640,340],[-560,160],[-420,80],[-460,-80],[-600,-200],[-540,-370],[-370,-420]],
  neon: [[-360,-220],[-120,-220],[180,-220],[420,-220],[560,-150],[610,0],[560,150],[400,220],[200,210],[120,330],[160,470],[40,600],[-140,600],[-260,520],[-320,380],[-480,300],[-620,220],[-680,60],[-620,-100],[-480,-180]],
  coast: [[-520,-340],[-300,-345],[-80,-335],[140,-330],[340,-310],[480,-220],[570,-80],[590,70],[520,210],[400,340],[220,420],[20,410],[-160,430],[-340,390],[-500,310],[-630,200],[-690,50],[-650,-120],[-600,-250]]
};
for (const [name, pts] of Object.entries(layouts)) {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x,z])=>new THREE.Vector3(x,0,z)), true, 'centripetal', 0.5);
  const L = curve.getLength(); const N = 1000; let minR=1e9; const radii=[];
  const tg = []; for(let i=0;i<N;i++){ tg.push(curve.getTangentAt(i/N)); }
  for(let i=0;i<N;i++){ const a=tg[(i-2+N)%N], b=tg[(i+2)%N]; const ang=Math.acos(Math.max(-1,Math.min(1,a.dot(b)))); const ds=L/N*4; const k=ang/ds; if(k>1e-3){ const r=1/k; radii.push(r); if(r<minR && r>8) minR=r; } }
  radii.sort((a,b)=>a-b);
  console.log(name, 'length', Math.round(L), 'minR', Math.round(minR), 'p10R', Math.round(radii[Math.floor(radii.length*0.1)]), 'p25R', Math.round(radii[Math.floor(radii.length*0.25)]));
}
