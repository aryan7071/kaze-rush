// Sky, sun, sea, lights and fog.
// The sky is painted once into a panorama texture (clouds are expensive), then looked up every frame.
// Fog is height fog: thick near sea level, thin on the hills, warm toward the sun. It replaces three.js's fog for every material.
import * as THREE from 'three';
import { V, NOISE } from './util.js';
import { TERRAIN, SEA, UBIO } from './world.js';

export const LOOK = {
  sun: V.norm([-0.52, 0.60, 0.61]),            // ahead and to the right, over the sea
  sunCol: [1.0, 0.93, 0.80], sunPower: 3.3,
  skyCol: [0.50, 0.68, 1.0], groundCol: [0.42, 0.44, 0.32], hemiPower: 1.25,
  zen: [0.03, 0.19, 0.70], mid: [0.10, 0.38, 0.92], hor: [0.48, 0.74, 0.98], fog: [0.62, 0.80, 0.96], fogSun: [1.0, 0.90, 0.72],
  cloudLit: [1.0, 0.99, 0.96], cloudSh: [0.50, 0.60, 0.80],
};
const v3 = c => `vec3(${c.map(x => x.toFixed(4)).join(',')})`;
const EL0 = -0.30, EL1 = 1.5708;
// Direction -> panorama coordinates, shared by the sky dome and by anything that reflects the sky.
export const SKYMAP = /* glsl */`
vec2 skyUV(vec3 d){float az=atan(d.x,d.z);float el=asin(clamp(d.y,-1.,1.));
  return vec2(az/6.2831853+.5,sqrt(clamp((el-(${EL0.toFixed(4)}))/(${(EL1 - EL0).toFixed(4)}),0.,1.)));}
`;
const FOGFN = /* glsl */`
vec3 applyFog(vec3 col,vec3 rel,vec3 cam){
  const vec3 FSUN=${v3(LOOK.sun)};
  float d=length(rel);vec3 dir=rel/max(d,1e-4);
  float k=clamp(.014*dir.y*d,-18.,18.);float hInt=abs(k)>1e-3?(1.-exp(-k))/k:1.;
  float dens=.00135*exp(-.014*(cam.y-(${SEA.toFixed(1)})))*hInt;
  float f=1.-exp(-dens*d);
  float s=pow(max(dot(dir,FSUN),0.),5.);
  vec3 fc=mix(pow(${v3(LOOK.fog)},vec3(2.2)),pow(${v3(LOOK.fogSun)},vec3(2.2))*1.25,s*.55);
  return mix(col,fc,clamp(f,0.,1.));}
`;
// Call once, before any material is compiled.
export function patchFog() {
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = '#ifdef USE_FOG\nvarying float vFogDepth;varying vec3 vFogW;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\nvFogDepth=-mvPosition.z;vFogW=mvPosition.xyz*mat3(viewMatrix);\n#endif';
  C.fog_pars_fragment = '#ifdef USE_FOG\nuniform vec3 fogColor;varying float vFogDepth;varying vec3 vFogW;\n#ifdef FOG_EXP2\nuniform float fogDensity;\n#else\nuniform float fogNear;uniform float fogFar;\n#endif\n' + FOGFN + '\n#endif';
  C.fog_fragment = '#ifdef USE_FOG\ngl_FragColor.rgb=applyFog(gl_FragColor.rgb,vFogW,cameraPosition);\n#endif';
}

