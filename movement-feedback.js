const clamp01=x=>Math.max(0,Math.min(1,x));
export class MovementFeedback{
 constructor(){this.reset();}
 reset(){this.exertion=0;this.phase=0;this.lines=0;this.breath=0;this.bob=0;this.carry=false;}
 step(dt,body,params,active){
  if(!active){this.reset();return;}
  const speed=body.speed,fast=speed>params.runSpeed+.35;
  const sprint=body.state==='SPRINT'&&fast;
  if(body.grounded)this.carry=body.sliding||sprint;
  // Preserve the speed cue during the airborne part of a slide jump.
  const movingFast=sprint||body.sliding||(!body.grounded&&this.carry);
  const target=movingFast?clamp01((speed-params.runSpeed-.35)/Math.max(1,params.sprintSpeed-params.runSpeed)):0;
  this.lines+=(target-this.lines)*(1-Math.exp(-dt*(target?8:5)));
  if(this.lines<.002)this.lines=0;
  this.exertion=clamp01(this.exertion+dt*(sprint?.22:-.115));
  this.breath=clamp01((this.exertion-.22)/.78);
  this.phase=(this.phase+dt*(2.75+2.4*this.breath))%(Math.PI*2);
  this.bob=Math.sin(this.phase)*this.breath;
 }
}
