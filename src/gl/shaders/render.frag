#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outC;
uniform sampler2D uField, uStatic;
uniform vec2  uTexel, uRes, uOrigin;
uniform vec3  uRo, uUu, uVv, uWw;
uniform vec2  uCursorW;
uniform float uFov, uWpt, uRelief, uSparkle, uSky;
uniform float uSunEl, uSunAz, uDX, uDZ, uHtw, uFog, uSteps;
uniform float uCursorOn, uCursorR, uExposure, uFoam, uSat;
uniform int   uView;
#include "common/wave.glsl";

const vec3 SAND_LIT    = vec3(0.929,0.863,0.722);
const vec3 SAND_SHADOW = vec3(0.361,0.478,0.600);
const vec3 SUN_RIM     = vec3(1.000,0.914,0.690);
const vec3 SEA         = vec3(0.243,0.561,0.518);   // accent / cursor ring
const vec3 SEA_SHALLOW = vec3(0.196,0.596,0.690);   // turquoise over sand
const vec3 SEA_DEEP    = vec3(0.075,0.310,0.573);   // deep blue offshore
const vec3 FOAM        = vec3(0.968,0.984,0.976);

float hash21(vec2 p){
  p = fract(p*vec2(123.34,345.45));
  p += dot(p, p+34.345);
  return fract(p.x*p.y);
}
float vn2(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.0-2.0*f);
  return mix(mix(hash21(i), hash21(i+vec2(1.0,0.0)), f.x),
             mix(hash21(i+vec2(0.0,1.0)), hash21(i+vec2(1.0,1.0)), f.x), f.y);
}
float fbm2(vec2 p){
  float s = 0.0, a = 0.5;
  for(int i=0;i<3;i++){ s += a*vn2(p); p = p*2.07 + 7.1; a *= 0.5; }
  return s;
}

// after the noise helpers: the name's crumble and texture are built from them
#include "common/text.glsl";
#include "common/sign.glsl";
#include "common/bird.glsl";
#include "common/fence.glsl";
#include "common/prop.glsl";

// the interactive patch travels with the camera, so its uv is relative to
// uOrigin. the baked layer does not travel — it is locked to the world and
// wraps, which is what lets the beach extend past the patch in every
// direction while the ripples stay put on the ground.
vec2 w2uv(vec2 xz){ return (xz - uOrigin)/vec2(2.0*uDX, 2.0*uDZ) + 0.5; }
vec2 s2uv(vec2 xz){ return xz/vec2(2.0*uDX, 2.0*uDZ) + 0.5; }

// the interactive field is a finite texture. sampling past its edge returns
// the nearest texel repeated forever, so a mark made at the boundary would
// extrude outward as an infinite stripe. fade its contribution out instead.
float patchMask(vec2 xz){
  vec2 d = xz - uOrigin;
  vec2 a = abs(vec2(d.x/uDX, d.y/uDZ));
  return (1.0-smoothstep(0.78,0.99,a.x))*(1.0-smoothstep(0.78,0.99,a.y));
}
float heightAt(vec2 xz){
  return texture(uStatic, s2uv(xz)).r + texture(uField, w2uv(xz)).r*patchMask(xz);
}
float terrainY(vec2 xz){ return heightAt(xz)*uHtw + beachY(xz.y); }
float sceneY(vec2 xz){ return max(terrainY(xz), waterY(xz)); }

// soft shadow: march the heightfield toward the sun. with a grazing sun this
// is what makes a 2mm depression legible at all.
float sunShadow(vec2 xz, float y0, vec3 L){
  vec2 dir = normalize(L.xz);
  float slope = L.y/max(length(L.xz), 1e-4);
  float s = 1.0;
  for(int i=1;i<=18;i++){
    float fi = float(i);
    float t  = uWpt*1.8*fi*(1.0 + fi*0.10);
    float diff = terrainY(xz + dir*t) - (y0 + slope*t);
    if(diff > 0.0) s = min(s, 1.0 - clamp(diff/(t*0.55), 0.0, 1.0));
  }
  return clamp(s, 0.0, 1.0);
}

