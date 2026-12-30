// The fence round the projects' plot: crooked posts, two rails.
//
// All of it is boxes, intersected analytically like the signs. The beach is a
// ramp, so everything is worked out in a frame sheared to lie flat on it: a
// straight ray stays straight under a shear, and each run of fence becomes a
// level one. Posts lean and rails dip the same way, by shearing their box.
//
// Wall-local coordinates: x along the run, y above the sand, z across it.

uniform float uFenceOn;
uniform vec4  uFence;   // x0, z0, x1, z1
uniform vec2  uGate;    // the gap in the z1 side

const float FENCE_H = 0.150;
const float FENCE_POST = 0.0135;
const float FENCE_RAIL = 0.0105;
const float FENCE_GAP = 0.33;

struct FenceRun { vec2 a; bool alongX; float len, n, cell, seed; };

FenceRun fenceRun(int i){
  FenceRun r;
  r.alongX = i == 0 || i > 2;
  r.a = i == 2 ? uFence.zy : (i == 3 ? uFence.xw : (i == 4 ? vec2(uGate.y, uFence.w) : uFence.xy));
  r.len = i == 0 ? uFence.z - uFence.x
        : i < 3  ? uFence.w - uFence.y
        : i == 3 ? uGate.x - uFence.x : uFence.z - uGate.y;
  r.n = max(1.0, floor(r.len/FENCE_GAP + 0.5));
  r.cell = r.len/r.n;
  r.seed = float(i)*7.3;
  return r;
}
vec3 fenceLocal(FenceRun r, vec3 p){
  vec2 d = p.xz - r.a;
  float h = p.y - (p.z - uShoreZ)*uSlope;
  return r.alongX ? vec3(d.x, h, d.y) : vec3(d.y, h, d.x);
}
vec3 fenceDir(FenceRun r, vec3 d){
  float h = d.y - d.z*uSlope;
  return r.alongX ? vec3(d.x, h, d.z) : vec3(d.z, h, d.x);
}
/** Post k: height, lean along the run, lean across it. Seeded by where it
 *  stands, so the two runs meeting at a corner agree on its post. */
vec3 fencePost(FenceRun r, float k){
  vec2 at = r.a + (r.alongX ? vec2(k*r.cell, 0.0) : vec2(0.0, k*r.cell));
  vec2 s = floor(at*50.0 + 0.5);
  float h1 = hash21(s), h2 = hash21(s + 31.0), h3 = hash21(s + 57.0);
  vec2 lean = vec2(h2 - 0.5, h3 - 0.5)*0.16;
  return vec3(FENCE_H*(0.86 + 0.30*h1), r.alongX ? lean : lean.yx);
}
/** Height of rail j where it crosses post k. */
float fenceRail(FenceRun r, float k, float j){
  return (j < 0.5 ? 0.050 : 0.107) + (hash21(vec2(k + r.seed, j*9.0 + r.seed)) - 0.5)*0.020;
}

/** Nearest fence timber nearer than maxT. lp: x along the grain, y across. */
bool fenceHit(vec3 ro, vec3 rd, float maxT, out float tOut, out vec3 nOut, out vec3 lp){
  tOut = maxT; nOut = vec3(0.0,1.0,0.0); lp = vec3(0.0);
  if(uFenceOn < 0.5) return false;
  // Most rays never come near the plot at all.
  {
    vec3 o = vec3(ro.x, ro.y - (ro.z - uShoreZ)*uSlope, ro.z), d = vec3(rd.x, rd.y - rd.z*uSlope, rd.z);
    d = mix(d, vec3(1e-6), lessThan(abs(d), vec3(1e-6)));
    vec3 a = (vec3(uFence.x - 0.05, -0.06, uFence.y - 0.05) - o)/d;
    vec3 b = (vec3(uFence.z + 0.05, 0.19, uFence.w + 0.05) - o)/d;
    vec3 mn = min(a,b), mx = max(a,b);
    float tn = max(max(max(mn.x,mn.y),mn.z), 0.0);
    if(min(min(mx.x,mx.y),mx.z) < tn || tn > maxT) return false;
  }
  bool any = false;
  for(int i=0;i<5;i++){
    FenceRun r = fenceRun(i);
    vec3 o = fenceLocal(r, ro), d = fenceDir(r, rd);
    d = mix(d, vec3(1e-6), lessThan(abs(d), vec3(1e-6)));
    // Clip to the run's own slab, then only the few bays the ray crosses.
    vec3 lo = vec3(-0.04, -0.06, -0.034), hi = vec3(r.len + 0.04, 0.19, 0.034);
    vec3 ka = (lo - o)/d, kb = (hi - o)/d;
    vec3 mn = min(ka,kb), mx = max(ka,kb);
    float tn = max(max(max(mn.x,mn.y),mn.z), 0.0), tf = min(min(mx.x,mx.y),mx.z);
    if(tf < tn || tn > tOut) continue;
    float ua = o.x + d.x*tn, ub = o.x + d.x*tf;
    float k0 = max(0.0, floor((min(ua,ub) - 0.04)/r.cell));
    float k1 = min(r.n, floor((max(ua,ub) + 0.04)/r.cell));
    for(int c=0;c<11;c++){
      float k = k0 + float(c);
      if(k > k1) break;
      float t; vec3 n;
      vec3 q = fencePost(r, k);
      vec3 os = vec3(o.x - q.y*o.y, o.y, o.z - q.z*o.y), ds = vec3(d.x - q.y*d.y, d.y, d.z - q.z*d.y);
      if(signBox(os, ds, vec3(k*r.cell, 0.5*q.x - 0.04, 0.0), vec3(FENCE_POST, 0.5*q.x + 0.04, FENCE_POST), t, n) && t < tOut){
        tOut = t; any = true;
        nOut = r.alongX ? n : n.zyx;
        vec3 h = os + ds*t;
        lp = vec3(h.y, h.x - k*r.cell + h.z, k*3.1 + r.seed);
      }
      if(k > r.n - 0.5) continue;
      for(int j=0;j<2;j++){
        float y0 = fenceRail(r, k, float(j)), y1 = fenceRail(r, k + 1.0, float(j));
        float s = (y1 - y0)/r.cell;
        vec3 oy = vec3(o.x, o.y - y0 - s*(o.x - k*r.cell), o.z), dy = vec3(d.x, d.y - s*d.x, d.z);
        // Nailed to the posts' outer face; neighbours lap, so they alternate.
        float lap = 0.016 + 0.005*mod(k + float(j), 2.0);
        if(signBox(oy, dy, vec3((k + 0.5)*r.cell, 0.0, lap), vec3(0.5*r.cell + 0.014, FENCE_RAIL, 0.004), t, n) && t < tOut){
          tOut = t; any = true;
          nOut = r.alongX ? n : n.zyx;
          vec3 h = oy + dy*t;
          lp = vec3(h.x, h.y + h.z, k*3.1 + float(j)*5.7 + r.seed);
        }
      }
    }
  }
  return any;
}

