// The avatar: a yellow sanderling in a chunky knit scarf and a red bucket hat.
// A distance field of plain rounded shapes, marched only inside a sphere round
// the bird. Only the knit is displaced, and by so little that shortening its
// steps is enough (see the note on tunnelling in text.glsl).
// Everywhere else it costs one sphere test. src/about/bird.ts poses it.
//
// Bird space: x to its side, y up from the sand, z the way it faces.

uniform float uBOn;
uniform vec3  uBPos;        // on the ramp under the body, plus any height
uniform vec2  uBDir;        // heading, world xz
uniform vec4  uBPose;       // pitch (nose down), head yaw, wings open 0..1, flap
uniform vec3  uBFoot[2];    // bird space
uniform vec3  uBKnee[2];
uniform vec4  uBScarf;      // free end of the scarf; w: how far it streams back, 0..1

const float BIRD_BODY = 1.0, BIRD_WING = 2.0, BIRD_LEG = 3.0, BIRD_EYE = 4.0,
            BIRD_SCARF = 5.0, BIRD_HAT = 6.0, BIRD_WHITE = 7.0;

/** Height of the baked ripples under the body and each foot. Set once a pixel;
 *  the CPU knows the ramp but not the ripples, and legs this thin would hover
 *  over a trough or sink into a crest without it. */
float gBLift; vec2 gBGround;
/** Material of the nearest part, left by the last birdMap call. */
float gBMat;
/** The scarf's stripes at that point: 0 blue, 1 lighter blue. */
float gBTone;

void birdSetup(){
  if(uBOn < 0.5) return;
  vec2 side = vec2(-uBDir.y, uBDir.x);
  for(int i=0;i<2;i++){
    vec2 w = uBPos.xz + side*uBFoot[i].x + uBDir*uBFoot[i].z;
    gBGround[i] = textureLod(uStatic, w/vec2(2.0*uDX, 2.0*uDZ) + 0.5, 0.0).r*uHtw;
  }
  gBLift = 0.5*(gBGround.x + gBGround.y);
}

float bEll(vec3 p, vec3 r){
  float k0 = length(p/r), k1 = length(p/(r*r));
  return k0*(k0 - 1.0)/max(k1, 1e-4);
}
float bCap(vec3 p, vec3 a, vec3 b, float ra, float rb){
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa,ba)/max(dot(ba,ba), 1e-8), 0.0, 1.0);
  return length(pa - ba*h) - mix(ra, rb, h);
}
/** The scarf's loose end: a flat strip from a to c, its broad face toward
 *  `face`, with a fringe on it. y: how far along, 0..1 at c. */
vec2 bStrip(vec3 p, vec3 a, vec3 c, vec3 face, vec2 r){
  float len = max(length(c - a), 1e-4);
  vec3 u = (c - a)/len, w = normalize(cross(u, face)), n = cross(w, u), q = p - a;
  vec3 k = vec3(dot(q,u), dot(q,w), dot(q,n));
  vec3 e = abs(k - vec3(0.5*len, 0.0, 0.0)) - vec3(0.5*len, r);
  float d = length(max(e,0.0)) + min(max(e.x,max(e.y,e.z)),0.0) - 0.0035;
  k.y -= 0.0066*clamp(round(k.y/0.0066), -2.0, 2.0);
  return vec2(min(d, bCap(k, vec3(len,0.0,0.0), vec3(len + 0.0125,0.0,0.0), 0.0024, 0.0018)), k.x/len);
}
/** A cone cut off flat, on its axis: q is (radius, height), r2 at the top. */
float bCone(vec2 q, float h, float r1, float r2){
  vec2 k1 = vec2(r2, h), k2 = vec2(r2 - r1, 2.0*h);
  vec2 ca = vec2(q.x - min(q.x, (q.y < 0.0) ? r1 : r2), abs(q.y) - h);
  vec2 cb = q - k1 + k2*clamp(dot(k1 - q, k2)/dot(k2,k2), 0.0, 1.0);
  return ((cb.x < 0.0 && ca.y < 0.0) ? -1.0 : 1.0)*sqrt(min(dot(ca,ca), dot(cb,cb)));
}
float bMin(float a, float b, float k){
  float h = max(k - abs(a-b), 0.0)/k;
  return min(a,b) - h*h*k*0.25;
}
void bAdd(inout float d, float e, float mat){ if(e < d){ d = e; gBMat = mat; } }

vec3 birdLocal(vec3 p){
  vec3 q = p - uBPos;
  return vec3(dot(q.xz, vec2(-uBDir.y, uBDir.x)), q.y - gBLift, dot(q.xz, uBDir));
}

