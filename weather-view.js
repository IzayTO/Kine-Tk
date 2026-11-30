import * as T from './three.module.min.js';
import {randomStream} from './navigation.js';
const TAU=2*Math.PI, clamp01=x=>Math.max(0,Math.min(1,x));
const mod=(n,m)=>n-Math.floor(n/m)*m;
function cloudMap(){
 const w=256,h=128,bytes=new Uint8Array(w*h*4),rng=randomStream(70691);
 // Four periodic noise octaves are baked once. The sky samples one texture per pixel.
 const layers=[5,10,20,40].map(n=>({n,values:Float32Array.from({length:n*n},rng)}));
 const smooth=x=>x*x*(3-2*x);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  let value=0,amplitude=.53;
  for(const {n,values} of layers){
   const u=x/w*n,v=y/h*n*.68,i=Math.floor(u),j=Math.floor(v),a=smooth(u-i),b=smooth(v-j);
   const k=j*n,l=((j+1)%n)*n,next=(i+1)%n;
   value+=amplitude*((values[k+i]*(1-a)+values[k+next]*a)*(1-b)+(values[l+i]*(1-a)+values[l+next]*a)*b);
   amplitude*=.5;
  }
  const i=(y*w+x)*4;bytes[i]=bytes[i+1]=bytes[i+2]=Math.round(255*value);bytes[i+3]=255;
 }
 const tex=new T.DataTexture(bytes,w,h);tex.wrapS=T.RepeatWrapping;tex.magFilter=tex.minFilter=T.LinearFilter;tex.needsUpdate=true;return tex;
}
function glowMap(){
 const n=32,data=new Uint8Array(n*n*4);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const r=Math.hypot((x+.5)*2/n-1,(y+.5)*2/n-1),i=4*(y*n+x);
  data[i]=data[i+1]=data[i+2]=255;data[i+3]=Math.round(255*Math.max(0,1-r)**2.3);
 }
 const t=new T.DataTexture(data,n,n);t.minFilter=t.magFilter=T.LinearFilter;t.needsUpdate=true;return t;
}
function basin(){
 const points=[],N=23;const edge=i=>{
  const a=i/N*TAU,r=.84+.09*Math.sin(a*3+.4)+.065*Math.sin(a*5)+.045*Math.cos(a*8);
  return [Math.cos(a)*r,0,Math.sin(a)*r];
 };
 for(let i=0;i<N;i++)points.push(0,0,0,...edge(i+1),...edge(i));
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(points,3));return g;
}
// Short cones make every active helmet visible in rain. The two nearest bots
// also cast real moving light on geometry; all distant beams share one draw.
function mistCones(){
 const p=[],intensity=[];
 for(let i=0;i<8;i++){
  const rim=(j,z,r)=>[r*Math.cos(j*TAU/8),r*Math.sin(j*TAU/8),-z];
  const a=rim(i,.06,.038),b=rim(i+1,.06,.038),c=rim(i+1,4.8,1.05),d=rim(i,4.8,1.05);
  p.push(...a,...b,...c,...a,...c,...d);intensity.push(1,1,0,1,0,0);
 }
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));
 g.setAttribute('density',new T.Float32BufferAttribute(intensity,1));
 const mat=new T.ShaderMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending,
  vertexShader:`attribute float density;varying float mist;void main(){mist=density;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
  fragmentShader:`varying float mist;void main(){gl_FragColor=vec4(.91,.91,.82,.055*mist*mist);}`});
 const mesh=new T.InstancedMesh(g,mat,20);mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);mesh.frustumCulled=false;return mesh;
}
function lines(count,color,opacity){
 const geometry=new T.BufferGeometry(),coords=new T.BufferAttribute(new Float32Array(count*6),3);
 coords.setUsage(T.DynamicDrawUsage);geometry.setAttribute('position',coords);
 const object=new T.LineSegments(geometry,new T.LineBasicMaterial({color,transparent:true,opacity,depthWrite:false}));
 object.frustumCulled=false;return object;
}
export class WeatherView{
 constructor(view){
  this.view=view;this.group=new T.Group();view.scene.add(this.group);this.tmp=new T.Object3D();
  this.cloudTex=cloudMap();const u=this.uniforms={cloud:{value:this.cloudTex},drift:{value:0},pulse:{value:0},storm:{value:0},spot:{value:new T.Vector3(0,1,0)}};
  this.sky=new T.Mesh(new T.SphereGeometry(128,32,16),new T.ShaderMaterial({uniforms:u,side:T.BackSide,depthWrite:false,depthTest:false,
   vertexShader:`varying vec2 st;varying vec3 dir;void main(){st=uv;dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
   fragmentShader:`uniform sampler2D cloud;uniform float drift,storm,pulse;uniform vec3 spot;varying vec2 st;varying vec3 dir;
    void main(){vec3 n=normalize(dir);float field=texture2D(cloud,vec2(st.x+drift,st.y)).r;
     float roll=smoothstep(.24,.74,field);float zen=smoothstep(-.05,.72,n.y);
     vec3 tint=mix(vec3(.075,.104,.143),vec3(.24,.295,.35),roll);
     tint*=mix(1.06,.79,zen)*mix(1.,.43+.09*roll,storm);
     float local=pow(max(dot(n,spot),0.),9.);tint+=vec3(.61,.72,.9)*pulse*(.26+local)*(.32+roll*.68);
     gl_FragColor=vec4(tint,1.);}`}));
  this.sky.renderOrder=-6;this.sky.frustumCulled=false;
  this.rain=lines(1152,0xa6bed9,.43);
  this.rainSeeds=Float32Array.from({length:1152*4},randomStream(3217));
  this.water=new T.InstancedMesh(basin(),new T.MeshBasicMaterial({color:0x678595,transparent:true,opacity:.44,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1}),58);
  this.water.frustumCulled=false;this.water.instanceMatrix.setUsage(T.DynamicDrawUsage);
  this.bolt=lines(36,0xf3f5ff,1);this.bolt.material.blending=T.AdditiveBlending;
  this.group.add(this.sky,this.rain,this.water,this.bolt);
  this.lights=Array.from({length:3},()=>{
   const light=new T.SpotLight(0xfff2d5,0,42,.53,.72,1.4);
   light.castShadow=false;this.group.add(light,light.target);return light;
  });
  this.halos=glowMap();this.glows=Array.from({length:12},()=>{
   const sprite=new T.Sprite(new T.SpriteMaterial({map:this.halos,transparent:true,depthWrite:false,blending:T.AdditiveBlending}));this.group.add(sprite);return sprite;
  });
  this.emitters=new T.InstancedMesh(new T.SphereGeometry(.054,6,4),new T.MeshBasicMaterial({color:0xfff2d0}),20);
  this.emitters.frustumCulled=false;this.beams=mistCones();this.group.add(this.emitters,this.beams);this.selectedAt=-1;this.near=[];
 }
 attach(w){
  this.uniforms.pulse.value=0;this.w=w;this.group.visible=!!w;this.lastEvent=null;this.bolt.visible=false;this.selectedAt=-1;this.near=[];
  this.glows.forEach(s=>s.visible=false);this.lights.forEach(l=>{l.visible=!!w?.storm;l.intensity=0;});this.beams.count=this.emitters.count=0;
  if(!w)return;
  this.uniforms.storm.value=Number(w.storm);this.rain.material.opacity=w.storm?.73:.42;
 }
 drawRain(c,w){
  const quality=w.m.config.quality==='low'?.65:1,count=Math.round((w.storm?1152:286)*quality);
  const attr=this.rain.geometry.attributes.position,out=attr.array,s=this.rainSeeds,t=w.clock;
  const span=33,h=17,wind=w.storm?.67+.19*Math.sin(t*.61):.12,drift=w.storm?.67*t-.19/.61*Math.cos(t*.61):.12*t,cross=w.storm?-.36:0;let used=0;
  for(let i=0;i<count;i++){
   const k=4*i,speed=(w.storm?23:15)*(1+.32*s[k+3]);
   const x=c.x-span/2+mod(s[k]*span+speed*drift-c.x+span/2,span);
   const z=c.z-span/2+mod(s[k+1]*span+t*speed*cross-c.z+span/2,span);
   const y=c.y-2+mod(s[k+2]*h-t*speed-c.y+2,h),len=(.23+.28*s[k+3])*(w.storm?2.12:1);
   if(y<w.roof(x,z)+.08)continue;
   const j=used++*6;out[j]=x;out[j+1]=y;out[j+2]=z;out[j+3]=x-wind*len;out[j+4]=y+len;out[j+5]=z-cross*len;
  }
  attr.needsUpdate=true;this.rain.geometry.setDrawRange(0,used*2);
 }
 drawPuddles(w){
  const obj=this.tmp;
  for(let i=0;i<w.puddles.length;i++){
   const p=w.puddles[i],age=w.clock-p.born;
   const size=clamp01(age/2)*clamp01((10-age)/2);
   obj.position.set(p.x,p.y,p.z);obj.rotation.set(0,p.angle,0);obj.scale.set(p.rx*size,1,p.rz*size);obj.updateMatrix();
   this.water.setMatrixAt(i,obj.matrix);
  }
  this.water.count=w.puddles.length;this.water.instanceMatrix.needsUpdate=true;
  this.water.material.opacity=.4+w.flash*.32;
 }
 lightning(w,c){
  const e=w.event,u=this.uniforms;u.pulse.value=w.flash;
  if(!e)return;
  if(e!==this.lastEvent){
   this.lastEvent=e;
   u.spot.value.set(e.x-c.x+Math.sin(e.angle)*7,26,e.z-c.z+Math.cos(e.angle)*7).normalize();
   if(e.kind==='strike'){
    const r=randomStream(e.seed),out=this.bolt.geometry.attributes.position.array;
    let x=e.x,y=e.y,z=e.z,segments=0;
    const seg=(a,b,c,d,f,g)=>{const i=6*segments++;out[i]=a;out[i+1]=b;out[i+2]=c;out[i+3]=d;out[i+4]=f;out[i+5]=g;};
    for(let i=0;i<18;i++){
     const xx=x+(r()-.47)*3,zz=z+(r()-.5)*2.8,yy=y+1.8+r()*1.7;
     seg(x,y,z,xx,yy,zz);
     if(i>4&&r()<.32)seg(xx,yy,zz,xx+(r()-.5)*6,yy-2-r()*2,zz+(r()-.5)*7);
     x=xx;y=yy;z=zz;
    }
    this.bolt.geometry.setDrawRange(0,segments*2);this.bolt.geometry.attributes.position.needsUpdate=true;
   }
  }
  this.bolt.visible=e.kind==='strike'&&w.clock-e.at<.52&&w.flash>.045;this.bolt.material.opacity=Math.min(1,w.flash*1.85);
 }
 lamps(w,c){
  const m=w.m,p=m.player,t=w.clock,playerLight=this.lights[0],camera=this.view.camera;
  const enabled=p.alive&&p.lampOn&&!m.remote.engaged&&!m.nuclear.impacted;
  playerLight.intensity=enabled?57:0;
  if(enabled){
   const sway=Math.min(1,p.body.speed/9);
   playerLight.position.copy(c);playerLight.target.position.set(.16*Math.sin(t*8)*sway,-.06+.12*Math.cos(t*10)*sway,-10).applyQuaternion(camera.quaternion).add(c);

  }
  if(t>=this.selectedAt){
   this.selectedAt=t+.32;this.near=m.bots.filter(b=>b.alive&&b.lampOn).sort((a,b)=>Math.hypot(a.body.x-c.x,a.body.z-c.z)-Math.hypot(b.body.x-c.x,b.body.z-c.z)).slice(0,2);
  }
  let count=0;
  for(const b of m.bots)if(b.alive&&b.lampOn){
   const a=b.waiting?b.waitHeadYaw:b.gunYaw,s=Math.sin(a),z=Math.cos(a);
   const pos=this.tmp.position;pos.set(b.body.x-.22*s,b.body.y+b.body.height-.13,b.body.z-.22*z);
   this.tmp.scale.setScalar(1);this.tmp.rotation.set(b.waiting?b.waitPitch:b.pitch,a,0,'YXZ');this.tmp.updateMatrix();
   this.emitters.setMatrixAt(count,this.tmp.matrix);this.beams.setMatrixAt(count++,this.tmp.matrix);
  }
  this.beams.count=this.emitters.count=count;this.beams.instanceMatrix.needsUpdate=this.emitters.instanceMatrix.needsUpdate=count>0;
  for(let i=0;i<2;i++){
   const b=this.near[i],l=this.lights[i+1];l.intensity=b?.alive&&b.lampOn?41:0;
   if(!l.intensity)continue;
   const a=b.waiting?b.waitHeadYaw:b.gunYaw,s=Math.sin(a),z=Math.cos(a);
   l.position.set(b.body.x-.26*s,b.body.y+b.body.height-.13,b.body.z-.26*z);
   l.target.position.copy(l.position);l.target.position.x-=10*s;l.target.position.z-=10*z;l.target.position.y+=Math.sin(b.pitch)*9-.4;

  }
 }
 effects(w){
  let i=0;
  const add=(p,offset,r,color,intensity)=>{
   if(i>=this.glows.length||intensity<=.01)return;
   const s=this.glows[i++];s.visible=true;s.position.set(p.x,p.y+offset,p.z);s.scale.setScalar(r);
   s.material.color.setHex(color);s.material.opacity=Math.min(1,intensity);
  };
  for(const p of w.m.reactive.active){
   const age=w.m.time-p.born;if(age>=3)continue;
   const electric=p.kind==='panel';add(p,.35,electric?5:7,electric?0x82bdff:0xff8134,electric?.45+.45*Math.sin(age*52)**2:.58+.2*Math.sin(age*19));
  }
  for(const z of w.m.ordnance.areas)if(z.active){
   const age=w.m.time-z.start;
   if(z.kind==='molotov'&&age<11)add(z,.55,5.8,0xff6928,(.63+.22*Math.sin(age*12))*clamp01(11-age));
   else if(z.kind!=='gas'&&age<.65)add(z,.8,8,0xffca74,1-age/.65);
  }
  for(;i<this.glows.length;i++)this.glows[i].visible=false;
 }
 update(){
  const w=this.w;if(!w||!this.group.visible)return;
  const c=this.view.camera.position;this.sky.position.copy(c);this.uniforms.drift.value=(w.clock*(w.storm?.0035:.0014))%1;
  this.drawRain(c,w);this.drawPuddles(w);
  if(w.storm){this.lightning(w,c);this.lamps(w,c);this.effects(w);}
 }
 dispose(){this.cloudTex.dispose();}
}