const BAKE_FS = /* glsl */`
varying vec2 vUv;
${NOISE}
const vec3 SUN=${v3(LOOK.sun)};
float n1(float x){return vnoise(vec2(x,3.7));}
float fbm1(float x){return n1(x)*.55+n1(x*2.1+5.)*.28+n1(x*4.3+9.)*.17;}
float worley(vec2 p){vec2 i=floor(p),f=fract(p);float d=1.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(float(x),float(y));vec2 c=mod(i+g,256.);d=min(d,length(g+vec2(hash21(c),hash21(c+17.3))-f));}return d;}
float puff(vec2 p,int oct){float h=0.,a=.5,s=1.;for(int k=0;k<5;k++){if(k>=oct)break;h+=a*(1.-worley(p*s+float(k)*7.13));s*=2.07;a*=.52;}return h;}
vec3 shade(float l,vec3 lit,vec3 shd){return mix(shd,lit,smoothstep(-.42,.20,l));}
// A bank of cumulus standing on the horizon: flat bases, cauliflower tops, lit from the sun's side.
vec4 band(float az,float el,float sc,float seed,float base,float hmax,vec2 L,vec3 lit,vec3 shd){
  float x=az*sc+seed;float prof=fbm1(x*.42+seed*1.7);
  float colH=hmax*(.10+.90*smoothstep(.30,.74,prof));
  vec2 q=vec2(x,(el-base)*sc)*1.15;float y=(el-base)/colH;
  float dens=1.-y+(puff(q,5)-.62)*1.9;
  float m=smoothstep(0.,.10,dens)*smoothstep(-.02,.03,y);
  float l=(puff(q,4)-puff(q+L*.16,4))*5.+(y-.55)*.75;
  return vec4(shade(l,lit,shd),m);}
vec3 paint(float az,float el){
  vec3 rd=vec3(sin(az)*cos(el),sin(el),cos(az)*cos(el));float e0=clamp(el/1.5708,0.,1.);
  vec3 ZEN=S(${v3(LOOK.zen)}),MID=S(${v3(LOOK.mid)}),HOR=S(${v3(LOOK.hor)}),LIT=S(${v3(LOOK.cloudLit)})*1.45,SHD=S(${v3(LOOK.cloudSh)}),FOGC=S(${v3(LOOK.fog)});
  vec3 col=mix(MID,ZEN,smoothstep(.10,.75,e0));col=mix(HOR,col,smoothstep(0.,.24,e0));
  float sd=max(dot(rd,SUN),0.);col+=S(${v3(LOOK.fogSun)})*(pow(sd,5.)*.22+pow(sd,40.)*.5+pow(sd,400.)*2.);        // glow around the sun
  vec2 L=normalize(vec2(SUN.x>0.?.75:-.75,1.));
  if(el>.03){vec2 dq=rd.xz/(rd.y+.25)*1.4;
    float ci=fbm(dq*vec2(.6,3.)+11.);col=mix(col,LIT*.8,smoothstep(.52,.80,ci)*smoothstep(.08,.40,el)*.30);         // high streaks
    vec2 q=dq+4.;float cover=fbm(q*.35+9.);float dens=(puff(q,5)-.62)*1.4+(cover-.61)*3.;                           // scattered cumulus
    float m=smoothstep(0.,.16,dens)*smoothstep(.07,.22,el);
    float l=(puff(q,4)-puff(q+vec2(L.x,-.7)*.16,4))*5.+dens*.7-.15;
    col=mix(col,shade(l,LIT,mix(SHD,MID,.25)),m);}
  vec4 b=band(az,el,5.0,31.,.006,.20,L,mix(LIT,HOR,.35),mix(SHD,HOR,.45));col=mix(col,b.rgb,b.a);                   // far bank
  b=band(az,el,2.4,7.,.012,.56,L,LIT,SHD);col=mix(col,b.rgb,b.a);                                                   // the big towers
  float m1=.024+.046*fbm1(az*3.1+1.),m2=.008+.028*fbm1(az*6.3+4.);                                                  // far coast ranges
  col=mix(col,mix(S(vec3(.30,.48,.70)),HOR,.50),smoothstep(m1+.003,m1,el));
  col=mix(col,mix(S(vec3(.22,.46,.50)),HOR,.28),smoothstep(m2+.003,m2,el));
  col=mix(col,FOGC,smoothstep(.02,-.004,el));
  col=mix(col,S(vec3(.20,.42,.58)),smoothstep(-.02,-.28,el));                                                       // what the sea would show, for reflections
  return col;}
void main(){float az=(vUv.x-.5)*6.2831853;float el=${EL0.toFixed(4)}+${(EL1 - EL0).toFixed(4)}*vUv.y*vUv.y;
  gl_FragColor=vec4(paint(az,el),1.);}
`;
export function bakeSky(renderer, width) {
  const w = width || 4096, hgt = Math.round(w * 0.36);
  const rt = new THREE.WebGLRenderTarget(w, hgt, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping });
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), sc = new THREE.Scene();
  sc.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: BAKE_FS, depthTest: false })));
  renderer.setRenderTarget(rt); renderer.render(sc, cam); renderer.setRenderTarget(null);
  return rt.texture;
}
export function makeSky(pano) {
  const m = new THREE.ShaderMaterial({
    uniforms: { tPano: { value: pano } }, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vDir;void main(){vDir=position;vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);gl_Position=p.xyww;}',
    fragmentShader: `varying vec3 vDir;uniform sampler2D tPano;${SKYMAP}
void main(){vec3 d=normalize(vDir);vec3 c=texture2D(tPano,skyUV(d)).rgb;
  float sd=dot(d,${v3(LOOK.sun)});c+=${v3(LOOK.sunCol)}*smoothstep(.99955,.99985,sd)*40.;gl_FragColor=vec4(c,1.);}`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), m); mesh.frustumCulled = false; mesh.renderOrder = -10;
  return mesh;
}
// Image-based light for the physically based materials, taken from the painted sky.
export function makeEnv(renderer, pano) {
  const sc = new THREE.Scene(); sc.add(makeSky(pano));
  const pm = new THREE.PMREMGenerator(renderer), env = pm.fromScene(sc, 0, 0.1, 1000).texture; pm.dispose();
  return env;
}

