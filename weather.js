// Outdoor samples come from the same collision surfaces used by actors.
// The rain field reads a small height cache; puddles and strikes use exact surfaces.
import {randomStream} from './navigation.js';

const TAU=Math.PI*2;
const cap=x=>Math.max(0,Math.min(1,x));
export function deathPose(camera,a,time){
 const d=a.deathView;
 if(a.alive||!d)return false;
 if(d.eye===undefined)d.eye=Math.max(d.ground+.18,camera.position.y);
 const t=cap((time-a.deathTime)/.65),fall=cap(t/.78),land=cap((t-.78)/.22);
 const drop=fall*fall*(2-fall);
 const impact=Math.sin(land*Math.PI)*.058*(1-land);
 camera.position.set(a.body.x,d.eye+(.18+d.ground-d.eye)*drop+impact,a.body.z);
 camera.rotation.set(d.pitch*(1-drop)+.045*drop-.083*Math.sin(fall*Math.PI),d.yaw,
  d.side*(.21*drop+.06*Math.sin(fall*Math.PI)+impact*.8),'YXZ');
 camera.updateMatrixWorld(true);
 return true;
}
export class MatchWeather{
 constructor(m,rng=randomStream(Math.floor(Math.random()*0xffffffff))){
  this.m=m;this.rng=rng;this.storm=m.config.environment==='storm';
  this.clock=0;this.flash=0;this.event=null;this.next=2+rng()*6;
  this.groundChance=.18+rng()*.25;this.actorChance=.06+rng()*.11;
  this.width=m.level.width||96;this.depth=m.level.depth||96;this.cell=1.5;
  this.nx=Math.ceil(this.width/this.cell)+1;this.nz=Math.ceil(this.depth/this.cell)+1;
  this.heights=new Float32Array(this.nx*this.nz);
  for(let z=0;z<this.nz;z++)for(let x=0;x<this.nx;x++)
   this.heights[z*this.nx+x]=this.top(x*this.cell-this.width/2,z*this.cell-this.depth/2);
  this.sites=m.nav.nodes.filter(n=>n.y<1&&!n.low&&n.edges.length>=2&&this.clearGround(n));
  this.puddles=[];const count=Math.min(this.sites.length,this.storm?58:23);
  for(let i=0;i<count;i++){
   const p={};this.place(p);p.born=-10*i/count;this.puddles.push(p);
  }
 }
 top(x,z){return this.m.blood.surface(x,80,z,165)?.y??-80;}
 roof(x,z){
  const ix=Math.round((x+this.width/2)/this.cell),iz=Math.round((z+this.depth/2)/this.cell);
  if(ix<0||iz<0||ix>=this.nx||iz>=this.nz)return -80;
  return this.heights[iz*this.nx+ix];
 }
 clearGround(n,radius=1.8){
  if(this.storm&&(Math.abs(n.x)+radius>this.width/2||Math.abs(n.z)+radius>this.depth/2))return false;
  // Verify the footprint, including the diagonals around the largest puddle.
  for(let iz=-2;iz<=2;iz++)for(let ix=-2;ix<=2;ix++)
   if(Math.abs(this.top(n.x+ix*radius/2,n.z+iz*radius/2)-n.y)>.055)return false;
  return true;
 }
 place(p){
  const r=this.rng,sites=this.sites;
  let n;
  for(let i=0;i<12;i++){
   n=sites[Math.floor(r()*sites.length)];
   if(!this.puddles.some(other=>other!==p&&Math.hypot(other.x-n.x,other.z-n.z)<4))break;
  }
  // Nearby lobes share the same outdoor footprint check as isolated pools.
  if(this.storm&&this.puddles.length&&r()<.34){
   const near=this.puddles[Math.floor(r()*this.puddles.length)],angle=r()*TAU;
   const next={x:near.x+Math.cos(angle)*near.rx*.85,z:near.z+Math.sin(angle)*near.rz*.85,y:near.y-.032};
   if(this.clearGround(next))n=next;
  }
  let rx=.55+r()*1.1,rz=.3+r()*.7;
  if(this.storm){const size=1.35+r()**2*3.2;if(this.clearGround(n,size)){rx=size;rz=size*(.44+r()*.51);}}
  Object.assign(p,{x:n.x,y:n.y+.032,z:n.z,rx,rz,angle:r()*TAU,born:this.clock});
 }
 exposed(a){const p=a.body;return this.top(p.x,p.z)<=p.y+p.height+.05;}
 discharge(){
  const r=this.rng,m=this.m,v=r();
  let kind=v<this.groundChance?'strike':v<.88?'sheet':'rumble';
  let site=this.sites[Math.floor(r()*this.sites.length)];
  if(kind==='strike'&&!m.staging&&r()<this.actorChance){
   const open=m.actors.filter(a=>a.alive&&this.exposed(a));
   if(open.length){const a=open[Math.floor(r()*open.length)];site=a.body;}
  }
  if(!site){kind='sheet';site=m.player.body;}
  const x=site.x,z=site.z,y=this.top(x,z);
  const e=this.event={kind,x,y,z,at:this.clock,strength:.73+r()*1.08,seed:Math.floor(r()*0xffffffff),
   second:.09+r()*.18,echo:r()<.76?.25+r()*.63:0,tail:r()<.39?.36+r()*.19:0,angle:r()*TAU};
  if(kind==='strike'&&!m.staging&&!m.nuclear.restricted){
   for(const a of m.actors)if(a.alive&&Math.hypot(a.body.x-x,a.body.z-z)<1.15&&this.exposed(a))
    m.damage(a,a.health+a.shield,a,'lightning',{self:true,position:e});
  }
  this.next=this.clock+1.05+r()*2.95+(r()<.23?3+r()*4:0);
 }
 step(dt){
  this.clock+=dt;
  for(const p of this.puddles)if(this.clock-p.born>=10)this.place(p);
  if(!this.storm)return;
  if(this.clock>=this.next)this.discharge();
  const e=this.event,age=e?this.clock-e.at:0;
  this.flash=!e||e.kind==='rumble'?0:e.strength*(Math.exp(-age*16)+(age>=e.second?e.echo*Math.exp(-(age-e.second)*20):0)+(e.tail&&age>=e.tail?.23*Math.exp(-(age-e.tail)*24):0));
  for(const b of this.m.bots)if(b.alive&&this.clock>=b.lampCheck){
   b.lampCheck=this.clock+3+this.rng()*8;
   b.lampOn=this.rng()<(b.target?.alive ? .40 : this.flash>.2 ? .30 : .68);
  }
 }
}