// Packed sand: the beach's own, a shade darker, with a grain that stands up
// off whichever way the surface faces. Fades out before it can shimmer.
vec3 sandAlbedo(vec3 p, float t, vec3 tint, inout vec3 N){
  vec3 q = p*430.0;
  float near = 1.0/(1.0 + t*0.5);
  vec3 a = abs(N);
  vec2 f = a.y > max(a.x,a.z) ? q.xz : (a.x > a.z ? q.zy : q.xy);
  float g0 = vn2(f), gx = vn2(f + vec2(0.6,0.0)), gy = vn2(f + vec2(0.0,0.6));
  vec3 lump = vec3(vn2(p.xy*26.0 + p.z*19.0), vn2(p.yz*26.0 + 4.0), vn2(p.zx*26.0 + p.y*17.0)) - 0.5;
  N = normalize(N + (vec3(gx - g0, gy - g0, g0 - gx)*0.22 + lump*0.16)*near);
  return tint*(0.90 + 0.12*vn2(f*0.03) + 0.14*(vn2(f + 9.0) - 0.5)*near);
}

vec3 skyCol(vec3 rd, vec3 L){
  float up = clamp(rd.y, 0.0, 1.0);
  vec3 zenith  = vec3(0.169,0.298,0.463);
  vec3 horizon = vec3(0.847,0.784,0.678);
  vec3 c = mix(horizon, zenith, pow(up, 0.52));
  float sd = max(dot(rd, L), 0.0);
  c += SUN_RIM*pow(sd, 250.0)*1.30;
  c += SUN_RIM*pow(sd,   7.0)*0.24;
  c += SEA_DEEP*0.10*(1.0-up);
  return c;
}

