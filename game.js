import {MovementFeedback} from './movement-feedback.js';
import {updateWeather} from './weather-audio.js';
import {nextOpticMark} from './sniper-optic.js';
import {SquadPresentation} from './squad-presentation.js';
import {MatchEnding} from './match-verdict.js';
import {OperationUI,medalIcon} from './operation-ui.js';
import {SupportUI} from './support-ui.js';
import {GameInterface,quickConfig} from './interface.js';
import {createAirport} from './airport.js';
import {configurationSnapshot,parseConfiguration,downloadConfiguration} from './config-io.js';
import {DEFAULTS,Player,CollisionWorld,FixedClock,clamp} from './physics.js';
import {createLevel} from './level.js';
import {V3World} from './world-v3.js';
import {Match,MATCH_DEFAULTS} from './match.js';
import {Arsenal} from './combat.js';
import {HUDEditor,Minimap,Reticle} from './hud.js';
import {loadPreferences,savePreferences,assistDelta} from './preferences.js';
import {setupV2Settings} from './settings-v2.js';
import {refineLevel} from './refinements.js';
import {Input} from './input.js';
import {AudioFX} from './audio.js';
import {InterfaceAudio} from './interface-audio.js';
import {AimSupport} from './aim-support.js';
import {CombatUI} from './combat-ui.js';
import {FieldHUD} from './field-hud.js';

const $=id=>document.getElementById(id),canvas=$('game');
const settingsKey='kinetic-fps-settings-v1';
const controls=[
 ['walkSpeed','Velocidad al caminar',1,7,0.1,'m/s'],['runSpeed','Carrera normal',4,10,0.1,'m/s'],
 ['sprintSpeed','Velocidad de sprint',8,16,0.1,'m/s'],['acceleration','Aceleración',15,85,1,'m/s²'],
 ['friction','Fricción / frenado',2,15,0.1,'s⁻¹'],['jumpSpeed','Impulso de salto',4,12,0.1,'m/s'],
 ['gravity','Gravedad',12,38,0.5,'m/s²'],['slideBoost','Impulso del deslizamiento',0,5,0.1,'m/s'],
 ['slideDuration','Duración máxima del slide',0.4,2.4,0.05,'s'],['slideDrag','Desaceleración del slide',1,10,0.1,'m/s²'],
 ['airControl','Control aéreo',0,0.8,0.01,'×'],['sensitivity','Sensibilidad',0.25,2.5,0.05,'×'],
 ['hFov','Campo de visión horizontal',75,120,1,'°'],['adsFov','Campo de visión al apuntar · menos = más zoom',35,100,1,'°'],['cameraMotion','Movimiento de cámara',0,4,0.05,'×'],
 ['recoil','Retroceso visual',0,1.5,0.05,'×'],['resolution','Escala de resolución',0.55,1.25,0.05,'×']
];
const params={...DEFAULTS};
try{
  const saved=JSON.parse(localStorage.getItem(settingsKey)||'null');
  if(saved){for(const [key,,min,max]of controls)if(Number.isFinite(saved[key]))params[key]=clamp(saved[key],min,max);
    for(const key of ['autoSprint','autoResolution','contextualSlide','sound'])if(typeof saved[key]==='boolean')params[key]=saved[key];}
}catch{}
const saveSettings=()=>{try{localStorage.setItem(settingsKey,JSON.stringify(params));}catch{}};
let playing=false,started=false,view,input,player,level,clock,frame=0,lastTime=0;
let fps=60,frameCount=0,frameSum=0,hudTime=0,hitTimer=0,hits=0,shots=0,playTime=0,footDistance=0,autoTime=0;
const audio=new AudioFX(params),preferences=loadPreferences(),arsenal=new Arsenal();
const motion=new MovementFeedback();
const interfaceAudio=new InterfaceAudio(audio);
// Explicit diagnostic mode does not pretend to render a game. Normal startup always requires WebGL.
const diagnostic=new URLSearchParams(location.search).has('qa');
let presentation,visorEditor,charmEditor,editor,minimap,reticle,refreshV2,assistCache=null,assistTime=0,match,aimSupport,combatUI,fieldHUD,gameUI,supportUI,operationUI;
let matchConfig={...MATCH_DEFAULTS};try{const saved=JSON.parse(localStorage.getItem('kinetic-match-v3'));if(saved)Object.assign(matchConfig,saved);}catch{}
audio.preferences=preferences;arsenal.autoReload=preferences.autoReload;
const events=[],metrics={physicsMS:0,renderMS:0,hudMS:0,minimapMS:0,physicsSteps:0};

