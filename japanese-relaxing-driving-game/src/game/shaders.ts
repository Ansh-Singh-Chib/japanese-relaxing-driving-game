import * as THREE from 'three';
import { COLOR_KEYS, NUM_KEYS, STATIONS, type Look } from './stations';
import { clamp, lerp, mod, rngFrom, TAU } from './util';

/**
 * Colours are authored and blended in display space throughout, the way a
 * printer mixes pigments, so colour management is off for the whole renderer.
 */
THREE.ColorManagement.enabled = false;

const f = (v = 0) => ({ value: v });
const v3 = () => ({ value: new THREE.Vector3() });
const tex = () => ({ value: null as THREE.Texture | null });

/** Uniforms shared by every material. */
export const U = {
  uTime: f(),
  uLightDir: v3(),
  uSunVis: v3(),
  uInk: { value: new THREE.Color('#1c2138') },
  uShadowMap: tex(),
  uShadowMat: { value: new THREE.Matrix4() },
  uShadowTexel: f(1 / 2048),
  uCar: v3(),
  uCarF: v3(),
  uHead: f(),
  uCarSpeed: f(),
  uCut: f(),
  uRefl: tex(),
  uReflMat: { value: new THREE.Matrix4() },
  uReflOn: f(),
  uTravel: f(),
  uPxAngle: f(0.001),
  /** Vertical lens shift that centres the view inside the paper margin. */
  uShift: f(),
  uFlash: { value: new THREE.Color(0, 0, 0) },
};

/** One uniform per palette entry, eased from station to station. */
export const L = {} as Record<keyof Look, { value: THREE.Color & number }>;
for (const k of COLOR_KEYS) (L as Record<string, unknown>)[k] = { value: new THREE.Color(STATIONS[0].look[k] as string) };
for (const k of NUM_KEYS) (L as Record<string, unknown>)[k] = { value: STATIONS[0].look[k] as number };

const ca = new THREE.Color();
const cb = new THREE.Color();
export function applyLook(a: Look, b: Look, t: number) {
  for (const k of COLOR_KEYS) {
    ca.set(a[k] as string);
    cb.set(b[k] as string);
    (L[k].value as THREE.Color).copy(ca).lerp(cb, t);
  }
  for (const k of NUM_KEYS) (L as unknown as Record<string, { value: number }>)[k].value = lerp(a[k] as number, b[k] as number, t);
}
export const look = (k: keyof Look) => L[k].value as unknown as number;

const NOISE = /* glsl */ `
float h11(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 h32(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yxz+33.33); return fract((q.xxy+q.yzz)*q.zyx); }
float vn(vec2 x){ vec2 i=floor(x),g=fract(x); g=g*g*(3.-2.*g);
  return mix(mix(h21(i),h21(i+vec2(1.,0.)),g.x),mix(h21(i+vec2(0.,1.)),h21(i+vec2(1.,1.)),g.x),g.y); }
float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<4;i++){ s+=a*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p+3.1; a*=.5; } return s/.9375; }
`;

const SWAY = /* glsl */ `
vec3 sway(vec3 w,float k){
  float ph=dot(w.xz,vec2(.13,.17));
  float g=sin(uTime*1.25+ph)+.45*sin(uTime*2.9+ph*2.7);
  w.x+=(g*.5+.35)*k*uWind*.42;
  w.z+=(g*.35-.1)*k*uWind*.30;
  return w;
}
`;

const CRANE = /* glsl */ `
#ifdef CRANE
  // paper wings beat slowly, each bird on its own phase
  float beat=sin(uTime*5.2+instanceMatrix[3][0]*1.7+instanceMatrix[3][2]);
  p.y+=aFx.x*(beat*.34+.12);
#endif
`;

const PRINT_VERT = /* glsl */ `
attribute vec4 aCol; attribute vec4 aFx;
#ifdef GROUND
attribute vec4 aSpeck; attribute vec2 aRd; varying vec4 vSpeck; varying vec2 vRd;
#endif
#ifdef ATLAS
attribute vec2 aUv; varying vec2 vUv;
#endif
uniform float uTime,uWind;
varying vec3 vN,vW; varying vec4 vCol,vFx;
${SWAY}
void main(){
  vec3 p=position; vec3 n=normal; vec4 col=aCol;
  ${CRANE}
  vec4 w=vec4(p,1.);
  #ifdef USE_INSTANCING
    w=instanceMatrix*w; n=mat3(instanceMatrix)*n;
  #endif
  #ifdef USE_INSTANCING_COLOR
    col.rgb*=instanceColor;
  #endif
  w=modelMatrix*w; n=mat3(modelMatrix)*n;
  vFx=aFx;
  #ifdef CRANE
    vFx.x=0.;
  #elif !defined(GROUND)
    if(aFx.x>0.) w.xyz=sway(w.xyz,aFx.x);
  #endif
  #ifdef GROUND
    vSpeck=aSpeck; vRd=aRd;
  #endif
  #ifdef ATLAS
    vUv=aUv;
  #endif
  vW=w.xyz; vN=n; vCol=col;
  gl_Position=projectionMatrix*viewMatrix*w;
}`;

