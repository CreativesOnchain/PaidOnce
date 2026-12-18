// Shared 24px icon grid. Paths stay crisp at small sizes and inherit context colors.
const icons={
 edit:'<path d="m4 16 12-12q1.6-1.6 3 0l1 1q1.6 1.4 0 3L8 20l-5 1ZM14 6l4 4"/>',
 sun:'<circle cx="12" cy="12" r="4"/><path d="M12 1.5v2.2M12 20.3v2.2M1.5 12h2.2m16.6 0h2.2M4.5 4.5l1.6 1.6m11.8 11.8 1.6 1.6m0-15-1.6 1.6M6.1 17.9l-1.6 1.6"/>',
 moon:'<path d="M20.7 14.2A9 9 0 0 1 9.8 3.3a8.5 8.5 0 1 0 10.9 10.9z"/>',
 alert:'<path d="M10.35 4a1.95 1.95 0 0 1 3.3 0l8 14A1.9 1.9 0 0 1 20 21H4a1.9 1.9 0 0 1-1.65-3zM12 9v4.6m0 3.1v.1"/>',
 pause:'<circle cx="12" cy="12" r="9.3"/><path d="M10 9v6m4-6v6"/>',
 coins:'<path d="M3 9V5m18 0v5M3 9c0 1.7 4 3 9 3s9-1.3 9-3M3 13v-3m18 0v4M3 13c0 1.7 4 3 9 3s9-1.3 9-3M3 14v4c0 1.7 4 3 9 3s9-1.3 9-3v-4"/><ellipse cx="12" cy="5.5" rx="9" ry="3.5"/>',
 pulse:'<path d="M2 12h5l3-9 4 18 3-9h5"/>',
 expand:'<path d="M7 7h10v10m0-10L7 17"/>',
 command:'<path d="M8 8H5a3 3 0 1 1 3-3v14a3 3 0 1 1-3-3h14a3 3 0 1 1-3 3V5a3 3 0 1 1 3 3z"/>',

 grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
 review:'<path d="M3 14h5l2 3h4l2-3h5M10 4H7a2 2 0 0 0-2 1.5L2 14v4a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-4l-1.6-4.5"/><circle cx="16" cy="5" r="3" fill="currentColor" stroke="none"/>',
 layers:'<path d="m12 2 10 5.5L12 13 2 7.5zM2 12l10 5.5L22 12M2 16.5 12 22l10-5.5"/>',
 history:'<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6m3-3v5l3 2"/>',
 flask:'<path d="M9 3h6M10 3v6l-6 10q-.5 2 2 2h12q2.5 0 2-2L14 9V3M7 14h10"/>',
 help:'<circle cx="12" cy="12" r="9.5"/><path d="M9.2 9a2.9 2.9 0 1 1 4.3 2.4q-1.5.8-1.5 2.1M12 17h.01"/>',
 book:'<path d="M12 6Q8 3 2 5v14q5-2 10 1 5-3 10-1V5Q16 3 12 6v14"/>',
 settings:'<circle cx="12" cy="12" r="3.2"/><path d="m10 2-.8 2.5L7 5.7l-2.5-.5L2.3 9l1.9 1.8V13l-2 2 2.3 3.9 2.6-.5 2 1.1.9 2.5h4l.8-2.5 2.2-1.2 2.6.5L22 15l-2-2v-2.2L21.8 9l-2.3-3.8-2.5.5-2.2-1.2L14 2z"/>',
 panel:'<rect x="2.5" y="4" width="19" height="16" rx="2.5"/><path d="M9 4v16"/>',
 menu:'<path d="M3 5h18M3 12h18M3 19h18"/>',
 next:'<path d="m9 6 6 6-6 6"/>',prev:'<path d="m15 6-6 6 6 6"/>',down:'<path d="m6 9 6 6 6-6"/>',
 arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',upRight:'<path d="M5 19 19 5M6 5h13v13"/>',
 plus:'<path d="M5 12h14M12 5v14"/>',close:'<path d="M6 6l12 12M18 6 6 18"/>',
 tick:'<path d="m5 12 5 5 10-11"/>',check:'<circle cx="12" cy="12" r="9.4"/><path d="m8 12 2.7 2.8L16.2 9"/>',
 warning:'<circle cx="12" cy="12" r="9.4"/><path d="M12 7v6m0 3.5v.1"/>',
 info:'<circle cx="12" cy="12" r="9.2"/><path d="M12 11v5m0-9v.15"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4m8-4v4"/>',
 search:'<circle cx="10.5" cy="10.5" r="7.2"/><path d="m16 16 5 5"/>',
 filter:'<path d="M3 7h3m5 0h10M3 17h10m5 0h3"/><circle cx="8.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/>',
 copy:'<rect x="8" y="8" width="12.5" height="13" rx="2"/><path d="M15.5 5V4q0-1.5-2-1.5h-9q-2 0-2 2v9q0 2 2 2H5"/>',
 download:'<path d="M12 3v12m-5-5 5 5 5-5M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4"/>',
 upload:'<path d="M12 16V4m-5 5 5-5 5 5M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4"/>',
 clock:'<circle cx="12" cy="12" r="9.4"/><path d="M12 6.5V12l3.8 2.3"/>',
 sort:'<path d="M8 20V4M4 8l4-4 4 4m4-4v16m-4-4 4 4 4-4"/>',desc:'<path d="M12 4v16m-6-6 6 6 6-6"/>',
 eye:'<path d="M2 12Q12-4 22 12 12 28 2 12Z"/><circle cx="12" cy="12" r="3"/>',
 file:'<path d="M5 5q0-2 2-2h7l5 5v11q0 2-2 2H7q-2 0-2-2ZM13 3v6h6M9 13h6m-6 4h4"/>',
 refresh:'<path d="M3 11a9 9 0 0 1 16-4l2 3M21 4v6h-6M21 13a9 9 0 0 1-16 4l-2-3M3 20v-6h6"/>',
 network:'<path d="m9 15 2-6m2 0 3 6M9 18h6"/><circle cx="12" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="18" r="3"/>',
 shield:'<path d="m12 2 8 3v7q0 6-8 10-8-4-8-10V5zm-4 10 3 3 5-6"/>',
 bag:'<rect x="3" y="7" width="18" height="14" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
 trash:'<path d="M3.5 6h17M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7"/>',
 storage:'<ellipse cx="12" cy="5" rx="8.5" ry="3"/><path d="M3.5 5v14a8.5 3 0 0 0 17 0V5m-17 7a8.5 3 0 0 0 17 0"/>',
 fiber:'<path d="M2 7c9 0 10 10 20 10M2 12c9 0 10-5 20-5M2 17c10 0 10-5 20-5"/>',
 play:'<path d="M6 4v16l14-8z"/>',more:'<path d="m8 9 4-4 4 4m-8 6 4 4 4-4"/>',
}
export const icon=(name,n=18)=>'<svg aria-hidden="true" width="'+n+'" height="'+n+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+icons[name]+'</svg>'


