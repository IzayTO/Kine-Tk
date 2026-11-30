// Atomic local asset cache. No CDN, backend or account. Bump VERSION when publishing edits.
const VERSION='v14-charcos-tormenta',PREFIX='nodo09-'+self.registration.scope+'-',CACHE=PREFIX+VERSION;
const FILES=['./','index.html','style.css','icon.svg','three.module.min.js','game.js','physics.js','input.js','level.js','render.js','combat.js','hud.js','preferences.js','settings-v2.js','refinements.js','weapon-models.js','world-v2.js','world-v3.js','navigation.js','match.js','soldier.js','audio.js','supplies.js','aim-support.js','combat-feedback.js','combat-ui.js','loot-visuals.js','blood.js','bot-roster.js','environment.js','ordnance.js','objectives.js','field-models.js','field-view.js','field-hud.js','audio-bank.js','rc.js','rc-view.js','interface.js','interface.css','field-effects.js','airport.js','rocket-model.js','config-io.js','airfield.css','stars.js','support.js','support-view.js','support-ui.js','accolades.js','nuclear.js','operation-ui.js','nuclear-view.js','operation.css','atomic-cloud.js','arsenal-layout.js','throw-guide.js','prop-geometry.js','talon-model.js','standalone.html','kinetik.webmanifest','visor-designs.js','visor-mesh.js','visor-board.js','visor-preview.js','visor-editor.js','visor.css','squad.css','squad-scene.js','squad-presentation.js','match-verdict.js','interface-audio.js','sniper-optic.js','charm-designs.js','charm-mesh.js','charm-preview.js','charm-editor.js','loadout.css','reactive-props.js','reactive-view.js','weapon-feedback.js','muzzle-flare.js','fallen-soldiers.js','thermal-sight.js','movement-feedback.js','led-opacity.js','weather.js','weather-view.js','weather-audio.js','pixel-conversor.html'];
self.addEventListener('install',e=>{
 const files=FILES.map(file=>new Request(new URL(file,self.registration.scope),{cache:'no-cache'}));
 e.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(files)));
});
// A new worker activates after existing game tabs close, never in the middle of a match.
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(PREFIX)&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const url=new URL(e.request.url),scope=new URL(self.registration.scope);
 if(e.request.method!=='GET'||url.origin!==scope.origin||!url.pathname.startsWith(scope.pathname)||url.searchParams.has('qa'))return;
 e.respondWith((async()=>{const cache=await caches.open(CACHE);if(e.request.mode==='navigate'){const shell=['standalone.html','pixel-conversor.html'].find(name=>url.pathname===new URL(name,scope).pathname)||'index.html';return await cache.match(shell)||fetch(e.request);}
 const local=FILES.find(f=>new URL(f,scope).pathname===url.pathname);if(!local)return fetch(e.request);return await cache.match(local)||fetch(e.request);})());
});
