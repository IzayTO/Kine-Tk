import * as T from './three.module.min.js';
import {clamp} from './physics.js';
import {makeFlareFactory,igniteFlare,animateFlare} from './muzzle-flare.js';
import {segment} from './weapon-models.js';

const coolingSeconds=4.5;
const cool=(heat,seconds)=>Math.max(0,heat-seconds/coolingSeconds);
const remoteBarrels={rifle:[-.487,.015,.021,.30],shotgun:[-.49,.015,.019,.19],pistol:[-.183,.015,.026,.042],sniper:[-.56,.014,.025,.24],rocket:[-.648,0,.128,.061]};
const pose=new T.Object3D(),matrix=new T.Matrix4(),mount=new T.Matrix4(),hotColor=new T.Color();
const launcherPose=new T.Matrix4().makeRotationX(.3).setPosition(0,-.015,0);
const forward=new T.Vector3(0,0,-1),axis=new T.Vector3(0,0,1),turn=new T.Quaternion();
const local=new T.Vector3(),world=new T.Vector3(),direction=new T.Vector3();
const tilt=new T.Euler(),anchor=new T.Vector3(),start=new T.Vector3(),end=new T.Vector3();
const specs={
 // Muzzle tip, visible barrel center, sleeve radius / length and heat per shot.
 rifle:[-.916,.025,-.759,.0244,.14,.16],shotgun:[-.925,.028,-.793,.0324,.14,.31],
 pistol:[-.271,.043,-.257,.0243,.024,.19],sniper:[-1.18,.028,-.94,.0254,.26,.43],
 rocket:[-.823,0,-.647,.128,.063,.57]
};
function patchTexture(){
 const n=32,px=new Uint8Array(n*n*4);for(let j=0;j<n*n;j++){
  const d=Math.hypot(j%n-15.5,Math.floor(j/n)-15.5)/16;
  px.set([255,190,100,Math.round(255*Math.max(0,1-d*d)**3)],j*4);}
 const tex=new T.DataTexture(px,n,n);tex.magFilter=T.LinearFilter;tex.needsUpdate=true;return tex;
}
export function cantPivot(rig,angle){
 turn.setFromAxisAngle(axis,angle);rig.position.applyQuaternion(turn);rig.quaternion.premultiply(turn);
}
const ease=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};
export function inspectPose(t){
 if(t<0||t>=1.65)return 0;
 return ease(t/.48)-1.09*ease((t-.94)/.43)+.09*ease((t-1.37)/.28);
}
export class WeaponFeedback{
 constructor(view){
  this.view=view;this.rifleMetal=view.models[1].barrel.material;const burst=makeFlareFactory();
  // A single tapered ribbon with eleven spans, updated only while the barrel is hot.
  const count=12,smokeGeo=new T.BufferGeometry(),positions=new Float32Array(count*6),colors=[],indices=[];
  for(let i=0;i<count;i++){const fade=Math.sin(Math.PI*(i+.2)/count)**.7;
   for(let j=0;j<2;j++)colors.push(.64,.68,.72,fade);
   const k=i*2;if(i<count-1)indices.push(k,k+1,k+2,k+1,k+3,k+2);}
  smokeGeo.setIndex(indices);smokeGeo.setAttribute('position',new T.BufferAttribute(positions,3).setUsage(T.DynamicDrawUsage));
  smokeGeo.setAttribute('color',new T.Float32BufferAttribute(colors,4));
  this.smoke=new T.Mesh(smokeGeo,new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true}));
  this.smoke.frustumCulled=false;this.smoke.visible=false;view.gunScene.add(this.smoke);
  this.hand=burst(view.gunScene);this.hand.traverse(part=>part.layers.enable(3));
  this.others=Array.from({length:6},()=>burst(view.scene));
  this.light=new T.PointLight(0xffb660,0,3.35,1.25);view.scene.add(this.light);
  this.handLight=new T.PointLight(0xffb05a,0,2.4,1);view.gunScene.add(this.handLight);
  const tex=patchTexture();this.patch=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2}));
  this.patch.visible=false;view.scene.add(this.patch);
  this.sleeve=new T.Mesh(new T.CylinderGeometry(1,1,1,12,1,true),new T.MeshBasicMaterial({color:0xff5319,transparent:true,depthWrite:false}));this.sleeve.visible=false;view.gunScene.add(this.sleeve);
  this.hotBarrels=new T.InstancedMesh(this.sleeve.geometry,new T.MeshBasicMaterial(),21);
  this.hotBarrels.count=0;this.hotBarrels.frustumCulled=false;this.hotBarrels.instanceMatrix.setUsage(T.DynamicDrawUsage);view.scene.add(this.hotBarrels);
  this.reset();
 }
 reset(){
  this.smoke.visible=false;this.hotActors=new Map();this.hotBarrels.count=0;
  this.rifleMetal.emissiveIntensity=0;this.rifleMetal.color.setRGB(1,1,1);
  this.heat={rifle:0,shotgun:0,pistol:0,sniper:0,rocket:0};this.inspectKind=null;this.shotKind=null;
  this.hand.visible=this.patch.visible=this.sleeve.visible=false;this.handLight.intensity=this.light.intensity=0;
  this.handEnd=this.lightEnd=this.patchEnd=-1;this.lightDistance=Infinity;this.next=0;this.cant=0;
  for(const mesh of [this.hand,...this.others]){mesh.visible=false;mesh.userData.born=-Infinity;}
 }
 item(){
  const a=this.view.match?.player;if(!a)return null;
  return a.held||a.arsenal.weapon.id;
 }
 inspect(){
  const a=this.view.match?.player;if(!a?.alive||a.arsenal.reload||a.consuming||a.throwAction||this.view.match.remote.engaged)return;
  this.inspectKind=this.item();this.inspectAt=this.view.time;
 }
 pose(dt,input){
  const v=this.view,m=v.match,a=m?.player;if(!a)return;
  const kind=this.item(),usingField=!!a.held||!!a.throwAction,rig=usingField?v.field.hand:v.rig;
  const posture=v.preferences?.cantedADS;
  const target=posture==='left'?1:posture==='right'?-1:0;
  this.cant+=(target-this.cant)*(1-Math.exp(-14*dt));
  if(Math.abs(target-this.cant)<.0001)this.cant=target;
  v.cantedScope=v.scoped&&Math.abs(this.cant)>.01;
  const lean=specs[kind]?this.cant*v.aim:0;
  if(lean){
   // Turn around the rear aperture so opening the receiver toward the eye keeps the reticle centered.
   const rear=usingField?null:v.models[a.arsenal.selected].rear;
   if(rear)local.copy(rear.position);else local.set(0,.246,-.65);
   world.copy(local).applyQuaternion(rig.quaternion).add(rig.position);
   turn.setFromEuler(tilt.set(-.032*Math.abs(lean),.084*lean,0,'YXZ'));
   rig.quaternion.premultiply(turn);
   rig.position.copy(world).sub(local.applyQuaternion(rig.quaternion));
   cantPivot(rig,-.68*lean);
   if(v.cantedScope){rig.position.x-=.16*lean;rig.position.y-=.12*Math.abs(lean);}
  }
  if(!a.alive||a.arsenal.reload||a.arsenal.attack||a.consuming||a.opening||a.throwAction||m.remote.engaged||m.nuclear.restricted||input.fire||input.aim||this.inspectKind!==kind)this.inspectKind=null;
  let w=0;
  if(this.inspectKind){
   const age=v.time-this.inspectAt;w=inspectPose(age);if(age>=1.65)this.inspectKind=null;
   rig.position.x+=w*.10;rig.position.y+=w*.095;rig.position.z-=w*.095;
   rig.rotation.x+=w*.11;rig.rotation.y+=w*.76;rig.rotation.z-=w*.32;
  }
  rig.updateMatrixWorld(true);
  if(!usingField&&specs[kind])this.fitSleeves(w);
  else if(kind==='knife'&&!usingField){
   const model=v.models[0],s=model.support,weight=Math.min(1,Math.abs(w));
   end.copy(s.end);
   if(weight)end.lerp(s.group.worldToLocal(anchor.set(-.23,-.39,-.095)),weight);
   segment(s.arm,s.start,end);
   if(weight){
    const upper=model.upper;
    start.set(0,-.5,0).applyMatrix4(upper.matrix);
    end.set(0,.5,0).applyMatrix4(upper.matrix).lerp(model.root.worldToLocal(anchor.set(.23,-.39,-.095)),weight);
    segment(upper,start,end);
   }
  }
  else if(w&&usingField){
   const field=v.field;
   end.copy(field.shoulderPoint).lerp(rig.worldToLocal(anchor.set(.24,-.36,-.08)),Math.min(1,Math.abs(w)));
   segment(field.upper,field.elbowPoint,end);
  }
 }
 fitSleeves(inspect){
  const v=this.view;
  for(const arm of v.arms){
   const {sleeve,wrist,side,restEnd}=arm.userData;
   start.copy(wrist.position);start.z+=.057;
   end.copy(restEnd);
   if(inspect){
    // Keep the shoulder below the frame as the hand follows the rotating fore-end.
    arm.worldToLocal(anchor.set(side*.23,-.39,-.095));
    end.lerp(anchor,Math.min(1,Math.abs(inspect)*1.45));
   }
   segment(sleeve,start,end);
  }
 }
 origin(kind){
  const v=this.view,field=kind==='rocket',root=field?v.field.handItems.rocket:v.models.find(m=>m.kind===kind)?.root;
  if(!root)return null;root.updateWorldMatrix(true,false);return root;
 }
 shot(e){
  const v=this.view,kind=e.weapon||e.kind,spec=specs[kind];if(!spec)return;
  const rig=v.soldiers.rigs.find(r=>r.bot.id===e.actor);if(!rig)return;
  const isLocal=rig.bot.human&&!v.match.remote.engaged;
  const strength=kind==='shotgun'||kind==='rocket'?1.34:kind==='pistol'?.79:1;
  if(isLocal){
   this.inspectKind=null;this.shotKind=kind;this.handEnd=v.time+.085;this.strength=strength;
   this.heat[kind]=Math.min(1,this.heat[kind]+spec[5]);
   const root=this.origin(kind);
   local.set(0,spec[1],spec[0]);root.localToWorld(local);
   world.copy(local).applyQuaternion(v.camera.quaternion).add(v.camera.position);
   this.handLight.position.copy(local);this.handLight.position.z+=.17;
   igniteFlare(this.hand,kind,v.time);this.placeHand(root,local);
  }else{
   const o=this.others[this.next++%this.others.length],a=rig.bot;
   let temperatures=this.hotActors.get(a.id);if(!temperatures){temperatures={};this.hotActors.set(a.id,temperatures);}
   const prev=temperatures[kind],heat=prev?cool(prev.value,v.time-prev.at):0;
   temperatures[kind]={value:Math.min(1,heat+spec[5]),at:v.time};
   direction.set(-Math.sin(a.gunYaw)*Math.cos(a.pitch),Math.sin(a.pitch),-Math.cos(a.gunYaw)*Math.cos(a.pitch));
   rig.gun.getWorldPosition(world);world.addScaledVector(direction,kind==='pistol'?.21:kind==='sniper'?.79:.63);
   if(kind==='rocket'){mount.multiplyMatrices(rig.arms[1].wrist.matrixWorld,launcherPose);world.set(0,0,spec[0]).applyMatrix4(mount);}
   igniteFlare(o,kind,v.time);o.position.copy(world);o.quaternion.setFromUnitVectors(forward,direction);o.rotateZ(o.userData.roll);
  }
  const distance=world.distanceToSquared(v.camera.position);
  if(isLocal||v.time>=this.lightEnd||distance<this.lightDistance){
   this.light.position.copy(world);this.lightEnd=v.time+.09;this.lightDistance=distance;this.light.intensity=5.8*strength;
  }
  if(isLocal)this.handLight.intensity=1.5*strength;
 }
 placeHand(root,at){
  const b=this.hand;b.position.copy(at);root.getWorldQuaternion(b.quaternion);b.rotateZ(b.userData.roll);
 }
 trace(e){
  if(!e.impact||e.bodyHit||!this.view.environment.night)return;
  const v=this.view,dist=Math.hypot(e.to.x-e.from.x,e.to.y-e.from.y,e.to.z-e.from.z);
  if(dist>3.15||dist<.015||v.camera.position.distanceToSquared(e.to)>900)return;
  direction.subVectors(e.from,e.to).normalize();
  const p=e.to,normal=new T.Vector3();let nearest=.035;
  for(const c of v.match.world.query(p.x,p.z,.04)){
   if(p.y<c.bottom-.04||p.y>c.top+Math.abs(c.slopeX||c.slopeZ||0)*5+.04)continue;
   const top=c.top+c.slopeX*(p.x-c.originX)+c.slopeZ*(p.z-c.originZ);
   for(const [y,sign]of [[top,1],[c.bottom,-1]])if(Math.abs(p.y-y)<nearest){nearest=Math.abs(p.y-y);normal.set(-c.slopeX*sign,sign,-c.slopeZ*sign).normalize();}
   for(let i=0;i<c.poly.length;i++){
    const [x,z]=c.poly[i],[nx,nz]=c.poly[(i+1)%c.poly.length],dx=nx-x,dz=nz-z,k=clamp(((p.x-x)*dx+(p.z-z)*dz)/(dx*dx+dz*dz),0,1);
    const d=Math.hypot(p.x-x-k*dx,p.z-z-k*dz);if(d<nearest){nearest=d;normal.set(dz,0,-dx).normalize();}
   }
  }
  if(!normal.lengthSq())return;
  if(normal.dot(direction)<0)normal.negate();
  this.patch.position.copy(p).addScaledVector(normal,.012);this.patch.quaternion.setFromUnitVectors(axis,normal);
  this.patch.scale.setScalar(.48+dist*.39);this.patchStrength=.36*(1-dist/3.35);this.patchEnd=v.time+.08;this.patch.visible=true;this.patch.material.opacity=this.patchStrength;
 }
 worldHeat(){
  const v=this.view,batch=this.hotBarrels;batch.count=0;
  if(!this.hotActors.size)return;
  for(const r of v.soldiers?.rigs||[]){const a=r.bot,temps=this.hotActors.get(a.id);
   if(!temps||!a.alive||a.atomicDown||r.root.position.distanceToSquared(v.camera.position)>45*45)continue;
   const kind=a.throwAction?.kind||a.held||a.arsenal.weapon.id,entry=temps[kind];if(!entry)continue;
   const heat=cool(entry.value,v.time-entry.at);if(heat<=0)continue;
   const [z,y,radius,length]=remoteBarrels[kind];
   pose.position.set(0,y,z);pose.rotation.set(Math.PI/2,0,0);pose.scale.set(radius,length,radius);pose.updateMatrix();
   if(kind==='rocket')mount.multiplyMatrices(r.arms[1].wrist.matrixWorld,launcherPose);else mount.copy(r.gun.matrixWorld);
   matrix.multiplyMatrices(mount,pose.matrix);batch.setMatrixAt(batch.count,matrix);
   hotColor.setRGB(.046+.93*heat,.019+.13*heat**3,.013);batch.setColorAt(batch.count++,hotColor);
  }
  batch.visible=batch.count>0;if(batch.count){batch.instanceMatrix.needsUpdate=true;batch.instanceColor.needsUpdate=true;}
 }
 update(dt,input){
  const v=this.view;this.pose(dt,input);this.worldHeat();
  for(const k in this.heat)this.heat[k]=cool(this.heat[k],dt);
  const kind=this.item(),s=specs[kind],heat=this.heat[kind]||0;
  const root=s?this.origin(kind):null,visible=root&&v.match?.player.alive&&!v.match.remote.engaged&&!v.match.nuclear.restricted&&root.visible;
  let k=clamp((this.handEnd-v.time)/.085,0,1);
  if(!visible||kind!==this.shotKind)k=0;
  if(v.flash)v.flash.visible=false;
  animateFlare(this.hand,v.time);this.hand.visible=this.hand.visible&&!!visible&&kind===this.shotKind;
  this.handLight.intensity=k*k*1.5*(this.strength||1);
  if(this.hand.visible){local.set(0,s[1],s[0]);root.localToWorld(local);this.placeHand(root,local);this.handLight.position.copy(local);this.handLight.position.z+=.17;}
  this.light.intensity=5.8*clamp((this.lightEnd-v.time)/.09,0,1)**2;
  for(const mesh of this.others)if(mesh.visible)animateFlare(mesh,v.time);
  this.patch.visible=v.time<this.patchEnd;if(this.patch.visible)this.patch.material.opacity=this.patchStrength*clamp((this.patchEnd-v.time)/.08,0,1);
  this.smoke.visible=!!visible&&heat>.43&&!v.scoped;
  if(this.smoke.visible){
   local.set(0,s[1],s[0]);root.localToWorld(local);const pos=this.smoke.geometry.attributes.position;
   const t=v.time,h=.10+.14*heat;
   for(let i=0;i<12;i++){const u=i/11,drift=u*(.016*Math.sin(t*4.5-u*8)+.022*u),w=.0008+.008*u;
    const x=local.x+drift,y=local.y+h*u,z=local.z+.018*u*Math.sin(t*2.7-u*5);
    pos.setXYZ(2*i,x-w,y,z);pos.setXYZ(2*i+1,x+w,y,z);}
   pos.needsUpdate=true;this.smoke.material.opacity=Math.min(.43,(heat-.43)*.8)*(1-k*.8);
  }
  const rifleHeat=this.heat.rifle;
  this.rifleMetal.emissiveIntensity=1.20*rifleHeat;
  this.rifleMetal.color.setRGB(1,1-.82*rifleHeat,1-.88*rifleHeat);
  this.sleeve.visible=!!visible&&kind!=='rifle'&&heat>0;
  if(this.sleeve.visible){local.set(0,s[1],s[2]);root.localToWorld(local);this.sleeve.position.copy(local);root.getWorldQuaternion(this.sleeve.quaternion);
   this.sleeve.rotateX(Math.PI/2);this.sleeve.scale.set(s[3],s[4],s[3]);
   this.sleeve.material.color.setRGB(.43+.57*heat,.009+.16*heat**3,.003);this.sleeve.material.opacity=heat*.91;}
 }
}
