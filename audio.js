import {stopWeather} from './weather-audio.js';
import {atomicAlarm,atomicAlarmPhase,atomicFade,ALARM_SECONDS,ATOMIC_FLIGHT_START} from './nuclear.js';
import {createAudioBank,BANK_SECONDS} from './audio-bank.js';
// Original procedural sounds. Distance culling, priority stealing and bounded voices.
const PRESETS={
 'atomic-impact':['effects',2,55,.95,7],'atomic-roar':['effects',8.4,80,.70,6],'atomic-pulse':['effects',.48,90,.55,7],medal:['interface',.32,900,.28,4],chain:['interface',.20,700,.25,4],
 'ping-danger':['interface',.38,1950,.29,4],'airstrike-earned':['interface',.42,1400,.30,4],'airstrike-called':['interface',.35,950,.25,4],'airstrike-impact':['effects',1.9,75,.95,5],
 'rc-start':['interface',.22,1600,.22,3],'rc-earned':['interface',.35,1350,.26,4],'rc-lost':['interface',.32,500,.20,3],'rc-engine':['effects',.34,240,.10,1],
 'rocket-shot':['weapons',.45,680,.65,5],'rocket-explosion':['effects',1.5,85,.9,5],explosion:['effects',1.15,120,.8,5],glass:['effects',.52,2800,.48,4],gas:['effects',.72,1700,.32,3],throw:['weapons',.24,900,.23,2],'fire-loop':['effects',.62,480,.24,1],antidote:['interface',.27,1900,.24,3],casing:['weapons',.28,2600,.14,1],capture:['interface',.35,1100,.30,4],'zone-captured':['interface',.25,900,.22,3],'flag-taken':['interface',.24,1250,.23,3],'flag-return':['interface',.24,1500,.23,3],
 step:['steps',.16,190,.19,1],sprint:['steps',.18,130,.25,1],jump:['effects',.16,370,.14,2],land:['effects',.18,110,.36,2],slide:['effects',.38,850,.18,2],brake:['effects',.10,470,.12,1],
 pistol:['weapons',.21,1950,.39,4],sniper:['weapons',.69,920,.79,5],rifle:['weapons',.32,1700,.52,4],shotgun:['weapons',.52,700,.73,5],pump:['weapons',.14,780,.24,3],reload:['weapons',.22,2100,.15,2],shell:['weapons',.12,2600,.17,2],loaded:['weapons',.14,1150,.25,3],switch:['weapons',.10,1200,.13,2],swing:['weapons',.20,1600,.19,3],
 hit:['effects',.08,2800,.19,4],'shield-hit':['effects',.20,3100,.28,5],'health-hit':['effects',.16,160,.32,5],elimination:['effects',.24,220,.26,4],spawn:['interface',.25,820,.20,5],crate:['effects',.23,430,.20,2],supply:['interface',.21,1200,.25,3],healed:['interface',.24,1350,.18,3],'kill-confirmed':['interface',.22,1700,.22,3],'kill-denied':['interface',.22,650,.18,3],ping:['interface',.14,1500,.16,2],empty:['weapons',.07,2900,.12,2]
};
export class AudioFX{
 constructor(params){this.params=params;this.preferences={};this.ctx=null;this.voices=[];this.listener={x:0,y:0,z:0,yaw:0};this.maxVoices=14;this.lastStep=0;this.pending=[];}
 getContext(){
  if(!this.ctx){
   const Context=globalThis.AudioContext||globalThis.webkitAudioContext;
   if(Context){try{this.ctx=new Context();}catch{return null;}}
  }
  return this.ctx;
 }
 unlock(){
  const ctx=this.getContext();
  if(!ctx)return;
  if(!this.master){
   try{
    const n=ctx.sampleRate;this.noise=ctx.createBuffer(1,n,n);
    const data=this.noise.getChannelData(0);let last=0;
    for(let i=0;i<n;i++){last=(last+(Math.random()*2-1)*.2)/1.12;data[i]=last*3;}
    this.bank=createAudioBank(ctx);
    this.master=ctx.createGain();this.master.gain.value=.65;
   }catch{return;}
  }
  if(!this.worldConnected){this.master.connect(ctx.destination);this.worldConnected=true;}
  if(ctx.state!=='running')ctx.resume().catch(()=>{});
 }
 setListener(p,yaw){if(this.master)this.master.gain.value=this.params.sound?.65:0;Object.assign(this.listener,{x:p.x,y:p.y,z:p.z,yaw});if(this.ctx?.state==='running')for(let i=this.pending.length-1;i>=0;i--)if(this.pending[i].at<=this.ctx.currentTime){const e=this.pending.splice(i,1)[0];this.sound(e.kind,e.position,true);}}
 sound(kind,position=null,secondary=false,lowAmmo=0){if(kind==='shot')kind='rifle';const preset=PRESETS[kind];if(!preset||!this.params.sound||!this.worldConnected||this.ctx.state!=='running')return;const [category,baseDuration,freq,amp,priority]=preset,duration=BANK_SECONDS[kind]||baseDuration,volume=this.preferences['volume'+category[0].toUpperCase()+category.slice(1)]??.8;if(volume<=0)return;
  let gain=amp*volume,pan=0;if(position){const dx=position.x-this.listener.x,dz=position.z-this.listener.z,d=Math.hypot(dx,dz),max=['explosion','rocket-explosion','airstrike-impact'].includes(kind)?95:category==='weapons'?65:28;if(d>max)return;gain*=1/(1+d*d/80)*Math.max(0,1-d/max);pan=Math.max(-.92,Math.min(.92,(dx*Math.cos(this.listener.yaw)-dz*Math.sin(this.listener.yaw))/Math.max(2,d)));if(gain<.008)return;}
  if(this.voices.length>=this.maxVoices){const victim=this.voices.reduce((a,b)=>a.priority<b.priority?a:b);if(victim.priority>priority)return;try{victim.source.stop();victim.tone?.stop();}catch{}this.voices.splice(this.voices.indexOf(victim),1);}
  const ctx=this.ctx,t=ctx.currentTime,source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),envelope=ctx.createGain(),panner=ctx.createStereoPanner?ctx.createStereoPanner():ctx.createGain();const baked=this.bank[kind];source.buffer=baked||this.noise;source.playbackRate.value=kind==='atomic-pulse'?1-.085*(this.atomicStage||1):baked?.96+Math.random()*.08:category==='steps'?.85:1;
  if(lowAmmo)source.playbackRate.value*=1.045+.065*lowAmmo;
  filter.type=baked?'lowpass':category==='steps'||kind==='land'?'lowpass':'bandpass';filter.frequency.setValueAtTime(baked?16000:freq,t);filter.frequency.exponentialRampToValueAtTime(baked?9000-2400*lowAmmo:Math.max(60,freq*.35),t+duration);filter.Q.value=kind==='shield-hit'?5:.65;
  envelope.gain.setValueAtTime(.0001,t);envelope.gain.linearRampToValueAtTime(gain,t+.006);if(baked){envelope.gain.setValueAtTime(gain,t+Math.max(.008,duration-.025));envelope.gain.linearRampToValueAtTime(.0001,t+duration);}else envelope.gain.exponentialRampToValueAtTime(.0001,t+duration);if(panner.pan)panner.pan.value=pan;
  source.connect(filter);filter.connect(envelope);envelope.connect(panner);panner.connect(this.master);const voice={source,filter,envelope,panner,priority};this.voices.push(voice);
  if(!baked&&['ping-danger','airstrike-earned','airstrike-called','rc-start','rc-earned','rc-lost','shield-hit','spawn','supply','ping','elimination','capture','zone-captured','flag-taken','flag-return'].includes(kind)){const tone=ctx.createOscillator(),tg=ctx.createGain();tone.type=['spawn','supply','ping'].includes(kind)?'sine':'triangle';const hz=kind==='shotgun'?75:kind==='rifle'?130:kind==='elimination'?140:freq*.42;tone.frequency.setValueAtTime(hz,t);tone.frequency.exponentialRampToValueAtTime(kind==='spawn'||kind==='supply'?hz*1.6:hz*.45,t+duration);tg.gain.setValueAtTime(gain*.35,t);tg.gain.exponentialRampToValueAtTime(.0001,t+duration);tone.connect(tg);tg.connect(panner);tone.start(t);tone.stop(t+duration);voice.tone=tone;voice.tg=tg;}
  source.start(t,baked?0:Math.random()*.25);if(!secondary&&this.pending.length<24){const delay=kind==='rifle'?.09:kind==='pump'?.12:0;if(delay)this.pending.push({kind:'casing',at:t+delay,position:position?{...position}:null});}source.stop(t+duration);source.onended=()=>{const i=this.voices.indexOf(voice);if(i>=0)this.voices.splice(i,1);source.disconnect();filter.disconnect();envelope.disconnect();panner.disconnect();voice.tone?.disconnect();voice.tg?.disconnect();};
 }
 breathe(level,phase){
  if(!this.ctx||!this.worldConnected)return;
  if(!this.params.sound||!(this.preferences.volumeEffects??1))level=0;
  if(!level){
   if(this.breathVoice){const {source,gain,filter}=this.breathVoice;source.stop();source.disconnect();gain.disconnect();filter.disconnect();this.breathVoice=null;}
   return;
  }
  const ctx=this.ctx,t=ctx.currentTime;
  if(!this.breathVoice){
   const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
   source.buffer=this.noise;source.loop=true;filter.type='bandpass';filter.Q.value=.85;gain.gain.value=0;
   source.connect(filter);filter.connect(gain);gain.connect(this.master);source.start();
   this.breathVoice={source,filter,gain,next:0};
  }
  if(t<this.breathVoice.next)return;
  this.breathVoice.next=t+.045;
  const {filter,gain}=this.breathVoice,cycle=Math.cos(phase);
  filter.frequency.setTargetAtTime(cycle>0?970:620,t,.08);
  gain.gain.setTargetAtTime(level*(this.preferences.volumeEffects??.8)*Math.abs(cycle)**1.6*(cycle>0?.115:.17),t,.065);
 }
 ambient(){if(!this.worldConnected||!this.params.sound)return;const volume=this.preferences.volumeAmbient??.12;if(this.wind){this.wind.gain.gain.setTargetAtTime(volume*.035,this.ctx.currentTime,.2);return;}const source=this.ctx.createBufferSource(),filter=this.ctx.createBiquadFilter(),gain=this.ctx.createGain();source.buffer=this.noise;source.loop=true;filter.type='lowpass';filter.frequency.value=180;gain.gain.value=volume*.035;source.connect(filter);filter.connect(gain);gain.connect(this.master);source.start();this.wind={source,filter,gain};}
 motor(active,speed=0,turbo=false){if(!this.ctx||!this.master)return;const ctx=this.ctx,t=ctx.currentTime;if(active&&!this.engine){const gain=ctx.createGain(),filter=ctx.createBiquadFilter(),motor=ctx.createOscillator(),gear=ctx.createOscillator(),mix=ctx.createGain();filter.type='lowpass';filter.frequency.value=1800;gain.gain.value=0;motor.type='sawtooth';gear.type='sine';mix.gain.value=.22;motor.connect(filter);gear.connect(mix);mix.connect(filter);filter.connect(gain);gain.connect(this.master);motor.start();gear.start();this.engine={gain,filter,motor,gear,mix};}
  const e=this.engine;if(!e)return;const v=Math.min(1,speed/11.5),volume=(this.preferences.volumeEffects??.8)*(this.params.sound?1:0);e.gain.gain.setTargetAtTime(active?(0.025+.09*v)*volume:0,t,.055);e.motor.frequency.setTargetAtTime(95+v*260+(turbo?55:0),t,.065);e.gear.frequency.setTargetAtTime(340+v*820,t,.06);e.filter.frequency.setTargetAtTime(850+v*1850,t,.08);
 }
 aircraft(flight){if(!this.ctx||!this.master)return;const ctx=this.ctx,t=ctx.currentTime;
  if(flight&&!this.jet){const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain(),pan=ctx.createStereoPanner?ctx.createStereoPanner():ctx.createGain(),tone=ctx.createOscillator(),tg=ctx.createGain();source.buffer=this.noise;source.loop=true;filter.type='lowpass';gain.gain.value=0;tone.type='sawtooth';tg.gain.value=.16;source.connect(filter);tone.connect(tg);tg.connect(filter);filter.connect(gain);gain.connect(pan);pan.connect(this.master);source.start();tone.start();this.jet={source,filter,gain,pan,tone,tg};}
  const e=this.jet;if(!e)return;if(!flight){e.gain.gain.setTargetAtTime(0,t,.12);return;}const dx=flight.x-this.listener.x,dy=flight.y-this.listener.y,dz=flight.z-this.listener.z,d=Math.hypot(dx,dy,dz),radial=(flight.vx*dx+flight.vz*dz)/Math.max(1,d),doppler=Math.max(.8,Math.min(1.25,343/(343+radial*2))),volume=(this.preferences.volumeEffects??.8)*(this.params.sound?1:0);
  e.gain.gain.setTargetAtTime(.85*volume/(1+d*d/4800),t,.10);e.source.playbackRate.setTargetAtTime(doppler,t,.08);e.tone.frequency.setTargetAtTime(82*doppler,t,.08);e.filter.frequency.setTargetAtTime(1100*doppler,t,.10);if(e.pan.pan)e.pan.pan.setTargetAtTime(Math.max(-.9,Math.min(.9,(dx*Math.cos(this.listener.yaw)-dz*Math.sin(this.listener.yaw))/Math.max(1,d))),t,.09);
 }
 atomic(operation){if(!this.ctx||!this.master)return;const ctx=this.ctx,t=ctx.currentTime,active=operation?.active&&operation.age<ATOMIC_FLIGHT_START;
  if(active&&!this.atomicAlarm){const tone=ctx.createOscillator(),undertone=ctx.createOscillator(),filter=ctx.createBiquadFilter(),gain=ctx.createGain(),mix=ctx.createGain();tone.type='triangle';undertone.type='sine';filter.type='lowpass';filter.frequency.value=1600;mix.gain.value=.35;gain.gain.value=0;tone.connect(filter);undertone.connect(mix);mix.connect(filter);filter.connect(gain);gain.connect(this.master);tone.start();undertone.start();this.atomicAlarm={tone,undertone,filter,gain,mix};}
  const a=this.atomicAlarm;if(!a)return;const age=operation?.age||0,fade=active?atomicFade(age):0,volume=(this.preferences.volumeEffects??.8)*(this.params.sound?1:0),sweep=.5-.5*Math.cos(atomicAlarmPhase(age)*Math.PI),hz=(650+sweep*430)*(age>ALARM_SECONDS?.20+.80*fade:1);
  const envelope=active?atomicAlarm(age):0;
  if(envelope>0)a.gain.gain.setTargetAtTime(.19*volume*envelope,t,.012);
  else a.gain.gain.setValueAtTime(0,t);
  a.tone.frequency.setTargetAtTime(hz,t,.065);a.undertone.frequency.setTargetAtTime(hz*.5,t,.065);a.filter.frequency.setTargetAtTime(age>ALARM_SECONDS?250+fade*1350:1600,t,.1);
 }
 suspend(){
  this.breathe(0,0);stopWeather(this);
  this.atomic(null);this.aircraft(null);this.motor(false);this.pending.length=0;
  // Pause the world mix. Menu and presentation cues use a separate output
  // on this same context, so opening a menu cannot wake the wind or engines.
  if(this.worldConnected){this.master.disconnect();this.worldConnected=false;}
 }
}
