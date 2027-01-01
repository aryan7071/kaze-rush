// Frame pipeline: planar mirror for the wet road -> scene (HDR, multisampled) -> blur pyramid -> bloom ->
// final pass (speed blur, depth of field, light shafts, ACES tone mapping, grade, vignette).
import * as THREE from 'three';
import { LOOK } from './sky.js';
import { MIRROR } from './lite.js';

const VS = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
const DOWN = /* glsl */`varying vec2 vUv;uniform sampler2D tSrc;uniform vec2 uTexel;uniform float uThresh;
void main(){vec3 c=texture2D(tSrc,vUv).rgb*4.;
  c+=texture2D(tSrc,vUv+uTexel*vec2(-1.,-1.)).rgb+texture2D(tSrc,vUv+uTexel*vec2(1.,-1.)).rgb+texture2D(tSrc,vUv+uTexel*vec2(-1.,1.)).rgb+texture2D(tSrc,vUv+uTexel*vec2(1.,1.)).rgb;
  c/=8.;
  if(uThresh>0.){float l=max(c.r,max(c.g,c.b));c*=max(l-uThresh,0.)/max(l,1e-4);c=min(c,vec3(12.));}   // keep only what is brighter than white
  gl_FragColor=vec4(c,1.);}`;
const UP = /* glsl */`varying vec2 vUv;uniform sampler2D tSrc;uniform vec2 uTexel;
void main(){vec3 c=texture2D(tSrc,vUv+uTexel*vec2(-2.,0.)).rgb+texture2D(tSrc,vUv+uTexel*vec2(2.,0.)).rgb+texture2D(tSrc,vUv+uTexel*vec2(0.,-2.)).rgb+texture2D(tSrc,vUv+uTexel*vec2(0.,2.)).rgb;
  c+=(texture2D(tSrc,vUv+uTexel*vec2(-1.,-1.)).rgb+texture2D(tSrc,vUv+uTexel*vec2(1.,-1.)).rgb+texture2D(tSrc,vUv+uTexel*vec2(-1.,1.)).rgb+texture2D(tSrc,vUv+uTexel*vec2(1.,1.)).rgb)*2.;
  gl_FragColor=vec4(c/12.,1.);}`;