const SEA_FS = /* glsl */`
varying vec3 vW;uniform float uTime;uniform sampler2D tPano;
${NOISE}${TERRAIN}${SKYMAP}${FOGFN}
const vec3 SUN=${v3(LOOK.sun)};
// Slope of a sum of travelling waves.
vec2 waves(vec2 p,float t,float detail){vec2 g=vec2(0.);float a=.05,f=.22;vec2 d=normalize(vec2(.8,.6));
  for(int i=0;i<6;i++){float ph=dot(p,d)*f+t*(1.1+.25*float(i))*sqrt(f)*1.4;g+=d*a*f*cos(ph)*8.;
    d=mat2(.7374,-.6755,.6755,.7374)*d;f*=1.62;a*=.64;}
  g+=(vec2(vnoise(p*1.9+t*.5),vnoise(p*1.9+7.-t*.4))-.5)*.5*detail;
  g+=(vec2(vnoise(p*5.3-t*.7),vnoise(p*5.3+3.+t*.6))-.5)*.35*detail;
  return g;}
void main(){
  vec2 p=vW.xz;vec3 rel=vW-cameraPosition;float d=length(rel);vec3 v=-rel/d;
  float depth=max(SEA-terrainH(p),0.);
  float detail=smoothstep(260.,20.,d);
  vec2 g=waves(p,uTime,detail)*mix(.25,1.,smoothstep(0.,2.5,depth))*mix(.35,1.,smoothstep(900.,60.,d));
  vec3 n=normalize(vec3(-g.x,1.,-g.y));
  // what is under the surface: sunlit sand with caustics, tinted and dimmed by the depth of water over it
  vec2 bp=p-v.xz/max(v.y,.25)*depth*.6+g*.4;
  float c1=abs(vnoise(bp*1.3+vec2(uTime*.35,uTime*.22))-.5),c2=abs(vnoise(bp*2.1-vec2(uTime*.30,uTime*.41)+3.)-.5);
  float caust=pow(1.-min(c1,c2)*2.,7.)*1.6;
  vec3 sand=S(vec3(.80,.74,.56))*(.75+.25*vnoise(bp*.8))*(1.+caust*smoothstep(4.,.2,depth));
  vec3 absorb=exp(-depth*vec3(.75,.16,.10));
  vec3 body=sand*absorb*1.6+S(vec3(.03,.36,.50))*(1.-absorb.g)*1.25;
  body=mix(body,S(vec3(.02,.20,.42)),smoothstep(3.,14.,depth));
  // the sky on the surface
  float fr=.02+.98*pow(1.-max(dot(n,v),0.),5.);
  vec3 r=reflect(-v,n);r.y=abs(r.y)+.02;
  vec3 sky=texture2D(tPano,skyUV(normalize(r))).rgb;
  float sd=max(dot(normalize(r),SUN),0.);
  vec3 col=mix(body,sky,fr)+${v3(LOOK.sunCol)}*(pow(sd,900.)*60.+pow(sd,60.)*.35)*smoothstep(0.,.6,depth);
  // foam: lace where waves run up the beach, and a little on far crests
  float fn=vnoise(p*.9+vec2(uTime*.12,0.))*.6+vnoise(p*3.1-vec2(0.,uTime*.2))*.4;
  float run=sin(depth*4.2-uTime*1.3+fn*5.);
  float foam=smoothstep(1.1,.0,depth)*smoothstep(.15,.75,run*.5+.5+fn*.6-.45)+smoothstep(.34,.0,depth)*.8;
  foam+=smoothstep(.74,.80,fbm(p*vec2(.02,.06)+vec2(uTime*.02,uTime*.01)))*smoothstep(3.,6.,depth)*.35*fn;
  col=mix(col,vec3(1.25),clamp(foam,0.,1.)*.85);
  gl_FragColor=vec4(applyFog(col,rel,cameraPosition),1.);
}`;
export function makeSea(U, pano) {
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: U.time, tPano: { value: pano }, uBio: UBIO }, fog: false,
    vertexShader: 'varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}', fragmentShader: SEA_FS,
  });
  const g = new THREE.PlaneGeometry(6000, 6000, 1, 1); g.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(g, m); mesh.position.y = SEA; mesh.frustumCulled = false;
  return mesh;
}

