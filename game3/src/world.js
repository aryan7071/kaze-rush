// The world: an endless road winding along a hillside above the sea, streamed in chunks.
// Axes: +Z travel, +Y up, +X the rider's left (uphill). The sea is on the right.
// The height function exists twice, here and as GLSL (TERRAIN), and the two must match exactly.
import * as THREE from 'three';
import { ss, rng, V, NOISE } from './util.js';
import * as G from './geo.js';
import * as Scenery from './scenery.js';

export const RW = 5.8, CHUNK = 80, SEA = -15;
export const FIN = 960, FIN_Z = 12;                 // a finish gate every FIN metres, FIN_Z past the start of its chunk
export const roadX = z => 46 * Math.sin(z * 0.008) + 18 * Math.sin(z * 0.019 + 1.3);
export const roadDX = z => 0.368 * Math.cos(z * 0.008) + 0.342 * Math.cos(z * 0.019 + 1.3);
export const roadY = z => 2.6 * Math.sin(z * 0.011) + 1.4 * Math.sin(z * 0.027 + 1.3);
const sec = z => { const s = roadDX(z); return Math.sqrt(1 + s * s); };
// Signed distance from the road centre line (positive = left), and the inverse.
export const roadD = (x, z) => (x - roadX(z)) / sec(z);
export const laneX = (d, z) => roadX(z) + d * sec(z);
const hills = (x, z) => 4 * Math.sin(x * 0.045 + 0.6) * Math.cos(z * 0.031 + 1.1) + 2.4 * Math.sin(x * 0.09 + z * 0.05 + 2) + 1.0 * Math.sin(x * 0.21 + 1.7) * Math.sin(z * 0.17 + 0.4);
export function h(x, z) {
  const d = roadD(x, z), ad = Math.abs(d), m = ss(8.2, 35, ad), side = ss(-9, 9, d);
  let up = m * ((-0.17 + 0.30 * side) * (ad - 8.2) + hills(x, z) * (0.45 + 0.55 * side));
  up += side * ss(110, 250, ad) * 30;
  return Math.max(roadY(z) + up, SEA - 5);
}
// Standing rain water on the road.
const PUD = 0.78, NB = 8;
// Two biomes to a stage, BLEN metres each: a fair-weather one, then something wilder.
// PUDB: how much lower the water stands on the road (more puddles).
export const BLEN = FIN / 2;
// What the host chose for this race. bio0: the biome the road starts in; lock: stay in it; obst: things in the road to dodge, hop or smash.
const CAR_BOX = [[0.78, 1.74, 1.42], [0.86, 2.14, 1.30], [0.80, 1.87, 1.74]];      // half width, half length, height of each car style (car.js)
export const CFG = { bio0: 0, lock: 0, obst: 1 };
export const UBIO = { value: new THREE.Vector2(0, 0) };
export const BIOMES = ['meadow', 'storm', 'sakura', 'snow', 'cedar', 'night', 'autumn', 'dusk'];
const PUDB = [0, -0.55, 0, 0.45, -0.12, -0.40, 0, 0];
export const biomeAt = z => { const b = z / BLEN, fl = Math.floor(b), i = (((CFG.lock ? 0 : fl) + CFG.bio0) % NB + NB) % NB; return { i, next: CFG.lock ? i : (i + 1) % NB, t: CFG.lock ? 0 : ss(0.90, 1, b - fl) }; };
// Distance from (x, z) to the nearest point of the road's centre line, measured properly (roadD only measures across).
export const roadDist = (x, z) => { let b = 1e9; for (let t = z - 16; t <= z + 16; t += 2) { const d = Math.hypot(x - roadX(t), z - t); if (d < b) b = d; } return b; };
const pudBias = z => { const b = biomeAt(z); return PUDB[b.i] + (PUDB[b.next] - PUDB[b.i]) * b.t; };
export const puddleF = (d, z) => Math.sin(z * 0.043 + 1.7 * Math.sin(z * 0.0131)) + 0.55 * Math.sin(z * 0.117 + d * 0.42 + 1) + 0.28 * Math.sin(d * 1.1 - z * 0.23);
export const puddle = (x, z) => { const d = roadD(x, z); return Math.abs(d) < RW + 0.5 && puddleF(d, z) > PUD + pudBias(z) + 0.03; };


export const TERRAIN = /* glsl */`
const float RW=5.8;const float SEA=-15.;const float PUD=.78;
float roadX(float z){return 46.*sin(z*.008)+18.*sin(z*.019+1.3);}
float roadDX(float z){return .368*cos(z*.008)+.342*cos(z*.019+1.3);}
float roadY(float z){return 2.6*sin(z*.011)+1.4*sin(z*.027+1.3);}
float roadD(vec2 p){float sl=roadDX(p.y);return (p.x-roadX(p.y))/sqrt(1.+sl*sl);}
float hillsF(vec2 p){return 4.*sin(p.x*.045+.6)*cos(p.y*.031+1.1)+2.4*sin(p.x*.09+p.y*.05+2.)+1.0*sin(p.x*.21+1.7)*sin(p.y*.17+.4);}
float terrainH(vec2 p){float d=roadD(p);float ad=abs(d);float m=smoothstep(7.,34.,ad);float side=smoothstep(-9.,9.,d);
  float up=m*((-.17+.30*side)*(ad-7.)+hillsF(p)*(.45+.55*side));
  up+=side*smoothstep(110.,250.,ad)*30.;
  return max(roadY(p.y)+up,SEA-5.);}
float puddleF(float d,float z){return sin(z*.043+1.7*sin(z*.0131))+.55*sin(z*.117+d*.42+1.)+.28*sin(d*1.1-z*.23);}
const vec3 GA[8]=vec3[8](vec3(.30,.56,.20),vec3(.15,.38,.21),vec3(.34,.56,.28),vec3(1.30,1.38,1.50),vec3(.22,.48,.24),vec3(.12,.30,.24),vec3(.50,.52,.20),vec3(.40,.54,.20));
const vec3 GB[8]=vec3[8](vec3(.50,.72,.27),vec3(.26,.50,.27),vec3(.55,.73,.36),vec3(1.55,1.57,1.60),vec3(.38,.64,.30),vec3(.20,.42,.30),vec3(.72,.68,.30),vec3(.64,.70,.28));
const vec2 GP[8]=vec2[8](vec2(0.,0.),vec2(-.55,0.),vec2(0.,0.),vec2(.45,1.),vec2(-.12,0.),vec2(-.40,0.),vec2(0.,0.),vec2(0.,0.));          // x: puddle level, y: snow
uniform vec2 uBio;
void biomeIx(float z,out int i0,out int i1,out float t){float b=z/480.,f=floor(b)*(1.-uBio.y)+uBio.x;i0=int(mod(f,8.));i1=int(mod(f+1.-uBio.y,8.));t=smoothstep(.90,1.,fract(b))*(1.-uBio.y);}
void biome(float z,out vec3 ga,out vec3 gb){int i0,i1;float t;biomeIx(z,i0,i1,t);ga=mix(GA[i0],GA[i1],t);gb=mix(GB[i0],GB[i1],t);}
vec2 biomeP(float z){int i0,i1;float t;biomeIx(z,i0,i1,t);return mix(GP[i0],GP[i1],t);}
`;