const FINAL = /* glsl */`varying vec2 vUv;
uniform sampler2D tScene,tHalf,tQuarter,tBloom,tDepth;uniform vec2 uRes,uCenter,uSunPos;
uniform float uNear,uFar,uFocus,uBlur,uSunVis,uTime,uDof,uFlash;
uniform vec3 uWxFog,uWxTint;uniform float uWxDen,uWxSky,uWxSat,uRain;                // the stage's weather: haze, tint, colourfulness, rain
float h21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float linZ(float d){float z=d*2.-1.;return 2.*uNear*uFar/(uFar+uNear-z*(uFar-uNear));}
vec3 aces(vec3 x){                                                             // ACES filmic (RRT + ODT fit), by Stephen Hill, from Baking Lab (MIT, see CREDITS.md)
  const mat3 A=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777);
  const mat3 B=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);
  x=A*x;vec3 a=x*(x+.0245786)-.000090537;vec3 b=x*(.983729*x+.4329510)+.238081;return clamp(B*(a/b),0.,1.);}
void main(){
  vec2 dc=vUv-uCenter;float asp=uRes.x/uRes.y;float rad=length(dc*vec2(asp,1.));
  float rb=uBlur*smoothstep(.22,.85,rad);vec3 col=vec3(0.);
  for(int i=0;i<6;i++)col+=texture2D(tScene,vUv-dc*rb*float(i)*.022).rgb;      // streaks toward the edges at speed
  col/=6.;
  float z=linZ(texture2D(tDepth,vUv).x);
  float coc=smoothstep(uFocus*9.,uFocus*70.,z)*uDof;                           // far things lose focus
  vec3 h=texture2D(tHalf,vUv).rgb,q4=texture2D(tQuarter,vUv).rgb;
  col=mix(col,h,smoothstep(0.,.5,coc));col=mix(col,q4,smoothstep(.5,1.,coc)*.85);
  { float dRaw=texture2D(tDepth,vUv).x;float wf=dRaw>.99995?uWxSky:1.-exp(-z*uWxDen);col=mix(col,uWxFog,wf); }     // weather haze; the sky clouds over
  col+=texture2D(tBloom,vUv).rgb*.5;
  if(uSunVis>0.){float occ=0.;vec2 d=(uSunPos-vUv);                               // sun shafts: how much open sky lies between this pixel and the sun
    float n=fract(sin(dot(vUv*uRes,vec2(12.9898,78.233)))*43758.5453);
    for(int i=0;i<12;i++){vec2 s=vUv+d*(float(i)+n)/12.;occ+=step(.99995,texture2D(tDepth,s).x);}
    float fall=exp(-length(d*vec2(asp,1.))*2.2);
    col+=pow(${`vec3(${LOOK.fogSun.join(',')})`},vec3(2.2))*occ/12.*fall*uSunVis*.55;}
  col*=uWxTint*(1.+uFlash);
  if(uRain>0.){float r=0.;                                                        // rain: three sheets of slanting streaks, nearer ones longer and faster
    for(int i=0;i<3;i++){float fi=float(i);vec2 p=vec2((vUv.x*asp+vUv.y*.16)*(34.+fi*26.),vUv.y*(2.6+fi*1.5)+uTime*(7.+fi*3.5));
      vec2 id=floor(p);float hh=h21(id+fi*19.);vec2 f=fract(p);
      r+=step(.72,hh)*smoothstep(.10,.0,abs(f.x-.5))*smoothstep(0.,.25,f.y)*smoothstep(1.,.45,f.y)*(.55-fi*.13);}
    col+=vec3(.50,.58,.70)*r*uRain*.30;}
  col=aces(col*1.05);
  col=pow(col,vec3(1./2.2));
  float l=dot(col,vec3(.299,.587,.114));
  col=mix(vec3(l),col,1.34*uWxSat);                                                    // grade: a little more colour, cool shadows, warm lights
  col*=mix(vec3(.96,.99,1.05),vec3(1.04,1.01,.96),smoothstep(.1,.9,l));
  col=mix(col,col*col*(3.-2.*col),.36);
  col*=1.-.20*smoothstep(.5,1.2,rad);
  col+=(fract(sin(dot(vUv*uRes+uTime,vec2(12.9898,78.233)))*43758.5453)-.5)/255.;
  gl_FragColor=vec4(col,1.);}`;