const LIGHTING = /* glsl */ `
float sunShadow(vec3 w,vec3 n){
  vec4 c=uShadowMat*vec4(w+n*.07,1.);
  vec3 q=c.xyz;
  vec2 e=min(q.xy,1.-q.xy);
  float inside=smoothstep(0.,.06,min(e.x,e.y))*step(q.z,1.);
  if(inside<=0.) return 1.;
  q.z-=.0012;
  float t=uShadowTexel*.75;
  float s=texture(uShadowMap,vec3(q.xy+vec2(-t,-t),q.z))+texture(uShadowMap,vec3(q.xy+vec2(t,-t),q.z))
         +texture(uShadowMap,vec3(q.xy+vec2(-t,t),q.z))+texture(uShadowMap,vec3(q.xy+vec2(t,t),q.z));
  return mix(1.,s*.25,inside*uShadow);
}
float fogAt(float d){ return max(1.-exp(-pow(d*uFogD,2.)),smoothstep(400.,590.,d)); }
`;

const PRINT_FRAG = /* glsl */ `
precision highp sampler2DShadow;
varying vec3 vN,vW; varying vec4 vCol,vFx;
#ifdef GROUND
varying vec4 vSpeck; varying vec2 vRd;
#endif
#ifdef ATLAS
varying vec2 vUv; uniform sampler2D uAtlas;
#endif
uniform float uTime,uShadowTexel,uShadow,uFogD,uNight,uWet,uRain,uHead,uCut,uFade;
uniform vec3 uLightDir,uLight,uShade,uFog,uCar,uCarF,uHorizon,uSkyMid,uFlash;
uniform sampler2DShadow uShadowMap; uniform mat4 uShadowMat;
${NOISE}
${LIGHTING}

#ifdef GROUND
float specks(vec2 p,float dens,float size){
  vec2 c=floor(p/size),g=fract(p/size)-.5; vec3 h=h32(c);
  vec2 o=(h.xy-.5)*.55; float a=h.z*40.; mat2 r=mat2(cos(a),-sin(a),sin(a),cos(a));
  float d=length((r*(g-o))*vec2(1.,1.7));
  return step(fract(h.z*7.),dens)*(1.-smoothstep(.17,.23,d));
}
#endif

void main(){
  vec3 V=cameraPosition-vW; float dist=length(V); V/=dist;
  #ifdef CUTAWAY
    if(dist<uCut) discard;
  #endif
  vec3 N=normalize(vN);
  #ifndef THIN
    if(!gl_FrontFacing) N=-N;
  #endif
  vec3 base=vCol.rgb; float glow=vFx.y; float ink=vCol.a;
  #ifdef ATLAS
    vec4 tx=texture2D(uAtlas,vUv); if(tx.a<.5) discard;
    base*=tx.rgb;
  #endif

  float wetSheen=0.;
  #ifdef GROUND
    float u=vRd.x, s=vRd.y;
    float lod=smoothstep(26.,60.,dist);
    float snow=vFx.z;
    #ifdef ROAD
      float mott=vn(vW.xz*.9)*.6+vn(vW.xz*4.)*.4;
      base*=.95+.10*mott;
      float stone=vFx.x;
      if(stone>.01){
        // paving stones, laid in courses across the street
        vec2 q=vec2(u/.62,s/.40); q.x+=mod(floor(q.y),2.)*.5; vec2 g=abs(fract(q)-.5);
        float j=max(smoothstep(.43,.48,g.x),smoothstep(.41,.47,g.y));
        float tone=h21(floor(q));
        base=mix(base,base*(.90+.16*tone)*(1.-.24*j),stone*(1.-smoothstep(16.,40.,dist)));
      }
      float au=abs(u);
      float worn=smoothstep(.18,.42,vn(vW.xz*3.1)+.12);
      float aw=max(.012,dist*.0011);
      float edgeL=1.-smoothstep(.055,.055+aw,abs(au-2.98));
      float dash=step(fract(s/10.),.5)*(1.-smoothstep(.055,.055+aw,au));
      float paint=max(edgeL,dash)*worn*(1.-stone)*(1.-snow);
      base=mix(base,vec3(.97,.95,.90),paint*.92);
      // wheel tracks
      float tr=min(abs(abs(u+1.62)-.66),abs(abs(u-1.62)-.66));
      float track=1.-smoothstep(.13,.27,tr+(vn(vec2(s*.7,u*3.))-.5)*.12);
      base*=1.-.07*track*(1.-snow);
      float cover=snow*(.93-.8*track*smoothstep(3.4,3.,au));
      base=mix(base,vec3(.93,.95,1.),cover);
      // puddles
      float pud=smoothstep(.60,.64,vn(vec2(u*.55+3.,s*.16))*.75+mott*.25+.05*smoothstep(2.2,3.,au));
      wetSheen=pud*uWet;
    #endif
    float sp=specks(vRd,vSpeck.a,.34)*(1.-lod)+specks(vRd+17.3,vSpeck.a*.8,.21)*(1.-smoothstep(9.,24.,dist))*.9;
    base=mix(base,vSpeck.rgb,clamp(sp+vSpeck.a*.22*lod,0.,1.));
    #ifndef ROAD
      float up=N.y+(vn(vW.xz*.8)-.5)*.3;
      base=mix(base,vec3(.93,.95,1.),smoothstep(0.,.10,up-(1.12-snow*.75)));
      // short comb marks, like the block-cutter's grass strokes
      vec2 gq=vec2(vRd.x*2.1,vRd.y*1.3); vec3 gh=h32(floor(gq)); vec2 gf=fract(gq)-.5;
      float bl=(1.-smoothstep(.03,.07,abs(gf.x-(gh.x-.5)*.6+gf.y*.25*(gh.y-.5))))*step(abs(gf.y),.24)*step(.62,gh.z);
      base*=1.-.13*bl*(1.-smoothstep(14.,34.,dist))*(1.-snow);
    #endif
  #else
    float sn=vFx.z;
    if(sn>.02){
      float up=N.y+(vn(vW.xz*2.3)-.5)*.22;
      base=mix(base,vec3(.94,.96,1.),smoothstep(0.,.07,up-(1.18-sn*.86)));
    }
  #endif

  float ndl=dot(N,uLightDir);
  float sh=sunShadow(vW,N);
  float lit=smoothstep(.0,.10,ndl)*sh;
  float hi=smoothstep(.60,.68,ndl)*sh;
  vec3 c=base*mix(uShade,uLight,lit);
  c+=base*uLight*hi*.07;
  c*=1.+.07*N.y;

  #ifdef GLOSS
    vec3 R=reflect(-V,N);
    float sp=smoothstep(.90,.93,dot(R,uLightDir))*lit;
    float rim=smoothstep(.30,.34,R.y)*step(.35,N.y)*.10;
    c=mix(c,mix(uSkyMid,vec3(1.),.5),(sp*.55+rim)*smoothstep(.55,.9,ink));
  #endif

  // rain darkens and slicks everything it reaches
  c*=1.-uWet*.12*smoothstep(-.1,.6,N.y);
  if(wetSheen>0.){
    float fr=.35+.55*pow(1.-max(V.y,0.),2.);
    vec3 sky=mix(uHorizon,uSkyMid,.35);
    #ifdef ROAD
      vec2 rq=vW.xz*1.6; vec3 rh=h32(floor(rq)); float age=fract(uTime*1.3+rh.z);
      float rr=length(fract(rq)-.5-(rh.xy-.5)*.4);
      float ring=(1.-smoothstep(.012,.03,abs(rr-age*.42)))*(1.-age)*uRain*(1.-smoothstep(12.,28.,dist));
      sky=mix(sky,vec3(1.),ring*.6);
    #endif
    c=mix(c,sky,wetSheen*fr);
  }

  // headlights
  if(uHead>.01){
    vec3 h=vW-(uCar+uCarF*1.5+vec3(0.,.62,0.)); float hd=length(h); h/=hd;
    float cone=smoothstep(.86,.985,dot(h,normalize(uCarF-vec3(0.,.07,0.))))*(1.-smoothstep(7.,46.,hd));
    c+=base*vec3(1.,.86,.60)*cone*uHead*(.35+.65*clamp(dot(N,-h)+.35,0.,1.));
  }
  c+=base*uFlash*(.35+.65*max(N.y,0.));

  c=mix(c,base*1.12+.03,glow*uNight);

  float fg=1.-(1.-fogAt(dist))*(1.-vFx.w)*(1.-uFade);
  c=mix(c,uFog,fg*(1.-glow*uNight*.35));
  gl_FragColor=vec4(c,ink*(1.-fg));
}`;