/* ---------- ground material: physically based, with dry / damp / flooded asphalt ---------- */
const GROUND_COLOR = /* glsl */`
#include <color_fragment>
vec2 gp=vWp.xz;float d0=roadD(gp);float ax=abs(d0);float camD=length(cameraPosition-vWp);
vec3 nW=inverseTransformDirection(normalize(vNormal),viewMatrix);
vec3 ga,gb;biome(vWp.z,ga,gb);
float n1=fbm(gp*.045);float n2=vnoise(gp*.45);
vec3 grass=mix(ga,gb,smoothstep(.42,.56,n1));float st=vnoise(gp*vec2(.16,.5)+n1*5.);
grass=mix(grass,gb*vec3(1.08,1.05,.80),smoothstep(.62,.72,st)*.6);
grass=mix(grass,ga*.84,smoothstep(.34,.24,st)*.6);
grass*=(.88+.24*vnoise(gp*2.7))*.62;
grass=mix(grass,vec3(.50,.49,.47)*(.85+.3*n2),smoothstep(.76,.62,nW.y));                       // bare rock on steep faces
grass=mix(grass,vec3(.90,.84,.66),smoothstep(SEA+2.6,SEA+1.1,vWp.y+(n2-.5)*.7));              // sand by the water
float an=vnoise(vec2(d0*2.2,vWp.z*.05))*.65+vnoise(vec2(d0*7.,vWp.z*.11))*.35;
vec3 asp=mix(vec3(.20,.205,.225),vec3(.29,.295,.32),smoothstep(.34,.64,an));
asp*=.86+.28*vnoise(gp*14.);                                                                    // aggregate
asp*=1.-.16*smoothstep(.56,.60,fbm(gp*.11+5.));                                                 // old patches
float crack=smoothstep(.022,.0,abs(vnoise(gp*.9+3.)-.5))*smoothstep(.45,.6,vnoise(gp*.13));asp*=1.-.22*crack*smoothstep(.5,.7,vnoise(gp*.07+9.));
float worn=.75+.25*smoothstep(.3,.6,vnoise(gp*vec2(3.,.5)));
float edge=smoothstep(RW-.40,RW-.37,ax)*(1.-smoothstep(RW-.20,RW-.17,ax));
asp=mix(asp,vec3(.82,.82,.80),edge*worn);asp=mix(asp,vec3(.88,.64,.08),(1.-smoothstep(.10,.13,ax))*worn);
vec3 shoulder=vec3(.22,.21,.19)*(.8+.4*n2);
vec3 gcol=mix(shoulder,grass,smoothstep(RW+.7,RW+1.3,ax+(n2-.5)*.8));
gcol=mix(asp,gcol,smoothstep(RW,RW+.08,ax));
float road=1.-smoothstep(RW+.5,RW+1.2,ax);
vec2 bp=biomeP(vWp.z);float PL=PUD+bp.x;
float snowK=bp.y*smoothstep(.34,.62,vnoise(gp*.55)*.55+vnoise(gp*2.1)*.2+ax/RW*.42)*step(ax,RW+.05);          // snow lying on the road, thicker toward the edges
gcol=mix(gcol,vec3(.86,.90,.97)*(.9+.1*n2),snowK);
float pf=puddleF(d0,vWp.z)+(vnoise(gp*.55)-.5)*.30+(vnoise(gp*2.3)-.5)*.07;
float pud=smoothstep(PL,PL+.025,pf)*road*(1.-snowK);float wet=smoothstep(PL-.55,PL,pf)*road*(1.-snowK);
gcol*=1.-.42*wet;                                                                               // wet asphalt is darker
vec2 ripN=vec2(0.);float foam=0.;
if(pud>0.){
  for(int i=0;i<32;i++){vec4 r=uRip[i];float age=uTime-r.z;if(r.w<=0.||age>1.6)continue;
    vec4 rd=uRipD[i];vec2 dv=gp-r.xy;float br=smoothstep(.38,.62,vnoise(gp*vec2(9.,9.)+uTime*.7))*smoothstep(.25,.5,vnoise(gp*2.3-uTime*.2));
    if(rd.z>0.){                                                                                  // the wake behind the wheels: a V of ripple lines spreading from the track
      float al=dot(dv,rd.xy),ls=dv.x*rd.y-dv.y*rd.x,lat=abs(ls);float win=exp(-al*al/(rd.z*rd.z));
      float ag=max(age-al/(rd.z*25.),0.);                                                        // the board passed this spot a little before or after the sample
      float u=lat-.06-ag*rd.w;float env=exp(-u*u*6.)*r.w*exp(-ag*1.8)*win*.62;float sw=sin(u*34.+1.),wv=sw*env;
      ripN+=vec2(rd.y,-rd.x)*sign(ls)*wv*.12;
      foam+=smoothstep(.45,.95,sw)*env*br*1.2+exp(-lat*lat*45.)*exp(-ag*3.5)*win*r.w*br*.5;
    }else{                                                                                        // a ring thrown by a landing
      float dd=length(dv);float x=(dd-.12-age*1.9)*6.;float env=exp(-x*x)*r.w*exp(-age*2.2);
      float wv=sin(x*2.4)*env;ripN+=dv/(dd+.01)*wv*.06;foam+=smoothstep(.5,.9,wv)*env*(.4+.6*br);}
  }
  vec2 cell=floor(gp/2.6);vec2 f=fract(gp/2.6)-.5;float hh=hash21(cell+3.);float ph=fract(uTime*.3+hh*7.);float dd=length(f);   // last drips
  ripN+=normalize(f+1e-4)*sin((dd-ph*.5)*60.)*exp(-abs(dd-ph*.5)*22.)*(1.-ph)*step(.6,hh)*.02;
  ripN+=(vec2(vnoise(gp*4.+uTime*.5),vnoise(gp*4.+7.-uTime*.4))-.5)*.006;                       // wind shimmer
}
float gRough=mix(mix(.96,.86,road),.34,wet);gRough=mix(gRough,.03,pud);
diffuseColor.rgb=S(gcol);
`;
const GROUND_NORMAL = /* glsl */`
#include <normal_fragment_maps>
{
  vec2 gr=vec2(0.);float nf=smoothstep(40.,6.,camD);
  if(road>0.&&nf>0.){float e;                                                               // asphalt grain, from the slope of a height noise
    float h0=vnoise(gp*31.)+.5*vnoise(gp*73.);e=.012;
    gr=vec2(vnoise((gp+vec2(e,0.))*31.)+.5*vnoise((gp+vec2(e,0.))*73.)-h0,vnoise((gp+vec2(0.,e))*31.)+.5*vnoise((gp+vec2(0.,e))*73.)-h0)*.55*road*nf*(1.-pud);}
  gr+=ripN*8.*pud;
  normal=normalize(normal-(viewMatrix*vec4(gr.x,0.,gr.y,0.)).xyz);
}
`;
const GROUND_REFLECT = /* glsl */`
if(wet>0.&&uWet>.5){                                                                            // planar mirror: the real scene, flipped
  vec4 rc=uReflM*vec4(vWp,1.);vec2 ruv=rc.xy/rc.w;
  vec3 vdir=normalize(cameraPosition-vWp);float fr=pow(1.-max(vdir.y,0.),3.);
  vec2 rough=(vec2(vnoise(gp*3.),vnoise(gp*3.+9.))-.5)*.06;
  vec3 rDamp=texture2D(tRefl,ruv+rough).rgb;vec3 rPud=texture2D(tRefl,ruv+clamp(ripN,-.03,.03)*.6).rgb;
  rDamp=mix(rDamp,uWx.rgb*1.5,uWx.a*.85);rPud=mix(rPud,uWx.rgb*1.7+rPud*.12,uWx.a*.85);
  outgoingLight=mix(outgoingLight,rDamp,wet*(1.-pud)*fr*.38);
  vec3 pudCol=mix(outgoingLight*.5,rPud*vec3(.93,.97,1.),.72+.28*fr);
  pudCol=mix(pudCol,vec3(1.4),clamp(foam,0.,1.)*.75);
  outgoingLight=mix(outgoingLight,pudCol,pud);
}
`;
// Touch devices, Low graphics (uWet 2): no mirror. The wet road and the puddles show one sky colour, clouded over by the stage's weather.
const GROUND_SKY = /* glsl */`
if(wet>0.&&uWet>1.5){
  float fr=pow(1.-max(normalize(cameraPosition-vWp).y,0.),3.);vec3 sky=S(vec3(.50,.66,.82));
  outgoingLight=mix(outgoingLight,mix(sky,uWx.rgb*1.5,uWx.a*.85),wet*(1.-pud)*fr*.38);
  vec3 pudCol=mix(outgoingLight*.5,mix(sky,uWx.rgb*1.7,uWx.a*.85),.22+.60*fr);                     // less of it near your feet, or a puddle looks like a pool
  outgoingLight=mix(outgoingLight,mix(pudCol,vec3(1.4),clamp(foam,0.,1.)*.75),pud);
}else `;
export function groundMaterial(U, lite) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uBio: UBIO, uTime: U.time, tRefl: U.refl, uReflM: U.reflM, uWet: U.wet, uWx: U.wx, uRip: U.rip, uRipD: U.ripD });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp=(modelMatrix*vec4(transformed,1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp;uniform float uTime,uWet;uniform vec4 uWx;uniform sampler2D tRefl;uniform mat4 uReflM;uniform vec4 uRip[32];uniform vec4 uRipD[32];\n' + NOISE + TERRAIN)
      .replace('#include <color_fragment>', GROUND_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=gRough;')
      .replace('#include <normal_fragment_maps>', GROUND_NORMAL)
      .replace('#include <opaque_fragment>', (lite ? GROUND_SKY + GROUND_REFLECT.trimStart() : GROUND_REFLECT) + '#include <opaque_fragment>');
  };
  return m;
}

/* ---------- chunks ---------- */
// Terrain columns as distance left of the road: dense near the road, coarse far away.
const COLS = [-150, -125, -104, -86, -70, -58, -48, -40, -34, -28, -23, -19, -16, -13, -10.5, -8.8, -7.6, -6.6, -5.8, -2.9, 0, 2.9, 5.8, 6.6, 7.6, 8.8, 10.5, 13, 16, 19, 23, 28, 34, 40, 48, 58, 70, 86, 104, 125, 150, 180, 215, 260];
const ROW = 2;
function terrainGeo(z0) {
  const rows = CHUNK / ROW + 1, nc = COLS.length, n = rows * nc, p = new Float32Array(n * 3), nr = new Float32Array(n * 3), idx = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < nc; i++) {
    const z = z0 + j * ROW, x = laneX(COLS[i], z), o = (j * nc + i) * 3, e = 0.6;
    const hx = (h(x + e, z) - h(x - e, z)) / (2 * e), hz = (h(x, z + e) - h(x, z - e)) / (2 * e), l = Math.hypot(hx, 1, hz);
    p[o] = x; p[o + 1] = h(x, z); p[o + 2] = z; nr[o] = -hx / l; nr[o + 1] = 1 / l; nr[o + 2] = -hz / l;
  }
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < nc - 1; i++) { const a = j * nc + i, b = a + 1, d = a + nc, f = d + 1; idx.push(a, d, b, b, d, f); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(p, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nr, 3)); geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(roadX(z0 + CHUNK / 2), 0, z0 + CHUNK / 2), 420);
  return geo;
}
// Touch devices: the same piece of ground with a row every 10 m instead of every 2, for far away and for the mirror. It keeps
// every column, so its edges meet the fine pieces without a gap.
function terrainCoarse(fine) {
  const geo = new THREE.BufferGeometry(), nc = COLS.length, step = 5, idx = []; geo.setAttribute('position', fine.attributes.position); geo.setAttribute('normal', fine.attributes.normal);
  for (let j = 0; j < CHUNK / ROW; j += step) for (let i = 0; i < nc - 1; i++) { const a = j * nc + i, b = a + 1, d = a + nc * step, f = d + 1; idx.push(a, d, b, b, d, f); }
  geo.setIndex(idx); return geo;
}
// The point d metres left of the centre line at z, lifted dy above the ground there.
const P = (d, z, dy) => { const x = laneX(d, z); return [x, h(x, z) + dy, z]; };
// A ramp: a straight wedge for a kicker (pw 1), curving up like a launch ramp for the big ones. Its top matches ground().
function rampGeo(g, r) {
  const { off, z: zs, len, w, hgt: H } = r, pw = r.pw || 1, nseg = pw === 1 ? 1 : 10;
  const top = r.mega ? [0.96, 0.26, 0.50] : [0.95, 0.55, 0.12], side = [0.85, 0.82, 0.78], stripe = [0.96, 0.94, 0.90];
  const S = (u, t, dy) => P(off + u * w, zs + len * t, H * Math.pow(t, pw) + (dy || 0));
  for (let i = 0; i < nseg; i++) {
    const t0 = i / nseg, t1 = (i + 1) / nseg, A0 = S(-1, t0, 0.01), A1 = S(1, t0, 0.01), B0 = S(-1, t1, 0.01), B1 = S(1, t1, 0.01);
    G.quad(g, A0, B0, B1, A1, top);
    G.quad(g, P(off - w, zs + len * t0, -0.1), P(off - w, zs + len * t1, -0.1), B0, A0, side);
    G.quad(g, P(off + w, zs + len * t1, -0.1), P(off + w, zs + len * t0, -0.1), A1, B1, side);
  }
  G.quad(g, P(off - w, zs + len, -0.1), P(off + w, zs + len, -0.1), S(1, 1), S(-1, 1), side);
  for (const t of r.mega ? [0.18, 0.36, 0.54, 0.72, 0.88] : [0.3, 0.55, 0.8]) {                 // arrows pointing up the ramp
    const e = 0.03, a = r.mega ? 0.07 : 0.1, b = r.mega ? 0.06 : 0.08;
    G.quad(g, S(-0.7, t - a, e), S(-0.7, t - a + b, e), S(0, t + b, e), S(0, t, e), stripe); G.quad(g, S(0, t, e), S(0, t + b, e), S(0.7, t - a + b, e), S(0.7, t - a, e), stripe);
  }
}
// The finish: a gate over the road and a chequered line across it.
function gateGeo(g, zf) {
  const pink = [0.98, 0.30, 0.52], dark = [0.07, 0.07, 0.11], white = [0.96, 0.96, 0.93], sun = [1.0, 0.82, 0.25], D = RW + 1.1, yb = roadY(zf), xL = laneX(-D, zf), xR = laneX(D, zf);
  for (const x of [xL, xR]) { G.tube(g, [[x, yb - 0.3, zf], [x, yb + 3.5, zf], [x, yb + 7.4, zf]], () => [0.22, 0.22], 10, pink); G.box(g, x, yb + 0.25, zf, 0.8, 0.5, 0.8, dark); G.box(g, x, yb + 7.5, zf, 0.6, 0.3, 0.6, sun); }
  G.box(g, (xL + xR) / 2, yb + 6.9, zf, xR - xL + 0.7, 0.38, 0.38, dark);
  const cols = 16, cw = (xR - xL) / cols, ch = 0.62;
  for (let j = 0; j < 2; j++) for (let i = 0; i < cols; i++) {
    const x0 = xL + i * cw, x1 = x0 + cw, y1 = yb + 6.7 - j * ch, y0 = y1 - ch, c = (i + j) % 2 ? dark : white;
    G.quad(g, [x1, y0, zf - 0.03], [x0, y0, zf - 0.03], [x0, y1, zf - 0.03], [x1, y1, zf - 0.03], c); G.quad(g, [x0, y0, zf + 0.03], [x1, y0, zf + 0.03], [x1, y1, zf + 0.03], [x0, y1, zf + 0.03], c);
  }
  for (let i = 0; i < 9; i++) { const x = xL + (i + 0.5) * (xR - xL) / 9; G.box(g, x, yb + 5.25, zf, 0.16, 0.16, 0.16, i % 2 ? pink : sun); }       // a string of lanterns under the banner
  const rc = 16, rw = 2 * RW / rc;
  for (let j = 0; j < 3; j++) for (let i = 0; i < rc; i++) {
    const d0 = -RW + i * rw, d1 = d0 + rw, z0 = zf - 0.9 + j * 0.6, z1 = z0 + 0.6;
    G.quad(g, P(d0, z0, 0.02), P(d0, z1, 0.02), P(d1, z1, 0.02), P(d1, z0, 0.02), (i + j) % 2 ? dark : white);
  }
}
// opt: { fin: finish gate here, mega: z where a big ramp starts (0 = none) }
function propsGeo(z0, rnd, rails, ramps, opt) {
  const g = G.make(), wood = [0.24, 0.19, 0.17], wire = [0.06, 0.06, 0.08], steel = [0.62, 0.65, 0.70], post = [0.50, 0.52, 0.56], cer = [0.85, 0.87, 0.9];
  const pd = RW + 3.4;                                                     // utility poles along the uphill side
  for (let z = z0; z < z0 + CHUNK; z += 40) {
    const a = P(pd, z, 0), b = P(pd, z + 40, 0), lx = 1 / sec(z), lz = -roadDX(z) / sec(z);
    G.tube(g, [[a[0], a[1] - 0.3, a[2]], [a[0], a[1] + 4.5, a[2]], [a[0], a[1] + 8.8, a[2]]], t => [0.15 - 0.04 * t, 0.15 - 0.04 * t], 8, wood);
    G.tube(g, [[a[0] - lx * 0.85, a[1] + 8.1, a[2] - lz * 0.85], [a[0] + lx * 0.85, a[1] + 8.1, a[2] + lz * 0.85]], () => [0.06, 0.06], 5, wood);
    G.tube(g, [[a[0] - lx * 0.55, a[1] + 7.3, a[2] - lz * 0.55], [a[0] + lx * 0.55, a[1] + 7.3, a[2] + lz * 0.55]], () => [0.05, 0.05], 5, wood);
    for (const ox of [-0.75, 0.75, 0.3]) {
      const top = Math.abs(ox) > 0.5 ? 8.25 : 7.4, pts = [];
      for (let s = 0; s <= 8; s++) { const t = s / 8, zz = z + 40 * t, c = V.lerp(a, b, t); pts.push([laneX(pd, zz) + ox / sec(zz), c[1] + top - Math.sin(t * Math.PI) * 0.9, zz - ox * roadDX(zz) / sec(zz)]); }
      G.box(g, pts[0][0], pts[0][1] - 0.08, pts[0][2], 0.08, 0.16, 0.08, cer);
      G.tube(g, pts, () => [0.02, 0.02], 4, wire);
    }
  }
  if (rnd() < 0.7) {                                                       // crash barrier on the sea side: a wall from the ground, a grind from the air
    const off = -(RW + 1.5), za = z0 + 4 + Math.floor(rnd() * 8) * 2, zb = Math.min(z0 + CHUNK - 2, za + 30 + Math.floor(rnd() * 14) * 2), pts = [];
    for (let z = za; z <= zb; z += 2) { const p = P(off, z, 0.62); pts.push(p); if (((z - za) / 2) % 2 === 0) G.box(g, p[0], p[1] - 0.32, p[2], 0.09, 0.66, 0.09, post); }
    G.tube(g, pts, () => [0.035, 0.13], 6, steel);
    rails.push({ off, za, zb, top: 0.75, guard: true });
  }
  if (opt.fin) gateGeo(g, z0 + FIN_Z);
  if (opt.mega) { const r = { off: 0, z: opt.mega, len: 9, w: 2.5, hgt: 2.7, pw: 1.5, mega: true }; rampGeo(g, r); ramps.push(r); }
  else if (!opt.fin && rnd() < 0.85) {                                     // a street line: kicker ramp into a grind rail
    const railCol = [0.95, 0.74, 0.10], off = [-3.3, 0, 3.3][Math.floor(rnd() * 3)], zs = z0 + (z0 === 0 ? 30 : 6) + Math.floor(rnd() * 8) * 2, hasRamp = rnd() < 0.7;
    let za = zs;
    if (hasRamp) { const r = { off, z: zs, len: 4.0, w: 1.3, hgt: 1.0, pw: 1 }; rampGeo(g, r); ramps.push(r); za = zs + 10; }
    const zb = za + 16 + Math.floor(rnd() * 10) * 2, pts = [];
    for (let z = za; z <= zb; z += 2) { const p = P(off, z, 0.5); pts.push(p); if (((z - za) / 2) % 3 === 0 || z === zb) G.box(g, p[0], p[1] - 0.26, p[2], 0.07, 0.5, 0.07, post); }
    G.tube(g, pts, () => [0.055, 0.055], 8, railCol);
    rails.push({ off, za, zb, top: 0.555 });
  }
  return G.finish(g);
}

