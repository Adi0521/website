// The avatar (?walk=avatar): a yellow sanderling in a blue scarf and a small
// red hat. A distance field of plain rounded shapes, never displaced (see the
// note on tunnelling in text.glsl), marched only inside a sphere round the
// bird, so everywhere else it costs one sphere test. src/about/bird.ts poses it.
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
            BIRD_SCARF = 5.0, BIRD_HAT = 6.0;

/** Height of the baked ripples under the body and each foot. Set once a pixel;
 *  the CPU knows the ramp but not the ripples, and legs this thin would hover
 *  over a trough or sink into a crest without it. */
float gBLift; vec2 gBGround;
/** Material of the nearest part, left by the last birdMap call. */
float gBMat;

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
/** A flat strip from a to c, its broad face toward `face`. */
float bStrip(vec3 p, vec3 a, vec3 c, vec3 face, vec2 r){
  float len = max(length(c - a), 1e-4);
  vec3 u = (c - a)/len, w = normalize(cross(u, face)), n = cross(w, u), q = p - a;
  vec3 e = abs(vec3(dot(q,u) - 0.5*len, dot(q,w), dot(q,n))) - vec3(0.5*len, r);
  return length(max(e,0.0)) + min(max(e.x,max(e.y,e.z)),0.0) - 0.0028;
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

float birdMap(vec3 q){
  // Everything above the legs tips about the hips.
  float cp = cos(uBPose.x), sp = sin(uBPose.x);
  vec3 b = q - vec3(0.0,0.11,0.0);
  b.yz = vec2(b.y*cp + b.z*sp, -b.y*sp + b.z*cp);
  b.y += 0.11;
  float cy = cos(uBPose.y), sy = sin(uBPose.y);
  vec3 h = b - vec3(0.0,0.214,0.060);
  h.xz = vec2(h.x*cy - h.z*sy, h.x*sy + h.z*cy);

  gBMat = BIRD_BODY;
  float d = bEll(b - vec3(0.0,0.135,-0.005), vec3(0.060,0.058,0.088));
  d = bMin(d, length(h) - 0.043, 0.035);
  d = bMin(d, bEll(b - vec3(0.0,0.147,-0.100), vec3(0.026,0.011,0.048)), 0.02);

  vec3 a = vec3(abs(b.x), b.yz);
  float wing = uBPose.z;
  if(wing < 0.02){
    bAdd(d, bEll(a - vec3(0.051,0.145,-0.024), vec3(0.015,0.035,0.070)), BIRD_WING);
  } else {
    vec3 w = a - vec3(0.042,0.165,0.0);
    float cf = cos(uBPose.w), sf = sin(uBPose.w);
    w.xy = vec2(w.x*cf + w.y*sf, -w.x*sf + w.y*cf);
    bAdd(d, bEll(w - vec3(0.105*wing,0.0,-0.008), vec3(0.030 + 0.100*wing,0.011,0.046)), BIRD_WING);
  }

  bAdd(d, bCap(h, vec3(0.0,-0.006,0.036), vec3(0.0,-0.013,0.094), 0.011, 0.0035), BIRD_LEG);
  bAdd(d, length(vec3(abs(h.x),h.yz) - vec3(0.034,0.007,0.023)) - 0.0085, BIRD_EYE);

  // Scarf: a tilted ring round the neck, and one loose end.
  vec3 n = vec3(0.0,0.925,0.380);
  vec3 s = b - vec3(0.0,0.180,0.042);
  float sh = dot(s,n);
  bAdd(d, length(vec2(length(s - n*sh) - 0.037, sh*0.75)) - 0.0135, BIRD_SCARF);
  // The end leaves the ring at the front when it hangs, at the back when it streams.
  vec3 tie = mix(vec3(0.030,0.172,0.072), vec3(0.036,0.184,0.020), uBScarf.w);
  bAdd(d, bStrip(b, tie, uBScarf.xyz, vec3(0.8,0.0,0.6), vec2(0.0105,0.0012)), BIRD_SCARF);

  // Hat: brim and crown, worn a little to one side.
  vec3 t = h - vec3(0.004,0.036,-0.004);
  t.xy = vec2(t.x*0.982 + t.y*0.187, -t.x*0.187 + t.y*0.982);
  float r = length(t.xz);
  vec2 br = vec2(r - 0.035, abs(t.y) - 0.0022);
  bAdd(d, length(max(br,0.0)) + min(max(br.x,br.y),0.0) - 0.0018, BIRD_HAT);
  vec2 cr = vec2(r - 0.020, abs(t.y - 0.015) - 0.012);
  bAdd(d, length(max(cr,0.0)) + min(max(cr.x,cr.y),0.0) - 0.004, BIRD_HAT);

  for(int i=0;i<2;i++){
    float g = gBGround[i] - gBLift;
    vec3 hip = vec3(i == 0 ? -0.022 : 0.022, 0.097, -0.004);
    vec3 kn = uBKnee[i] + vec3(0.0, g*0.5, 0.0);
    vec3 ft = uBFoot[i] + vec3(0.0, g + 0.003, 0.0);
    float l = min(bCap(q, hip, kn, 0.0085, 0.0052), bCap(q, kn, ft, 0.0050, 0.0045));
    vec3 e = q - ft; e.x = abs(e.x);
    l = min(l, bCap(e, vec3(0.0), vec3(0.0,0.0,0.032), 0.0045, 0.0035));
    l = min(l, bCap(e, vec3(0.0), vec3(0.017,0.0,0.025), 0.0045, 0.0035));
    bAdd(d, l, BIRD_LEG);
  }
  return d;
}

/** Entry and exit of the ray through the sphere round the bird. */
bool birdBound(vec3 ro, vec3 rd, out float t0, out float t1){
  vec3 oc = ro - (uBPos + vec3(0.0, 0.15 + gBLift, 0.0));
  float R = mix(0.21, 0.32, uBPose.z);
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

vec3 birdAlbedo(vec3 q, float mat){
  if(mat < 1.5) return mix(vec3(1.00,0.80,0.38), vec3(0.98,0.60,0.045), smoothstep(0.095, 0.145, q.y));
  if(mat < 2.5) return vec3(0.86,0.45,0.03)*(0.90 + 0.10*sin(q.z*210.0));
  if(mat < 3.5) return vec3(0.13,0.075,0.045);
  if(mat < 4.5) return vec3(0.012);
  if(mat < 5.5) return vec3(0.035,0.16,0.60);
  return vec3(0.68,0.030,0.028);
}
