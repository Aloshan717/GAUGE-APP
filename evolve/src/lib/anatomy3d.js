// The 3D body on Home, taken from the owner's own OrbitVolt Studio prototype.
//
// sculpt(), VERTEX and FRAGMENT are copied from it character for character: the
// shape, proportions, material, lighting, breathing and lime highlight are the
// original's. tests/evolve.test.mjs keeps a fingerprint of all three, so an
// accidental edit fails the tests. What is ours is below them: which muscles
// light up, and how the figure is mounted in this app.

/* eslint-disable */
export function sculpt(){
 const P=[],N=[],M=[],F=[]
 const {cos,sin,PI,pow,abs}=Math
 const sub=(a,b)=>a.map((v,i)=>v-b[i])
 const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
 const norm=a=>{let len=Math.hypot(...a)||1;return a.map(v=>v/len)}
 function loft(side,m,str,flat=1,n=22){
  let start=P.length/3
  const rows=Array.isArray(str)?str:str.split('/').map(r=>r.split(' ').map(Number))
  const R=rows.length,steps=3*(R-1),V=[]
  const at=i=>rows[Math.max(0,Math.min(R-1,i))]
  const ease=(a,b,c,d,x)=>b+.5*x*(c-a+x*(2*a-5*b+4*c-d+x*(3*(b-c)+d-a)))
  const elevated=x=>Math.sign(x)*pow(abs(x),flat)
  for(let i=0;i<=steps;i++){
   let j=Math.floor(i/3),u=i/3-j
   const [y,X,rx,Z,rz,bank]=[0,1,2,3,4,5].map(k=>ease(at(j-1)[k]||0,at(j)[k]||0,at(j+1)[k]||0,at(j+2)[k]||0,u))
   for(let k=0;k<n;k++){
    let a=k*PI*2/n,ex=elevated(cos(a)),ez=elevated(sin(a))
    V.push([side*(X+Math.max(.04,rx)*ex),y,Z+Math.max(.04,rz)*ez+bank*ex])
   }
  }
  for(let i=0;i<=steps;i++)for(let k=0;k<n;k++){
   const j=i*n+k,a=V[j],b=V[i*n+(k+1)%n],d=V[i*n+(k+n-1)%n],e=V[j+(i===steps?0:n)],f=V[j-(i===0?0:n)]
   const normal=norm(cross(sub(e,f),sub(b,d))).map(v=>v*side)
   P.push(...a);N.push(...normal);M.push(m)
   if(i<steps){let u=start+j,v=start+i*n+(k+1)%n;F.push(u,v,v+n,u,v+n,u+n)}
  }
 }
 const center=(r,flat=1)=>loft(1,'',r,flat,32)
 center('0 0 0 2 0/2 0 9 2 10/7 0 14 1 15/15 0 16 1 18/23 0 15 2 18/29 0 15 4 16/35 0 13 7 13/40 0 9 10 10/43 0 5 14 6/44 0 0 14 0',.88)
 center('22 0 6 -4 8/38 0 12 -2 14/49 0 13 -3 15/60 0 21 -2 17/66 0 14 -2 9')
 center('48 0 11 -4 12/56 0 28 -3 16/65 0 44 0 21/78 0 44 0 22/91 0 41 -1 24/107 0 36 0 21/125 0 31 0 19/143 0 28 0 18/160 0 33 -1 19/177 0 35 -2 21/189 0 31 -3 18/199 0 19 -2 11/201 0 1 0 1',.88)
 for(let s of [-1,1]){
  const a=(m,r,k=1,n=20)=>loft(s,m,r,k,n)
  a('','19 15 0 0 0/22 15 2 1 4/27 15 2 0 3/31 14 0 0 0')
  a('','29 13 0 5 0/40 11 2 9 2/52 7 3 13 3/62 2 0 17 0')
  a('upperBack','34 7 0 -10 0/49 8 7 -11 7/57 17 16 -13 8/63 21 20 -14 8/72 12 11 -19 7/90 7 6 -22 5/108 3 0 -21 0')
  a('','59 26 0 14 0/62 20 16 15 3 -3/66 18 16 17 3 -4/68 12 8 19 1 -3',.78)
  a('chestUpper','62 24 0 16 0/65 19 14 18 3 -3/70 18 17 21 5 -3/76 20 19 22 6 -5/81 23 17 21 5 -6/87 34 0 18 0',.74,30)
  a('chestMid','70 12 1 22 0/75 17 16 22 4 -2/81 21 20 23 7 -5/88 20.5 19.6 23 8 -5.5/94 17.5 16.5 23 6 -4/98 14 0 22 0',.77,30)
  a('chestLower','84 30 0 21 0/88 21 19 23 5 -4/93 19 18 23 6 -4/97 15.5 14.5 23 4 -2/100 12 9 22 2/101 13 0 21 0',.74)
  a('upperBack','58 26 0 -12 0/66 29 11 -16 7/78 24 14 -18 8/86 20 11 -20 6/94 13 0 -22 0')
  a('lats','74 39 0 -10 0/84 34 9 -12 6 4/94 26 17 -17 7 6/106 21 17 -16 7 6/118 17 13 -14 5 4/130 13 9 -13 4 2/146 9 0 -14 0',.82)
  a('','96 5 0 -21 0/110 7 5 -19 5/139 7 6 -16 5/156 10 6 -15 4/167 13 0 -16 0')
  for(let i=0;i<4;i++){
   let y=[98,112,126,140][i],d=[22.8,20.7,19.2,18][i],h=i===3?1.6:1
   a('abs',[[y,9,0,d,0],[y+2,9,7.9,d,2.2,-1],[y+7*h,8.9,8.3,d,3.9,-1.6],[y+12*h,8,7.1,d-1.2,2.7,-.8],[y+14*h,7,0,d-1.3,0]],.71)
  }
  for(let i=0;i<3;i++){
   let y=93+10*i,x=36-2.65*i,z=12-1.1*i
   a('obliques',[[y,x,0,z,0],[y+6,x-3,4.9,z+1.9,3.6,-2.9],[y+12,x-9,5,z+4,3.4,-2.2],[y+19,16,0,z+6,0]])
  }
  a('obliques','117 28 0 6 0/126 24 7 10 5 -4/140 23 7 12 5 -5/152 22 7 12 4 -4/165 14 0 16 0')
  a('','60 42 0 0 0/66 47 12 0 12/79 49 15 0 15/98 54 11 -1 11/116 59 10 -1 10/134 64 8 -5 9/143 67 9 -4 10/157 73 10 -2 10/184 83 6 4 7/195 87 6 6 6/198 87 0 6 0')
  a('deltMid','58 40 0 0 0/61 45 9 1 9/68 49 14 0 14/79 52 14 0 16/89 56 9 0 10/99 58 3 0 4/102 59 0 0 0')
  a('deltFront','59 37 0 6 0/63 41 10 11 7/71 45 13 12 8/78 48 12 13 7/86 51 9 11 5/96 57 0 7 0')
  a('deltRear','59 37 0 -6 0/68 44 12 -11 8/77 49 12 -12 7/89 55 6 -9 5/95 55 0 -7 0')
  a('triceps','81 50 0 -7 0/91 55 11 -8 9/104 58 13 -8 11/116 61 11 -8 9/128 63 8 -9 7/140 65 0 -8 0')
  a('triceps','88 61 0 -1 0/104 66 6 -3 7/116 67 6 -4 7/128 67 0 -6 0')
  a('biceps','82 47 0 10 0/91 50 8 9 6/103 54 11 8 9/115 58 10 7 8/126 62 5 5 5/134 65 0 3 0')
  a('','117 67 0 0 0/136 70 6 0 8/148 72 8 2 9/168 80 5 4 6/188 85 1 6 1')
  a('','134 62 0 2 0/145 64 8 1 10/157 69 8 3 9/177 79 4 6 6/190 86 0 8 0')
  a('','188 85 3 6 3/195 87 7 8 7/206 89 8 11 8/214 90 7 12 7/218 91 0 12 0',.72)
  for(let j=0;j<4;j++){let z=5+j*4,y=226-(j===0?5:j===3?2:0);a('',[[207,91,2,z,2],[215,92,3.4,z,2.4],[y-2,91,2.4,z,2],[y,90,0,z,0]],.8,10)}
  a('','199 85 0 13 0/205 83 3 17 3/215 84 1 20 1')
  a('','159 18 2 1 3/172 18 16 -1 19/193 19 19 0 19/219 22 17 1 17/246 23 13 3 13/265 25 10 3 12/281 27 10 0 10/296 28 12 -4 12/316 29 9 -4 10/347 31 6 -1 7/360 31 7 -1 9/368 31 5 1 8')
  a('quadriceps','171 23 0 10 0/191 22 12 12 10/211 22 12 14 11/234 21 8 15 8/258 24 0 11 0')
  a('quadriceps','172 32 0 4 0/190 34 7 6 8/211 35 8 7 11/233 34 7 7 10/253 30 0 12 0')
  a('quadriceps','207 15 0 10 0/227 14 7 12 7/247 15 8 12 8/259 19 3 10 4/261 19 0 7 0')
  a('glutes','149 17 0 -11 0/160 17 13 -14 9/177 18 18 -15 13/193 17 16 -15 10/202 18 0 -15 0')
  a('hamstrings','182 16 0 -10 0/204 20 17 -12 10/224 22 13 -11 8/247 24 9 -7 5/263 25 0 -2 0')
  a('','245 23 0 13 0/260 25 7 13 4/270 26 5 11 4/276 27 0 8 0')
  for(let j of [-1,1])a('calves',[[264,26,0,-5,0],[282,27+j*5,6.5,-8,8.1],[295,28+j*6,7,-10,10],[309,29+j*5,5,-9,7.4],[327,30,0,-11,0]])
  a('','351 31 0 1 0/361 32 8 4 14/368 33 9 11 22/377 34 10 12 24/379 34 10 12 23',.78)
 }
 return {P,N,M,F}
}

