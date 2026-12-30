// The clay sprites. They are triangles, drawn before this pass into three
// textures (src/gl/props.ts): colour, normal and depth. Here they become one
// more thing a ray can hit, so they take the same sun, sky, haze and focus
// blur as everything else. Their shadow comes from a map drawn from the sun.

uniform float uPropOn, uGlassOn;
uniform sampler2D uPropCol, uPropNor, uPropDepth, uGlassNor, uGlassDepth;
uniform highp sampler2DShadow uPropSun;
/** Near and far planes of the pass that drew them. */
uniform vec2 uPropNF;
/** World to the shadow map's 0..1 cube. */
uniform mat4 uPropToSun;
/** Where each stands: x, z, radius, how dark the contact is. */
uniform vec4 uPropFoot[8];

float propAlong(float d, vec3 rd){
  if(d >= 1.0) return -1.0;
  float n = uPropNF.x, f = uPropNF.y;
  return 2.0*n*f/((f + n) - (d*2.0 - 1.0)*(f - n))/dot(rd, uWw);
}
/** Distance along this pixel's ray to a sprite, or -1. */
float propHit(vec3 rd){
  return uPropOn < 0.5 ? -1.0 : propAlong(texelFetch(uPropDepth, ivec2(gl_FragCoord.xy), 0).r, rd);
}
/** And to the message bottles' glass. */
float glassHit(vec3 rd){
  return uGlassOn < 0.5 ? -1.0 : propAlong(texelFetch(uGlassDepth, ivec2(gl_FragCoord.xy), 0).r, rd);
}

/** 0 lit, 1 shadowed. */
float propShadow(vec3 p){
  if(uPropOn < 0.5) return 0.0;
  vec3 q = (uPropToSun*vec4(p, 1.0)).xyz;
  if(any(lessThan(q, vec3(0.005))) || any(greaterThan(q, vec3(0.995)))) return 0.0;
  float r = 1.5/float(textureSize(uPropSun, 0).x), s = 0.0;
  s += texture(uPropSun, vec3(q.xy, q.z))*2.0;
  s += texture(uPropSun, vec3(q.xy + vec2( r, 0.4*r), q.z));
  s += texture(uPropSun, vec3(q.xy + vec2(-r,-0.4*r), q.z));
  s += texture(uPropSun, vec3(q.xy + vec2(-0.4*r, r), q.z));
  s += texture(uPropSun, vec3(q.xy + vec2( 0.4*r,-r), q.z));
  return 1.0 - s/6.0;
}

/** Sky a sprite hides from the sand round its foot. */
float propFoot(vec3 p){
  if(uPropOn < 0.5) return 0.0;
  float f = 0.0;
  for(int i=0;i<8;i++){
    vec4 q = uPropFoot[i];
    if(q.w > 0.0) f = max(f, q.w*(1.0 - smoothstep(0.55*q.z, 1.45*q.z, length(p.xz - q.xy))));
  }
  return f;
}
