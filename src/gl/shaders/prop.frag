#version 300 es
precision highp float;
in vec3 vN;
in vec4 vC;
layout(location=0) out vec4 outAlbedo;
layout(location=1) out vec4 outNormal;
void main(){
  outAlbedo = vC; // still square-rooted, as props.ts packed it
  outNormal = vec4(normalize(vN)*0.5 + 0.5, 1.0);
}