export const VERTEX = `precision highp float;
 attribute vec3 pos;
 attribute vec3 norm;
 attribute float lit;
 uniform float turn;
 uniform vec2 axis;
 uniform float offset;
 uniform float sec;
 varying vec3 pn;varying vec3 v;varying float hot;
 void main(){
    float s=sin(turn),c=cos(turn);
    mat3 spin=mat3(c,0.,s, 0.,1.,0., -s,0.,c);
    vec3 p=pos;
    p.z*=1.+.022*cos(sec*1.64)*exp(-pow(abs((p.y-80.)/32.),2.));
    vec3 q=spin*p;
    vec2 v2=vec2(q.x,-q.y+offset);
    gl_Position=vec4(v2*axis*410./(410.-q.z),-q.z/160.,1.);
    hot=lit;pn=spin*norm;v=q;
 }`;

export const FRAGMENT = `precision highp float;
 varying vec3 pn;varying vec3 v;varying float hot;
 uniform float sec;
 void main(){
   vec3 n=normalize(pn);
   vec3 V=normalize(vec3(-v.x,88.-v.y,410.-v.z));
   float diffuse=max(.0,dot(n,normalize(vec3(-.47,-.9,.43))));
   float rim=pow(1.-max(0.,dot(n,V)),2.9);
   vec3 R=reflect(-V,n);
   float key=pow(max(0.,dot(R,normalize(vec3(-.55,-.83,.38)))),9.);
   float left=pow(max(0.,dot(R,normalize(vec3(-.89,-.5,-.42)))),14.);
   float right=pow(max(0.,dot(R,normalize(vec3(.7,-.2,-.6)))),11.);
   float sky=pow(clamp(-R.y,0.,1.),8.);
   vec3 tint=vec3(.11,.116,.147)+diffuse*vec3(.36,.375,.43)+vec3(.06,.06,.09)*max(0.,n.z);
   vec3 active=vec3(.58,.81,.06)*(.52+.54*diffuse+.145*max(0.,n.z))+.037*cos(sec*2.5);
   vec3 col=mix(tint,active,hot);
   col+=vec3(.36,.41,.51)*key+vec3(.48,.64,.93)*left+vec3(.64,.58,.9)*right+.19*sky;
   col+=rim*mix(vec3(.38,.45,.61),vec3(.71,1.,.24),hot);
   col+=vec3(.12,.19,.06)*hot*pow(max(0.,cos(.076*v.y-2.3*sec)),12.);
   col*=.94+.06*sin(v.y*3.8+v.z*.06);
   gl_FragColor=vec4(col,1.);
 }`;
