/* Interpolate reported player samples, never predict unobserved motion. */
(function(){
  const valid=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.z);
  const same=(a,b)=>a===b||!!(a&&b&&a.x===b.x&&a.z===b.z);
  class Motion {
    constructor(){this.state=null;this.from=null;this.to=null;this.start=0;this.duration=0;this.lastSample=0;}
    position(now){
      if(!this.to)return null;
      const t=this.duration?Math.max(0,Math.min(1,(now-this.start)/this.duration)):1;
      return {x:this.from.x+(this.to.x-this.from.x)*t,z:this.from.z+(this.to.z-this.from.z)*t};
    }
    update(state,now){
      const previous=this.state;
      const changed=!previous||previous.mode!==state.mode||previous.step!==state.step||
        previous.total!==state.total||!same(previous.target,state.target);
      this.state=state;
      if(changed||!valid(state.target)||!valid(state.player)||!this.to){
        this.from=this.to=valid(state.player)&&valid(state.target)?{...state.player}:null;
        this.start=this.lastSample=now;this.duration=0;return;
      }
      if(same(this.to,state.player))return; // Settings and status messages must not restart motion.
      this.from=this.position(now);this.to={...state.player};
      this.duration=Math.max(80,Math.min(250,now-this.lastSample||120));
      this.start=this.lastSample=now;
    }
    sample(now){return this.state?{...this.state,player:this.position(now)}:null;}
    active(now){return !!this.to&&this.duration>0&&now<this.start+this.duration;}
  }
  if(typeof module!=="undefined")module.exports={Motion};
  else window.MarkerMotion=Motion;
})();