const GREEN = [[0.42, 0.63, 0.20], [0.35, 0.57, 0.20], [0.50, 0.67, 0.21]], PINK = [[1.0, 0.60, 0.76], [1.0, 0.72, 0.84], [0.96, 0.50, 0.70]];
const GOLD = [[0.95, 0.62, 0.16], [0.90, 0.44, 0.12], [0.80, 0.30, 0.12]], DEEP = [[0.20, 0.40, 0.24], [0.17, 0.36, 0.24], [0.24, 0.44, 0.24]];
const WETG = [[0.24, 0.46, 0.22], [0.20, 0.40, 0.24], [0.30, 0.50, 0.22]], FROST = [[1.25, 1.32, 1.42], [1.12, 1.22, 1.36], [1.32, 1.36, 1.40]], ICEPINE = [[0.62, 0.86, 0.84], [0.80, 1.0, 1.0], [0.50, 0.74, 0.72]];
// How far a tree's lowest branches reach from its trunk, in metres at scale 1: trees are kept that far off the road.
// How far a tree's branches and leaves reach from its trunk at any height, in metres at scale 1; a bush is 1.5.
// (Measured from the models: the widest leaf of each, at any height.)
const REACH = { treeA: 8.9, treeB: 9.1, treeC: 8.4, pine: 4.7, bush: 1.6, rock: 1.45 }, CLEAR = RW + 1.3;
const NIGHTG = [[0.16, 0.34, 0.30], [0.14, 0.30, 0.30], [0.20, 0.38, 0.28]], DUSKG = [GREEN[0], GOLD[0], GREEN[2], [0.70, 0.62, 0.22]];
const BIO = [
  { tint: GREEN, pine: 0.15, n: 26, avenue: null },
  { tint: WETG, pine: 0.3, n: 30, avenue: null },
  { tint: PINK, pine: 0.0, n: 22, avenue: PINK },
  { tint: FROST, pine: 0.55, n: 28, avenue: FROST, pineTint: ICEPINE, bush: FROST },
  { tint: DEEP, pine: 0.75, n: 34, avenue: null },
  { tint: NIGHTG, pine: 0.45, n: 30, avenue: null },
  { tint: GOLD, pine: 0.1, n: 22, avenue: GOLD },
  { tint: DUSKG, pine: 0.1, n: 24, avenue: null },
];
export const VEG = ['treeA', 'treeB', 'treeC', 'pine', 'bush', 'rock'];