void main(){
  vec2 pix = (gl_FragCoord.xy - 0.5*uRes)/uRes.y;
  vec3 ro = uRo;
  vec3 rd = normalize(pix.x*uUu + pix.y*uVv + uFov*uWw);
  vec3 L  = normalize(vec3(cos(uSunAz)*cos(uSunEl), sin(uSunEl), sin(uSunAz)*cos(uSunEl)));

  birdSetup();

  // ---- march sand and sea together -------------------------------------
  float t = 0.02, tHit = -1.0, tPrev = t;
  float descent = max(-rd.y, 0.0);
  int budget = int(uSteps);
  // Nothing behind a sprite is worth marching to.
  float tProp = propHit(rd);
  float tStop = tProp > 0.0 ? tProp : 1.0e9;
  bool stopped = false;
  for(int i=0;i<150;i++){
    if(i >= budget) break;
    if(t >= tStop){ t = tStop; stopped = true; }
    vec3 p = ro + rd*t;
    if(t > 18.0) break;
    if(p.y > 1.4 && rd.y > 0.0) break;           // ascending, above everything (beach tops out at 1.2)
    float d = p.y - sceneY(p.xz);
    if(d < 0.0){
      // crossed the surface. bisect for the true intersection, otherwise the
      // hit snaps to the marching step and the sand renders as flat slabs.
      float lo = tPrev, hi = t;
      for(int j=0;j<8;j++){
        float mid = 0.5*(lo+hi);
        vec3 pm = ro + rd*mid;
        if(pm.y - sceneY(pm.xz) < 0.0) hi = mid; else lo = mid;
      }
      tHit = hi;
      break;
    }
    if(stopped) break;
    tPrev = t;
    // step by how far the ray must travel to lose height d, not by d itself:
    // a grazing ray covers far more ground per unit of height it descends
    t += clamp(d/max(descent, 0.03)*0.8, 0.004 + t*0.004, 0.6);
  }
  if(tHit < 0.0 && rd.y < 0.0 && t < min(18.0, tStop)) tHit = t;
  bool gotProp = tProp > 0.0 && (tHit < 0.0 || tHit > tProp);
  float tBack = gotProp ? tProp : (tHit > 0.0 ? tHit : 1.0e9);

  vec3 col;
  float tTex; vec3 nTex;
  float tSign, signPart; vec3 nSign; int signIdx;
  bool gotSign = signHit(ro, rd, tBack, tSign, nSign, signPart, signIdx);
  float tFence; vec3 nFence, lpFence;
  bool gotFence = fenceHit(ro, rd, gotSign ? tSign : tBack, tFence, nFence, lpFence);
  // From here on the fence is just the nearer sign; what differs is its wood.
  if(gotFence){ gotSign = true; tSign = tFence; }
  // Whichever stands nearer wins: the name's march is cut off at the sign.
  bool gotTex = textSolid(ro, rd, gotSign ? tSign : tBack, tTex, nTex);

  float tNear = gotTex ? tTex : (gotSign ? tSign : tBack);
  float tBird = birdHit(ro, rd, tNear);

  if(tBird > 0.0){
    // ------------------------------------------------- the bird --
    // Same sun, sky-fill, bounce and haze as everything else on the beach.
    vec3 p = ro + rd*tBird;
    vec3 q = birdLocal(p);
    birdMap(q);
    float mat = gBMat;
    vec3 albedo = birdAlbedo(q, mat);
    vec3 N = birdNormal(p);
    float sh = sunShadow(p.xz, p.y, L);
    sh = min(sh, 1.0 - signShadow(p, L));
    sh = min(sh, 1.0 - textShadow(p, L));
    sh = min(sh, 1.0 - birdShadow(p + N*0.006, L));
    sh = min(sh, 1.0 - fenceShadow(p, L));
    sh = min(sh, 1.0 - propShadow(p + N*0.006));
    vec3 direct  = SUN_RIM*max(dot(N,L), 0.0)*sh*uExposure/max(sin(uSunEl), 0.10)*0.62;
    vec3 ambient = SAND_SHADOW*(0.45 + 0.55*max(N.y,0.0))*uSky*1.25;
    vec3 bounce  = SAND_LIT*uSky*0.42*(0.35 + 0.65*max(-N.y,0.0));
    col = albedo*(direct + ambient + bounce);
    vec3 Vv = normalize(ro - p);
    float nh = max(dot(N, normalize(L + Vv)), 0.0);
    col += SUN_RIM*pow(1.0 - max(dot(N,Vv), 0.0), 3.0)*0.10*sh;
    if(mat == BIRD_EYE) col += vec3(0.9)*pow(max(dot(reflect(-Vv,N), normalize(vec3(-0.3,0.8,0.5))), 0.0), 24.0);
    if(uView == 2) col = N*0.5 + 0.5;
    if(uView == 0) col = mix(col, skyCol(rd, L), 1.0 - exp(-tBird*uFog));
  } else if(gotTex){
    // ------------------------------------------------- the name in sand --
    // Rocky sand: the beach's own albedo, grain and sky-fill, so the structure
    // BELONGS to the scene (§5's one warm sun, one blue sky-fill) — with a
    // coarse, weathered surface on top. The texture is shading only (see
    // textRelief); the silhouette is the crumbled mask and nothing else.
    vec3 p = ro + rd*tTex;
    vec3 N = textBump(p, nTex, tTex);
    vec3 lp = textLocal(p);
    vec3 nl = vec3(dot(nTex,uTextR), dot(nTex,uTextU), dot(nTex,uTextN));
    float pit = textRelief(lp, p.y, nl).y;
    float n1 = vn2(lp.xy*9.0 + lp.z*7.0);
    float gr = hash21(floor(lp.xy*430.0) + floor(lp.z*430.0));
    // Mottled darker and warmer than the loose sand on the beach, the way
    // packed, damp sand standing in the surf is; pits hold shadow.
    vec3 albedo = SAND_LIT*mix(vec3(0.64,0.60,0.55), vec3(0.53,0.49,0.44), n1);
    albedo *= (0.88 + 0.18*gr)*(1.0 - pit*0.30);
    // Darker again, and glossy, wherever a wave is covering it right now.
    float awash = step(p.y, waterY(p.xz) + 0.012);
    albedo *= mix(1.0, 0.70, awash);
    float spec = 0.04;

    float ndl = max(dot(N,L), 0.0);
    float sh  = sunShadow(p.xz, p.y, L);
    vec3 direct  = SUN_RIM*ndl*sh*uExposure/max(sin(uSunEl), 0.10);
    vec3 ambient = SAND_SHADOW*(0.40 + 0.60*max(N.y,0.0))*uSky*(1.0 - pit*0.35);
    // Light coming back up off the beach, which is bright and directly below.
    vec3 bounce  = SAND_LIT*uSky*0.30*(0.35 + 0.65*max(-N.y,0.0));
    col = albedo*(direct + ambient + bounce);
    vec3 Vv = normalize(ro - p);
    float nh = max(dot(N, normalize(L + Vv)), 0.0);
    col += SUN_RIM*pow(nh, 36.0)*spec*sh;
    col += SUN_RIM*pow(nh, 140.0)*awash*0.45*sh;          // wet sheen
    float gs = hash21(floor(lp.xy*880.0) + floor(lp.z*880.0));
    col += SUN_RIM*pow(gs,22.0)*pow(nh,7.0)*sh*uSparkle*0.6/(1.0 + tTex*1.6);
    if(uView == 2) col = N*0.5 + 0.5;
    if(uView == 0) col = mix(col, skyCol(rd, L), 1.0 - exp(-tTex*uFog));
  } else if(gotFence){
    // ------------------------------------------------- the fence --
    vec3 p = ro + rd*tFence;
    vec3 N = nFence;
    vec3 albedo = fenceAlbedo(lpFence, tFence);
    float sh = sunShadow(p.xz, p.y, L);
    sh = min(sh, 1.0 - signShadow(p, L));
    sh = min(sh, 1.0 - birdShadow(p, L));
    sh = min(sh, 1.0 - propShadow(p + N*0.006));
    vec3 direct  = SUN_RIM*max(dot(N,L), 0.0)*sh*uExposure/max(sin(uSunEl), 0.10);
    vec3 ambient = SAND_SHADOW*(0.40 + 0.60*max(N.y,0.0))*uSky;
    vec3 bounce  = SAND_LIT*uSky*0.28*(0.35 + 0.65*max(-N.y,0.0));
    col = albedo*(direct + ambient + bounce);
    if(uView == 2) col = N*0.5 + 0.5;
    if(uView == 0) col = mix(col, skyCol(rd, L), 1.0 - exp(-tFence*uFog));
  } else if(gotSign){
    // ------------------------------------------------- the signpost --
    vec3 p = ro + rd*tSign;
    vec3 lp = signLocal(signIdx, p);
    vec3 nl = signDir(signIdx, nSign);
    float paint = 0.0;
    vec3 albedo = signPart < 1.5
      ? signAlbedo(signIdx, lp, nl, signPart, tSign, paint)
      : scrollAlbedo(signIdx, lp, nl, signPart, tSign);
    vec3 N = nSign;
    float ndl = max(dot(N,L), 0.0);
    // The ground's shadow, and the board's on its own post (and vice versa).
    // Not other signs': one board's soft shadow across another reads as a
    // scorch mark, not as light.
    float sh = sunShadow(p.xz, p.y, L);
    sh = min(sh, 1.0 - (L.y > 0.02 ? signShadowOne(signIdx, p + N*0.004, L) : 0.0));
    sh = min(sh, 1.0 - textShadow(p, L));
    // Not on a scroll: the bird stands right beside the page being read.
    if(signPart < 1.5) sh = min(sh, 1.0 - max(max(birdShadow(p, L), fenceShadow(p, L)), propShadow(p + N*0.006)));
    vec3 direct  = SUN_RIM*ndl*sh*uExposure/max(sin(uSunEl), 0.10);
    vec3 ambient = SAND_SHADOW*(0.40 + 0.60*max(N.y,0.0))*uSky;
    vec3 bounce  = SAND_LIT*uSky*0.28*(0.35 + 0.65*max(-N.y,0.0));
    col = albedo*(direct + ambient + bounce);
    vec3 Vv = normalize(ro - p);
    float nh = max(dot(N, normalize(L + Vv)), 0.0);
    col += SUN_RIM*pow(nh, 24.0)*0.03*sh*(1.0 - paint);   // old paint is matte
    // A hovered milestone's paint catches the light (§8.2).
    col += SUN_RIM*paint*uSignHot[signIdx]*0.22*sh;
    if(uView == 2) col = N*0.5 + 0.5;
    if(uView == 0) col = mix(col, skyCol(rd, L), 1.0 - exp(-tSign*uFog));
  } else if(gotProp){
    // ------------------------------------------------- a clay sprite --
    vec3 p = ro + rd*tProp;
    vec4 a = texelFetch(uPropCol, ivec2(gl_FragCoord.xy), 0);
    vec3 N = normalize(texelFetch(uPropNor, ivec2(gl_FragCoord.xy), 0).xyz*2.0 - 1.0);
    vec3 albedo = a.rgb*a.rgb;
    float hot;
    vec4 paint = signPainted(p, N, tProp, hot);
    albedo = mix(albedo, paint.rgb, paint.w);
    float glow = step(0.75, a.a), gloss = step(0.25, a.a)*(1.0 - glow);
    float sandy = step(0.06, a.a)*(1.0 - step(0.25, a.a));
    float sunny = 1.0;
    if(sandy > 0.5){
      vec2 cut = textCarve(p, L, tProp, N);
      albedo = sandAlbedo(p, tProp, albedo, N);
      // Damp where it was dug, and up from where the waves reach.
      albedo *= mix(vec3(1.0), vec3(0.40,0.34,0.29), cut.x);
      albedo *= mix(vec3(0.62,0.60,0.58), vec3(1.0), smoothstep(-0.02, 0.10, p.y + 0.05*vn2(p.xz*14.0 + p.y*9.0)));
      sunny = cut.y;
    }
    float sh = min(sunny, sunShadow(p.xz, p.y, L));
    sh = min(sh, 1.0 - propShadow(p + N*0.006));
    sh = min(sh, 1.0 - signShadow(p, L));
    sh = min(sh, 1.0 - birdShadow(p, L));
    sh = min(sh, 1.0 - fenceShadow(p, L));
    vec3 direct  = SUN_RIM*max(dot(N,L), 0.0)*sh*uExposure/max(sin(uSunEl), 0.10)*mix(0.62, 0.95, sandy);
    vec3 ambient = SAND_SHADOW*(0.45 + 0.55*max(N.y,0.0))*uSky*1.25;
    vec3 bounce  = SAND_LIT*uSky*0.42*(0.35 + 0.65*max(-N.y,0.0));
    col = albedo*(direct + ambient + bounce);
    vec3 Vv = normalize(ro - p);
    float nh = max(dot(N, normalize(L + Vv)), 0.0);
    // Clay: a broad, soft sheen, and the low sun catching its edges.
    col += SUN_RIM*pow(nh, 18.0)*0.055*sh*(1.0 - sandy);
    col += SUN_RIM*pow(1.0 - max(dot(N,Vv), 0.0), 3.0)*0.10*sh*(1.0 - 0.6*sandy);
    col += gloss*vec3(0.9)*pow(max(dot(reflect(-Vv,N), normalize(vec3(-0.3,0.8,0.5))), 0.0), 24.0);
    // A hovered sign's paint catches the light (§8.2).
    col += SUN_RIM*paint.w*paint.rgb*hot*0.30*(0.4 + 0.6*sh);
    col = mix(col, albedo*1.5, glow);
    if(uView == 2) col = N*0.5 + 0.5;
    if(uView == 0) col = mix(col, skyCol(rd, L), 1.0 - exp(-tProp*uFog));
  } else if(tHit < 0.0){
    col = skyCol(rd, L);
  } else {
    vec3 p  = ro + rd*tHit;
    vec3 V  = normalize(ro - p);
    float tY = terrainY(p.xz);
    float wY = waterY(p.xz);
    float depth = wY - tY;

    if(depth > 0.0009){
      // ---------------------------------------------------------- water --
      float ex = 0.010 + tHit*0.010;
      float wl = waterY(p.xz - vec2(ex,0.0)), wr = waterY(p.xz + vec2(ex,0.0));
      float wu = waterY(p.xz + vec2(0.0,ex)), wd = waterY(p.xz - vec2(0.0,ex));
      vec3 WN = normalize(vec3(-(wr-wl)/(2.0*ex), 1.0, -(wu-wd)/(2.0*ex)));

      // sand seen through the water, extinguishing with depth
      vec3 bed  = SAND_LIT*0.78*exp(-depth*9.0);
      // the water column itself grades from turquoise where the sand shows
      // through to deep blue once it is thick enough to swallow the light
      vec3 column = mix(SEA_SHALLOW, SEA_DEEP, 1.0 - exp(-depth*2.6));
      vec3 body = mix(column, bed, exp(-depth*13.0));
      float fres = pow(1.0 - max(dot(WN,V), 0.0), 4.0);
      col = mix(body, skyCol(reflect(-V, WN), L), fres*0.38);

      // the name's shadow on the water: dims the body and kills the glint
      float tsh = max(max(textShadow(p, L), birdShadow(p, L)), propShadow(p));
      col *= 1.0 - tsh*0.38;

      vec3 Hw = normalize(L + V);
      col += SUN_RIM*pow(max(dot(WN,Hw), 0.0), 200.0)*1.5*(1.0 - tsh);

      // foam: a thin sheet where the sheet runs out, plus breakup on steep faces
      float slope = length(vec2(wr-wl, wu-wd))/(2.0*ex);
      float edge  = 1.0 - smoothstep(0.0, 0.024, depth);
      float crest = smoothstep(0.42, 1.05, slope);
      float fn    = fbm2(p.xz*9.0 + vec2(0.0, uTime*0.55));
      // plus a collar where the water wraps round the base of the letters,
      // churned so it does not read as a painted ring
      float collar = textCollar(p)*smoothstep(0.35, 0.75, fbm2(p.xz*16.0 + vec2(uTime*0.9, -uTime*0.6)));
      float foam  = clamp((edge*1.2 + crest*0.85 + collar*1.6)*(0.40 + 0.80*fn), 0.0, 1.0)*uFoam;
      col = mix(col, FOAM, foam);

    } else {
      // ----------------------------------------------------------- sand --
      vec2 uv = w2uv(p.xz);
      float msk = patchMask(p.xz);
      float dst = texture(uField, uv).g*msk;
      float wet = texture(uField, uv).b*msk;
      // sheet too thin to be worth marching as geometry, so it is shaded as an
      // overlay on the sand instead
      float filmAmt = smoothstep(0.0, 0.014, filmY(p.xz) - tY);
      wet = max(wet, filmAmt*0.92);

      // widen the sampling footprint with distance: one texel projects to well
      // under a pixel out near the horizon, which is what makes it shimmer
      float lod = 1.0 + tHit*1.5;
      float ew  = uWpt*lod;
      float hl = heightAt(p.xz - vec2(ew,0.0));
      float hr = heightAt(p.xz + vec2(ew,0.0));
      float hu = heightAt(p.xz + vec2(0.0,ew));
      float hd = heightAt(p.xz - vec2(0.0,ew));
      float h0 = heightAt(p.xz);
      float ws = 2.0*ew;
      vec3 N = normalize(vec3(-(hr-hl)*uHtw/ws, 1.0, -(hu-hd)*uHtw/ws));

      // sub-texel grain roughness, stronger where sand was recently moved
      vec2 mp = p.xz*430.0;
      float m0 = hash21(floor(mp));
      float mx = hash21(floor(mp+vec2(1.0,0.0)));
      float my = hash21(floor(mp+vec2(0.0,1.0)));
      float micro = (0.055 + 0.10*dst)*(1.0 - 0.7*wet)/(1.0 + tHit*2.2);
      N = normalize(N + vec3((mx-m0)*micro, 0.0, (my-m0)*micro));

      // The name's shadow raking across the beach. One plane intersection and
      // a few mip-filtered taps — no second march, so no sampling pattern and
      // nothing to alias into speckle.
      float sh = sunShadow(p.xz, p.y, L);
      sh = min(sh, 1.0 - textShadow(p, L));
      sh = min(sh, 1.0 - signShadow(p, L));
      sh = min(sh, 1.0 - birdShadow(p, L));
      sh = min(sh, 1.0 - fenceShadow(p, L));
      sh = min(sh, 1.0 - propShadow(p));

      float wide = heightAt(p.xz + vec2( 7.0*ew,0.0))
                 + heightAt(p.xz + vec2(-7.0*ew,0.0))
                 + heightAt(p.xz + vec2(0.0, 7.0*ew))
                 + heightAt(p.xz + vec2(0.0,-7.0*ew));
      float ao = clamp(1.0 - (wide*0.25 - h0)*2.6, 0.25, 1.0);
      // Sky the slab blocks from straight overhead. Only bites once the quad
      // leans far enough to sit over the sand at all.
      ao *= 1.0 - textAO(p)*0.42;
      ao *= 1.0 - signFoot(p)*0.45;
      ao *= 1.0 - birdFoot(p)*0.55;
      ao *= 1.0 - fenceFoot(p)*0.45;
      ao *= 1.0 - propFoot(p)*0.55;

      float grain = texture(uStatic, s2uv(p.xz)).g;
      vec3 albedo = SAND_LIT*(0.93 + 0.14*grain);
      albedo = mix(albedo, albedo*vec3(0.80,0.76,0.72), dst*0.55);
      // wet sand is darker: water fills the gaps between grains and stops them
      // scattering, which is most of why a receding wave leaves a dark band
      albedo = mix(albedo, albedo*vec3(0.50,0.49,0.48), wet);

      // expose for the sand: normalising by sun elevation means dropping the sun
      // lengthens shadows instead of just dimming everything
      float ndl = max(dot(N,L), 0.0);
      vec3 direct  = SUN_RIM*ndl*sh*uExposure/max(sin(uSunEl), 0.10);
      vec3 ambient = SAND_SHADOW*(0.45 + 0.55*N.y)*ao*uSky;
      col = albedo*(direct + ambient);

      vec3 Hv = normalize(L + V);
      float nh = max(dot(N,Hv), 0.0);
      col += SUN_RIM*pow(nh, mix(52.0,14.0,dst))*mix(0.05,0.018,dst)*sh;
      col += SUN_RIM*pow(nh, 110.0)*wet*0.45*sh;          // sheen on wet sand
      float gs = hash21(floor(p.xz*880.0));
      col += SUN_RIM*pow(gs,22.0)*pow(nh,7.0)*sh*uSparkle*(1.0-wet)/(1.0 + tHit*1.6);
      col += SAND_SHADOW*0.12*(1.0-ao)*uSky;

      // draining film: glossy, faintly mirroring the sky, with foam flecks
      // that strand and fade rather than blinking out with the waterline
      if(filmAmt > 0.001){
        col = mix(col, skyCol(reflect(-V, N), L), filmAmt*0.15);
        col += SUN_RIM*pow(nh, 240.0)*filmAmt*0.85*sh;
        float fl = fbm2(p.xz*11.0 + vec2(0.0, uTime*0.35));
        col = mix(col, FOAM, filmAmt*smoothstep(0.60,0.96,fl)*0.40*uFoam);
      }

      float cd = length(p.xz - uCursorW);
      col += SEA*exp(-pow((cd-uCursorR)*26.0,2.0))*0.30*uCursorOn;

      if(uView == 1){ col = mix(vec3(0.05,0.09,0.16), SEA, h0*0.5+0.5); }
      else if(uView == 2){ col = N*0.5+0.5; }
      else if(uView == 3){ col = mix(vec3(0.04,0.07,0.11), SUN_RIM, dst); }
    }

    if(uView == 0) col = mix(col, skyCol(rd, L), 1.0 - exp(-tHit*uFog));
  }

  // Whatever is behind a bottle, seen through it: a little green, more so where
  // the glass is edge-on, with the sky and the sun on its surface.
  float tGlass = glassHit(rd);
  if(tGlass > 0.0 && tGlass < (tBird > 0.0 ? tBird : tNear) && uView == 0){
    vec3 N = normalize(texelFetch(uGlassNor, ivec2(gl_FragCoord.xy), 0).xyz*2.0 - 1.0);
    float edge = 1.0 - clamp(dot(N, -rd), 0.0, 1.0);
    col *= mix(vec3(0.66,0.90,0.82), vec3(0.08,0.36,0.30), smoothstep(0.25, 1.0, edge));
    col += skyCol(reflect(rd, N), L)*(0.05 + 0.50*pow(edge, 3.0));
    float sh = 1.0 - propShadow(ro + rd*tGlass + N*0.02);
    col += SUN_RIM*pow(max(dot(N, normalize(L - rd)), 0.0), 160.0)*2.6*sh;
    // The tall window every toon bottle has.
    col += 0.35*pow(max(dot(reflect(rd, N), normalize(vec3(-0.45,0.45,0.75))), 0.0), 40.0);
  }

  if(uView == 0){
    col = (col*(2.51*col+0.03))/(col*(2.43*col+0.59)+0.14);   // ACES
    float lum = dot(col, vec3(0.2126,0.7152,0.0722));
    col = clamp(mix(vec3(lum), col, uSat), 0.0, 1.0);
    vec2 dv = vUv-0.5;
    float asp = uRes.x/max(uRes.y,1.0);
    col *= mix(1.0, smoothstep(1.28,0.30,length(dv*vec2(asp,1.0))*1.14), 0.42);
    col += (hash21(gl_FragCoord.xy + fract(uTime*13.7)*97.0)-0.5)*0.022*(1.0-0.5*col);
  }
  outC = vec4(clamp(col,0.0,1.0), 1.0);
}