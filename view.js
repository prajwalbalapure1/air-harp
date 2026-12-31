import {clamp,palette,scale,distance} from './instrument.js';
import {bones} from './tracking.js';

const tau=Math.PI*2;
const reduce=matchMedia('(prefers-reduced-motion: reduce)');
const colors=palette.map(value=>[1,3,5].map(i=>parseInt(value.slice(i,i+2),16)).join(','));
const tint=(i,a)=>'rgba('+colors[i]+','+a+')';
const white=(a)=>'rgba(255,255,255,'+a+')';
function dot(ctx,x,y,r,c){
  ctx.fillStyle=c;ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.fill();
}
function glow(ctx,x,y,r,i,intensity){
  const g=ctx.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,tint(i,.84*intensity));g.addColorStop(.19,tint(i,.46*intensity));
  g.addColorStop(.47,tint(i,.155*intensity));g.addColorStop(1,tint(i,0));
  ctx.fillStyle=g;ctx.fillRect(x-r,y-r,2*r,2*r);
}
function endpoint(ctx,y,i,k,lit){
  glow(ctx,0,y,32*k,i,.9+lit*.25);
  glow(ctx,0,y,12*k,i,1);
  ctx.beginPath();ctx.arc(0,y,7.75*k,0,tau);
  ctx.strokeStyle=tint(i,.82);ctx.lineWidth=1;ctx.stroke();
  dot(ctx,0,y,4.7*k,palette[i]);
  dot(ctx,0,y,3.45*k,'#fff');
}
function spark(ctx,x,y,size,color){
  ctx.fillStyle=color;ctx.beginPath();
  ctx.moveTo(x,y-size);ctx.quadraticCurveTo(x+.15*size,y-.13*size,x+.8*size,y);
  ctx.quadraticCurveTo(x+.15*size,y+.13*size,x,y+size);
  ctx.quadraticCurveTo(x-.15*size,y+.13*size,x-.8*size,y);
  ctx.quadraticCurveTo(x-.15*size,y-.13*size,x,y-size);ctx.fill();
}
function prng(seed){const v=Math.sin(seed*39.271)*42343.32;return v-Math.floor(v)}
export class Stage{
  constructor(canvas,background){
    this.base=background?.getContext("2d");
    this.canvas=canvas;this.ctx=canvas.getContext('2d');this.particles=[];this.labels=true;
    this.landmarks=true;this.live=false;
  }
  resize(w,h){
    this.w=w;this.h=h;this.k=clamp(Math.min(w/850,h/740),.74,1.15);
    this.cached=null;
    const resolution=devicePixelRatio||1;
    if(this.base){
      const scale=Math.min(2,resolution,Math.sqrt(3400000/(w*h)));
      this.base.canvas.width=Math.round(w*scale);
      this.base.canvas.height=Math.round(h*scale);
      this.base.setTransform(scale,0,0,scale,0,0);
    }
    this.dpr=Math.min(this.live?1.25:2,resolution,Math.sqrt(2400000/(w*h)));
    this.canvas.width=Math.round(w*this.dpr);this.canvas.height=Math.round(h*this.dpr);
    this.ctx.setTransform(this.dpr,0,0,this.dpr,0,0);
  }
  pluck(voice,where,v,now){
    voice.hit={where,v,now};
    if(reduce.matches)return;
    const i=voice.color;
    for(let j=0;j<(this.live?9+v*8:18+v*18);j++){
      const direction=Math.random()*tau,speed=Math.random()**1.5*175+15;
      this.particles.push({x:where.x,y:where.y,dx:Math.cos(direction)*speed,dy:Math.sin(direction)*speed,
        at:now,duration:360+Math.random()*740,size:.55+Math.random()*1.38,i});
    }
    const cap=this.live?100:240;
    if(this.particles.length>cap)this.particles.splice(0,this.particles.length-cap);
  }
  render(now,strings,drafts,hands,hover,erase){
    // Keep gradients, stars, note labels and endpoints on the background canvas.
    // A new camera frame then needs only the hands and lightweight string cores.
    if(this.base){
      const old=this.cached;
      const changed=!old||old.length!==strings.length||old.some((s,i)=>s!==strings[i])||
        this.cachedLabels!==this.labels||this.cachedLive!==this.live;
      const moving=drafts.length||this.particles.length||strings.some(s=>s.hit&&now-s.hit.now<1350);
      if(!changed&&!moving&&!this.wasMoving&&this.lastHands===hands&&this.hover===hover&&
         this.wasErase===erase&&this.wasLandmarks===this.landmarks)return;
      this.wasMoving=!!moving;this.lastHands=hands;this.hover=hover;
      this.wasErase=erase;this.wasLandmarks=this.landmarks;
      if(changed){
        this.base.clearRect(0,0,this.w,this.h);
        for(const s of strings)this.string(s,0,false,false,false,'base');
        this.cached=strings.slice();this.cachedLabels=this.labels;this.cachedLive=this.live;
      }
    }
    const c=this.ctx;c.clearRect(0,0,this.w,this.h);
    if(this.live&&hands.length)this.drawHands(hands);
    for(const s of strings)this.string(s,now,hover===s,erase&&hover===s,false,this.base?'core':'all');
    for(const s of drafts)this.string(s,now,true,false,true);
    if(this.particles.length)this.particles=this.particles.filter(p=>{
      const t=(now-p.at)/p.duration;
      if(t<0)return true;if(t>1)return false;
      const u=(1-(1-t)**2)*p.duration/1650;
      const x=p.x+p.dx*u,y=p.y+p.dy*u+24*t*t;
      if(p.size>1.5&&(!this.live||p.size>1.84))glow(c,x,y,9,p.i,.75*(1-t));
      dot(c,x,y,p.size*(1-t*.8),p.size>1.5?white(1-t):tint(p.i,1-t));return true;
    });
  }
  string(s,now,hover,erase,draft,layer='all'){
    const base=layer==='base',core=layer==='core';
    const c=base?this.base:this.ctx,{a,b}=s,hit=base?null:s.hit,i=erase?6:s.color,len=distance(a,b),k=this.k;
    if(len<1)return;
    const elapsed=hit?(now-hit.now)/1000:99;
    const strength=elapsed>=0&&elapsed<1.3?Math.exp(-3.1*elapsed):0;
    const lit=Math.max(strength,hover ? .39 : 0);
    const t=reduce.matches?0:now*.001,amp=reduce.matches?0:strength*hit?.v||0;
    const point=hit?clamp(hit.where.t,.1,.9):.5;
    const vibration=amp*17*k*Math.sin(elapsed*57);
    c.save();c.translate(a.x,a.y);c.rotate(Math.atan2(a.x-b.x,b.y-a.y));
    if(!core){
      if(this.live){
        c.fillStyle='rgba(2,4,16,.42)';c.fillRect(-2.6,0,5.2,len);
      }
      const r=(24+lit*18)*k,g=c.createLinearGradient(-r,0,r,0);
      for(const [u,fac] of [[0,0],[.16,.035],[.34,.112],[.44,.27],[.5,.61],[.56,.27],[.66,.112],[.84,.035],[1,0]]){
        g.addColorStop(u,tint(i,fac*(1+lit*.6)));
      }
      c.fillStyle=g;c.fillRect(-r,0,r*2,len);
    }
    if(!base){
      c.lineCap='round';c.beginPath();c.moveTo(0,0);
      if(amp>.004){
        for(let j=1;j<=36;j++){
          const u=j/36;
          const shape=Math.sin(u*Math.PI)+.42*Math.cos(point*Math.PI)*Math.sin(u*tau);
          c.lineTo(vibration*shape,u*len);
        }
      }else c.lineTo(0,len);
      for(const [width,color] of [[6,tint(i,.115)],[2.35+lit*1.9,tint(i,.96)],[.96+lit,white(.71+lit*.27)]]){
        c.strokeStyle=color;c.lineWidth=width*Math.max(.85,k);c.stroke();
      }
    }
    if(!draft&&!core){
      const count=clamp(Math.floor(len/9),20,60);
      for(let j=0;j<count;j++){
        const seed=i*101+j+29;
        const alpha=(Math.sin(t*(.5+prng(seed+65)*1.7)+seed*19)+1)/2;
        const y=((prng(seed)-t*(.006+.014*prng(seed+1))+1000)%1)*len;
        const x=(prng(seed+92)-.5)*(10+prng(seed+62)*58)*k+3*Math.sin(seed+t);
        const size=k*(.4+1.05*prng(seed+41));
        if(size>1.1*k&&alpha>.64)glow(c,x,y,6*k,i,alpha*.62);
        dot(c,x,y,size,tint(i,.19+.78*alpha));
      }
      for(let j=0;j<3;j++){
        const q=i*15+j*6,frac=.075+.85*prng(q+4);
        const x=(j-1)*11*k,y=frac*len;
        const alpha=.25+.68*(.5+.5*Math.sin(t*(.74+j*.37)+q));
        glow(c,x,y,k*8,i,alpha);spark(c,x,y,k*(2.5+alpha*3.6),white(alpha));
      }
    }
    if(!core||hover){endpoint(c,0,i,k,lit);endpoint(c,len,i,k,lit)}
    if(strength>.01){
      const y=len*point;
      glow(c,vibration,y,k*(46+30*strength),i,strength);
      if(!reduce.matches){
        c.beginPath();c.arc(0,y,k*(10+elapsed*90),0,tau);
        c.strokeStyle=tint(i,.63*strength);c.lineWidth=1.4;c.stroke();
      }
      spark(c,vibration,y,16*strength,white(strength));
    }
    c.restore();
    if(!core&&(this.labels||draft)){
      let end=a.y>b.y?a:b;
      const size=this.w<460?14:this.h<500?13:16;
      const x=clamp(end.x,21,this.w-21),y=end.y+size+13*k;
      c.save();c.textAlign='center';c.textBaseline='middle';
      c.font='500 '+size+'px "DM Sans",sans-serif';
      c.shadowColor='#060623';c.shadowBlur=7;
      c.fillStyle=this.live||lit>.2?'#fff':'#f2f1ff';
      if(this.live||draft){
        c.fillStyle='rgba(9,12,32,.69)';c.beginPath();
        if(c.roundRect)c.roundRect(x-21,y-13,42,26,8);
        else c.rect(x-21,y-13,42,26);
        c.fill();
        c.fillStyle='#fff';
      }
      const name=scale[s.note].label;
      if(name.includes('♭')){
        c.fillText(name[0],x-size*.55,y);
        c.fillText(name.at(-1),x+size*.55,y);
        c.translate(x-size*.145,y);c.scale(size/16,size/16);
        c.strokeStyle=c.fillStyle;c.lineWidth=1.25;c.lineCap='round';
        c.beginPath();c.moveTo(0,-7);c.lineTo(0,4);c.bezierCurveTo(7,0,4,-5,0,-1);c.stroke();
      }else c.fillText(name,x,y);
      c.restore();
    }
  }
  drawHands(hands){
    const c=this.ctx;
    for(const {pts,pinch,center} of hands){
      if(this.landmarks){
        c.strokeStyle='rgba(193,210,255,.74)';c.lineWidth=1.5;c.beginPath();
        for(const chain of bones){
          c.moveTo(pts[chain[0]].x,pts[chain[0]].y);
          for(const index of chain.slice(1))c.lineTo(pts[index].x,pts[index].y);
        }
        c.stroke();
        pts.forEach((p,j)=>dot(c,p.x,p.y,j%4===0?4.1:2.5,j%4===0?'#a9fffa':'#e4e5ff'));
      }
      if(pinch){
        glow(c,center.x,center.y,28,0,1);
        c.strokeStyle='#bffffb';c.lineWidth=2;c.beginPath();c.arc(center.x,center.y,12,0,tau);c.stroke();
      }
    }
  }
}