/** One ring of knitting: fat slanting stitches round a tube. */
float bKnit(vec3 s, vec3 n, float r, out float id){
  float h = dot(s,n);
  vec3 f = s - n*h;
  float a = atan(f.x, f.z), across = length(f) - r;
  float turn = a*17.0/3.14159 + h*95.0;
  id = floor(turn*0.5);
  return length(vec2(across, h)) - 0.0132 + 0.0013*(1.0 - abs(sin(turn*1.5708)));
}

/** Everything above the legs tips about the hips. */
vec3 birdTip(vec3 q){
  float cp = cos(uBPose.x), sp = sin(uBPose.x);
  vec3 b = q - vec3(0.0,0.125,0.0);
  b.yz = vec2(b.y*cp + b.z*sp, -b.y*sp + b.z*cp);
  b.y += 0.125;
  return b;
}

float birdMap(vec3 q){
  vec3 b = birdTip(q);
  float cy = cos(uBPose.y), sy = sin(uBPose.y);
  vec3 h = b - vec3(0.0,0.228,0.066);
  h.xz = vec2(h.x*cy - h.z*sy, h.x*sy + h.z*cy);

  gBMat = BIRD_BODY; gBTone = 0.0;
  float d = bEll(b - vec3(0.0,0.160,0.0), vec3(0.048,0.048,0.090));
  d = bMin(d, bCap(b, vec3(0.0,0.184,0.038), vec3(0.0,0.220,0.066), 0.031, 0.030), 0.02);
  d = min(d, length(h) - 0.035);
  d = bMin(d, bEll(b - vec3(0.0,0.171,-0.100), vec3(0.022,0.009,0.064)), 0.02);

  vec3 a = vec3(abs(b.x), b.yz);
  float wing = uBPose.z;
  if(wing < 0.02){
    bAdd(d, bEll(a - vec3(0.041,0.167,-0.016), vec3(0.013,0.031,0.068)), BIRD_WING);
  } else {
    vec3 w = a - vec3(0.034,0.186,0.0);
    float cf = cos(uBPose.w), sf = sin(uBPose.w);
    w.xy = vec2(w.x*cf + w.y*sf, -w.x*sf + w.y*cf);
    bAdd(d, bEll(w - vec3(0.110*wing,0.0,-0.008), vec3(0.026 + 0.110*wing,0.010,0.044)), BIRD_WING);
  }

  bAdd(d, bCap(h, vec3(0.0,-0.004,0.028), vec3(0.0,-0.014,0.110), 0.0100, 0.0026), BIRD_LEG);
  bAdd(d, length(vec3(abs(h.x),h.yz) - vec3(0.0245,0.008,0.0225)) - 0.0075, BIRD_EYE);

  // Scarf: wound twice round the neck, and one loose end.
  vec3 n = vec3(0.0,0.966,0.257);
  vec3 s = b - vec3(0.0,0.191,0.055);
  if(dot(s,s) < 0.0045){
    float id, id2;
    float k1 = bKnit(s, n, 0.0335, id)*0.8, k2 = bKnit(s - n*0.0175, n, 0.0310, id2)*0.8;
    if(min(k1,k2) < d) gBTone = step(3.0, mod((k1 < k2 ? id : id2) + 34.0, 6.0));
    bAdd(d, min(k1,k2), BIRD_SCARF);
  } else bAdd(d, length(s) - 0.054, BIRD_SCARF);
  // The end leaves the front when it hangs, and the back when it streams.
  vec3 tie = mix(vec3(0.022,0.182,0.099), vec3(0.032,0.206,0.024), uBScarf.w);
  vec2 e = bStrip(b, tie, uBScarf.xyz, mix(vec3(0.15,0.0,1.0), vec3(1.0,0.0,0.2), uBScarf.w), vec2(0.0125,0.0022));
  bAdd(d, e.x, e.y < 1.0 && fract(clamp(e.y,0.0,0.99)*2.0) > 0.64 ? BIRD_WHITE : BIRD_SCARF);

  // Bucket hat: crown, a white band, a brim that slopes; a little to one side.
  vec3 t = h - vec3(0.005,0.0285,-0.004);
  t.xy = vec2(t.x*0.987 + t.y*0.159, -t.x*0.159 + t.y*0.987);
  t.yz = vec2(t.y*0.995 - t.z*0.100, t.y*0.100 + t.z*0.995);
  float r = length(t.xz);
  bAdd(d, bCone(vec2(r, t.y - 0.0145), 0.0120, 0.0245, 0.0190) - 0.0022, BIRD_HAT);
  bAdd(d, bCone(vec2(r, t.y + 0.0015), 0.0046, 0.0400, 0.0255) - 0.0014, BIRD_HAT);
  bAdd(d, bCone(vec2(r, t.y - 0.0068), 0.0020, 0.0268, 0.0261) - 0.0006, BIRD_WHITE);

  for(int i=0;i<2;i++){
    float g = gBGround[i] - gBLift;
    vec3 hip = vec3(i == 0 ? -0.020 : 0.020, 0.122, -0.004);
    vec3 kn = uBKnee[i] + vec3(0.0, g*0.5, 0.0);
    vec3 ft = uBFoot[i] + vec3(0.0, g + 0.003, 0.0);
    float l = min(bCap(q, hip, kn, 0.0075, 0.0048), bCap(q, kn, ft, 0.0046, 0.0042));
    vec3 o = q - ft; o.x = abs(o.x);
    l = min(l, bCap(o, vec3(0.0), vec3(0.0,0.0,0.030), 0.0042, 0.0035));
    l = min(l, bCap(o, vec3(0.0), vec3(0.016,0.0,0.024), 0.0042, 0.0035));
    bAdd(d, l, BIRD_LEG);
  }
  return d;
}