const shared = {
  uTime: U.uTime,
  uWind: L.wind,
  uShadowTexel: U.uShadowTexel,
  uShadowMap: U.uShadowMap,
  uShadowMat: U.uShadowMat,
  uShadow: L.shadow,
  uLightDir: U.uLightDir,
  uLight: L.light,
  uShade: L.shade,
  uFog: L.fog,
  uFogD: L.fogD,
  uNight: L.night,
  uWet: L.wet,
  uRain: L.rain,
  uHead: U.uHead,
  uCut: U.uCut,
  uCar: U.uCar,
  uCarF: U.uCarF,
  uHorizon: L.horizon,
  uSkyMid: L.skyMid,
  uFlash: U.uFlash,
};

export interface PrintOpts {
  ground?: boolean;
  road?: boolean;
  atlas?: THREE.Texture;
  double?: boolean;
  gloss?: boolean;
  crane?: boolean;
  cutaway?: boolean;
  /** Leaves, grass and cloth: lit the same from both sides. */
  thin?: boolean;
}

export function printMaterial(o: PrintOpts = {}) {
  const defines: Record<string, string> = {};
  if (o.ground || o.road) defines.GROUND = '';
  if (o.road) defines.ROAD = '';
  if (o.atlas) defines.ATLAS = '';
  if (o.gloss) defines.GLOSS = '';
  if (o.crane) defines.CRANE = '';
  if (o.cutaway) defines.CUTAWAY = '';
  if (o.thin) defines.THIN = '';
  return new THREE.ShaderMaterial({
    defines,
    uniforms: { ...shared, uFade: f(), ...(o.atlas ? { uAtlas: { value: o.atlas } } : {}) } as Record<string, THREE.IUniform>,
    vertexShader: PRINT_VERT,
    fragmentShader: PRINT_FRAG,
    side: o.double || o.thin ? THREE.DoubleSide : THREE.FrontSide,
  });
}

