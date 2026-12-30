#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outC;
uniform sampler2D uPrev, uStatic;
// text-to-mask (PRD §8.1). a rasterized word is not a swept segment, so it
// arrives as its own footprint source rather than as a sixth brush kind — the
// set in §6.4 stays closed. placed in WORLD space, because the patch travels
// and a rect held in uv would let the title swim across the beach.
uniform sampler2D uMask;
uniform vec4  uMaskRect;   // world centre xz, world half-extent xz
uniform float uMaskPress, uMaskDepth, uMaskRim, uMaskDelay;
// per-mark press-deeper, indexed by the mark id in the mask's blue channel
// (see MaskStamp.boost) — the timeline's hovered footprint, §8.2.
uniform float uMaskBoost[8];
uniform vec2  uTexel, uA, uB;
// clipmap: the interactive patch travels with the camera. uOrigin is its world
// centre; uShift is how far the patch moved since the last step, in uv, so this
// texel can find whatever sand used to be at its world position.
uniform vec2  uOrigin, uShift;
uniform float uAspect, uPressure, uRadius, uDepth, uRim;
// the avatar's foot: a third footprint source in the same stamp, so walking,
// drawing and the timeline trail can all press at once while erosion still runs
// once. xy is field uv, z the radius (as uRadius), w the depth; 0 depth = off.
uniform vec4  uFoot;
uniform vec2  uFootDir;
uniform float uDt, uDecay, uSmooth, uReset;
uniform float uSlump, uRepose, uInfill, uDelay, uBrushDelay;
uniform float uDX, uDZ, uHtw, uWaveErase, uDryRate;
#include "common/wave.glsl";

float sdSeg(vec2 p, vec2 a, vec2 b){
  vec2 pa = p-a, ba = b-a;
  float h = clamp(dot(pa,ba)/max(dot(ba,ba),1e-9), 0.0, 1.0);
  return length(pa - ba*h);
}
// material exchanged with one neighbour once the local slope passes repose.
// antisymmetric in its arguments, so a pair of texels always trades the same
// amount in opposite directions and no sand is created or destroyed.
float xfer(float hC, float hN, float thr){
  float dh = hC - hN;
  return -sign(dh)*max(abs(dh) - thr, 0.0);
}
// coverage of the text mask at a world position, 0 outside its rect. the rect
// test is what keeps the title local: without it CLAMP_TO_EDGE would smear the
// mask's border row along the entire beach.
//
// returns coverage in x and the depth scale in y. the scale rides in GREEN as a
// fraction of RED, so a mask can press some marks shallower than others — the
// footprint trail's older prints (§8.2). green is filled in the same colour as
// red and blurred with it, so g/r holds right out into the rim; a plain white
// mask has g == r and keeps full depth.
vec3 maskAt(vec2 wxz){
  if(uMaskPress <= 0.0) return vec3(0.0);
  vec2 m = (wxz - uMaskRect.xy)/(2.0*uMaskRect.zw) + 0.5;
  if(any(lessThan(m, vec2(0.0))) || any(greaterThan(m, vec2(1.0)))) return vec3(0.0);
  // textureLod, not texture. the rect test above returns per texel, so this
  // fetch is inside NON-UNIFORM control flow, and an implicit-LOD fetch there
  // has undefined derivatives by spec. it happens to work because the mask has
  // no mipmaps and the lod is therefore always 0 — which is exactly the kind of
  // undefined-but-fine that holds until it meets an untested driver, and §11's
  // low-end tier is still unmeasured. stating the lod costs nothing.
  vec3 rgb = textureLod(uMask, m, 0.0).rgb;
  // blue/red = (id + 1)/8, so the id survives the blur the same way the depth
  // fraction does; no blue is no id.
  float id = rgb.b/max(rgb.r, 1e-3)*8.0 - 1.0;
  float boost = 0.0;
  if(rgb.r > 0.004 && id > -0.5){
    int k = int(clamp(floor(id + 0.5), 0.0, 7.0));
    for(int j=0;j<8;j++) if(j == k) boost = uMaskBoost[j];
  }
  return vec3(rgb.r, clamp(rgb.g/max(rgb.r, 1e-3), 0.0, 1.0), boost);
}

