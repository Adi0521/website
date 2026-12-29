// The avatar (?walk=avatar, src/about/walker.ts): one capsule, solved exactly.
// Nothing is marched, so off the few pixels it covers it costs a handful of
// dot products. Intersection and shadow after Inigo Quilez's capsule functions.

uniform float uAvOn;
uniform vec4  uAvA;   // lower cap centre, radius
uniform vec3  uAvB;   // upper cap centre

/** Nearest hit in front of the eye, or -1. */
float avatarHit(vec3 ro, vec3 rd){
  if(uAvOn < 0.5) return -1.0;
  float r = uAvA.w;
  vec3 ba = uAvB - uAvA.xyz, oa = ro - uAvA.xyz;
  float baba = dot(ba,ba), bard = dot(ba,rd), baoa = dot(ba,oa);
  float rdoa = dot(rd,oa), oaoa = dot(oa,oa);
  float a = baba - bard*bard;
  float b = baba*rdoa - baoa*bard;
  float c = baba*oaoa - baoa*baoa - r*r*baba;
  float h = b*b - a*c;
  if(h < 0.0) return -1.0;
  float t = (-b - sqrt(h))/max(a, 1e-6);
  float y = baoa + t*bard;
  if(y > 0.0 && y < baba) return t;
  vec3 oc = y <= 0.0 ? oa : ro - uAvB;
  b = dot(rd,oc);
  c = dot(oc,oc) - r*r;
  h = b*b - c;
  return h > 0.0 ? -b - sqrt(h) : -1.0;
}

vec3 avatarNormal(vec3 p){
  vec3 ba = uAvB - uAvA.xyz, pa = p - uAvA.xyz;
  return normalize(pa - ba*clamp(dot(pa,ba)/dot(ba,ba), 0.0, 1.0));
}

/** 0 lit, 1 shadowed: how close the sun ray passes, widening with distance. */
float avatarShadow(vec3 p, vec3 L){
  if(uAvOn < 0.5 || L.y < 0.02) return 0.0;
  vec3 ba = uAvB - uAvA.xyz, oa = p - uAvA.xyz;
  float oad = dot(oa,L), dba = dot(L,ba), baba = dot(ba,ba), oaba = dot(oa,ba);
  vec2 th = vec2(-oad*baba + dba*oaba, oaba - oad*dba)/(baba - dba*dba);
  th.x = max(th.x, 0.0001);
  th.y = clamp(th.y, 0.0, 1.0);
  float d = length(uAvA.xyz + ba*th.y - (p + L*th.x)) - uAvA.w;
  float s = clamp(22.0*d/th.x + 0.5, 0.0, 1.0);
  return 1.0 - s*s*(3.0 - 2.0*s);
}

/** Contact darkening where it stands. */
float avatarFoot(vec3 p){
  if(uAvOn < 0.5) return 0.0;
  return 1.0 - smoothstep(uAvA.w*0.6, uAvA.w*2.4, length(p.xz - uAvA.xz));
}