function toast(message){$('toast').textContent=message;$('toast').style.opacity='1';clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').style.opacity='0',2200);}
function tab(name){for(const button of document.querySelectorAll('[data-tab]'))button.classList.toggle('active',button.dataset.tab===name);for(const id of ['settings','map','controls','reticle','match','audio','personalization'])$('tab-'+id).hidden=id!==name;if(name==='map')drawMap($('pause-map'),true);}
function pause(settings=false){
  if(presentation?.active||!$('match-result').hidden||visorEditor?.opened||charmEditor?.opened||$('pixel-page').open||match?.nuclear.impacted)return;
  if(supportUI?.opened){supportUI.close();return;}
  if(editor?.editing){editor.close(false);return;}if(!started){openOptions();return;}playing=false;input.active=false;input.clear();clock.reset();audio.suspend();
  $('resume').hidden=false;$('pause').hidden=false;$('touch-controls').hidden=true;$('hud').hidden=true;
  if(document.pointerLockElement)document.exitPointerLock();if(settings)tab('settings');
}
async function start(){
  if(!view||editor?.editing||presentation?.active)return;
  if((!started||match.ended)&&!match.running)beginSimulation();
  audio.unlock();audio.ambient();
  if(!input.touchMode&&!diagnostic){
    try{
      const lock=canvas.requestPointerLock();if(lock&&typeof lock.then==='function')await lock;
    }catch{
      if(!started)$('start-help').textContent='Haz clic de nuevo para capturar el cursor. Abre la página directamente, fuera de visores incrustados.';
      else document.querySelector('.settings-note').textContent='Vuelve a pulsar CONTINUAR para capturar el cursor.';
      return;
    }
  }
  gameUI.releaseCapture();$('deployment-curtain').hidden=false;clearTimeout(start.curtain);start.curtain=setTimeout(()=>$('deployment-curtain').hidden=true,700);
  playing=true;started=true;input.active=true;input.clear();clock.reset();lastTime=performance.now();frameCount=0;frameSum=0;autoTime=0;
  $('welcome').hidden=true;$('pause').hidden=true;$('match-result').hidden=true;$('hud').hidden=false;$('touch-controls').hidden=!input.touchMode;
  // Fullscreen is optional. Safari can play directly in the normal viewport.
  if(!diagnostic&&input.touchMode){
    try{
      // Fullscreen the host so the landscape frame keeps its orientation and touch coordinates.
      const host=window.frameElement?.id==='game-frame'?parent.document:document;
      const installed=host.defaultView.navigator.standalone||host.defaultView.matchMedia('(display-mode: standalone)').matches;
      if(!installed&&!host.fullscreenElement)await host.documentElement.requestFullscreen?.();
    }catch{}
  }
}
function reset(){if(match?.staging||match?.nuclear.restricted)return;player.reset();input.clear();input.yaw=level.spawn.yaw;input.pitch=0;view.eye=1.67;view.landing=0;view.recoil=0;clock.reset();toast('Punto de inicio restablecido');}
function drawMap(container,withPlayer){
  if(!level)return;let shapes='';
  for(const v of level.visuals){
    if(v.id==='ground'||v.id==='route'||v.id.includes('lip')||v.id.includes('fascia')||v.id.includes('trim')||v.id.includes('rib'))continue;
    const fill=['teal','coral','yellow'].includes(v.mat)?({teal:'#8299b5',coral:'#b56f59',yellow:'#bdab76'}[v.mat]):v.mat==='asphalt'?'#2d3949':'#536377';
    if(v.type==='box')shapes+=`<rect x="${v.x-v.w/2}" y="${v.z-v.d/2}" width="${v.w}" height="${v.d}" fill="${fill}" stroke="#a8b8cc" stroke-opacity=".2" stroke-width=".12" transform="rotate(${v.angle*180/Math.PI} ${v.x} ${v.z})"/>`;
    else if(v.poly)shapes+=`<polygon points="${v.poly.map(p=>p.join(',')).join(' ')}" fill="${fill}" stroke="#becbdc" stroke-opacity=".35" stroke-width=".2"/>`;
  }
  const path=level.id==='airport'?'M-42 42 L-40 28 L-40 -26 L-24 -26 L-24 -12 L-14 -12 L-14 -18 L36 -18 L36 -40 L57 -40 L57 44 L20 44 L20 24 L-5 24 L-5 40 L-42 42':'M0 39 L-3 23 L-3 9 L-3 -8 L25 -8 L25 2 L14 2 L14 18 L14 30 L43 30 L43 -19 L11 -19 L11 -35 L-17 -35 L-17 -21 L-34 -21 L-34 -12 L-29 -10 L-16 -10 L-16 20 L-3 20 L0 39';
  const x=withPlayer?player.x:level.spawn.x,z=withPlayer?player.z:level.spawn.z,yaw=withPlayer?input.yaw:0;
  container.innerHTML=`<svg viewBox="${-(Math.max(level.width,level.depth)+10)/2} ${-(Math.max(level.width,level.depth)+10)/2} ${Math.max(level.width,level.depth)+10} ${Math.max(level.width,level.depth)+10}" role="img" aria-label="Plano de ${level.name}"><defs><pattern id="grid-${withPlayer?'p':'w'}" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M5 0H0V5" fill="none" stroke="#a6b9d0" stroke-opacity=".12" stroke-width=".15"/></pattern></defs><rect x="-50" y="-50" width="100" height="100" fill="url(#grid-${withPlayer?'p':'w'})"/>${shapes}<path d="${path}" fill="none" stroke="#becddf" stroke-width=".65" stroke-dasharray="1.8 1.4" opacity=".8"/>${level.zones.map(v=>[v.x,v.z,v.name.slice(0,2)]).map(([a,b,t])=>`<circle cx="${a}" cy="${b}" r="3.2" fill="#24354c"/><text x="${a}" y="${b+1.1}" text-anchor="middle" font-family="Arial" font-size="3" fill="#dce4ef">${t}</text>`).join('')}<g transform="translate(${x} ${z}) rotate(${-yaw*180/Math.PI})"><circle r="3.4" fill="#b7c6da" fill-opacity=".15"/><path d="M0 -2.8L1.8 2L0 1L-1.8 2Z" fill="#e5ecf4"/></g></svg>`;
}
function setupSettings(){
  const sections={};for(const [id,title]of [['camera','01 / Cámara y respuesta'],['movement','02 / Movimiento'],['performance','03 / Rendimiento']]){const section=document.createElement('section');section.className='settings-group';section.innerHTML='<h3 class="section-label">'+title+'</h3><div class="settings-grid"></div>';$('sliders').append(section);sections[id]=section.lastElementChild;}
  for(const [key,title,min,max,step,unit]of controls){
    const wrap=document.createElement('div');wrap.className='setting';
    wrap.innerHTML=`<label for="setting-${key}">${title}<output id="value-${key}" for="setting-${key}"></output></label><input id="setting-${key}" type="range" min="${min}" max="${max}" step="${step}" value="${params[key]}">`;
    sections[['sensitivity','hFov','adsFov','cameraMotion','recoil'].includes(key)?'camera':key==='resolution'?'performance':'movement'].append(wrap);
    const el=$('setting-'+key);el.addEventListener('input',()=>{params[key]=Number(el.value);refreshSettings();saveSettings();if(key==='resolution')resizeGame(true);});
  }
  for(const key of ['autoSprint','autoResolution','contextualSlide','sound'])$(key).addEventListener('change',()=>{params[key]=$(key).checked;if(key==='autoResolution'&&!params[key]){view.dynamicScale=1;resizeGame(true);}saveSettings();});
  $('defaults').addEventListener('click',()=>{Object.assign(params,DEFAULTS);view.dynamicScale=1;refreshSettings();resizeGame(true);saveSettings();});
  refreshSettings();
}
function resizeGame(force=false){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(view&&w>0&&h>0)view.resize(w,h,force);
}
function refreshSettings(){
  for(const [key,,,max,step,unit]of controls){$('setting-'+key).value=params[key];$('value-'+key).textContent=(step>=1?params[key].toFixed(0):params[key].toFixed(step===0.01||step===0.05?2:1))+' '+unit;}
  $('value-adsFov').textContent=params.adsFov.toFixed(0)+'° · '+(Math.tan(params.hFov*Math.PI/360)/Math.tan(Math.min(params.hFov,params.adsFov)*Math.PI/360)).toFixed(2)+'×';
  for(const key of ['autoSprint','autoResolution','contextualSlide','sound'])$(key).checked=params[key];
}
function tick(now){
  frame=requestAnimationFrame(tick);const rawDt=Math.max(0,(now-lastTime)/1000||0),dt=Math.min(rawDt,0.1);lastTime=now;
  if(presentation?.active){presentation.frame(now);return;}
  if(visorEditor?.opened||charmEditor?.opened||$('pixel-page').open||!$('match-result').hidden)return;
  let alpha=1;
  if(playing){
    const physicsStart=performance.now();let steps=0;
    playTime+=dt;input.speed=player.speed;input.airborne=!player.grounded;
    alpha=clock.advance(dt,h=>{
      if(match.ended)return;
      input.remoteMode=match.remote.engaged;input.throwableMode=!!match.player.held&&match.player.held!=='rocket';input.actionADS=(arsenal.selected!==0||match.player.held==='rocket')&&!input.throwableMode;
      const wasSlide=player.sliding,wasSpeed=player.speed,sample=supportUI.opened?{x:0,z:0,yaw:input.yaw,pitch:input.pitch,actions:[],fire:false,aim:false}:input.sample(true);match.nuclear.filterInput(sample);
      if(match.nuclear.impacted){match.player.yaw=input.yaw;match.player.pitch=input.pitch;match.step(h);steps++;return;}
      if(match.staging){if(match.weather?.storm&&sample.actions?.includes('flashlight'))match.player.lampOn=!match.player.lampOn;match.player.yaw=input.yaw;match.player.pitch=input.pitch;player.previous={x:player.x,y:player.y,z:player.z};match.step(h);if(!match.staging){input.clear();footDistance=0;}steps++;return;}
      const aimOrigin={x:player.x,y:player.y+view.eye,z:player.z};
      [input.yaw,input.pitch]=aimSupport.track(h,aimOrigin,input.yaw,input.pitch,sample.aim&&!match.nuclear.restricted&&!match.remote.engaged&&!match.player.held&&!match.player.throwAction&&arsenal.selected!==0&&!arsenal.reload,input.touchMode||preferences.assistMouse);
      sample.yaw=input.yaw;sample.pitch=input.pitch;
      if(!match.remote.engaged){match.player.yaw=input.yaw;match.player.pitch=input.pitch;}
      if(match.player.alive)player.step(h,match.remote.engaged?{yaw:match.player.yaw}:sample);steps++;
      for(const action of (match.player.alive&&!match.remote.engaged?sample.actions:[])){
        if(match.config.mode==='lab'&&(action==='dummy-prev'||action==='dummy-next')){
         match.dummyDesign=1+(match.dummyDesign-1+(action==='dummy-next'?1:19))%20;
         $('dummy-design').value=String(match.dummyDesign);
        }
        else if(action==='flashlight'&&match.weather?.storm&&match.player.alive)match.player.lampOn=!match.player.lampOn;
        else if(action==='thermal'&&arsenal.selected===1&&!match.player.held){view.thermal.enabled=!view.thermal.enabled;document.querySelector('.thermal-button').setAttribute('aria-pressed',String(view.thermal.enabled));}
        else if(action==='inspect'){view.weaponFX.inspect();}
        else if(action==='atomic'){if(!match.nuclear.activate())toast('Requiere 41 bajas y usar RC, apoyo aéreo y R-12');sample.fire=sample.fireStart=false;}
        else if(action==='airstrike'){if(!supportUI.open())toast(match.support.flight?'Apoyo aéreo ya en curso':'Consigue 20 bajas para desbloquear apoyo aéreo');sample.fire=sample.fireStart=sample.aim=false;sample.x=sample.z=0;sample.fireRelease=null;if(supportUI.opened)break;}
        else if(action==='rc'){if(match.remote.deploy(input.yaw,input.pitch)){gameUI.prepareRemote();input.clear();input.remoteMode=true;input.pitch=match.remote.pitch;sample.pitch=input.pitch;sample.fire=sample.fireStart=false;sample.jump=false;}else toast(match.player.rcCharges?'Busca espacio en el suelo para desplegar el RC':'Consigue 10 bajas para desbloquear un RC');}
        else if(action==='scope-zoom'){if(arsenal.selected===4&&sample.aim&&!match.player.held&&!arsenal.reload)view.scopeMark=nextOpticMark(view.scopeMark??1.2);}
        else if(action.startsWith('slot')){if(match.player.throwAction)continue;match.player.held=null;input.throwableMode=false;match.supplies.cancel(match.player);if(arsenal.select(+action.slice(4)))audio.sound('switch');}
        else if(action.startsWith('equip-')){if(match.ordnance.select(match.player,action.slice(6))){input.aimToggle=false;input.aim=false;input.throwableMode=match.player.held!=='rocket';input.throwArmed=false;input.releaseQueued=null;audio.sound('switch');}}
        else if(action==='antidote'){if(!match.ordnance.antidote(match.player))toast('Sin intoxicación o sin antídotos');}
        else if(action==='reload'){if(match.player.throwAction)continue;match.player.held=null;input.throwableMode=false;match.supplies.cancel(match.player);if(arsenal.requestReload())audio.sound('reload');}
        else if(action==='bandage'||action==='mini'){if(!match.supplies.request(match.player,action))toast(match.player.consuming?'Ya estás usando un consumible':arsenal.reload?'Termina la recarga primero':'No necesitas ese consumible o no tienes unidades');}
        else if(action==='autofire'){preferences.autoFire=!preferences.autoFire;aimSupport.fireId=null;savePreferences(preferences);interfaceAudio.play('tap');toast('Autodisparo ADS '+(preferences.autoFire?'activado':'desactivado'));}
        else if(action==='mode'){arsenal.toggleMode();interfaceAudio.play('tap');}
        else if(action==='assist'){preferences.assist=!preferences.assist;savePreferences(preferences);refreshV2();interfaceAudio.play('tap');}
        else if(action==='ping')events.push({type:'ping'});
      }
      const remote=match.remote.engaged;if(remote)match.remote.control(sample);
      if(match.player.alive&&!match.nuclear.restricted){
        const manual=!remote&&(sample.fire||sample.fireStart);if(manual)match.supplies.cancel(match.player);
        if(!remote)combatUI.step(h,sample);
        aimOrigin.x=player.x;aimOrigin.y=player.y+view.eye;aimOrigin.z=player.z;
        const ray={x:-Math.sin(input.yaw)*Math.cos(input.pitch),y:Math.sin(input.pitch),z:-Math.cos(input.yaw)*Math.cos(input.pitch)};
        // The optical reticle represents the camera ray, including its small pose offsets.
        const throughScope=view.scoped&&arsenal.selected===4&&sample.aim;
        const autoOrigin=throughScope?view.camera.position:aimOrigin;
        const autoRay=throughScope?view.camera.getWorldDirection(view.dir):ray;
        const automatic=!remote&&!match.player.held&&!match.player.throwAction&&!manual&&!!aimSupport.autoTarget(autoOrigin,autoRay,sample.aim&&view.aim>.65);
        if(automatic){sample.fire=true;if(arsenal.triggerMode==='semi'&&arsenal.time+h>=arsenal.slots[arsenal.selected].ready)sample.fireStart=true;}
        const throwing=!!match.player.held||!!match.player.throwAction;
        if(!remote&&match.player.held==='rocket'&&sample.fireStart)match.ordnance.trigger(match.player,input.yaw,input.pitch);
        if(!remote&&throwing&&match.player.held!=='rocket'&&sample.fireRelease)match.ordnance.trigger(match.player,sample.fireRelease.yaw,sample.fireRelease.pitch);
        match.player.throwPrevious=sample.fire;input.throwableMode=!!match.player.held&&match.player.held!=='rocket';
        if(remote||supportUI.opened||throwing||match.player.consuming||match.player.opening){sample.fire=false;sample.fireStart=false;}
        arsenal.step(h,sample,{busy:remote||supportUI.opened||throwing||!!match.player.consuming||!!match.player.opening,speed:player.speed,grounded:player.grounded,aim:sample.aim&&arsenal.selected!==0},e=>{
          if(automatic&&e.type==='shot'){const result=view.fire(e,autoOrigin,autoRay);shots++;registerHits(result);}else events.push(e);
        });
      }
      match.step(h);if(remote&&!match.remote.engaged){input.clear();input.yaw=match.remote.savedYaw;input.pitch=match.remote.savedPitch;input.remoteMode=false;}
      if(match.player.alive&&!remote){if(player.jumpEvent){view.onJump();audio.sound('jump');}if(player.landEvent){view.onLand(player.landImpact);if(player.landImpact>4){audio.sound('land');match.hear(match.player,15,'land');}}
      if(!wasSlide&&player.sliding)audio.sound('slide');if(wasSpeed>6&&player.speed<wasSpeed-2&&player.grounded)audio.sound('brake');
      if(player.grounded&&!player.sliding&&player.speed>1.5){footDistance+=player.speed*h;if(footDistance>2.6){footDistance=0;audio.sound(player.speed>9?'sprint':'step');if(player.speed>9)match.hear(match.player,13,'sprint');}}}
    });
    metrics.physicsMS=performance.now()-physicsStart;metrics.physicsSteps=steps;
    audio.setListener(match.remote.engaged?match.remote.body:player,input.yaw);updateWeather(audio,match.weather);audio.motor(match.remote.ready,match.remote.body.speed,match.remote.command.sprint);audio.aircraft(match.support.flight);const sampled=match.staging?{yaw:input.yaw,pitch:input.pitch,x:0,z:0,aim:false,fire:false}:input.sample(false);match.nuclear.filterInput(sampled);
    motion.step(dt,player,params,match.player.alive&&!match.staging&&!match.remote.engaged&&!match.nuclear.restricted&&!match.ended);
    view.breathBob=motion.bob;audio.breathe(motion.breath,motion.phase);
    const fringe=$('speed-fringe'),opacity=(motion.lines*.40).toFixed(2);
    if(fringe.dataset.level!==opacity){fringe.dataset.level=opacity;fringe.style.opacity=opacity;}
    fringe.classList.toggle('rushing',motion.lines>0);
    view.update(dt,player,sampled,alpha,arsenal);
    $('prop-haze').style.opacity=match.player.alive&&match.reactive.blocksSight(view.camera.position)?'.985':'0';
    const scoped=view.scoped&&!supportUI.opened&&!editor.editing;
    $('optic-mask').hidden=$('optic-step').hidden=!scoped;
    $('hud').classList.toggle('scoped',scoped);
    if(scoped)$('optic-step').textContent=(view.scopeMark??1.2)+'×';
    input.opticSensitivity=scoped?1/view.camera.zoom:1;
    for(const event of events){
      if(event.type==='ping'){if(view.placePing()){const enemy=match.lineTarget(match.player,view.camera.position,view.dir,150).actor,p=enemy&&match.enemy(match.player,enemy)?{x:enemy.body.x,y:enemy.body.y+enemy.body.height+.15,z:enemy.body.z}:view.pingPosition;match.support.playerPing(p,performance.now()/1000);view.pingMesh.visible=false;}else toast('No hay una superficie válida en esa dirección');continue;}
      if(event.type==='empty'){toast('Sin munición · Recarga');continue;}
      if(event.type==='loaded'||event.type==='shell'||event.type==='reload'||event.type==='pump'){audio.sound(event.type);continue;}
      if(event.type==='swing'){audio.sound('swing');continue;}
      const result=event.type==='shot'?view.fire(event):event.type==='melee'?view.melee():[];
      if(event.type==='shot'){shots++;}
      registerHits(result);
    }events.length=0;
    processMatchEvents();
    if(presentation.active)return;

    if(match.config.quality==='adaptive')match.qualityScale=fps<46?1.5:1;
    assistTime+=dt;if(assistTime>=.08){assistTime=0;assistCache=preferences.assist?view.assistTarget(input.yaw,input.pitch,preferences):null;}
    reticle.update(match.player.held?0:arsenal.spread({speed:player.speed,grounded:player.grounded,aim:sampled.aim}),view.camera.fov,innerHeight,match.player.held?null:arsenal.weapon.id);
    $('reticle').classList.toggle('aim',sampled.aim);input.lookDX=0;input.lookDY=0;
    hitTimer=Math.max(0,hitTimer-dt);$('hitmarker').style.opacity=hitTimer>0?'1':'0';
    $('chain-hint').style.opacity=playTime>18?'0':'1';
  }else if(!started&&!editor?.editing){
    view.update(dt,player,{yaw:0,pitch:0.01,x:0},1);
  }
  combatUI.frame(dt,editor.editing);fieldHUD.frame(dt,editor.editing);gameUI.frame(dt,editor.editing,playing);supportUI.frame(dt,editor.editing,playing);operationUI.frame(dt,editor.editing,playing);audio.atomic(playing?match.nuclear:null);minimap.updateRadar(match,player,input.yaw,preferences.mapRotate,dt);
  // Reused squad labels are projected every frame by SupportUI.
  // Render while paused at 30 Hz, reducing battery use without hiding the environment.
  if(!editor.editing&&(playing||frameCount%2===0)){const renderStart=performance.now();view.render();metrics.renderMS=diagnostic?0:performance.now()-renderStart;}
  frameCount++;frameSum+=rawDt;hudTime+=dt;if(playing)autoTime+=dt;
  if(frameSum>=0.5){fps=frameCount/frameSum;frameCount=0;frameSum=0;}
  if(hudTime>=0.12){
    const hudStart=performance.now();hudTime=0;
    const zone=level.zones.find(z=>Math.abs(player.x-z.x)<z.w/2&&Math.abs(player.z-z.z)<z.d/2);$('zone').textContent=zone?.name||'ENLACE EXTERIOR';
    minimap.update(now/1000,player,input.yaw,null,preferences.mapRotate);metrics.minimapMS=minimap.ms;document.querySelector('#minimap>span').textContent=preferences.mapRotate?'RUMBO / 09':'N ↑ / 09';
    $('ammo').textContent=arsenal.selected===0?'—':arsenal.ammo;$('weapon-name').textContent=arsenal.weapon.name;
    const triggerLabel=arsenal.triggerMode?.toUpperCase();
    $('fire-mode').textContent=triggerLabel||(arsenal.selected===2?(arsenal.shotgunMode==='pump'?'CORREDERA':'TÁCTICO'):arsenal.selected===4?'CERROJO':'CUCHILLO');
    $('ammo-status').textContent=arsenal.reload?'RECARGANDO':arsenal.selected===0?'AGARRE INVERTIDO':'/ '+arsenal.weapon.capacity+' · RESERVA '+(arsenal.reserve===Infinity?'∞':arsenal.reserve);
    $('reload-progress').style.width=(arsenal.reloadProgress*100)+'%';
    document.querySelectorAll('#weapon-slots button').forEach(b=>b.classList.toggle('selected',!match.player.held&&+b.dataset.action.slice(4)===arsenal.selected));
    document.querySelector('.assist-button').classList.toggle('selected',preferences.assist);
    document.querySelector('.mode-button').classList.toggle('selected',arsenal.triggerMode==='semi');
    document.querySelector('.mode-button small').textContent=triggerLabel||(arsenal.selected===2?(arsenal.shotgunMode==='pump'?'BOMBA':'TÁCTICO'):arsenal.selected===4?'CERROJO':'FILO');
    updateMatchHUD();fieldHUD.refresh();
    document.body.classList.toggle('rifle-equipped',arsenal.selected===1&&!match.player.held&&match.player.alive);
    if(match.weather?.storm)document.querySelector('.lamp-button').setAttribute('aria-pressed',String(match.player.lampOn));
    metrics.hudMS=performance.now()-hudStart;
    $('render-stats').textContent=`120 Hz · ${view.stats.calls} llamadas · ${Math.round(view.stats.triangles/1000)}k triángulos · ${Math.round(view.scale*100)}% píxel CSS · CPU física ${metrics.physicsMS.toFixed(2)} ms · envío render ${metrics.renderMS.toFixed(2)} ms · HUD ${metrics.hudMS.toFixed(2)} ms${diagnostic?' · QA SIN 3D':''}`;
  }
  if(autoTime>3&&playing&&params.autoResolution&&!diagnostic){autoTime=0;
    const next=fps<49?Math.max(0.62,view.dynamicScale-0.08):fps>58?Math.min(1,view.dynamicScale+0.035):view.dynamicScale;
    if(next!==view.dynamicScale){view.dynamicScale=next;resizeGame(true);}
  }
}
function makeLevel(id){return id==='airport'?createAirport():refineLevel(createLevel());}
function updateMapIdentity(){document.querySelector('.location b').textContent=level.name;document.querySelector('.map-caption>b').textContent=level.name;document.querySelector('.map-caption>span').textContent=level.id==='airport'?'TERMINAL / PLATAFORMA / CARGA':'COMPLEJO DE MANTENIMIENTO';document.querySelector('.intro-stats b').textContent=level.width+' × '+level.depth;document.querySelector('.map-description h3').textContent=level.name;document.querySelector('.map-description>p').textContent=level.id==='airport'?'Terminal transitable, pasarela, hangar, aeronaves y carga. Seis sectores conectados.':'Un complejo compacto con rutas que se cruzan a distintas alturas.';document.querySelector('.map-description ol').hidden=level.id==='airport';}
function selectLevel(id){if((level.id||'nodo09')===id)return;const renderer=view.renderer;view.dispose();level=makeLevel(id);player.world=new CollisionWorld(level.solids);player.spawn={...level.spawn};player.reset();match=new Match(player.world,player,arsenal,params,level);view=new V3World(canvas,level,params,{render:!diagnostic,renderer});view.preferences=preferences;resizeGame(true);aimSupport=new AimSupport(match,preferences);Object.assign(combatUI,{match,view});Object.assign(fieldHUD,{match,view});Object.assign(gameUI,{match,view});Object.assign(supportUI,{match,view});operationUI.match=match;minimap.setLevel(level);updateMapIdentity();drawMap($('welcome-map'),false);}
function setupConfigTransfer(){
 const snapshot=()=>configurationSnapshot(params,preferences,editor.exportLayouts(),matchConfig),status=$('configuration-status');
 $('export-configuration').onclick=()=>{downloadConfiguration(snapshot());status.textContent='Configuración exportada: ajustes y ambos perfiles del HUD.';};
 $('import-configuration').onclick=()=>$('configuration-file').click();
 $('configuration-file').onchange=async e=>{const file=e.target.files?.[0];if(!file)return;status.textContent='Cargando configuración…';try{if(file.size>262144)throw new Error('El archivo de ajustes es demasiado grande.');const data=parseConfiguration(JSON.parse(await file.text()),snapshot(),controls);Object.assign(params,data.settings);Object.assign(preferences,data.preferences);editor.store.layouts=data.hud;editor.store.draft=null;editor.store.save();editor.apply();matchConfig=data.match;saveSettings();savePreferences(preferences);localStorage.setItem('kinetic-match-v3',JSON.stringify(matchConfig));for(const [key,val]of Object.entries(matchConfig)){const el=$('match-'+key);if(el){if(el.tagName==='SELECT'&&![...el.options].some(o=>o.value===String(val))){const option=document.createElement('option');option.value=String(val);option.textContent=String(val);el.append(option);}el.value=String(val);}}$('map-select').value=matchConfig.map;$('match-mode').onchange();$('match-bots').oninput();arsenal.autoReload=preferences.autoReload;refreshSettings();refreshV2();resizeGame(true);status.textContent='Configuración personalizada aplicada. El mapa elegido se usa en la siguiente partida.';toast('Configuración personalizada aplicada');}catch(error){status.textContent='No se pudo importar: '+error.message;}finally{e.target.value='';}};
}
function beginSimulation(config=matchConfig){
 $('prop-haze').style.opacity='0';presentation?.close();supportUI?.reset();selectLevel(config.map||'nodo09');matchConfig={...matchConfig,...config};try{localStorage.setItem('kinetic-match-v3',JSON.stringify(matchConfig));}catch{}match.start(matchConfig);document.body.classList.toggle('lab-round',match.config.mode==='lab');$('dummy-design').value='1';document.body.classList.toggle('storm-round',match.config.environment==='storm');aimSupport.reset();combatUI.reset();fieldHUD.reset();gameUI.reset();operationUI.reset();view.attachMatch(match);player.previous={x:player.x,y:player.y,z:player.z};input.yaw=match.player.yaw;input.pitch=0;input.clear();clock.reset();events.length=0;arsenal.autoReload=preferences.autoReload;view.eye=1.67;view.landing=0;playTime=0;hits=shots=0;$('hits').textContent='00';$('match-result').hidden=true;$('death-feedback').hidden=true;updateMatchHUD();
}
function registerHits(result){if(result.length){hits+=result.length;hitTimer=.12;audio.sound('hit');$('hits').textContent=String(hits).padStart(2,'0');}}
function processMatchEvents(){
 for(const e of match.events){
  if(e.type==='lab-message'){toast(e.text);continue;}
  if(e.type==='actor-fall'){view.fallen.add(e);continue;}
  if(e.type==='prop-flame'||e.type==='prop-discharge'){audio.sound(e.type==='prop-flame'?'explosion':'shield-hit',e.position);continue;}
  if(e.type==='shot'||e.type==='rocket-shot')view.weaponFX.shot(e);
  match.awards.objective(e);operationUI.onEvent(e);combatUI.onEvent(e);fieldHUD.onEvent(e);gameUI.onEvent(e);
  if(e.type==='atomic-blackout'){supportUI.close(false);input.active=playing;input.clear();}
  if(e.type==='atomic-pulse')audio.atomicStage=e.index;
  const local=e.actor===0,pos=['ping','ping-danger'].includes(e.type)?null:local&&!['explosion','rocket-explosion','airstrike-impact','glass','gas','fire-loop'].includes(e.type)?null:e.position;
  if(e.type==='rocket-shot'&&local){view.recoil=Math.min(2,view.recoil+1.4*params.recoil);shots++;}
  if(e.type==='trace'){view.showTrace(e);if(Math.hypot(e.to.x-player.x,e.to.y-player.y,e.to.z-player.z)<12)audio.sound('hit',e.to);continue;}
  if(e.type==='shot'){audio.sound(e.weapon,pos,false,e.remaining<5?(5-e.remaining)/5:0);continue;}
  if(e.type==='spawn'&&local){motion.reset();input.clear();input.yaw=match.player.yaw;input.pitch=0;input.active=playing;view.eye=1.67;view.landing=0;}
  if(e.type==='elimination'&&local){input.clear();if(match.remote.engaged){input.yaw=match.remote.savedYaw;input.pitch=match.remote.savedPitch;}input.active=false;player.jumpEvent=player.landEvent=false;}
  if(e.type==='finished'){showSquad();continue;}

  if(['damage','melee','supply-full','consume'].includes(e.type))continue;audio.sound(e.type,pos);
 }match.events.length=0;
}
function updateMatchHUD(){
 if(!match)return;const a=match.player;$('health-value').textContent=Math.ceil(a.health);$('shield-value').textContent=Math.ceil(a.shield);$('health-fill').style.width=a.health+'%';$('shield-fill').style.width=a.shield+'%';$('score-blue').textContent=match.config.mode==='ffa'?a.kills:match.score?.blue||0;$('score-red').textContent=match.config.mode==='ffa'?a.deaths:match.score?.red||0;
 $('score-label-blue').textContent=match.config.mode==='ffa'?'BAJAS':'AZUL';$('score-label-red').textContent=match.config.mode==='ffa'?'CAÍDAS':'ROJO';
 const left=Math.max(0,match.config.minutes*60-match.time),time=match.config.minutes===0?'SIN LÍMITE':Math.floor(left/60)+':'+String(Math.floor(left%60)).padStart(2,'0');$('match-status').textContent=(match.config.mode==='lab'?'LABORATORIO':match.config.mode==='training'?'ENTRENAMIENTO':match.config.mode==='ffa'?'LIBRE · '+time:(match.config.mode==='confirmed'?'BAJA CONFIRMADA · ':match.config.mode==='ctf'?'BANDERAS · ':match.config.mode==='domination'?'DOMINACIÓN · ':'EQUIPOS · ')+time)+(a.alive&&match.time<a.spawnUntil?' · PROTEGIDO':'');
 $('auto-reload').textContent='AUTO RECARGA: '+(preferences.autoReload?'ON':'OFF');$('auto-reload').setAttribute('aria-pressed',String(preferences.autoReload));
}
function openMatchMenu(){supportUI?.close(false);playing=false;input.active=false;input.clear();clock.reset();if(document.pointerLockElement)document.exitPointerLock();$('welcome').hidden=true;$('hud').hidden=true;$('touch-controls').hidden=true;$('pause').hidden=false;$('match-result').hidden=true;$('resume').hidden=!started;tab('match');}
function openOptions(){supportUI?.close(false);playing=false;input.active=false;input.clear();clock.reset();audio.suspend();if(document.pointerLockElement)document.exitPointerLock();$('welcome').hidden=true;$('hud').hidden=true;$('touch-controls').hidden=true;$('pause').hidden=false;$('resume').hidden=!started;tab('settings');}
function home(){motion.reset();$('prop-haze').style.opacity='0';supportUI?.reset();match.nuclear.reset();operationUI.reset();playing=false;started=false;match.running=false;match.remote.reset();gameUI.reset();gameUI.releaseCapture();input.active=false;input.clear();clock.reset();audio.suspend();if(document.pointerLockElement)document.exitPointerLock();$('pause').hidden=true;$('welcome').hidden=false;$('hud').hidden=true;$('touch-controls').hidden=true;$('match-result').hidden=true;}
function showSquad(){
 $('prop-haze').style.opacity='0';
 playing=false;input.active=false;input.clear();clock.reset();audio.suspend();
 supportUI.reset();gameUI.reset();combatUI.reset();operationUI.reset();
 $('pause').hidden=true;$('hud').hidden=true;$('touch-controls').hidden=true;
 $('death-feedback').hidden=true;$('deployment-curtain').hidden=true;
 presentation.open(view,match.result);
 if(document.pointerLockElement)document.exitPointerLock();
}
function showResult(){const r=match.result;$('result-title').textContent=(r.reason==='atomic'?'FIN ATÓMICO · ':'GANADOR · ')+r.winner;const medals=$('result-medals');medals.replaceChildren();for(const medal of r.medals||[]){const card=document.createElement('article');card.innerHTML=medalIcon(medal.icon);const title=document.createElement('b'),detail=document.createElement('small');title.textContent=medal.title;detail.textContent=medal.detail;card.append(title,detail);medals.append(card);}const table=document.createElement('table'),head=document.createElement('tr');for(const name of (['ctf','confirmed'].includes(r.mode)?['PARTICIPANTE','BAJAS','CAÍDAS',r.mode==='confirmed'?'CONFIRMADAS':'CAPTURAS']:['PARTICIPANTE','BAJAS','CAÍDAS'])){const th=document.createElement('th');th.textContent=name;head.append(th);}table.append(head);for(const a of r.ranked){const row=document.createElement('tr');for(const value of (['ctf','confirmed'].includes(r.mode)?[a.name,a.kills,a.deaths,a.captures]:[a.name,a.kills,a.deaths])){const td=document.createElement('td');td.textContent=value;if(value===a.name)td.className='name-'+a.team;row.append(td);}table.append(row);}$('result-scores').replaceChildren(table);if(['ctf','domination','confirmed'].includes(r.mode)){const score=document.createElement('p');score.textContent=`AZUL ${r.score.blue} · ROJO ${r.score.red} / ${r.mode==='ctf'?'CAPTURAS':'PUNTOS'}`;$('result-scores').prepend(score);}$('match-result').hidden=false;}
function setupMatchUI(){
 const squad=new SquadPresentation($('squad-presentation'),()=>{
  showResult();$('result-restart').focus({preventScroll:true});
 });
 interfaceAudio.bind(document);
 presentation=new MatchEnding($('match-verdict'),gameUI,squad,kind=>interfaceAudio.play(kind));
 $('match-result').addEventListener('keydown',e=>e.stopPropagation());
 const designs=$('dummy-design');
 for(let i=1;i<=20;i++)designs.add(new Option('Bot '+i,i));
 designs.onchange=()=>{match.dummyDesign=Number(designs.value);designs.blur();};
 const fields=['map','mode','bots','difficulty','team','minutes','limit','quality','crateSeconds','environment','captureLimit','dominationLimit'];for(const key of fields){const el=$('match-'+key);el.value=String(matchConfig[key]);if(!el.value)el.value=String(MATCH_DEFAULTS[key]);}
 const refresh=()=>{const mode=$('match-mode').value;$('elimination-limit-field').firstChild.textContent=mode==='confirmed'?'Límite de confirmaciones':'Límite de eliminaciones';$('capture-limit-field').hidden=mode!=='ctf';$('domination-limit-field').hidden=mode!=='domination';$('elimination-limit-field').hidden=['ctf','domination','lab'].includes(mode);$('match-team').disabled=mode==='ffa'||mode==='lab';$('match-difficulty').disabled=mode==='lab';$('match-bots').disabled=mode==='lab';const n=mode==='lab'?0:+$('match-bots').value;$('bot-count-label').textContent=n;$('bot-warning').textContent=mode==='lab'?'Empiezas solo. Lanza la granada gris para crear un dummy.':n>=12?n+' bots · Mayor carga de CPU. Reduce la cantidad o usa IA adaptativa si baja la fluidez.':n+' bots · Perfiles y percepción activos.';};$('match-bots').oninput=refresh;$('match-mode').onchange=()=>{refresh();for(const b of document.querySelectorAll('[data-pick-mode]'))b.classList.toggle('selected',b.dataset.pickMode===$('match-mode').value);};refresh();
 for(const b of document.querySelectorAll('[data-pick-mode]'))b.onclick=()=>{$('match-mode').value=b.dataset.pickMode;$('match-mode').onchange();$('match-config').hidden=false;};
 $('open-visor').onclick=async()=>{
  const button=$('open-visor');button.disabled=true;
  try{if(!visorEditor){const {VisorEditor}=await import('./visor-editor.js');visorEditor=new VisorEditor();}visorEditor.open();}
  catch(error){toast('No se pudo abrir el editor de visor.');console.error(error);}
  finally{button.disabled=false;}
 };
 const converter=$('pixel-page');
 $('open-converter').onclick=()=>{
  const frame=converter.querySelector('iframe');
  if(!frame.hasAttribute('src'))frame.src='./pixel-conversor.html?destino=llavero';
  converter.showModal();
 };
 $('close-converter').onclick=()=>converter.close();
 $('open-charms').onclick=async()=>{
  const button=$('open-charms');button.disabled=true;
  try{if(!charmEditor){const {CharmEditor}=await import('./charm-editor.js');charmEditor=new CharmEditor(()=>view);}charmEditor.open();}
  catch(error){toast('No se pudo abrir el editor de llaveros.');console.error(error);}
  finally{button.disabled=false;}
 };
 $('home-options').onclick=openOptions;$('options-home').onclick=home;
 const read=()=>{for(const key of fields){const val=$('match-'+key).value;matchConfig[key]=typeof MATCH_DEFAULTS[key]==='number'?+val:val;}try{localStorage.setItem('kinetic-match-v3',JSON.stringify(matchConfig));}catch{}return matchConfig;};
 $('map-select').value=matchConfig.map;const mapChoice=e=>{matchConfig.map=e.target.value;$('match-map').value=$('map-select').value=matchConfig.map;try{localStorage.setItem('kinetic-match-v3',JSON.stringify(matchConfig));}catch{}};$('map-select').onchange=$('match-map').onchange=mapChoice;$('map-play').onclick=()=>{beginSimulation(read());start();};
 $('configure-match').onclick=()=>{$('match-config').hidden=true;openMatchMenu();};$('begin-match').onclick=()=>{beginSimulation(read());start();};$('restart-match').onclick=()=>{beginSimulation(read());start();};$('result-restart').onclick=()=>{beginSimulation();start();};$('result-menu').onclick=openMatchMenu;
 $('return-menu').onclick=home;
 $('auto-reload').onclick=e=>{if(editor.editing)return;e.stopPropagation();preferences.autoReload=!preferences.autoReload;arsenal.autoReload=preferences.autoReload;savePreferences(preferences);updateMatchHUD();};
}
try{
  level=makeLevel(matchConfig.map);player=new Player(new CollisionWorld(level.solids),params,level.spawn);clock=new FixedClock();
  match=new Match(player.world,player,arsenal,params,level);view=new V3World(canvas,level,params,{render:!diagnostic});input=new Input(canvas,params,pause,reset);
  view.preferences=preferences;aimSupport=new AimSupport(match,preferences);input.onLook=(dx,dy)=>aimSupport.manual(dx,dy);
  input.preferences=preferences;input.onAssist=(yaw,pitch,dyaw,dpitch)=>match.nuclear.restricted||view.scoped?[dyaw,dpitch]:assistDelta(yaw,pitch,dyaw,dpitch,view.confirmAssist(assistCache),preferences);
  editor=new HUDEditor({touch:input.touchMode,onClose:({save,persisted})=>{gameUI.releaseCapture();input.clear();clock.reset();$('pause').hidden=false;$('touch-controls').hidden=true;$('hud').hidden=true;tab('controls');if(save)toast(persisted?'Distribución guardada':'Aplicada en esta sesión; almacenamiento no disponible');}});
  combatUI=new CombatUI(match,view,input,preferences,()=>playing&&!editor.editing&&!match.staging&&!match.nuclear.restricted&&match.player.alive&&!match.remote.engaged&&!supportUI?.opened,toast);
  fieldHUD=new FieldHUD(match,view,input);gameUI=new GameInterface(view,match,input);operationUI=new OperationUI(match,input);
  minimap=new Minimap($('minimap-canvas'),level);supportUI=new SupportUI(match,view,input,minimap,()=>playing,()=>{audio.unlock();Promise.resolve(audio.ctx?.resume()).then(()=>processMatchEvents());});reticle=new Reticle($('reticle'),preferences);refreshV2=setupV2Settings(preferences,()=>{minimap.shape=preferences.mapShape;minimap.last=-Infinity;reticle.update(0,view.camera.fov,innerHeight);});
  $('customize-hud').onclick=()=>{gameUI.capture();playing=false;input.active=false;input.clear();clock.reset();$('pause').hidden=true;$('hud').hidden=false;$('touch-controls').hidden=false;editor.begin();};
  $('reset-targets').onclick=()=>{beginSimulation();toast('Partida reiniciada');};
  setupMatchUI();
  if(diagnostic){const flag=document.createElement('div');flag.className='qa-flag';flag.textContent='QA · SIN RENDERIZADO 3D';document.body.append(flag);}

  setupSettings();setupConfigTransfer();updateMapIdentity();drawMap($('welcome-map'),false);
  if(input.touchMode)$('start-help').textContent='Joystick · Mirada táctil · Botones simultáneos';
  resizeGame(true);
  window.addEventListener('resize',()=>{resizeGame();input.clear();clock.reset();});
  window.visualViewport?.addEventListener('resize',()=>resizeGame());
  if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>resizeGame()).observe(canvas);
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();pause();$('fatal-text').textContent='El navegador liberó el contexto gráfico. Recarga para volver al punto inicial; tus ajustes se conservarán.';$('fatal').hidden=false;});
  canvas.addEventListener('webglcontextrestored',()=>location.reload());
  document.addEventListener('pointerlockerror',()=>{if(started)pause();else $('start-help').textContent='Vuelve a pulsar INICIAR para permitir la captura del mouse.';});
  $('start').disabled=false;$('load-status').hidden=true;
  $('start').addEventListener('click',()=>{matchConfig=quickConfig(matchConfig);for(const key in matchConfig){const el=$('match-'+key);if(el)el.value=String(matchConfig[key]);}$('match-mode').onchange();$('match-bots').oninput();$('match-config').hidden=false;beginSimulation(matchConfig);start();});$('resume').addEventListener('click',start);
  $('settings-button').addEventListener('click',()=>pause(true));$('map-button').addEventListener('click',()=>{pause();tab('map');});
  $('reset-position').addEventListener('click',()=>{reset();drawMap($('pause-map'),true);});
  for(const b of document.querySelectorAll('[data-tab]'))b.addEventListener('click',()=>tab(b.dataset.tab));
  lastTime=performance.now();requestAnimationFrame(tick);
  // Read-only diagnostics are useful for reproducible desktop QA and user reports.
  window.kinetic={snapshot:()=>({playing,position:{x:player.x,y:player.y,z:player.z},velocity:{x:player.vx,y:player.vy,z:player.vz},speed:player.speed,state:player.state,grounded:player.grounded,height:player.height,version:'3-atomic-medals',match:match.snapshot(),health:match.player.health,shield:match.player.shield,reserve:arsenal.reserve,autoReload:arsenal.autoReload,diagnostic,editing:editor.editing,yaw:input.yaw,pitch:input.pitch,weapon:arsenal.weapon.id,ammo:arsenal.ammo,reloading:!!arsenal.reload,mode:arsenal.mode,preferences:{...preferences},metrics:{...metrics},horizontalFov:params.hFov,verticalFov:view.camera.fov,aspect:view.camera.aspect,fps,drawCalls:view.stats.calls,triangles:view.stats.triangles,shots,hits,params:{...params}})};
  if(diagnostic){
    const advance=(count=1)=>{cancelAnimationFrame(frame);for(let i=0;i<count;i++){const now=performance.now();lastTime=now-1000/60;tick(now);cancelAnimationFrame(frame);}frame=requestAnimationFrame(tick);};
    const qa={advance,player,input,view,arsenal,editor,preferences,minimap,reticle,pause,start,tab,match,beginSimulation,combatUI,aimSupport};window.kineticQA=qa;
    // Diagnostic state remains available; the old three-slot UI suite is not part of this patch.

  }
}catch(error){
  console.error(error);$('load-status').hidden=true;$('fatal-text').textContent=error.message+' — Abre el proyecto mediante GitHub Pages (HTTPS), con todos sus archivos en la misma carpeta.';$('fatal').hidden=false;
}

// Optional offline cache; a failed/unsupported cache never blocks the playable.
if(!diagnostic&&'serviceWorker' in navigator&&location.protocol==='https:'){
 const register=()=>navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).catch(()=>{});
 if(document.readyState==='complete')register();else window.addEventListener('load',register,{once:true});
}