/* eslint-enable */

// ── Which muscles light up ──
// Our muscle keys (lib/muscles.js) → the model's own names for its parts.
const PART = {
  upperChest: "chestUpper", midChest: "chestMid", lowerChest: "chestLower",
  frontDelts: "deltFront", sideDelts: "deltMid", rearDelts: "deltRear",
  triceps: "triceps", tricepsLong: "triceps", tricepsLateral: "triceps", tricepsMedial: "triceps",
  biceps: "biceps", bicepsLong: "biceps", bicepsShort: "biceps", brachialis: "biceps",
  forearms: "forearms", brachioradialis: "forearms", forearmFlexors: "forearms", forearmExtensors: "forearms",
  traps: "upperBack", midTraps: "upperBack", lowerTraps: "upperBack", midBack: "upperBack",
  lats: "lats", upperLats: "lats", lowerLats: "lats", lowerBack: "lowerBack",
  upperAbs: "abs", lowerAbs: "abs", obliques: "obliques",
  quads: "quadriceps", quadsOuter: "quadriceps", rectusFemoris: "quadriceps", quadsInner: "quadriceps",
  hamstrings: "hamstrings", hamsUpper: "hamstrings", hamsLower: "hamstrings",
  glutes: "glutes", abductors: "glutes",   // the model has no inner-thigh piece, so adductors stay grey
  calves: "calves", soleus: "calves",
};
const parts = (keys) => [...new Set((keys || []).map((k) => PART[k]).filter(Boolean))];
export const partFor = (key) => PART[key];