export const chunks = new Map();
let scene, groundMat, propMat, glowMat, lite = false;
export function init(sc, U, onLite) {
  scene = sc; lite = !!onLite; groundMat = groundMaterial(U, lite);
  propMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15 });
  glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
}
// How bright the lit things are: low by day, full at night.
export const setGlow = k => { if (glowMat) glowMat.color.setScalar(k); };
// Takes the host's choices. Returns true if the world has to be built again (the caller then calls update()).
export function configure(c) {
  const bio0 = Math.max(0, Math.min(NB - 1, Math.round(Number(c && c.biome) || 0))), lock = c && c.lock ? 1 : 0, obst = c && c.obstacles === false ? 0 : 1;
  if (bio0 === CFG.bio0 && lock === CFG.lock && obst === CFG.obst) { resetObst(); for (const [, ch] of chunks) for (const f of ch.foes) f.alive = true; return false; }
  CFG.bio0 = bio0; CFG.lock = lock; CFG.obst = obst; UBIO.value.set(bio0, lock);
  for (const [, ch] of chunks) drop(ch);
  chunks.clear(); return true;
}
// Everything in the road back where it was built, standing: traffic that has driven off goes home.
function resetObst() {
  const all = []; for (const [, ch] of chunks) { for (const o of ch.obs) all.push(o); ch.obs.length = 0; }
  for (const o of all) { o.alive = true; o.hopBy = null; o.slung = null; if (o.vz) { o.z = o.z0; o.off = o.lane; o.sway = 0; } const c = chunks.get(o.k); if (c) c.obs.push(o); }
}
// Traffic: a car with a speed (vz) drives along the road while the player at z is near enough to see it. It steers round
// whatever stands in its way (ramps, rails, barriers, cones, parked and slower cars) and stops if it cannot get by.
let trafficTick = 0;
export function stepTraffic(dt, z) {
  const kc = Math.floor(z / CHUNK), lim = RW - 1.15; trafficTick++;
  for (let k = kc - 1; k <= kc + 4; k++) {
    const c = chunks.get(k); if (!c) continue;
    for (let i = c.obs.length - 1; i >= 0; i--) {
      const o = c.obs[i]; if (!o.vz || !o.alive || o.tick === trafficTick) continue; o.tick = trafficTick;
      if (o.z < z - 70 || o.z > z + 270) { o.sway *= 0.9; continue; }
      let v = o.vz, want = o.lane; const tail = o.z - o.hl - 2, nose = o.z + o.hl;
      const see = (off, hw, za, zb, speed) => {
        if (zb < tail || za > nose + 18) return;
        if (Math.abs(off - want) < hw + o.hw + 0.25) want = off + (off > 0.5 ? -1 : off < -0.5 ? 1 : o.lane > 0 ? 1 : -1) * (hw + o.hw + 0.4);
        if (Math.abs(off - o.off) < hw + o.hw + 0.1 && za > o.z && za - nose < 6) v = Math.min(v, speed + Math.max(0, za - nose - 1.2) * 2);   // right ahead: slow down as the gap closes
      };
      for (let pass = 0; pass < 2; pass++) for (let kk = k; kk <= k + 1; kk++) {                                        // twice: stepping round one thing can put another in the way
        const cc = chunks.get(kk); if (!cc) continue;
        for (const r of cc.ramps) see(r.off, r.w, r.z - 1, r.z + r.len + 1, 0);
        for (const r of cc.rails) if (!r.guard) see(r.off, 0.2, r.za, r.zb, 0);
        for (const b of cc.obs) if (b !== o && b.alive) see(b.off, b.hw, b.z - b.hl, b.z + b.hl, b.vz || 0);
      }
      want = Math.max(-lim, Math.min(lim, want));
      if (Math.abs(want - o.off) > 0.05) v = Math.max(v, 1.6);                                                          // there is a way round: keep rolling and take it
      const step = Math.max(-2.4 * dt, Math.min(2.4 * dt, want - o.off)) * Math.min(1, v / 4), z1 = o.z + v * dt;
      o.off += step; o.sway += ((v > 0.5 ? Math.atan2(step / Math.max(dt, 1e-4), v) : 0) - o.sway) * Math.min(1, dt * 8); o.vNow = v;
      const k1 = Math.floor(z1 / CHUNK);
      if (k1 === k) o.z = z1;
      else { const next = chunks.get(k1); if (next) { o.z = z1; c.obs.splice(i, 1); next.obs.push(o); } }             // into the next stretch of road, if it is there yet
    }
  }
}
function drop(c) { scene.remove(c.terrain, c.props, c.scen, c.glow); c.terrain.geometry.dispose(); c.props.geometry.dispose(); c.scen.geometry.dispose(); c.glow.geometry.dispose(); if (c.terrainFar) { scene.remove(c.terrainFar); c.terrainFar.geometry.dispose(); } }
// Where woods grow: 0 in open meadow, 1 inside a wood. Trees gather into groves instead of dotting the hills evenly.
const hsh = (i, j) => { let v = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0; v = Math.imul(v ^ (v >>> 13), 1274126177); return ((v ^ (v >>> 16)) >>> 0) / 4294967296; };
function vn(x, z) {
  const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return (hsh(i, j) * (1 - a) + hsh(i + 1, j) * a) * (1 - b) + (hsh(i, j + 1) * (1 - a) + hsh(i + 1, j + 1) * a) * b;
}
export const woods = (x, z) => ss(0.52, 0.68, vn(x * 0.016 + 3.1, z * 0.016) * 0.75 + vn(x * 0.047, z * 0.047 + 9.2) * 0.35);
const steep = (x, z) => Math.hypot(h(x + 1.5, z) - h(x - 1.5, z), h(x, z + 1.5) - h(x, z - 1.5)) / 3;
const SPEC = ['treeA', 'treeB', 'treeC'];