// Touch devices: a pixel whose light could not be worked out (simplified shapes can have one now and then) counts as black,
// so the glow cannot spread it into a square.
const SAFE = 'vec4 safe(vec4 c){return all(greaterThan(c.rgb,vec3(-1.)))&&all(lessThan(c.rgb,vec3(65000.)))?c:vec4(0.);}\n';
// lite: a touch device: fewer samples in the picture, the speed blur and the sun shafts, and a smaller mirror.
export function makePost(renderer, lite) {
  let low = false, mirrorK = lite ? 0.36 : 0.5; const FS = lite ? FINAL.replace('i<6;', 'i<4;').replace('*.022)', '*.0367)').replace('col/=6.', 'col/=4.').replace('i<12;', 'i<6;').replace('+n)/12.', '+n)/6.').replace('occ/12.', 'occ/6.')
    .replace('texture2D(tScene,vUv-dc*rb*float(i)*.0367)', 'safe(texture2D(tScene,vUv-dc*rb*float(i)*.0367))').replace('void main(){', SAFE + 'void main(){') : FINAL;
  const quadGeo = new THREE.PlaneGeometry(2, 2), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), sc = new THREE.Scene(), quad = new THREE.Mesh(quadGeo, null);
  quad.frustumCulled = false; sc.add(quad);
  const mk = fs => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, depthTest: false, depthWrite: false, uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThresh: { value: 0 } } });
  const down = mk(lite ? DOWN.replace(/texture2D\((tSrc,[^;+]*?(?:\+uTexel\*vec2\([^)]*\))?)\)\.rgb/g, 'safe(texture2D($1)).rgb').replace('void main(){', SAFE + 'void main(){') : DOWN), up = mk(UP);
  up.blending = THREE.AdditiveBlending; up.transparent = true;
  const fin = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, depthTest: false, depthWrite: false, uniforms: {
    tScene: { value: null }, tHalf: { value: null }, tQuarter: { value: null }, tBloom: { value: null }, tDepth: { value: null },
    uRes: { value: new THREE.Vector2() }, uCenter: { value: new THREE.Vector2(0.5, 0.45) }, uSunPos: { value: new THREE.Vector2() },
    uNear: { value: 0.2 }, uFar: { value: 1500 }, uFocus: { value: 4 }, uBlur: { value: 0 }, uSunVis: { value: 0 }, uTime: { value: 0 }, uDof: { value: 0.8 }, uFlash: { value: 0 },
    uWxFog: { value: new THREE.Vector3(0.5, 0.6, 0.7) }, uWxTint: { value: new THREE.Vector3(1, 1, 1) }, uWxDen: { value: 0 }, uWxSky: { value: 0 }, uWxSat: { value: 1 }, uRain: { value: 0 } } });
  // The Low graphics setting (touch devices only): the same picture without the speed blur, the far blur, the glow and the sun shafts.
  const finLow = lite ? new THREE.ShaderMaterial({ vertexShader: VS, depthTest: false, depthWrite: false, uniforms: fin.uniforms, fragmentShader: FINAL
    .replace(/float rb=[\s\S]*?col\/=6\.;/, 'vec3 col=safe(texture2D(tScene,vUv)).rgb;').replace(/float coc=[\s\S]*?\*\.85\);/, '')
    .replace('col+=texture2D(tBloom,vUv).rgb*.5;', '').replace(/if\(uSunVis>0\.\)\{[\s\S]*?\*\.55;\}/, '').replace('void main(){', SAFE + 'void main(){') }) : null;
  const rtOpt = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
  const sceneRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, samples: lite ? 2 : 4, depthBuffer: true });
  sceneRT.depthTexture = new THREE.DepthTexture(4, 4); sceneRT.depthTexture.type = THREE.UnsignedIntType;
  const reflRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
  const half = new THREE.WebGLRenderTarget(4, 4, rtOpt), quarter = new THREE.WebGLRenderTarget(4, 4, rtOpt), bloom = [0, 1, 2, 3, 4].map(() => new THREE.WebGLRenderTarget(4, 4, rtOpt));
  let W = 4, H = 4;
  const sizeMirror = () => reflRT.setSize(Math.max(2, Math.floor(W * mirrorK)), Math.max(2, Math.floor(H * mirrorK)));
  function resize(w, h) {
    W = w; H = h; sceneRT.setSize(w, h); sizeMirror(); half.setSize(w >> 1, h >> 1); quarter.setSize(w >> 2, h >> 2);
    bloom.forEach((b, i) => b.setSize(Math.max(2, w >> (i + 2)), Math.max(2, h >> (i + 2))));
    fin.uniforms.uRes.value.set(w, h);
  }
  function pass(mat, src, dst, thresh, add) {
    renderer.autoClear = !add;
    mat.uniforms.tSrc.value = src.texture; mat.uniforms.uTexel.value.set(1 / src.width, 1 / src.height); if (mat.uniforms.uThresh) mat.uniforms.uThresh.value = thresh || 0;
    quad.material = mat; renderer.setRenderTarget(dst); renderer.render(sc, cam); renderer.autoClear = true;
  }

  /* ---- planar mirror ---- */
  const mirrorScale = k => { mirrorK = k; sizeMirror(); };
  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); blank.needsUpdate = true;
  const mcam = new THREE.PerspectiveCamera(); if (lite) mcam.layers.enable(MIRROR);
  const reflM = new THREE.Matrix4();
  const N = new THREE.Vector3(), P0 = new THREE.Vector3(), cpos = new THREE.Vector3(), view = new THREE.Vector3(), look = new THREE.Vector3(), tgt = new THREE.Vector3(), rot = new THREE.Matrix4();
  const plane = new THREE.Plane(), clip = new THREE.Vector4(), qv = new THREE.Vector4();
  // Renders the scene as seen in a mirror lying on the plane (point p, normal n) and fills reflM (world -> mirror texture coordinates).
  function mirror(scene, camera, p, n, hide, U) {
    N.copy(n).normalize(); P0.copy(p); cpos.setFromMatrixPosition(camera.matrixWorld);
    view.subVectors(P0, cpos);
    if (view.dot(N) > 0) return;
    view.reflect(N).negate().add(P0);
    rot.extractRotation(camera.matrixWorld); look.set(0, 0, -1).applyMatrix4(rot).add(cpos);
    tgt.subVectors(P0, look).reflect(N).negate().add(P0);
    mcam.position.copy(view); mcam.up.set(0, 1, 0).applyMatrix4(rot).reflect(N); mcam.lookAt(tgt);
    mcam.near = camera.near; mcam.far = camera.far; mcam.updateMatrixWorld(); mcam.matrixWorldInverse.copy(mcam.matrixWorld).invert();
    mcam.projectionMatrix.copy(camera.projectionMatrix); mcam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    reflM.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(mcam.projectionMatrix).multiply(mcam.matrixWorldInverse);
    plane.setFromNormalAndCoplanarPoint(N, P0).applyMatrix4(mcam.matrixWorldInverse);        // cut away everything below the road
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const pm = mcam.projectionMatrix, e = pm.elements;
    qv.x = (Math.sign(clip.x) + e[8]) / e[0]; qv.y = (Math.sign(clip.y) + e[9]) / e[5]; qv.z = -1; qv.w = (1 + e[10]) / e[14];
    clip.multiplyScalar(2 / clip.dot(qv));
    e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1 - 0.003; e[14] = clip.w;
    for (const o of hide) o.visible = false;
    U.wet.value = 0; U.refl.value = blank;                                            // the road must not sample the mirror while it is being drawn
    renderer.setRenderTarget(reflRT); renderer.render(scene, mcam);
    U.wet.value = 1; U.refl.value = reflRT.texture;
    for (const o of hide) o.visible = true;
  }
  // Low on or off, while playing. What the other setting drew into is given back to the phone; three.js makes it again when it is next used.
  function setLow(on, U) {
    low = on; sceneRT.samples = on ? 0 : 2; for (const t of [sceneRT, reflRT, half, quarter, ...bloom]) t.dispose();
    U.refl.value = blank; U.wet.value = on ? 2 : 1;                                   // 2: the wet road shows a plain sky colour (world.js)
  }
  function render(scene, camera) {
    renderer.setRenderTarget(sceneRT); renderer.render(scene, camera);
    if (low) {
      const u = fin.uniforms; u.tScene.value = sceneRT.texture; u.tDepth.value = sceneRT.depthTexture; u.uNear.value = camera.near; u.uFar.value = camera.far;
      quad.material = finLow; renderer.setRenderTarget(null); renderer.render(sc, cam); return;
    }
    pass(down, sceneRT, half); pass(down, half, quarter); pass(down, half, bloom[0], 1.0);
    for (let i = 1; i < bloom.length; i++) pass(down, bloom[i - 1], bloom[i]);
    for (let i = bloom.length - 1; i > 0; i--) pass(up, bloom[i], bloom[i - 1], 0, true);
    const u = fin.uniforms; u.tScene.value = sceneRT.texture; u.tHalf.value = half.texture; u.tQuarter.value = quarter.texture; u.tBloom.value = bloom[0].texture; u.tDepth.value = sceneRT.depthTexture;
    u.uNear.value = camera.near; u.uFar.value = camera.far;
    quad.material = fin; renderer.setRenderTarget(null); renderer.render(sc, cam);
  }
  return { resize, mirror, mirrorScale, setLow, render, reflRT, reflM, uniforms: fin.uniforms, size: () => [W, H] };
}