/** A boosted mark presses to this many times the stamp's depth. */
const float MASK_BOOST_DEPTH = 2.0;
void main(){
  // where this texel's world position sat in the previous field. the shift is
  // always a whole number of texels — the cpu snaps the origin to the texel
  // grid — so this resamples exactly and marks do not soften as the camera
  // travels. off the end of the previous patch is ground newly scrolled into
  // reach, and it starts clean.
  vec2 uv0 = vUv + uShift;
  bool fresh = any(lessThan(uv0, vec2(0.0))) || any(greaterThan(uv0, vec2(1.0)));
  if(uReset > 0.5 || fresh){ outC = vec4(0.0); return; }

  vec4 c = texture(uPrev, uv0);
  float h0 = c.r, dst = c.g, wet = c.b;
  // RELEASED rides in the sign of age: a texel where the pointer has pressed
  // into a mask mark (a timeline footprint) stores age as -(age + 1). From
  // then on the mask no longer holds that texel and it is ordinary sand —
  // pressed, slumped and filled like any other. All four channels are spent
  // (§6.1), age is never negative otherwise, and only this pass reads it.
  // A reset or freshly scrolled-in ground starts unreleased.
  bool released = c.a < -0.5;
  float age = released ? -c.a - 1.0 : c.a;

  // this texel's world position. hoisted above the stamp because the mask is
  // placed in world space; the wave section below reuses it.
  vec2 wxz  = uOrigin + vec2((vUv.x-0.5)*2.0*uDX, (vUv.y-0.5)*2.0*uDZ);

  // brush footprint first: freshly pressed sand must not slump the same frame
  vec2 p = vUv*vec2(uAspect,1.0);
  vec2 a = uA*vec2(uAspect,1.0);
  vec2 b = uB*vec2(uAspect,1.0);
  float d = sdSeg(p,a,b)/max(uRadius,1e-4);
  float core = exp(-d*d*2.2);
  float ring = exp(-pow((d-1.18)*3.0, 2.0));

  // the mask's own core and rim, thresholded out of ONE sample. the mask was
  // blurred when it was rasterized, so its edge gradient is already the
  // falloff a rim needs — reading two bands out of it costs no extra taps.
  // the rim band sits BELOW the core band, i.e. just outside the glyph
  // outline, because pressed sand pushes up at the edge and not inside the
  // letter (§6.4). a hard-edged mask instead carves a cliff, and slumping
  // tears it straight back down into a ridge of noise.
  vec3  mrg   = maskAt(wxz);
  float mv    = mrg.x;
  // the hovered print sinks to a fresh, full depth whatever its age.
  float mDepth = uMaskDepth*mix(mrg.y, MASK_BOOST_DEPTH, mrg.z);

  // The mask and the pointer must never fight over a texel. Re-pressing a
  // print every frame while the pointer reshapes the same sand pulled
  // whatever the pointer raised back down, rebuilt any rim it dug out, and —
  // by holding age at zero — switched off slumping, so the pointer's marks
  // inside a print stayed jagged. That was the glitch.
  //   - A real PRESS (well above the 0.42 of a hover) releases the texel
  //     for good: the print there is now just sand.
  //   - A HOVER only stands the mask off under the pointer while it is there,
  //     so passing the mouse over the trail does not wipe it out.
  float touch = uPressure*(core + ring);
  if(mv > 0.01 && touch > 0.55) released = true;
  float hold = released ? 0.0 : 1.0 - clamp(touch*2.0, 0.0, 1.0);
  mv *= hold;
  float mCore = smoothstep(0.55, 0.88, mv);
  float mRing = smoothstep(0.06, 0.34, mv)*(1.0 - smoothstep(0.34, 0.62, mv));

  // deliberately absent from `touch` above: walking over a timeline print must
  // not release it for good the way digging into it does.
  // three toes, the way a sanderling's go: no hind toe. lengths are in field
  // units — 0.0085 is 4.4cm of beach.
  vec2 fp = p - uFoot.xy*vec2(uAspect,1.0);
  fp = vec2(abs(fp.x*uFootDir.y - fp.y*uFootDir.x), dot(fp, uFootDir));
  float fd = min(sdSeg(fp, vec2(0.0), vec2(0.0,0.0085)),
                 sdSeg(fp, vec2(0.0), vec2(0.0048,0.0062)));
  // no heading: a plain round mark, from the toy car's tyres.
  if(dot(uFootDir,uFootDir) < 0.5) fd = length(p - uFoot.xy*vec2(uAspect,1.0));
  fd /= max(uFoot.z,1e-5);
  float fOn = step(1e-5, uFoot.w);
  float fCore = fOn*exp(-fd*fd*2.2);
  float fRing = fOn*exp(-pow((fd-1.18)*3.0, 2.0));

  float stampAmt = uPressure*(core + ring) + uMaskPress*(mCore + mRing) + fCore + fRing;

  // age resets under the brush, so the mark holds briefly before it fills
  age = min((age + uDt)*(1.0 - clamp(stampAmt*3.0, 0.0, 1.0)), 30.0);

  // per-brush fill delay, resolved PER TEXEL and scoped to the source's own
  // footprint.
  //
  // It was a uniform, which quietly made it global: `ramp` gates transport for
  // every texel, so the instant a long-delay brush went active — a timeline
  // footprint, say, at ten times an ordinary mark — the WHOLE field stopped
  // eroding for that step, including a stroke someone was drawing on the other
  // side of the beach. Invisible with one brush and one delay; a flicker
  // between two erosion rates the moment §6.2's per-brush delay is actually
  // used for what it is for.
  //
  // So uDelay is the field's ordinary rate and uBrushDelay is this brush's,
  // blended by how much of this texel the brush actually covers.
  float cov  = clamp(core + ring, 0.0, 1.0);
  float mcov = clamp(mCore + mRing, 0.0, 1.0);
  float delay = mix(mix(uDelay, uBrushDelay, cov), uMaskDelay, mcov);
  float ramp = delay < 0.02 ? 1.0 : smoothstep(delay*0.55, delay*1.45, age);

  float hL = texture(uPrev, uv0 - vec2(uTexel.x,0.0)).r;
  float hR = texture(uPrev, uv0 + vec2(uTexel.x,0.0)).r;
  float hU = texture(uPrev, uv0 + vec2(0.0,uTexel.y)).r;
  float hD = texture(uPrev, uv0 - vec2(0.0,uTexel.y)).r;
  float hA = texture(uPrev, uv0 + vec2( uTexel.x, uTexel.y)).r;
  float hB = texture(uPrev, uv0 + vec2(-uTexel.x, uTexel.y)).r;
  float hE = texture(uPrev, uv0 + vec2( uTexel.x,-uTexel.y)).r;
  float hF = texture(uPrev, uv0 + vec2(-uTexel.x,-uTexel.y)).r;

  float h = h0;

  // wind smoothing: fine detail softens before gross shape
  h = mix(h, (hL+hR+hU+hD)*0.25, clamp(uSmooth*uDt*ramp, 0.0, 0.9));

  // slumping — sand past the angle of repose slides downhill, so a footprint
  // fills from its own rim rather than fading uniformly in place
  float tC = uRepose, tD = uRepose*1.41421;
  float flow = xfer(h0,hL,tC) + xfer(h0,hR,tC) + xfer(h0,hU,tC) + xfer(h0,hD,tC)
             + (xfer(h0,hA,tD) + xfer(h0,hB,tD) + xfer(h0,hE,tD) + xfer(h0,hF,tD))*0.70711;
  h += (flow/6.82843)*clamp(uSlump*uDt, 0.0, 0.22)*ramp;

  // wind delivers loose grain: it settles in hollows and scours mounds slower
  h += max(-h, 0.0)*clamp(uInfill*uDt,      0.0, 0.5)*ramp;
  h -= max( h, 0.0)*clamp(uInfill*0.45*uDt, 0.0, 0.5)*ramp;

  // very slow drift to rest, keeps long sessions bounded
  h   *= exp(-uDecay*uDt);
  dst *= exp(-(uDecay*2.4 + 0.35)*uDt);

  // ---- waves. water in reach smooths the sand flat and leaves it wet, which
  // ---- is the beach's own reset: no UI, no explanation needed.
  // the baked layer is locked to the world, not to the patch: it wraps with
  // MIRRORED_REPEAT so the beach keeps going, and the ripples stay put on the
  // ground instead of sliding along with the camera.
  vec2 suv  = wxz/vec2(2.0*uDX, 2.0*uDZ) + 0.5;
  float terr = (h + texture(uStatic, suv).r)*uHtw + beachY(wxz.y);
  float cover = 1.0 - smoothstep(-0.006, 0.022, terr - waterY(wxz));
  float film  = 1.0 - smoothstep(-0.004, 0.016, terr - filmY(wxz));
  float k2 = cover*clamp(uWaveErase*uDt, 0.0, 1.0);
  h   = mix(h, 0.0, k2);
  dst = mix(dst, dst*0.12, k2);
  // the stranded film keeps the sand wet long after the body has pulled back
  wet = max(wet*exp(-uDryRate*uDt), max(cover, film*0.9));

  // stamp: target-based, so holding still converges to a depth not a canyon
  float k = clamp(uPressure*uDt*30.0, 0.0, 1.0);
  h = mix(h, min(h, -uDepth*core),      k*core);
  h = mix(h, max(h,  uDepth*uRim*ring), k*ring*(1.0-core));
  dst = max(dst, min(1.0, uPressure*(core + ring*0.7)));

  // the mask stamps in the same pass, with its own depth. sequential rather
  // than combined because each source converges to its OWN target — a word
  // carved deep and a pointer hovering lightly over it must not average into
  // one depth. both are target-based mixes, so applying them in turn is still
  // idempotent under a held press.
  //
  // TWO-SIDED targets, not min/max: a hovered print sinks to its boosted
  // depth and must come back UP when the hover ends — and nothing else will
  // raise it, since the mask holds age at zero and so keeps infill off here.
  // One-sided targets used to protect deeper pointer marks inside a print;
  // a press now releases those texels from the mask instead (above).
  float km = clamp(uMaskPress*uDt*30.0, 0.0, 1.0);
  h = mix(h, -mDepth*mCore,                    km*mCore);
  h = mix(h,  mDepth*uMaskRim*mRing,           km*mRing*(1.0-mCore));
  // older, shallower marks also read as less freshly disturbed
  dst = max(dst, min(1.0, uMaskPress*max(mrg.y, mrg.z)*(mCore + mRing*0.7)));

  float kf = clamp(uDt*30.0, 0.0, 1.0);
  h = mix(h, min(h, -uFoot.w*fCore),       kf*fCore);
  h = mix(h, max(h,  uFoot.w*0.35*fRing),  kf*fRing*(1.0-fCore));
  dst = max(dst, min(1.0, fCore + fRing*0.7));

  outC = vec4(clamp(h,-1.0,1.0), clamp(dst,0.0,1.0), clamp(wet,0.0,1.0), released ? -age - 1.0 : age);
}