/** How much of a strip `w` either side of `x` = 0 covers a sun blurred by `s`. */
float fenceStrip(float x, float w, float s){
  return clamp((w - abs(x))/(2.0*s) + 0.5, 0.0, 1.0)*min(1.0, w/s);
}

/** 0 lit, 1 shadowed. One plane crossing per run, like the name's shadow. */
float fenceShadow(vec3 p, vec3 L){
  if(uFenceOn < 0.5 || L.y < 0.02) return 0.0;
  // Where the way to the sun has climbed above the fence, and whether it
  // passed over the plot before that.
  vec2 far = p.xz + L.xz*0.25/max(L.y - L.z*uSlope, 0.02);
  if(any(greaterThan(min(p.xz, far), uFence.zw + 0.1)) || any(lessThan(max(p.xz, far), uFence.xy - 0.1))) return 0.0;
  float shade = 0.0;
  for(int i=0;i<5;i++){
    FenceRun r = fenceRun(i);
    vec3 o = fenceLocal(r, p), d = fenceDir(r, L);
    float t = -o.z/(abs(d.z) < 1e-5 ? 1e-5 : d.z);
    if(t <= 0.0) continue;
    vec3 h = o + d*t;
    if(h.y < -0.02 || h.y > 0.21 || h.x < -0.1 || h.x > r.len + 0.1) continue;
    float s = 0.0025 + t*0.055;
    float k = clamp(floor(h.x/r.cell + 0.5), 0.0, r.n);
    vec3 q = fencePost(r, k);
    // Seen aslant, a post is as wide as its side and its face together.
    float w = FENCE_POST*(1.0 + min(abs(d.x/d.z), 3.0));
    float c = fenceStrip(h.x - k*r.cell - q.y*h.y, w, s)*clamp((q.x - h.y)/(2.0*s) + 0.5, 0.0, 1.0);
    float b = clamp(floor(h.x/r.cell), 0.0, r.n - 1.0);
    float f = clamp(h.x/r.cell - b, 0.0, 1.0);
    float ends = clamp((min(h.x, r.len - h.x) + 0.014)/(2.0*s) + 0.5, 0.0, 1.0);
    for(int j=0;j<2;j++){
      float y = mix(fenceRail(r, b, float(j)), fenceRail(r, b + 1.0, float(j)), f);
      c = max(c, fenceStrip(h.y - y, FENCE_RAIL + 0.002, s)*ends);
    }
    shade = max(shade, c);
  }
  return shade;
}

/** Contact darkening round the foot of each post. */
float fenceFoot(vec3 p){
  if(uFenceOn < 0.5 || any(greaterThan(abs(p.xz - 0.5*(uFence.xy + uFence.zw)), 0.5*(uFence.zw - uFence.xy) + 0.08))) return 0.0;
  float f = 0.0;
  for(int i=0;i<5;i++){
    FenceRun r = fenceRun(i);
    vec3 o = fenceLocal(r, p);
    float k = clamp(floor(o.x/r.cell + 0.5), 0.0, r.n);
    f = max(f, 1.0 - smoothstep(FENCE_POST, FENCE_POST + 0.05, length(vec2(o.x - k*r.cell, o.z))));
  }
  return f;
}

/** The same clay-brown timber as the signs' posts, with a faint grain. */
vec3 fenceAlbedo(vec3 lp, float t){
  float grain = vn2(vec2(lp.x*7.0 + lp.z, lp.y*120.0));
  return vec3(0.20,0.112,0.062)*(0.93 + 0.14*mix(0.5, grain, 1.0/(1.0 + t*0.5)));
}
