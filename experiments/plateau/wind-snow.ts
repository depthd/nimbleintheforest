import type { MeshStandardMaterial, Texture } from 'three';

// World-space brush scales are shared by the snow cover and frost on bedrock.
// The long wind streaks turn with the terrain without marking a painted trail.
export const snowField = `
  vec3 driftColor(vec3 p) {
    vec2 wind = vec2(.83*p.x+.56*p.z,-.56*p.x+.83*p.z);
    float swale = texture2D(uNoise,p.xz*.0016).r;
    float crust = texture2D(uNoise,wind*vec2(.0009,.006)+swale*.11).g;
    float lee = smoothstep(.38,.75,.48*swale+.52*crust);
    float striation = smoothstep(.44,.60,texture2D(uNoise,wind*vec2(.004,.023)).a);
    return mix(vec3(.69,.80,.88),vec3(.99,.97,.90),lee) * (.93 + .07*striation);
  }`;

export function paintSnow(material:MeshStandardMaterial,noise:Texture) {
  const compile=material.onBeforeCompile;
  material.onBeforeCompile=function(shader,renderer) {
    compile.call(this,shader,renderer);
    shader.uniforms.uNoise = {value:noise};
    shader.vertexShader = 'varying vec3 vSnowPosition;\n' + shader.vertexShader.replace(
      '#include <worldpos_vertex>','#include <worldpos_vertex>\nvSnowPosition=(modelMatrix*vec4(transformed,1.)).xyz;');
    shader.fragmentShader = 'varying vec3 vSnowPosition; uniform sampler2D uNoise;\n' + snowField + '\n' + shader.fragmentShader.replace(
      '#include <color_fragment>','#include <color_fragment>\ndiffuseColor.rgb *= driftColor(vSnowPosition);');
  };
  material.customProgramCacheKey=()=>'wind-packed-snow';
  return material;
}