// lite: a touch device, where the shadow map is half the size each way.
export function makeLights(scene, lite) {
  const sun = new THREE.DirectionalLight(new THREE.Color().setRGB(...LOOK.sunCol), LOOK.sunPower);
  sun.castShadow = true; const SM = lite ? 1024 : 2048; sun.shadow.mapSize.set(SM, SM);
  const c = sun.shadow.camera; c.left = -46; c.right = 46; c.top = 46; c.bottom = -46; c.near = 1; c.far = 260; c.updateProjectionMatrix();
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.06; sun.shadow.radius = lite ? 1.5 : 2.5;
  const hemi = new THREE.HemisphereLight(new THREE.Color().setRGB(...LOOK.skyCol), new THREE.Color().setRGB(...LOOK.groundCol), LOOK.hemiPower);
  scene.add(sun, sun.target, hemi);
  // Keep the shadow box centred a little ahead of the rider, moving in whole texels so shadow edges do not crawl.
  const S3 = new THREE.Vector3(...LOOK.sun), R = new THREE.Vector3(), Uv = new THREE.Vector3(), T = new THREE.Vector3();
  R.crossVectors(new THREE.Vector3(0, 1, 0), S3).normalize(); Uv.crossVectors(S3, R).normalize();
  const texel = 92 / SM;
  const follow = (x, y, z) => {
    T.set(x, y, z); const a = Math.round(T.dot(R) / texel) * texel, b = Math.round(T.dot(Uv) / texel) * texel, d = T.dot(S3);
    T.set(0, 0, 0).addScaledVector(R, a).addScaledVector(Uv, b).addScaledVector(S3, d);
    sun.target.position.copy(T); sun.position.copy(T).addScaledVector(S3, 130); sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
  };
  return { sun, hemi, follow };
}