/** Depth-only material for the shadow pass. */
export function shadowMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uWind: L.wind } as Record<string, THREE.IUniform>,
    vertexShader: /* glsl */ `
      attribute vec4 aFx; uniform float uTime,uWind;
      ${SWAY}
      void main(){
        vec4 w=vec4(position,1.);
        #ifdef USE_INSTANCING
          w=instanceMatrix*w;
        #endif
        w=modelMatrix*w;
        #ifndef USE_INSTANCING
          if(aFx.x>0.) w.xyz=sway(w.xyz,aFx.x);
        #endif
        gl_Position=projectionMatrix*viewMatrix*w;
      }`,
    fragmentShader: /* glsl */ `void main(){ gl_FragColor=vec4(1.); }`,
    side: THREE.DoubleSide,
  });
}

// --- sky ---------------------------------------------------------------------

const SKY_FRAG = /* glsl */ `
varying vec2 vNdc;
uniform vec3 uR,uUp,uF; uniform vec2 uTan; uniform float uShift;
uniform vec3 uSkyTop,uSkyMid,uSkyLow,uHorizon,uCloudLit,uCloudShade,uSunCol,uFog,uRidgeFar,uRidgeMid,uRidgeNear,uFujiTop,uFujiFoot,uFujiSnow,uInk,uSunVis,uFlash;
uniform float uTime,uCloudAmt,uSunAmt,uSunR,uHalo,uStars,uHillsL,uHillsR,uFujiAmt,uFujiAz,uFujiSize,uFujiLine,uTravel,uPxAngle;
${NOISE}
const float PI=3.14159265;
float pn1(float a,float n,float seed){ float x=a*n,i=floor(x),g=fract(x); g=g*g*(3.-2.*g);
  return mix(h11(mod(i,n)+seed*17.31),h11(mod(i+1.,n)+seed*17.31),g); }
float pn(float a,float n,float seed,float y){ float i=floor(y),g=smoothstep(0.,1.,fract(y)); return mix(pn1(a,n,seed+i*5.),pn1(a,n,seed+(i+1.)*5.),g); }
float ridge(float a,float n,float seed,float y){
  return pn(a,n,seed,y)*.52+pn(a,n*3.,seed+1.3,y)*.27+pn1(a,n*8.,seed+2.7)*.13+pn1(a,n*21.,seed+3.1)*.08; }
vec3 layer(vec3 c,float el,float h,vec3 col,vec3 mist,float ink){
  float e=h-el,w=max(fwidth(e),1e-5),q=e/w;
  float k=clamp(el/max(h,.004),0.,1.);
  c=mix(c,mix(mist,col,smoothstep(-.05,.9,k)),smoothstep(-.7,.7,q));
  return mix(c,uInk,(1.-smoothstep(.5,1.5,abs(q-.4)))*ink*smoothstep(.004,.02,h));
}
void main(){
  vec3 d=normalize(uF+uR*vNdc.x*uTan.x+uUp*(vNdc.y-uShift)*uTan.y);
  float el=asin(clamp(d.y,-1.,1.)),az=atan(d.x,-d.z),a=az/(2.*PI)+.5;
  float g=max(el,0.);
  // bokashi: pigment wiped across the damp block
  vec3 c=mix(uHorizon,uSkyLow,smoothstep(0.,.10,g));
  c=mix(c,uSkyMid,smoothstep(.07,.27,g));
  c=mix(c,uSkyTop,smoothstep(.24,.62,g));

  if(uStars>.01&&el>0.){
    vec2 p=vec2(az,el)*34.; vec3 h=h32(floor(p)+7.); vec2 q=fract(p)-.5;
    float s=step(.78,h.z)*(1.-smoothstep(.03,.03+.02*h.x+uPxAngle*34.,length(q-(h.xy-.5)*.7)));
    c=mix(c,vec3(1.,.96,.86),s*(.62+.38*sin(uTime*(1.+h.x*2.)+h.y*40.))*uStars*smoothstep(.06,.3,el));
  }

  float ang=acos(clamp(dot(d,uSunVis),-1.,1.));
  c=mix(c,uSunCol,uSunAmt*uHalo*exp(-max(ang-uSunR,0.)*8.)*.8);
  float disc=1.-smoothstep(uSunR-uPxAngle,uSunR+uPxAngle,ang);
  c=mix(c,mix(uHorizon,uSunCol,.5+.5*smoothstep(-.01,.06,el)),disc*uSunAmt);

  if(uCloudAmt>.01&&el>0.){
    vec2 q=vec2(az*2.5+uTime*.003,el*8.5);
    float n=fbm(q+vec2(0.,vn(q*.8)*1.1));
    if(az>2.6) n=mix(n,fbm(q-vec2(2.*PI*2.5,0.)+vec2(0.,vn((q-vec2(2.*PI*2.5,0.))*.8)*1.1)),smoothstep(2.6,PI,az));
    float env=smoothstep(.03,.17,el)*(1.-smoothstep(.40,.85,el));
    float v=n-(1.-env)*.55, th=mix(.74,.47,uCloudAmt), w=max(fwidth(v),.0015);
    float body=smoothstep(-w,w,v-th),core=smoothstep(-w,w,v-th-.055);
    c=mix(c,mix(uCloudShade,uCloudLit,core),body*mix(.72,.95,core));
  }

  if(uFujiAmt>.01){
    float H=uFujiSize*.150,W=H*2.45;
    float x=mod(az-uFujiAz+PI,2.*PI)-PI,t=x/W,at=abs(t);
    if(at<1.&&el<H*1.05){
      float k=clamp((at-.05)/.95,0.,1.);
      float rim=at<.055?(vn(vec2(t*90.,3.))-.6)*.022:0.;
      float h=(pow(1.-k,2.15)*.95+(1.-k)*.05+rim)*H, y=el/H;
      float e=h-el,w=max(fwidth(e),1e-5);
      vec3 m=mix(uFujiFoot,uFujiTop,smoothstep(.10,.60,y));
      float gul=vn(vec2(t*30./max(1.05-y,.12)*.5+9.,y*2.2));
      m*=1.-.10*smoothstep(.56,.60,gul)*smoothstep(.15,.4,y);
      float side=smoothstep(-.012,.012,t+(vn(vec2(y*9.,2.))-.5)*.09*(1.15-y));
      m*=mix(vec3(1.),vec3(.84,.87,.96),side*smoothstep(.05,.35,y));
      float rag=vn(vec2(t*58.+3.,1.))*.6+vn(vec2(t*150.,4.))*.4;
      float line=uFujiLine-.10+rag*.30*smoothstep(1.,.45,uFujiLine)+rag*.13;
      float sn=smoothstep(-.012,.012,y-line);
      m=mix(m,uFujiSnow*mix(vec3(1.),vec3(.83,.87,.96),side),sn);
      float foot=smoothstep(.0,.34,y)*uFujiAmt;
      c=mix(c,m,smoothstep(-.7,.7,e/w)*foot);
      c=mix(c,uInk,(1.-smoothstep(.5,1.6,abs(e/w-.3)))*.5*foot);
    }
  }

  if(el<.24){
    float hill=mix(uHillsL,uHillsR,smoothstep(-.4,.4,sin(az)));
    float y=uTravel*.0009;
    vec3 mist=mix(uFog,uHorizon,.4);
    c=layer(c,el,hill*(.030+.105*ridge(a,9.,1.,y)),uRidgeFar,mist,.16);
    for(int i=0;i<3;i++){
      float fi=float(i),yc=.016+.019*fi,n=pn(a,13.+fi*4.,30.+fi,y*1.6);
      float th=.0062*smoothstep(.44,.66,n),e=th-abs(el-yc);
      c=mix(c,mix(uFog,vec3(1.),.22),smoothstep(-.0012,.0012,e)*step(.0005,th)*.5);
    }
    c=layer(c,el,hill*(.014+.080*ridge(a,13.,5.,y*1.4)),uRidgeMid,mist,.22);
    c=layer(c,el,hill*(.002+.062*ridge(a,19.,9.,y*2.)+.0035*pn1(a,460.,3.)),uRidgeNear,mix(mist,uRidgeNear,.12),.28);
  }
  c+=uFlash*.10*smoothstep(.6,0.,el);
  c=mix(uFog,c,smoothstep(-.012,.006,el));
  // break up banding before the 8-bit target
  c+=(h21(gl_FragCoord.xy+fract(uTime))-.5)/255.;
  gl_FragColor=vec4(c,0.);
}`;