// Deterministic abstract tiles distinguish customers even when initials collide.
const palettes=[
 ['#ffe1b1','#f99a65','#bf4660','#7c2d49'],
 ['#e3deff','#b3a4ff','#7751ce','#412f87'],
 ['#baf6ea','#52d1b1','#198c79','#15554c'],
 ['#ffd7ee','#fd8eba','#d35c89','#872952'],
 ['#d1ebff','#81bffc','#4a7ed3','#2a477e'],
 ['#fff1be','#ecc763','#d17e44','#9d4e25']
]
export function identity(name){
 let n=7
 for(const c of name)n=(Math.imul(n,83)+c.charCodeAt(0))>>>0
 const [a,b,c,d]=palettes[(n>>>16)%palettes.length]
 const layers=[
  `<circle cx="9" cy="10" r="14" fill="${a}"/><path d="M0 37V23Q22 23 22 0H40V40Z" fill="${c}"/><path d="M3 40Q40 34 40 1V40Z" fill="${d}"/>`,
  `<path fill="${a}" d="M0 0h20v20A20 20 0 0 1 0 0m20 20A20 20 0 0 0 40 0v20Z"/><path fill="${c}" d="M0 40a20 20 0 0 1 20-20v20m0-20A20 20 0 0 1 40 40H20Z"/><circle cx="20" cy="20" r="6.5" fill="${d}"/>`,
  `<path d="M0 40V0H40Z" fill="${a}"/><path d="m0 40 20-20 20 20Z" fill="${d}"/><path d="m0 0 20 20L0 40Z" fill="${c}"/><circle cx="28" cy="12" r="6" fill="${b}"/>`,
  `<circle cx="10" cy="20" r="20" fill="${c}"/><circle cx="30" cy="20" r="20" fill="${a}"/><path d="M20 2.68a20 20 0 0 1 0 34.64 20 20 0 0 1 0-34.64" fill="${d}"/>`,
  `<path fill="${a}" d="M-4 0h48L20 25Z"/><path fill="${d}" d="m-4 16 24 24 24-24v28H-4z"/><path fill="${c}" d="m20 0 20 20-20 20z"/>`
 ]
 return `<span aria-hidden="true" class="avatar"><svg viewBox="0 0 40 40" fill="${b}"><rect width="40" height="40"/><g transform="rotate(${(n>>10&3)*90} 20 20)">${layers[(n>>>10)%layers.length]}</g></svg></span>`
}


// Interlocking elliptical traces echo the security engraving on the receipt.
let plate
export function drawFiber(canvas){
 canvas.width=canvas.height=1150
 const g=canvas.getContext('2d')
 if(!plate){
  plate=document.createElement('canvas')
  plate.width=plate.height=1150
  const p=plate.getContext('2d')
  p.translate(575,575)
  p.lineWidth=1.83
  p.strokeStyle='#115d47'
  for(let i=0;i<96;i++){
   const t=i/96*Math.PI*2
   p.beginPath()
   p.ellipse(102*Math.cos(t),102*Math.sin(t),438,218+52*Math.cos(t*6),t+.27,0,Math.PI*2)
   p.stroke()
  }
 }
 g.drawImage(plate,0,0)
}