const LOWER = ["quadriceps", "hamstrings", "glutes", "calves"];
const CORE = ["abs", "obliques", "lowerBack"];
const REAR = ["triceps", "deltRear", "lats", "upperBack", "lowerBack", "hamstrings", "glutes"];

// What to show for { primary, secondary } muscles: the parts that light up, the
// side facing us, and the framing (0 upper body, 1 leg day: head to feet above the
// text, 2 whole body).
export function sceneFor({ primary = [], secondary = [] } = {}) {
  const main = parts(primary), helpers = parts(secondary).filter((p) => !main.includes(p));
  const legs = main.some((p) => LOWER.includes(p)), upper = main.some((p) => !LOWER.includes(p) && !CORE.includes(p));
  const rear = main.filter((p) => REAR.includes(p)).length;
  const pull = main.includes("lats") && !main.some((p) => p.startsWith("chest") || p === "quadriceps");
  return { main, helpers, back: rear > 0 && (rear === main.length || pull), zoom: !main.length || (legs && upper) ? 2 : legs ? 1 : 0 };
}

// Head to feet between `top` and `foot` (pixels kept free above and below): the
// scale, and where the body sits. The model runs from y 0 to 379; what is nearer
// looks bigger, and the head and the shoes reach this far forward at most.
const TALL = 379, near = (reach) => 410 / (410 - reach), HEAD = near(16), SHOES = near(52);
export function fitWhole(W, H, top, foot) {
  const up = (H / 2 - top) / HEAD, down = (H / 2 - foot) / SHOES;
  const scale = Math.min(Math.max(up + down, H * 0.3) / TALL, W / 236);
  return { scale, offset: up / scale };
}

// The original leaves the forearms and the lower back unnamed. They are separate
// pieces of the same mesh, so naming them lets them light up too; nothing moves.
export function partNames(M) {
  const out = M.slice(), LOFT = 20 * 13;   // points in one five-row piece
  for (let i = 1; i < M.length; i++) {
    if (M[i] || !M[i - 1]) continue;
    const [name, n] = M[i - 1] === "biceps" ? ["forearms", 2 * LOFT] : M[i - 1] === "lats" ? ["lowerBack", LOFT] : [];
    if (name) out.fill(name, i, i + n);
  }
  return out;
}

// ── Two looks for the lit muscles ──
// "original": the prototype's neon lime, main muscles only.
// "app": the same body and light, lit in the app's green, helpers dimly lit.
export const LOOKS = {
  original: { frag: FRAGMENT, helper: 0 },
  app: {
    frag: FRAGMENT.replace("vec3(.58,.81,.06)", "vec3(.07,.80,.38)").replace("vec3(.71,1.,.24)", "vec3(.30,1.,.60)").replace("vec3(.12,.19,.06)", "vec3(.05,.19,.10)"),
    helper: 0.36,
  },
};

