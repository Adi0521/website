#version 300 es
precision highp float;
// The clay sprites (src/props): ordinary triangles, unlike the rest of the
// beach. See common/prop.glsl for how the two meet.
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNor;
layout(location=2) in vec4 aCol;
uniform mat4 uModel, uClip;
out vec3 vN;
out vec4 vC;
void main(){
  mat3 m = mat3(uModel);
  vN = mat3(cross(m[1],m[2]), cross(m[2],m[0]), cross(m[0],m[1]))*aNor;
  vC = aCol;
  gl_Position = uClip*uModel*vec4(aPos, 1.0);
}