export function skyMesh() {
  const uniforms: Record<string, THREE.IUniform> = {
    uR: v3(), uUp: v3(), uF: v3(), uTan: { value: new THREE.Vector2() },
    uSkyTop: L.skyTop, uSkyMid: L.skyMid, uSkyLow: L.skyLow, uHorizon: L.horizon,
    uCloudLit: L.cloudLit, uCloudShade: L.cloudShade, uSunCol: L.sun, uFog: L.fog,
    uRidgeFar: L.ridgeFar, uRidgeMid: L.ridgeMid, uRidgeNear: L.ridgeNear,
    uFujiTop: L.fujiTop, uFujiFoot: L.fujiFoot, uFujiSnow: L.fujiSnow,
    uInk: U.uInk, uSunVis: U.uSunVis, uFlash: U.uFlash, uTime: U.uTime,
    uCloudAmt: L.cloudAmt, uSunAmt: L.sunAmt, uSunR: f(), uHalo: L.halo, uStars: L.stars,
    uHillsL: L.hillsL, uHillsR: L.hillsR, uFujiAmt: L.fujiAmt, uFujiAz: f(), uFujiSize: L.fujiSize,
    uFujiLine: L.fujiLine, uTravel: U.uTravel, uPxAngle: U.uPxAngle, uShift: U.uShift,
  };
  const m = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `varying vec2 vNdc; void main(){ vNdc=position.xy; gl_Position=vec4(position.xy,1.,1.); }`,
    fragmentShader: SKY_FRAG,
    depthWrite: false,
    depthFunc: THREE.LessEqualDepth,
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 50; // after everything solid, so hidden sky costs nothing
  mesh.onBeforeRender = (_r, _s, cam) => {
    const c = cam as THREE.PerspectiveCamera;
    const e = c.matrixWorld.elements;
    uniforms.uR.value.set(e[0], e[1], e[2]);
    uniforms.uUp.value.set(e[4], e[5], e[6]);
    uniforms.uF.value.set(-e[8], -e[9], -e[10]);
    const t = Math.tan((c.fov * Math.PI) / 360);
    uniforms.uTan.value.set(t * c.aspect, t);
    uniforms.uSunR.value = (look('sunR') * Math.PI) / 180;
    uniforms.uFujiAz.value = (look('fujiAz') * Math.PI) / 180;
    m.uniformsNeedUpdate = true;
  };
  return mesh;
}