function build(k) {
  const z0 = k * CHUNK, rnd = rng(k * 7919 + 1337), bi = biomeAt(z0 + CHUNK / 2).i, b = BIO[bi], FK = FIN / CHUNK;
  const sc = Scenery.build(k, z0, bi, rng(k * 104729 + 77)), keep = sc.keep;                // buildings first: the woods grow round them
  const fin = k > 0 && k % FK === 0, pre = k > 0 && (k + 1) % FK === 0;
  const mega = pre ? z0 + CHUNK - 26 : (!fin && k % 3 === 1 && rnd() < 0.8 ? z0 + 22 + Math.floor(rnd() * 12) * 2 : 0);   // a big ramp about every third stretch, and always one before the finish
  const inst = {}, col = sc.col, rails = [], ramps = [], foes = [], trees = [], obs = [];
  for (const t of VEG) inst[t] = [];
  const put = (type, x, z, s, tint) => inst[type].push({ x, y: h(x, z) - 0.05 - 0.3 * steep(x, z) * s, z, s, rot: rnd() * 6.283, tint });
  const pick = list => { const c = list[Math.floor(rnd() * list.length)], v = 0.88 + rnd() * 0.24; return [c[0] * v, c[1] * v, c[2] * v]; };
  // woods: many tries, kept only where the wood map says so, off the sand and the steep faces, and not on top of each other
  for (let i = 0; i < 460 && trees.length < b.n * 2; i++) {
    const sgn = rnd() < 0.68 ? 1 : -1, d = sgn * (9.5 + Math.pow(rnd(), 1.5) * (sgn > 0 ? 200 : 70)), z = z0 + rnd() * CHUNK, x = laneX(d, z), r1 = rnd(), r2 = rnd(), r3 = rnd(), r4 = rnd();
    const wd = woods(x, z), y = h(x, z);
    if (r1 > 0.03 + 0.97 * wd * wd || y < SEA + 3.4 || steep(x, z) > 0.5) continue;
    const s = (0.75 + 0.5 * r2) * (0.8 + 0.45 * wd);
    if (trees.some(t => Math.hypot(t.x - x, t.z - z) < 2.1 * (t.s + s))) continue;
    const pine = r3 < b.pine + (y > roadY(z) + 14 ? 0.3 : 0), kind = pine ? 'pine' : r4 < 0.7 ? SPEC[Math.floor(hsh(Math.floor(x / 60), Math.floor(z / 60)) * 3)] : SPEC[Math.floor(r4 * 77) % 3];
    if (roadDist(x, z) < CLEAR + REACH[kind] * s) continue;                  // not one branch or leaf over the road
    if (keep.some(c => Math.hypot(c[0] - x, c[1] - z) < c[2] + REACH[kind] * s * 0.45)) continue;   // nor through a roof
    trees.push({ x, z, s }); put(kind, x, z, s, pine ? pick(b.pineTint || DEEP) : pick(b.tint));
    if (Math.abs(d) < 40) col.push([x, z, 0.42 * s]);
  }
  // an avenue along the road in the blossom and autumn stretches: uneven gaps, a tree missing here and there
  if (b.avenue) for (const sgn of [1, -1]) for (let z = z0 + rnd() * 8; z < z0 + CHUNK; z += 12 + rnd() * 8) {
    if (rnd() < 0.15) continue;
    const s = 0.60 + rnd() * 0.2, x = laneX(sgn * (CLEAR + 0.6 + REACH.treeB * s + rnd() * 1.5), z);     // small trees, set back so the whole crown stops short of the road
    if (h(x, z) < SEA + 3.4 || roadDist(x, z) < CLEAR + REACH.treeB * s || keep.some(c => Math.hypot(c[0] - x, c[1] - z) < c[2] + REACH.treeB * s * 0.45)) continue;
    trees.push({ x, z, s }); put('treeB', x, z, s, pick(b.avenue)); col.push([x, z, 0.42 * s]);
  }
  // undergrowth: mostly at the feet of the trees, some out in the open; rocks on the slopes
  for (let i = 0; i < 36; i++) {
    let x, z;
    if (trees.length && rnd() < 0.6) { const t = trees[Math.floor(rnd() * trees.length)], a = rnd() * 6.283, r = 1.8 + rnd() * 2.6; x = t.x + Math.cos(a) * r; z = t.z + Math.sin(a) * r; }
    else { z = z0 + rnd() * CHUNK; x = laneX((rnd() < 0.5 ? 1 : -1) * (8.2 + Math.pow(rnd(), 1.4) * 70), z); }
    const d = roadD(x, z), near = roadDist(x, z), isBush = rnd() < 0.82, s = isBush ? 0.8 + rnd() * rnd() * 1.8 : 0.7 + rnd() * 1.4;
    if (near < CLEAR + REACH[isBush ? 'bush' : 'rock'] * s || h(x, z) < SEA + 2.6 || keep.some(c => Math.hypot(c[0] - x, c[1] - z) < c[2])) continue;
    if (isBush) put('bush', x, z, s, pick(b.bush || (rnd() < 0.75 ? GREEN : b.tint)));
    else { put('rock', x, z, s, [1, 1, 1]); if (Math.abs(d) < 40) col.push([x, z, 0.5 * s]); }
  }
  for (let i = 0; i < 14; i++) {
    const z = z0 + rnd() * CHUNK, s = 0.55 + rnd() * 0.5, x = laneX((rnd() < 0.5 ? 1 : -1) * (CLEAR + REACH.bush * s + 0.3 + rnd() * 3.5), z);
    if (h(x, z) < SEA + 2.6 || roadDist(x, z) < CLEAR + REACH.bush * s || keep.some(c => Math.hypot(c[0] - x, c[1] - z) < c[2])) continue;
    put('bush', x, z, s, pick(b.bush || b.tint));
  }
  const terrain = new THREE.Mesh(terrainGeo(z0), groundMat); terrain.receiveShadow = true; terrain.matrixAutoUpdate = false;
  let terrainFar = null;
  if (lite) { terrainFar = new THREE.Mesh(terrainCoarse(terrain.geometry), groundMat); terrainFar.receiveShadow = true; terrainFar.matrixAutoUpdate = false; terrain.frustumCulled = terrainFar.frustumCulled = false; scene.add(terrainFar); }
  const props = new THREE.Mesh(propsGeo(z0, rnd, rails, ramps, { fin, mega }), propMat); props.castShadow = props.receiveShadow = true; props.matrixAutoUpdate = false; props.frustumCulled = false;
  // foes: lines of drones hovering beside your lane at kicking height, and a few up in the air past a big ramp
  if (k >= 1 && !fin) {
    const line = (off, zs, cnt, hov) => { for (let i = 0; i < cnt; i++) foes.push({ off: off + (rnd() - 0.5) * 0.3, z: zs + i * 4.6, hov, ph: rnd() * 6.283, alive: true }); };
    for (let gI = 0, ng = rnd() < 0.8 ? 1 + Math.floor(rnd() * 2) : 0; gI < ng; gI++) {
      const off = (rnd() < 0.5 ? -1 : 1) * (1.5 + rnd() * 2.9), zs = z0 + 8 + rnd() * 50, cnt = 2 + Math.floor(rnd() * 3);
      if (ramps.some(r => zs + cnt * 4.6 > r.z - 6 && zs < r.z + r.len + 3) || rails.some(r => !r.guard && Math.abs(r.off - off) < 1.2 && zs + cnt * 4.6 > r.za && zs < r.zb)) continue;
      line(off, zs, cnt, 0.95);
    }
    if (mega && !pre) line((rnd() < 0.5 ? -1 : 1) * 1.25, mega + 15, 3, 3.3);
  }
  foes.forEach((f, i) => { f.k = k; f.i = i; });                              // an id every player's copy of the world agrees on
  // Things in the road: traffic, striped barriers, lines of cones. Hop them for points, or go straight through and pay in speed.
  // type, lane, z, half width, half length, height; tint: which colour of car.
  if (k >= 1 && !fin) {
    const free = (off, za, zb, w) => !ramps.some(r => zb > r.z - 14 && za < r.z + r.len + 16 && Math.abs(r.off - off) < r.w + w + 0.4) && !rails.some(r => !r.guard && Math.abs(r.off - off) < w + 0.5 && zb > r.za - 3 && za < r.zb + 3)
      && !foes.some(f => Math.abs(f.off - off) < w + 0.6 && f.z > za - 3 && f.z < zb + 3) && !obs.some(o => Math.abs(o.off - off) < w + o.hw + 0.3 && o.z > za - 8 && o.z < zb + 8);
    const add = (type, off, z, hw, hl, top) => { if (!free(off, z - hl, z + hl, hw)) return false; const pick = Math.floor(rnd() * 24), style = pick % 3, o = { type, off, z, hw, hl, top, alive: true, tint: pick >> 1, style, turn: (rnd() - 0.5) * 0.12 };
      if (type === 'car') { const b = CAR_BOX[style]; o.hw = b[0]; o.hl = b[1]; o.top = b[2]; } obs.push(o); return true; };
    const r1 = rnd(), r2 = rnd(), r3 = rnd(), r4 = rnd(), r5 = rnd(), r6 = rnd();
    if (CFG.obst) {
      // traffic: cars driving the same way as you, each at its own pace, in the middle of one side of the road
      const drive = (lane, z, speed) => { if (!add('car', lane, z, 0.86, 2.14, 1.3)) return; const o = obs[obs.length - 1]; o.vz = speed; o.lane = lane; o.z0 = z; o.turn = 0; o.sway = 0; };
      if (r4 < 0.62) drive(r5 < 0.5 ? -RW / 2 : RW / 2, z0 + 10 + r6 * 60, 8 + rnd() * 9);
      if (rnd() < 0.3) drive(r5 < 0.5 ? RW / 2 : -RW / 2, z0 + 14 + rnd() * 52, 8 + rnd() * 9);
      const r7 = rnd(), r8 = rnd(), r9 = rnd();
      if (r7 < 0.5) add('bar', [-3.4, 0, 3.4][Math.floor(r8 * 3)], z0 + 12 + r9 * 56, 1.15, 0.3, 0.92);
      const ra = rnd(), rb = rnd(), rc = rnd();
      if (ra < 0.55) { const o0 = [-4, -1.6, 0.8, 3.2][Math.floor(rb * 4)], zc = z0 + 8 + rc * 60, dir = rb < 0.5 ? 1 : -1; if (free(o0 + dir * 0.9, zc, zc + 9, 1.3)) for (let i = 0; i < 4; i++) obs.push({ type: 'cone', off: o0 + dir * i * 0.6, z: zc + i * 2.6, hw: 0.2, hl: 0.2, top: 0.6, alive: true, tint: 0, turn: 0 }); }
    }
  }
  obs.forEach((o, i) => { o.k = k; o.i = i; });
  const scen = new THREE.Mesh(sc.geo, propMat); scen.castShadow = scen.receiveShadow = true; scen.matrixAutoUpdate = false; scen.frustumCulled = false;
  const glow = new THREE.Mesh(sc.glow, glowMat); glow.matrixAutoUpdate = false; glow.frustumCulled = false;
  scene.add(terrain, props, scen, glow);
  return { k, z0, inst, col, rails, ramps, foes, obs, terrain, terrainFar, props, scen, glow };
}
// Streams chunks around z; returns true when the set changed. After the first call at most one chunk is built per frame.
export function update(z) {
  const kc = Math.floor(z / CHUNK), first = !chunks.has(kc); let changed = false, built = 0;
  for (let k = kc - 1; k <= kc + 9; k++) if (!chunks.has(k) && (first || built++ < 1)) { chunks.set(k, build(k)); changed = true; }
  for (const [k, c] of chunks) if (k < kc - 2 || k > kc + 10) {
    drop(c); chunks.delete(k); changed = true;
  }
  return changed;
}
// Height the board rides on: terrain plus any ramp.
export function ground(x, z) {
  let y = h(x, z); const c = chunks.get(Math.floor(z / CHUNK));
  if (c && c.ramps.length) { const d = roadD(x, z); for (const r of c.ramps) if (z >= r.z && z <= r.z + r.len && Math.abs(d - r.off) <= r.w) y += r.hgt * Math.pow((z - r.z) / r.len, r.pw || 1); }
  return y;
}
// The ramp under (x, z), or null.
export function rampAt(x, z) {
  const c = chunks.get(Math.floor(z / CHUNK)); if (!c) return null; const d = roadD(x, z);
  for (const r of c.ramps) if (z >= r.z && z <= r.z + r.len && Math.abs(d - r.off) <= r.w) return r;
  return null;
}
// Calls fn(foe) for every foe that is still up, in the chunks around z.
export function eachFoe(z, back, ahead, fn) {
  const kc = Math.floor(z / CHUNK);
  for (let k = kc - back; k <= kc + ahead; k++) { const c = chunks.get(k); if (c) for (const f of c.foes) if (f.alive) fn(f); }
}
// Calls fn(obstacle) for every car, barrier and cone in the chunks around z, standing or not.
export function eachObst(z, back, ahead, fn) {
  const kc = Math.floor(z / CHUNK);
  for (let k = kc - back; k <= kc + ahead; k++) { const c = chunks.get(k); if (c) for (const o of c.obs) fn(o); }
}
export const foeById = (k, i) => { const c = chunks.get(k); return c ? c.foes[i] : null; };
// The next ramp that starts within dist metres ahead of z, or null.
export function rampAhead(z, dist) {
  const kc = Math.floor(z / CHUNK); let best = null;
  for (let k = kc; k <= kc + 1; k++) { const c = chunks.get(k); if (c) for (const r of c.ramps) if (r.z + r.len > z && r.z - z < dist && (!best || r.z < best.z)) best = r; }
  return best;
}
// Closest rail within reach (metres sideways) of (x, z), or null. A rail sits at x = laneX(rail.off, z).
export function railNear(x, z, reach) {
  const kc = Math.floor(z / CHUNK), d = roadD(x, z); let best = null, bd = reach;
  for (let k = kc - 1; k <= kc; k++) {
    const c = chunks.get(k); if (!c) continue;
    for (const r of c.rails) { const e = Math.abs(d - r.off); if (z >= r.za - 0.3 && z <= r.zb + 0.3 && e < bd) { bd = e; best = r; } }
  }
  return best;
}
// Nearest overlapping trunk or rock: { nx, nz, pen } or null.
export function collide(x, z, r) {
  const kc = Math.floor(z / CHUNK); let best = null;
  for (let k = kc - 1; k <= kc + 1; k++) {
    const c = chunks.get(k); if (!c) continue;
    for (const o of c.col) {
      const dx = x - o[0], dz = z - o[1], d = Math.hypot(dx, dz), pen = o[2] + r - d;
      if (pen > 0 && (!best || pen > best.pen)) best = { nx: dx / (d || 1), nz: dz / (d || 1), pen };
    }
  }
  return best;
}
