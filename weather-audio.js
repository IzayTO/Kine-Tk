// One continuous filtered rain source, plus short, distance-delayed thunder voices.
export function stopWeather(audio){
 const bus=audio.meteorology;
 if(!bus)return;
 for(const src of bus.sources){try{src.stop();}catch{}}
 bus.output.disconnect();audio.meteorology=null;
}
export function updateWeather(audio,w){
 if(!w||!audio.worldConnected||!audio.params.sound||!audio.ctx||audio.ctx.state!=='running'){stopWeather(audio);return;}
 if(audio.meteorology?.weather!==w)stopWeather(audio);
 const ctx=audio.ctx,t=ctx.currentTime;
 let bus=audio.meteorology;
 if(!bus){
  const output=ctx.createGain(),rain=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
  const n=Math.floor(ctx.sampleRate*2.7),buffer=ctx.createBuffer(1,n,ctx.sampleRate),data=buffer.getChannelData(0);
  for(let i=0;i<n;i++)data[i]=Math.random()*2-1;
  rain.buffer=buffer;rain.loop=true;filter.type='lowpass';filter.frequency.value=3600;
  gain.gain.value=.08;rain.connect(filter);filter.connect(gain);gain.connect(output);output.connect(audio.master);rain.start();
  bus=audio.meteorology={output,filter,gain,sources:new Set([rain]),weather:w,next:0,last:null};
 }
 if(t>=bus.next){
  bus.next=t+.12;const gust=.5+.3*Math.sin(w.clock*.69)+.2*Math.sin(w.clock*.23);
  const p=w.m.player.body,covered=w.roof(p.x,p.z)>p.y+p.height+.15;
  bus.output.gain.setTargetAtTime(audio.preferences.volumeWeather??.42,t,.08);
  bus.filter.frequency.setTargetAtTime((covered?1400:3400)+gust*1300,t,.3);
  bus.gain.gain.setTargetAtTime((w.storm?.18:.095)*(w.storm?.66+.72*gust:.75+.4*gust)*(covered?.55:1),t,.3);
 }
 const e=w.event;
 if(!e||bus.last===e)return;
 const p=audio.listener,dist=Math.hypot(e.x-p.x,e.z-p.z);
 const delay=e.kind==='strike'?.07+dist/310:Math.max(.12,.55+(1-e.strength)*1.8);
 if(w.clock<e.at+delay)return;
 bus.last=e;
 if(w.clock-e.at>delay+.6)return;
 const src=ctx.createBufferSource(),lp=ctx.createBiquadFilter(),env=ctx.createGain();
 const duration=1.5+e.strength*2,peak=(.34+e.strength*.46)/(1+dist*.008);
 src.buffer=audio.noise;src.loop=true;src.playbackRate.value=.65+e.strength*.33;
 lp.type='lowpass';lp.frequency.setValueAtTime(e.kind==='strike'?580:280,t);lp.frequency.exponentialRampToValueAtTime(90,t+duration);
 env.gain.setValueAtTime(.0001,t);env.gain.exponentialRampToValueAtTime(peak,t+(e.kind==='strike'?.032:.19));env.gain.exponentialRampToValueAtTime(peak*.31,t+.42);env.gain.exponentialRampToValueAtTime(peak*.52,t+.69);env.gain.exponentialRampToValueAtTime(.0001,t+duration);
 src.connect(lp);lp.connect(env);env.connect(bus.output);bus.sources.add(src);
 src.onended=()=>{bus.sources.delete(src);src.disconnect();lp.disconnect();env.disconnect();};
 src.start();src.stop(t+duration+.03);
}
