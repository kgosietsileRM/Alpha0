import {
  DepthTexture,
  HalfFloatType,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { clamp } from '@/model/math';
import type { Lens } from './pose';

// One linear light buffer and depth attachment, shared by every composition.
// Bokeh is based on distance from the film plane, not on a layer's Z value.
const vertex = `varying vec2 coord;
void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}`;
const fragment = `varying vec2 coord;
uniform sampler2D photo;
uniform sampler2D depthMap;
uniform vec2 pixel;
uniform vec4 grade; // contrast, saturation, warmth and corner falloff
uniform float focus,aperture,bloom,exposure,nearPlane,farPlane,ortho;
float distanceAt(vec2 uv){
 float d=texture2D(depthMap,uv).r;
 return mix(nearPlane*farPlane/max(.00001,farPlane-d*(farPlane-nearPlane)),mix(nearPlane,farPlane,d),ortho);
}
void main(){
 float z=distanceAt(coord);
 float r=aperture*clamp(abs(1.-focus/max(z,.01)),0.,1.);
 vec4 base=texture2D(photo,coord),sum=base;
 vec3 halo=vec3(0.);float count=1.;
 if(r>.4||bloom>.0){
  vec2 dir=vec2(0.,1.);
  for(int i=0;i<20;i++){
   dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
   float f=(float(i)+.5)/20.;
   if(r>.4){
    vec2 p=coord+dir*sqrt(f)*pixel*r;
    float w=smoothstep(z*.55,z,distanceAt(p))*.86+.14;
    sum+=texture2D(photo,p)*w;count+=w;
   }
   if(bloom>0.){
    vec3 raw=texture2D(photo,coord+pixel*dir*(2.+f*f*22.)).rgb;
    halo+=max(vec3(0.),raw-vec3(.78))*(1.-f*.6);
   }
  }
 }
 sum/=count;halo*=bloom/14.;
 float a=clamp(sum.a+dot(halo,vec3(.2126,.7152,.0722)),0.,1.);
 vec3 c=(sum.rgb+halo)*exposure/max(.0001,a);
 // Filmic shoulder and toe before the sRGB output transfer.
 c=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);
 // Grade after the film curve, before transfer. Preserve premultiplied edges.
 // A perceptual contrast pivot keeps texture detail in dark, saturated
 // surfaces. Bypass the transfer entirely at the original neutral settings.
 if(grade.x!=1.||grade.y!=1.){
   vec3 mid=sqrt(c);
   float luminance=dot(mid,vec3(.2126,.7152,.0722));
   mid=mix(vec3(luminance),mid,grade.y);
   mid=max(vec3(0.),(mid-.425)*grade.x+.425);
   c=mid*mid;
 }
 c*=exp2(grade.z*vec3(.45,.04,-.62));
 c*=1.-grade.w*smoothstep(.16,.705,distance(coord,vec2(.5)));
 gl_FragColor=vec4(clamp(c,0.,1.),a);
 #include <colorspace_fragment>
 gl_FragColor.rgb*=a;
}`;
let target: WebGLRenderTarget | undefined;
const screen = new Scene(),
  ortho = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
const uniforms = {
  photo: { value: null as WebGLRenderTarget['texture'] | null },
  depthMap: { value: null as DepthTexture | null },
  pixel: { value: new Vector2() },
  grade: { value: new Float32Array([1, 1, 0, 0]) },
  focus: { value: 0 },
  aperture: { value: 0 },
  bloom: { value: 0 },
  exposure: { value: 1 },
  nearPlane: { value: 0 },
  farPlane: { value: 1 },
  ortho: { value: 0 },
};
const post = new ShaderMaterial({
  vertexShader: vertex,
  fragmentShader: fragment,
  uniforms,
  depthTest: false,
  depthWrite: false,
});
/** Editor-only false colour. Keep it a separate shader so toggling the
 * depth scope cannot change the tone mapper or exported colour. */
const depthScope = new ShaderMaterial({
  vertexShader: vertex,
  uniforms,
  depthTest: false,
  depthWrite: false,
  fragmentShader: `
varying vec2 coord;
uniform sampler2D depthMap,photo;
uniform float nearPlane,farPlane,ortho,focus;
void main(){
 float d=texture2D(depthMap,coord).r;
 float z=mix(nearPlane*farPlane/max(.00001,farPlane-d*(farPlane-nearPlane)),mix(nearPlane,farPlane,d),ortho);
 float delta=(z-focus)/max(.1,focus);
 vec3 hue=delta<0.?vec3(1.,.31,.15):vec3(.18,.53,1.);
 float ramp=smoothstep(.012,.16,abs(delta));
 float light=clamp(dot(texture2D(photo,coord).rgb,vec3(.21,.72,.07)),0.,1.);
 vec3 base=mix(vec3(.36,1.,.73),hue,ramp);
 float intensity=(.81+.19*light)/(1.+min(1.5,abs(delta))*.72);
 float band=1.-smoothstep(.002,.009,abs(delta));
 vec3 color=mix(base*intensity,vec3(.93,1.,.96),band*.89);
 gl_FragColor=vec4(d>=1.?vec3(.065,.079,.12):color,1.);
}`,
});
const plane = new Mesh(new PlaneGeometry(2, 2), post);
plane.frustumCulled = false;
screen.add(plane);
export function cinematic(
  renderer: WebGLRenderer,
  scene: Scene,
  cam: Lens,
  v: Record<string, number>,
  world: Record<string, number> | undefined,
  ratio: number,
  w: number,
  h: number,
  scope = false
) {
  if (!target) {
    target = new WebGLRenderTarget(w, h, {
      type: renderer.extensions.has('EXT_color_buffer_float') ? HalfFloatType : UnsignedByteType,
      depthTexture: new DepthTexture(w, h),
    });
  }
  target.setSize(w, h);
  renderer.setRenderTarget(target);
  try {
    renderer.render(scene, cam);
  } finally {
    renderer.setRenderTarget(null);
  }
  uniforms.photo.value = target.texture;
  uniforms.depthMap.value = target.depthTexture;
  uniforms.pixel.value.set(1 / w, 1 / h);
  uniforms.focus.value = Math.max(0, v.focus);
  uniforms.aperture.value = clamp(v.dof * ratio, 0, 100);
  uniforms.nearPlane.value = cam.near;
  uniforms.farPlane.value = cam.far;
  uniforms.ortho.value = Number(cam instanceof OrthographicCamera);
  uniforms.grade.value.set([
    clamp((world?.contrast3 ?? 100) / 100, 0, 3),
    clamp((world?.saturation3 ?? 100) / 100, 0, 3),
    clamp((world?.warmth3 ?? 0) / 100, -1, 1),
    clamp((world?.vignette3 ?? 0) / 100, 0, 1),
  ]);
  uniforms.bloom.value = clamp((world?.bloom3 ?? 25) / 100, 0, 5);
  uniforms.exposure.value = clamp(world?.exposure3 ?? 1, 0, 20);
  plane.material = scope ? depthScope : post;
  renderer.render(screen, ortho);
}
