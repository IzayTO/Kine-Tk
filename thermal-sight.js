import * as T from './three.module.min.js';

// The sight samples the existing depth-tested soldier pass. Its projected aperture
// follows the actual rear lens, even with cant, recoil or dynamic resolution.
export class ThermalSight{
 constructor(model){
  this.model=model;this.enabled=false;
  this.uniforms={heatShape:{value:0},heatAperture:{value:new T.Matrix3()},heatViewport:{value:new T.Vector2()}};
  this.clip=new T.Matrix4();
  this.glass=model.circleSight.children.find(o=>o.material?.vertexColors).material;
  this.marks=model.circleSight.children.find(o=>o.isLineSegments).material;
  const vertices=[];
  for(let quadrant=0;quadrant<4;quadrant++)for(let step=0;step<5;step++){
   for(const n of [step,step+1]){const t=quadrant*Math.PI/2+.23+n*.19;
    vertices.push(.019*Math.cos(t),.019*Math.sin(t),.0035);}
  }
  const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  const material=new T.LineBasicMaterial({color:0xffb358,transparent:true,opacity:.83,depthWrite:false});
  this.hologram=new T.LineSegments(geometry,material);this.hologram.visible=false;this.hologram.renderOrder=4;
  model.rear.add(this.hologram);
 }
 attach(batch){
  for(const mat of [batch.material,batch.ledMaterial]){
   const original=mat.onBeforeCompile,key=mat.customProgramCacheKey();
   mat.onBeforeCompile=(shader,renderer)=>{
    original.call(mat,shader,renderer);
    Object.assign(shader.uniforms,this.uniforms);
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',
     '#include <common>\nuniform float heatShape;uniform mat3 heatAperture;uniform vec2 heatViewport;')
     .replace('#include <opaque_fragment>',`
      if(heatShape>0.5){
       vec3 local=heatAperture*vec3(gl_FragCoord.xy*heatViewport-1.,1.);
       vec2 uv=local.xy/local.z;
       float rim=heatShape<1.5?length(uv):max(abs(uv.x),abs(uv.y));
       float heat=clamp(.28+.55*abs(normal.z)+dot(outgoingLight,vec3(.20)),0.,1.);
       outgoingLight=mix(outgoingLight,mix(vec3(.95,.16,.018),vec3(1.,.87,.45),heat*heat),1.-smoothstep(.93,1.,rim));
      }
      #include <opaque_fragment>`);
   };
   mat.customProgramCacheKey=()=>key+'-thermal-aperture-v1';
  }
 }
 update(v,input){
  const m=v.match,p=m?.player,a=p?.arsenal;
  const active=!!(this.enabled&&p?.alive&&a.selected===1&&input.aim&&v.aim>.55&&
   !a.reload&&!p.held&&!p.throwAction&&!p.opening&&!p.consuming&&v.models[1].root.visible&&
   !m.remote.engaged&&!m.staging&&!m.ended&&!m.nuclear.restricted);
  if(this.active!==active){
   this.active=active;this.hologram.visible=active;this.marks.color.setHex(active?0xffc466:0xe1e8ef);
   this.marks.opacity=active?1:.66;this.glass.color.setHex(active?0xe8b879:0xffffff);
  }
  const u=this.uniforms;
  if(!active){u.heatShape.value=0;return;}
  const round=this.model.circleSight.visible,r=round?.036:.0318;
  this.model.rear.updateWorldMatrix(true,false);
  this.clip.multiplyMatrices(v.gunCamera.projectionMatrix,v.gunCamera.matrixWorldInverse).multiply(this.model.rear.matrixWorld);
  const e=this.clip.elements,z=.002;
  u.heatAperture.value.set(e[0]*r,e[4]*r,e[12]+z*e[8],e[1]*r,e[5]*r,e[13]+z*e[9],e[3]*r,e[7]*r,e[15]+z*e[11]).invert();
  if(v.renderer)v.renderer.getDrawingBufferSize(u.heatViewport.value);
  else u.heatViewport.value.set(v.width,v.height);
  u.heatViewport.value.set(2/u.heatViewport.value.x,2/u.heatViewport.value.y);
  u.heatShape.value=round?1:2;
 }
}