// ── Drawing it ── (the prototype's anatomy module; one canvas, moved to wherever Home is)
export const anatomy = (() => {
  let card, gl, prog, mesh, names, hot, at = {}, look, target = null, scene = null, sceneKey = "";
  let neutral = 0, adjust = 0, azimuth = 0, angle = 0;
  let dots = 1, foot = 0;   // canvas pixels per screen pixel; how much of the bottom the text takes

  function link() {
    if (prog) gl.deleteProgram(prog);
    prog = gl.createProgram();
    for (const [code, type] of [[VERTEX, gl.VERTEX_SHADER], [LOOKS[look].frag, gl.FRAGMENT_SHADER]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, code); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader) || "shader");
      gl.attachShader(prog, shader);
    }
    ["pos", "norm", "lit"].forEach((name, i) => gl.bindAttribLocation(prog, i, name));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(prog) || "program");
    gl.useProgram(prog);
    for (const u of ["turn", "axis", "sec", "offset"]) at[u] = gl.getUniformLocation(prog, u);
  }
  function upload() {
    [mesh.P, mesh.N, null].forEach((list, i) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      if (list) gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(list), gl.STATIC_DRAW); else hot = b;
      gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, list ? 3 : 1, gl.FLOAT, false, 0, 0);
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(mesh.F), gl.STATIC_DRAW);
    gl.enable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 0);
  }
  function light() {
    const dim = LOOKS[look].helper;
    gl.bindBuffer(gl.ARRAY_BUFFER, hot);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(names.map((m) => (scene.main.includes(m) ? 1 : scene.helpers.includes(m) ? dim : 0))), gl.DYNAMIC_DRAW);
  }
  function begin() {
    card = document.createElement("canvas"); card.className = "figureCanvas"; card.setAttribute("aria-hidden", "true");
    gl = card.getContext("webgl", { antialias: true, preserveDrawingBuffer: true, alpha: true });
    if (!gl) { card = null; throw Error("WebGL unavailable"); }
    mesh = sculpt(); names = partNames(mesh.M);
    // Phones drop the drawing context when memory is short: set it up again after.
    card.addEventListener("webglcontextlost", (e) => e.preventDefault());
    card.addEventListener("webglcontextrestored", () => { prog = null; link(); upload(); if (scene) { light(); resize(); } });
    link(); upload();
  }
  function resize() {
    if (!target) return;
    const r = target.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
    dots = d;
    card.width = Math.max(1, Math.round(r.width * d)); card.height = Math.max(1, Math.round(r.height * d));
    gl.viewport(0, 0, card.width, card.height);
  }
  return {
    // Put the figure in `el`. Throws when the phone can't draw 3D.
    mount(el, next, nextLook = "original") {
      const key = JSON.stringify(next), fresh = !card, relook = look !== nextLook;
      look = nextLook; scene = next; target = el;
      if (key !== sceneKey) { sceneKey = key; adjust = 0; }
      neutral = scene.back ? Math.PI : 0;
      azimuth = neutral + adjust; angle = azimuth;
      if (fresh) begin(); else if (relook) link();
      if (card.parentNode !== el) el.appendChild(card);
      light(); resize();
    },
    unmount(el) { if (target === el) { target = null; card?.remove(); } },
    resize,
    keepFree(px) { foot = px; },
    draw(t, ax = 0, still = false) {
      if (!target || gl.isContextLost()) return;
      const W = card.width, H = card.height, { zoom } = scene;
      angle = still ? azimuth : angle + (azimuth - angle) * 0.145;
      let scale = Math.min(H / (zoom ? 534 : 232), W / (zoom ? 180 : 236)), offset = (zoom ? 164 : 73) + (H * 0.155) / scale;
      if (zoom === 1) ({ scale, offset } = fitWhole(W, H, 11 * dots, (foot + 7) * dots));
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(at.turn, angle - 0.28 + 0.31 * Math.sin(t * 0.72) + 0.12 * ax);
      gl.uniform2f(at.axis, (scale * 2) / W, (scale * 2) / H);
      gl.uniform1f(at.sec, t); gl.uniform1f(at.offset, offset);
      gl.drawElements(gl.TRIANGLES, mesh.F.length, gl.UNSIGNED_SHORT, 0);
    },
    turn(radians, instant = false) {
      adjust += radians; azimuth = neutral + adjust;
      if (instant) angle = azimuth;
    },
  };
})();