/** Entry and exit of the ray through the sphere round the bird. */
bool birdBound(vec3 ro, vec3 rd, out float t0, out float t1){
  vec3 oc = ro - (uBPos + vec3(0.0, 0.16 + gBLift, 0.0));
  float R = mix(0.235, 0.33, uBPose.z);
  float b = dot(oc,rd), h = b*b - dot(oc,oc) + R*R;
  if(h < 0.0) return false;
  h = sqrt(h);
  t0 = -b - h; t1 = -b + h;
  return t1 > 0.0;
}

float birdHit(vec3 ro, vec3 rd, float tMax){
  float t0, t1;
  if(uBOn < 0.5 || !birdBound(ro, rd, t0, t1) || t0 > tMax) return -1.0;
  float t = max(t0, 0.02), stop = min(t1, tMax);
  // The least step carries a ray skimming a wing's edge on to the body behind.
  for(int i=0;i<110;i++){
    float d = birdMap(birdLocal(ro + rd*t));
    if(d < 0.0004*t) return t;
    t += max(d*0.85, 0.0012);
    if(t > stop) break;
  }
  return -1.0;
}

vec3 birdNormal(vec3 p){
  vec2 e = vec2(1.0,-1.0)*0.0012;
  return normalize(e.xyy*birdMap(birdLocal(p + e.xyy)) + e.yyx*birdMap(birdLocal(p + e.yyx))
                 + e.yxy*birdMap(birdLocal(p + e.yxy)) + e.xxx*birdMap(birdLocal(p + e.xxx)));
}

/** 0 lit, 1 shadowed, the edge softening with distance from the bird. */
float birdShadow(vec3 p, vec3 L){
  float t0, t1;
  if(uBOn < 0.5 || L.y < 0.02 || !birdBound(p, L, t0, t1)) return 0.0;
  float t = max(t0, 0.014), res = 1.0;
  for(int i=0;i<22;i++){
    float d = birdMap(birdLocal(p + L*t));
    res = min(res, 0.5 + 15.0*d/t);
    if(res < 0.01) return 1.0;
    t += clamp(d, 0.005, 0.05);
    if(t > t1) break;
  }
  res = clamp(res, 0.0, 1.0);
  return 1.0 - res*res*(3.0 - 2.0*res);
}

/** Sky the body hides from the sand below, and each foot from right round it. */
float birdFoot(vec3 p){
  if(uBOn < 0.5) return 0.0;
  vec3 q = birdLocal(p);
  float near = 1.0 - smoothstep(0.05, 0.16, uBPos.y + gBLift - p.y);
  float f = 0.55*(1.0 - smoothstep(0.02, 0.13, length(q.xz)));
  for(int i=0;i<2;i++) f = max(f, 1.0 - smoothstep(0.004, 0.030, length(q - uBFoot[i])));
  return f*near;
}

/** Straight after birdMap(q), which leaves the scarf's stripe behind. */
vec3 birdAlbedo(vec3 q, float mat){
  q = birdTip(q);
  if(mat < 1.5) return mix(vec3(1.00,0.78,0.36), vec3(0.96,0.60,0.045), smoothstep(0.118, 0.160, q.y - 0.25*max(q.z,0.0)));
  if(mat < 2.5) return vec3(0.80,0.42,0.025)*(0.92 + 0.08*sin(q.z*210.0));
  if(mat < 3.5) return vec3(0.81,0.24,0.023);
  if(mat < 4.5) return vec3(0.012);
  if(mat < 5.5) return mix(vec3(0.013,0.092,0.55), vec3(0.045,0.20,0.78), gBTone);
  if(mat < 6.5) return vec3(0.62,0.024,0.020);
  return vec3(0.90,0.84,0.72);
}
