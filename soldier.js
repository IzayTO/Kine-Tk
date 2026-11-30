import {armorGeometry,helmetParts,VisorAtlas,visorMaterial} from './visor-mesh.js';
import {PropParts} from './prop-geometry.js';
import {visors} from './visor-designs.js';
import * as T from './three.module.min.js';
import {clamp,damp,surfaceY} from './physics.js';
import {angleDelta} from './navigation.js';
const ikDir=new T.Vector3(),ikBend=new T.Vector3(),ikElbow=new T.Vector3(),ikTarget=new T.Vector3(),ikUnit=new T.Vector3();
const hitColor=new T.Color(0xff201b),flashColor=new T.Color(0xb8ffe3),footTarget=new T.Vector3(),pelvisInverse=new T.Quaternion();
const Y=new T.Vector3(0,-1,0),v=new T.Vector3(),q=new T.Quaternion(),matrix=new T.Matrix4(),color=new T.Color();
// Eight-sided, tapered armor volume. Deliberate bevels, not voxel limbs.

const C={suit:0x354d49,plate:0xb3b3a7,joint:0x263c39,orange:0xe97b31,visor:0x78f9d7,steel:0x66756d,boot:0x324843,red:0xd85d51,blue:0x4b97d6};
function joint(parent,x=0,y=0,z=0){const o=new T.Object3D();o.position.set(x,y,z);parent.add(o);return o;}
// Compact world models. Only actors carrying a P-12 or L-04 submit an instance.
function rangedMesh(scene,kind,material,capacity){
 const art=new PropParts();
 if(kind==='pistol'){
  art.box(C.steel,[0,.026,-.077],[.079,.063,.224]);
  art.box(C.joint,[0,-.063,.01],[.068,.14,.075],[-.14,0,0]);
  art.box(C.suit,[0,.015,-.182],[.041,.037,.045]);
 }else{
  art.box(C.steel,[0,0,-.16],[.094,.09,.45]);
  art.box(C.joint,[0,.014,-.54],[.038,.04,.37]);
  art.box(C.joint,[0,.015,-.734],[.058,.06,.08]);
  art.box(C.suit,[0,-.024,.126],[.074,.11,.20]);
  art.box(C.joint,[0,-.075,-.087],[.064,.10,.083]);
  art.box(C.suit,[0,.063,-.102],[.044,.074,.136]);
  art.add(new T.CylinderGeometry(.041,.041,.22,8),C.joint,[0,.111,-.111],[Math.PI/2,0,0]);
 }
 const mesh=new T.InstancedMesh(art.finish(),material,capacity);
 mesh.count=0;mesh.visible=false;mesh.frustumCulled=false;mesh.userData.soldier=true;
 mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);scene.add(mesh);return mesh;
}
export class SoldierBatch{
 constructor(scene,bots,poseSource=null){this.scene=scene;this.labPool=!!bots[0]?.dummy&&!poseSource;this.parts=[];this.rigs=[];this.ownsAppearance=!poseSource;
  this.material=poseSource?.material??new T.MeshLambertMaterial({color:0xffffff,flatShading:true});
  this.geometry=poseSource?.geometry??armorGeometry();this.boxGeometry=new T.BoxGeometry(1,1,1);
  this.visorAtlas=poseSource?.visorAtlas??new VisorAtlas(visors);this.ledMaterial=poseSource?.ledMaterial??visorMaterial(this.visorAtlas,true);
  for(const b of bots)this.rigs.push(this.build(b));this.batches=[];
  this.ranged=[];
  if(this.ownsAppearance){
   this.rangedMaterial=new T.MeshLambertMaterial({vertexColors:true,flatShading:true});
   this.ranged=[rangedMesh(scene,'pistol',this.rangedMaterial,bots.length),rangedMesh(scene,'sniper',this.rangedMaterial,bots.length)];
  }
  for(const type of ['armor','box']){const parts=this.parts.filter(p=>p.type===type),mesh=new T.InstancedMesh(type==='armor'?this.geometry:this.boxGeometry,type==='armor'?this.material:this.ledMaterial,parts.length);if(type==='box')this.boxGeometry.setAttribute('visorSlot',new T.InstancedBufferAttribute(Float32Array.from(parts,p=>p.visorSlot??-1),1));mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);mesh.frustumCulled=false;mesh.userData.soldier=true;this.scene.add(mesh);parts.forEach((p,i)=>{p.index=i;mesh.setColorAt(i,color.setHex(p.color));});this.batches.push({mesh,parts,botCount:parts.filter(p=>!p.bot.human).length});}
 }
 build(bot){
  const root=new T.Object3D(),pelvis=joint(root,0,.87,0),abdomen=joint(pelvis,0,.19,0),chest=joint(abdomen,0,.23,0),neck=joint(chest,0,.22,0),head=joint(neck,0,.075,0),parts=[];
  const add=(bone,size,pos,col,type='armor')=>{const o=joint(bone,...pos);o.scale.set(...size);const part={bone:o,color:col,type,bot,index:0,weapon:null};this.parts.push(part);parts.push(part);return part;};
  add(pelvis,[.35,.24,.26],[0,0,0],C.suit);add(abdomen,[.30,.26,.22],[0,0,0],C.suit);add(chest,[.49,.36,.31],[0,0,0],C.plate);
  add(chest,[.22,.055,.030],[.06,-.05,-.149],C.orange,'box');
  add(chest,[.105,.05,.030],[-.115,.06,-.144],C[bot.team],'box');
  add(chest,[.207,.059,.186],[0,.172,0],C.suit);
  add(neck,[.134,.146,.137],[0,-.006,0],C.joint);
  // The head turns at the neck socket. Keep the shell and LEDs at their original rest height.
  helmetParts((type,size,[x,y,z],color)=>{
   const part=add(head,size,[x,y+.055,z],color,type==='screen'?'box':type);
   if(type==='screen')part.visorSlot=bot.designId??bot.id;
  });
  for(const side of [-1,1]){add(pelvis,[.115,.14,.10],[side*.16,.035,-.15],C.steel);add(chest,[.065,.06,.3],[side*.2,.19,0],C.plate);}
  add(pelvis,[.36,.065,.29],[0,.035,0],C.steel,'box');add(pelvis,[.07,.06,.035],[0,.035,-.16],C.joint,'box');
  const arms=[],legs=[];
  for(const side of [-1,1]){
   const shoulder=joint(chest,side*.31,.12,0),elbow=joint(shoulder,0,-.29,0),wrist=joint(elbow,0,-.27,0),hand=joint(wrist,0,-.025,0);
   add(shoulder,[.197,.272,.215],[0,-.114,0],C.suit);add(shoulder,[.212,.064,.231],[0,.011,0],C[bot.team]);add(elbow,[.115,.11,.12],[0,.018,0],C.joint);add(elbow,[.16,.25,.18],[0,-.13,0],C.plate);add(wrist,[.10,.07,.12],[0,0,0],C.joint);add(hand,[.11,.11,.11],[0,-.045,0],C.suit);for(const x of [-.027,.027])add(hand,[.035,.065,.038],[x,-.10,-.025],C.joint,'box');
   arms.push({side,shoulder,elbow,wrist,hand});
   const hip=joint(pelvis,side*.145,-.04,0),knee=joint(hip,0,-.41,0),ankle=joint(knee,0,-.34,0),foot=joint(ankle,0,0,-.05);
   add(hip,[.20,.37,.23],[0,-.18,0],C.suit);add(hip,[.15,.04,.022],[0,-.20,-.107],C.orange,'box');add(knee,[.135,.12,.14],[0,0,0],C.joint);add(knee,[.17,.14,.085],[0,-.025,-.09],C.steel);add(knee,[.18,.30,.20],[0,-.18,0],C.suit);add(ankle,[.15,.10,.16],[0,.02,0],C.steel);add(foot,[.19,.13,.34],[0,-.015,-.045],C.boot);hip.rotation.order='ZXY';legs.push({side,hip,knee,ankle,foot,floor:bot.body.y,nextSample:0});
  }
  // Weapon rests in the hands. Each weapon has its own silhouette; animation uses the same bones.
  const gun=joint(chest,.15,-.005,-.32),guns=[];
  for(let id=0, count=this.ownsAppearance?3:0;id<count;id++){const group=joint(gun),start=parts.length;if(id===0){add(group,[.04,.05,.12],[0,0,0],C.joint);const blade=add(group,[.055,.016,.26],[.06,0,.18],C.steel);blade.bone.rotation.y=.55;}
   else{add(group,[.09,.11,.23],[0,0,-.06],C.joint);add(group,[id===1?.09:.12,.08,.25],[0,0,-.29],id===1?C.suit:C.steel);add(group,[.028,.03,.30],[0,.015,-.48],C.joint,'box');add(group,[.09,.12,.10],[0,-.015,.14],C.suit);if(id===1)add(group,[.06,.16,.07],[0,-.10,-.10],C.steel);else add(group,[.03,.03,.32],[0,-.04,-.35],C.suit,'box');}for(let j=start;j<parts.length;j++)parts[j].weapon=id;guns.push(group);}
  return{bot,root,pelvis,abdomen,chest,neck,head,arms,legs,gun,guns,parts,phase:bot.id*.81,bodyYaw:bot.yaw,pose:0,hit:0,death:0,land:0,previousGround:true,alive:bot.alive,speed:0,moving:0,air:0,bank:0,vx:0,vz:0,accel:0,recoil:0};
 }
 armIK(arm,target){const shoulder=arm.shoulder.position,dx=target.x-shoulder.x,dy=target.y-shoulder.y,dz=target.z-shoulder.z,L1=.29,L2=.27,d=clamp(Math.hypot(dx,dy,dz),.09,.555),dir=ikDir.set(dx,dy,dz).normalize(),bend=ikBend.set(arm.side*.8,-.6,.1);bend.addScaledVector(dir,-bend.dot(dir)).normalize();const a=(L1*L1-L2*L2+d*d)/(2*d),h=Math.sqrt(Math.max(0,L1*L1-a*a));const elbow=ikElbow.copy(dir).multiplyScalar(a).addScaledVector(bend,h);arm.shoulder.quaternion.setFromUnitVectors(Y,ikUnit.copy(elbow).normalize());v.set(dx,dy,dz).sub(elbow).normalize().applyQuaternion(q.copy(arm.shoulder.quaternion).invert());arm.elbow.quaternion.setFromUnitVectors(Y,v);}
 update(dt,alpha,time,showPlayer=false){
  for(const mesh of this.ranged)mesh.count=0;
  for(const r of this.rigs){const b=r.bot;if(b.dummy&&!b.alive)continue;if(b.human&&!showPlayer)continue;const p=b.body,s=p.speed,alive=b.alive;const x=p.previous.x+(p.x-p.previous.x)*alpha,z=p.previous.z+(p.z-p.previous.z)*alpha,y=p.previous.y+(p.y-p.previous.y)*alpha;
   // Animation follows continuous velocity, independently of the slower AI decisions.
   if(alive&&!r.alive){r.bodyYaw=b.bodyYaw;r.death=r.air=r.land=r.speed=r.moving=0;r.vx=p.vx;r.vz=p.vz;for(const l of r.legs){l.floor=p.y;l.nextSample=0;}}r.alive=alive;
   const fighting=!!b.target,oldYaw=r.bodyYaw;
   r.bodyYaw+=angleDelta(r.bodyYaw,b.human?b.yaw:b.bodyYaw)*(1-Math.exp(-dt*14));r.root.position.set(x,y,z);r.root.rotation.y=r.bodyYaw;
   r.speed=damp(r.speed,s,11,dt);r.moving=damp(r.moving,p.grounded&&!p.sliding?clamp(s/2,0,1):0,12,dt);r.air=damp(r.air,p.grounded?0:1,13,dt);
   const ca=Math.cos(r.bodyYaw),sa=Math.sin(r.bodyYaw),localX=p.vx*ca-p.vz*sa,localZ=p.vx*sa+p.vz*ca,invSpeed=1/Math.max(.01,s),dx=localX*invSpeed,dz=localZ*invSpeed;
   const change=((p.vx-r.vx)*(-sa)+(p.vz-r.vz)*(-ca))/Math.max(.001,dt);r.accel=damp(r.accel,clamp(change/55,-1,1),8,dt);r.vx=p.vx;r.vz=p.vz;
   r.bank=damp(r.bank,clamp(-angleDelta(oldYaw,r.bodyYaw)/Math.max(.001,dt)*.025,-.11,.11),9,dt);
   r.pose=damp(r.pose,p.sliding?1:p.height<1.6?.62:0,13,dt);
   if(s>.1)r.phase+=dt*Math.PI*2*Math.min(2.95,.9+r.speed*.16)*clamp(r.speed/1.5,0,1);
   const breath=Math.sin(time*2.1+b.id)*.007,crouch=clamp((1.82-p.height)/.80,0,1),slide=p.sliding?1:0,lean=slide?1.48:-crouch*1.05,reach=(.13+Math.min(.28,r.speed*.025))*r.moving*(1-crouch*.65);
   if(p.grounded&&!r.previousGround)r.land=clamp(.035+p.landImpact*.007,.035,.12);r.previousGround=p.grounded;r.land=damp(r.land,0,11,dt);r.death=damp(r.death,alive?0:1,7,dt);
   r.pelvis.position.y=.87-crouch*.55-slide*.02-r.land+breath-r.moving*Math.min(.12,r.speed*.011)*(1-crouch)+Math.cos(r.phase*2)*.012*r.moving;
   r.pelvis.rotation.set(-clamp(r.speed*.006+r.accel*.045,-.06,.11)*(1-crouch),0,r.bank+Math.sin(r.phase)*.018*r.moving);
   r.root.rotation.z=r.death*1.4;r.root.position.y+=Math.sin(r.death*1.4)*.32;
   const twist=clamp(angleDelta(r.bodyYaw,b.yaw),-.95,.95);r.abdomen.position.y=.19-slide*.10;r.abdomen.rotation.order='YXZ';r.abdomen.rotation.set(lean,twist*.35,-r.bank*.35);
   r.chest.rotation.y=damp(r.chest.rotation.y,twist*.65,15,dt);r.neck.rotation.y=damp(r.neck.rotation.y,clamp(angleDelta(r.bodyYaw+r.abdomen.rotation.y+r.chest.rotation.y,b.target?Math.atan2(p.x-b.target.body.x,p.z-b.target.body.z):b.waiting?b.waitHeadYaw:b.glanceUntil>time?b.socialYaw:b.yaw),b.waiting?-.85:-.5,b.waiting?.85:.5),21,dt);
   r.head.rotation.x=damp(r.head.rotation.x,-lean+(b.waiting?b.waitPitch:b.pitch*(b.target?.human ? .85 : .38)),18,dt);r.chest.rotation.x=-b.pitch*.25+(b.hit>0?Math.sin(b.hit*30)*.07:0);
   pelvisInverse.copy(r.pelvis.quaternion).invert();
   for(let i=0;i<2;i++){const l=r.legs[i],cycle=((r.phase/(Math.PI*2)+i*.5)%1+1)%1,duty=.58,swing=clamp((cycle-duty)/(1-duty),0,1),stride=cycle<duty?reach*(1-2*cycle/duty):-reach*Math.cos(swing*Math.PI),lift=Math.sin(swing*Math.PI)*(.08+Math.min(.13,r.speed*.012))*r.moving;
    // Sample only near a footfall, staggered between legs; visual interpolation stays per frame.
    const fx=l.side*.145+dx*stride,fz=dz*stride,wx=x+fx*ca+fz*sa,wz=z-fx*sa+fz*ca;
    if(p.grounded&&p.time>=l.nextSample){l.nextSample=p.time+.10+i*.014;const g=p.world.support(wx,p.y,wz,.28,.45);l.floor=g?.y??(p.ground?surfaceY(p.ground,wx,wz):p.y);}
    footTarget.set(fx,clamp(l.floor-y,-.24,.24)+.08+lift-r.pelvis.position.y,fz).applyQuaternion(pelvisInverse).sub(l.hip.position);
    const L1=.41,L2=.34,dist=clamp(footTarget.length(),.19,.748),knee=-Math.acos(clamp((dist*dist-L1*L1-L2*L2)/(2*L1*L2),-1,1)),hip=Math.atan2(-footTarget.z,Math.hypot(footTarget.x,footTarget.y))-Math.atan2(L2*Math.sin(knee),L1+L2*Math.cos(knee));
    const airborneHip=i===0?.36:-.28,airborneKnee=p.vy>0?-1.05:-.65;
    l.hip.rotation.set(hip*(1-r.air)+airborneHip*r.air,0,Math.atan2(footTarget.x,-footTarget.y)*(1-r.air));l.knee.rotation.x=knee*(1-r.air)+airborneKnee*r.air;
    if(p.sliding){l.hip.rotation.x=1.5;l.hip.rotation.z=l.side*.08;l.knee.rotation.x=i===0?-.2:-2.7;}
    l.ankle.rotation.x=-(l.hip.rotation.x+l.knee.rotation.x+r.pelvis.rotation.x)+Math.sin(swing*Math.PI)*.14*r.moving;l.ankle.rotation.z=-l.hip.rotation.z-r.pelvis.rotation.z;
   }
   const reload=b.arsenal.reloadProgress,attack=b.arsenal.attack,shot=b.shotUntil>time,knife=b.arsenal.selected===0;
   r.recoil=damp(r.recoil,shot?1:0,shot?40:16,dt);r.gun.rotation.set(-lean+b.pitch*1.25+r.recoil*.07,0,reload?-.35*Math.sin(reload*Math.PI):0);const chestY=r.pelvis.position.y+r.abdomen.position.y+.23*Math.cos(lean),gunDY=p.height*.78-chestY,gunDZ=-.32;
   r.gun.position.y=gunDY*Math.cos(lean)+gunDZ*Math.sin(lean)-(reload?.07:0)-clamp((b.arsenal.switchUntil-b.arsenal.time)/.24,0,1)*.20;r.gun.position.z=-gunDY*Math.sin(lean)+gunDZ*Math.cos(lean)+r.recoil*.035;
   if(reload&&b.arsenal.reload?.variant){const side=b.arsenal.reload.variant===1?1:-1;
    r.gun.rotation.y+=side*Math.sin(Math.PI*reload)*.24;r.gun.rotation.z+=side*Math.sin(Math.PI*reload)*.28;}
   for(const arm of r.arms){const left=arm.side<0;let target=ikTarget.set(left?-.10:.02,-.045,left?(b.arsenal.selected===3?.012:-.09):.04).applyQuaternion(r.gun.quaternion).add(r.gun.position);if(reload&&left){target.set(-.04,-.25-Math.sin(reload*Math.PI)*.12,-.21);}if(knife){const t=attack?clamp((b.arsenal.time-attack.start)/attack.duration,0,1):0,w=Math.sin(t*Math.PI);target.set(arm.side*.25+(left?0:(attack?.combo===1?-1:1)*w*.28),-.15+(left?0:attack?.combo===2?w*.25:0),-.25-w*.18);}
    if(b.held||b.throwAction||time-b.antidoteAt<.6){const t=b.throwAction?clamp((time-b.throwAction.start)/.68,0,1):0,wind=Math.sin(Math.min(1,t/.35)*Math.PI*.5),follow=t>.35?Math.sin((t-.35)/.65*Math.PI):0;const inject=time-b.antidoteAt<.6?Math.sin(clamp((time-b.antidoteAt)/.6,0,1)*Math.PI):0;target.set(left?-.28:.30-inject*.24,left?-.28:.03+wind*.17-follow*.12-inject*.13,left?-.12:-.15+wind*.14-follow*.29-inject*.08);}
    if(!fighting&&!reload&&!knife){target.y+=Math.sin(r.phase+(left?Math.PI:0))*.025;target.z+=s>9?.06:0;}this.armIK(arm,target);if(knife)arm.wrist.rotation.set(.1,0,left?-.1:.1);else arm.wrist.quaternion.copy(q.copy(arm.shoulder.quaternion).multiply(arm.elbow.quaternion).invert()).multiply(r.gun.quaternion);
   }
   if(knife){if(r.gun.parent!==r.arms[1].hand)r.arms[1].hand.add(r.gun);r.gun.position.set(0,-.06,0);r.gun.rotation.set(-1.3,0,0);}else if(r.gun.parent!==r.chest)r.chest.add(r.gun);
   // Rotate only the displayed skeleton. The capsule and navigation keep moving.
   const hitAge=clamp(.25-b.hit,0,.25),kick=b.hit>0?Math.sin(hitAge*24)*Math.exp(-hitAge*14)*(b.hit/.25):0;
   const impactX=b.impactX||0,impactZ=b.impactZ||0,side=impactX*Math.cos(r.bodyYaw)-impactZ*Math.sin(r.bodyYaw),back=impactZ*Math.cos(r.bodyYaw)+impactX*Math.sin(r.bodyYaw);
   r.chest.rotation.z=-side*kick*.32;r.chest.rotation.x+=back*kick*.26;
   r.head.rotation.z=-side*kick*.48;r.neck.rotation.x=back*kick*.22;
   if(kick)for(const arm of r.arms){arm.shoulder.rotateZ(-kick*(side*.2+arm.side*.12));arm.shoulder.rotateX(back*kick*.22);}
   if(b.atomicDown){r.root.rotation.z=0;r.root.rotation.x=.10;r.root.position.y=y;r.pelvis.position.y=.53;r.abdomen.rotation.x=.20;r.chest.rotation.x=.03;r.head.rotation.x=.12;for(const l of r.legs){l.hip.rotation.x=.88;l.hip.rotation.z=l.side*.13;l.knee.rotation.x=-1.60;l.ankle.rotation.x=.15;}for(const arm of r.arms){arm.shoulder.rotation.set(.45,0,arm.side*.48);arm.elbow.rotation.set(-.55,0,0);}}else r.root.rotation.x=0;
   r.root.updateMatrixWorld(true);
   const variant=this.ranged[b.arsenal.selected-3];
   if(variant&&!b.atomicDown&&b.alive&&!b.held&&!b.throwAction&&time-b.antidoteAt>=.6){
    variant.setMatrixAt(variant.count++,r.gun.matrixWorld);
   }
  }
  for(const mesh of this.ranged){mesh.visible=mesh.count>0;if(mesh.visible)mesh.instanceMatrix.needsUpdate=true;}
  for(const batch of this.batches){batch.mesh.count=showPlayer?batch.parts.length:batch.botCount;
   if(this.labPool&&!showPlayer){
    // Slots are filled in order. Omit the unused tail from the GPU draw.
    const used=this.rigs.findIndex(r=>r.bot.dummy&&r.bot.designId===undefined);
    if(used>=0)batch.mesh.count=used*(batch.botCount/(this.rigs.length-1));
   }
   for(let i=0;i<batch.mesh.count;i++){const p=batch.parts[i];const b=p.bot;
    if(p.visorSlot!==undefined&&b.dummy&&p.visorSlot!==b.designId&&b.alive){
     p.visorSlot=b.designId;const slots=batch.mesh.geometry.attributes.visorSlot;slots.setX(i,b.designId);slots.needsUpdate=true;
    }
    const hidden=!b.alive||(p.weapon!==null&&(b.atomicDown||p.weapon!==b.arsenal.selected||b.held||b.throwAction||time-b.antidoteAt<.6));if(hidden)matrix.makeScale(0,0,0);else matrix.copy(p.bone.matrixWorld);batch.mesh.setMatrixAt(p.index,matrix);const flash=b.hit>0?2:time<b.spawnUntil?1:0;if(p.flash!==flash){p.flash=flash;color.setHex(p.color);if(flash)color.lerp(flash===2?hitColor:flashColor,flash===2?.83:.28);batch.mesh.setColorAt(p.index,color);batch.mesh.instanceColor.needsUpdate=true;}}batch.mesh.instanceMatrix.needsUpdate=true;}
 }
 dispose(){for(const mesh of this.ranged){mesh.removeFromParent();mesh.geometry.dispose();mesh.dispose();}this.rangedMaterial?.dispose();for(const b of this.batches){this.scene.remove(b.mesh);b.mesh.dispose();}this.boxGeometry.dispose();if(this.ownsAppearance){this.geometry.dispose();this.material.dispose();this.ledMaterial.dispose();this.visorAtlas.dispose();}}
}