// --- water -------------------------------------------------------------------

export function waterMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: U.uTime, uRefl: U.uRefl, uReflMat: U.uReflMat, uReflOn: U.uReflOn,
      uDeep: L.waterDeep, uTint: L.waterTint, uFog: L.fog, uFogD: L.fogD, uHorizon: L.horizon,
      uSkyMid: L.skyMid, uSunCol: L.sun, uSunVis: U.uSunVis, uSunAmt: L.sunAmt, uRain: L.rain, uFlash: U.uFlash,
      uRough: f(1),
    } as Record<string, THREE.IUniform>,
    vertexShader: /* glsl */ `varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vW;
      uniform sampler2D uRefl; uniform mat4 uReflMat;
      uniform float uTime,uReflOn,uFogD,uSunAmt,uRain,uRough;
      uniform vec3 uDeep,uTint,uFog,uHorizon,uSkyMid,uSunCol,uSunVis,uFlash;
      ${NOISE}
      void main(){
        vec3 V=cameraPosition-vW; float dist=length(V); V/=dist;
        vec2 q=vW.xz; float t=uTime;
        float n1=vn(q*.5+vec2(t*.30,t*.18)),n2=vn(q*1.5-vec2(t*.45,-t*.28)),n3=vn(q*.07+t*.03);
        float wob=(n1*.6+n2*.4-.5)*uRough;
        vec4 r=uReflMat*vec4(vW,1.); vec2 uv=r.xy/r.w;
        uv+=vec2(wob*.012,wob*.055)/(1.+dist*.012);
        vec3 refl=mix(mix(uHorizon,uSkyMid,smoothstep(0.,.5,V.y)),texture2D(uRefl,clamp(uv,.002,.998)).rgb,uReflOn);
        float fr=.30+.70*pow(1.-clamp(V.y,0.,1.),2.4);
        vec3 c=mix(uDeep,refl*mix(vec3(1.),uTint,.55),fr*(.90+.10*n3));
        // carved ripple lines
        float l=n1*2.6+n2*1.1+n3*3.; float lw=fwidth(l)*.8;
        float ln=1.-smoothstep(lw*.5,lw*1.6,abs(fract(l)-.5));
        c=mix(c,uDeep,ln*.20*uRough*(1.-smoothstep(16.,80.,dist)));
        vec3 N=normalize(vec3((n1-.5)*.07,1.,(n2-.5)*.10));
        float gl=smoothstep(.9945,.9975,dot(reflect(-V,N),uSunVis))*uSunAmt;
        c=mix(c,uSunCol,gl*.7);
        if(uRain>.01){
          vec2 p=q*1.4; vec3 h=h32(floor(p)); float age=fract(t*1.2+h.z);
          float rr=length(fract(p)-.5-(h.xy-.5)*.4);
          c=mix(c,vec3(1.),(1.-smoothstep(.012,.035,abs(rr-age*.42)))*(1.-age)*uRain*.4*(1.-smoothstep(14.,40.,dist)));
        }
        c+=uFlash*.12;
        float fg=1.-exp(-pow(dist*uFogD*.6,2.));
        c=mix(c,uFog,fg);
        gl_FragColor=vec4(c,.55*(1.-fg));
      }`,
  });
}

// --- glows -------------------------------------------------------------------

/** Lamps, lanterns and the pools of light beneath them. Screen-blended. */
export function glowMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uNight: L.night, uFogD: L.fogD, uTime: U.uTime } as Record<string, THREE.IUniform>,
    vertexShader: /* glsl */ `
      attribute vec2 aCorner; attribute vec4 aGlow; attribute float aFlat;
      varying vec2 vC; varying vec3 vG; uniform float uNight,uFogD,uTime;
      void main(){
        vC=aCorner; vec4 mv;
        if(aFlat>.5) mv=viewMatrix*modelMatrix*vec4(position+vec3(aCorner.x,0.,aCorner.y)*aGlow.a,1.);
        else { mv=viewMatrix*modelMatrix*vec4(position,1.); mv.xy+=aCorner*aGlow.a; mv.xyz*=1.-.35/max(-mv.z,1.); }
        float d=length(mv.xyz); float fg=1.-exp(-pow(d*uFogD*.8,2.));
        float fl=.94+.06*sin(uTime*7.+position.x*3.+position.z*5.);
        vG=aGlow.rgb*uNight*(1.-fg)*fl*(aFlat>.5?.62:.95);
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vC; varying vec3 vG;
      void main(){ float d=1.-length(vC); if(d<=0.) discard; gl_FragColor=vec4(vG*d*d*(.55+.45*d),0.); }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcColorFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
}

// --- the press: ink lines, pigment, paper ------------------------------------

/** Tileable washi: R grain, G long fibres, B wood grain from the block. */
export function paperTexture() {
  const n = 256;
  const r = rngFrom(4711);
  const lattice = (p: number) => Array.from({ length: p * p }, () => r());
  const field = (p: number) => {
    const g = lattice(p);
    return (x: number, y: number) => {
      const fx = mod(x, 1) * p;
      const fy = mod(y, 1) * p;
      const i = Math.floor(fx);
      const j = Math.floor(fy);
      const a = fx - i;
      const b = fy - j;
      const u = a * a * (3 - 2 * a);
      const v = b * b * (3 - 2 * b);
      const at = (q: number, w: number) => g[mod(q, p) + mod(w, p) * p];
      return lerp(lerp(at(i, j), at(i + 1, j), u), lerp(at(i, j + 1), at(i + 1, j + 1), u), v);
    };
  };
  const f8 = field(8);
  const f40 = field(40);
  const f128 = field(128);
  const warp = field(4);
  const fib = new Float32Array(n * n);
  for (let k = 0; k < 230; k++) {
    let x = r() * n;
    let y = r() * n;
    let a = r() * TAU;
    const len = 12 + r() * 46;
    const w = 0.25 + r() * 0.6;
    for (let i = 0; i < len; i++) {
      a += (r() - 0.5) * 0.28;
      x += Math.cos(a);
      y += Math.sin(a);
      fib[mod(Math.floor(x), n) + mod(Math.floor(y), n) * n] += w;
    }
  }
  const px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = x / n;
      const v = y / n;
      const i = x + y * n;
      const grain = f128(u, v) * 0.55 + f40(u, v) * 0.3 + f8(u, v) * 0.15;
      // growth rings: broad and narrow lines drifting around a few knots
      const ring = v * 15 + 2.6 * warp(u, v) + 0.7 * f8(u, v);
      const wood = 0.5 + 0.32 * Math.sin(TAU * ring) + 0.18 * Math.sin(TAU * ring * 2.0 + 5 * warp(v, u));
      px[i * 4] = clamp(grain) * 255;
      px[i * 4 + 1] = clamp(fib[i]) * 255;
      px[i * 4 + 2] = clamp(wood * 0.75 + f40(u, v) * 0.25) * 255;
      px[i * 4 + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(px, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export function postMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      tColor: tex(), tDepth: tex(), tPaper: { value: paperTexture() },
      uRes: { value: new THREE.Vector2() }, uTexel: { value: new THREE.Vector2() },
      uMargin: { value: new THREE.Vector4() },
      uDpr: f(1), uNear: f(0.3), uFar: f(3000), uTanH: f(0.5), uTime: U.uTime, uWash: f(0),
      uPaper: { value: new THREE.Color('#f4ebda') }, uInk: U.uInk, uBand: L.band, uBandAmt: L.bandAmt,
    } as Record<string, THREE.IUniform>,
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform sampler2D tColor,tPaper; uniform highp sampler2D tDepth;
      uniform vec2 uRes,uTexel; uniform vec4 uMargin;
      uniform float uDpr,uNear,uFar,uTanH,uTime,uWash,uBandAmt; uniform vec3 uPaper,uInk,uBand;
      ${NOISE}
      float iz(vec2 uv){ return (1.-texture2D(tDepth,uv).x*(uFar-uNear)/uFar)/uNear; }
      void main(){
        vec2 fp=vUv*uRes, cp=fp/uDpr;
        vec3 pap=texture2D(tPaper,cp/256.).rgb;
        vec2 lo=uMargin.xy,hi=uRes/uDpr-uMargin.zw;
        vec2 dd=min(cp-lo,hi-cp);
        // softly rounded corners on the block
        vec2 cr=max(7.-dd,0.); float edge=(dd.x<7.&&dd.y<7.)?7.-length(cr):min(dd.x,dd.y);
        float rough=(vn(cp*.21)*.6+vn(cp*.9)*.4-.5)*1.5;
        float pic=smoothstep(-.5,.6,edge+rough);
        vec3 col=vec3(1.);
        if(pic>0.){
          vec2 px=uTexel*uDpr;
          vec4 s=texture2D(tColor,vUv+vec2(.55,-.40)*px);
          float ink=texture2D(tColor,vUv).a;
          vec2 o=px*.95;
          float c=iz(vUv),l=iz(vUv-vec2(o.x,0.)),r=iz(vUv+vec2(o.x,0.)),t=iz(vUv+vec2(0.,o.y)),b=iz(vUv-vec2(0.,o.y));
          // 1/z is linear across any flat surface, so its Laplacian is zero except at folds and silhouettes
          float lap=(l+r+t+b-4.*c)/c;
          float slope=abs(lap)/(2.*uTanH*o.y);
          float z=1./c;
          // folds need strong ink; silhouettes show on anything that carries some
          float fold=smoothstep(1.0,2.3,slope)*smoothstep(.62,.92,ink);
          float rim=smoothstep(.010,.030,-lap)*smoothstep(.05,.42,ink);
          float e=max(fold,rim);
          if(lap>0.) e*=1.-smoothstep(.015,.05,lap);
          e*=1.-smoothstep(70.,240.,z);
          float press=.72+.28*smoothstep(.25,.6,vn(cp*.045)*.7+vn(cp*.33)*.3);
          col=s.rgb;

          float far=1.02/uFar;
          float sky=(step(c,far)+step(l,far)+step(r,far)+step(t,far)+step(b,far))*.2;
          vec2 pv=(cp-lo)/(hi-lo);
          // ichimonji bokashi: the dark band wiped along the top edge of the sheet
          float band=smoothstep(.80,1.03,pv.y+(vn(vec2(cp.x*.011,3.))-.5)*.035);
          col=mix(col,uBand,band*uBandAmt*sky);
          // wood grain shows where pigment lies flat
          col*=1.-(pap.b-.5)*mix(.02,.042,sky);

          col=mix(col,col*vec3(.24,.26,.36)+uInk*.10,e*press*.88);
          // starved ink on the paper's high spots
          col=mix(col,vec3(1.),smoothstep(.70,.98,pap.r)*.10+pap.g*.05);
          col=mix(col,uInk,(1.-smoothstep(.9,1.9,edge+rough*.5))*.72);
          float w=vn(cp*.007+3.)*.55+vn(cp*.03)*.3+pap.r*.15;
          col=mix(vec3(1.),col,smoothstep(uWash*1.3-.3,uWash*1.3,w));
          col=mix(vec3(1.),col,pic);
        }
        col*=uPaper;
        col*=1.-(pap.r-.5)*.07-pap.g*.022;
        gl_FragColor=vec4(col,1.);
      }`,
    depthTest: false,
    depthWrite: false,
  });
}
