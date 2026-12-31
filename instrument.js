export const clamp=(x,lo=0,hi=1)=>Math.max(lo,Math.min(hi,x));
export const distance=(a,b)=>Math.hypot(b.x-a.x,b.y-a.y);
export const palette=['#47efd9','#57d9ff','#689eff','#9c83ff','#d388ff','#ff85cd','#ff9589','#ffcb72'];
const pitches=[0,2,3,7,8], names=['C','D','E♭','G','A♭'];
export const scale=Array.from({length:24},(_,i)=>{
  const oct=2+Math.floor(i/5), midi=(oct+1)*12+pitches[i%5];
  return {label:names[i%5]+oct,hz:440*2**((midi-69)/12)};
});
export const noteFor=(length,reference)=>clamp(Math.round(5-8*Math.log2(length/reference)),0,23);
export const initialLength=(i,reference)=>reference*2**(-i/8);
export function nearest(p,a,b){
  const dx=b.x-a.x,dy=b.y-a.y;
  const t=clamp(((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1));
  return {t,d:Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy)};
}
// Sweep the segment between observed positions, so a fast fingertip never skips a string.
export function crossing(p,q,a,b){
  const dx=q.x-p.x,dy=q.y-p.y,sx=b.x-a.x,sy=b.y-a.y;
  const denom=dx*sy-dy*sx;
  if(Math.abs(denom)<1e-6)return null;
  const t=((a.x-p.x)*sy-(a.y-p.y)*sx)/denom;
  const u=((a.x-p.x)*dy-(a.y-p.y)*dx)/denom;
  if(t<=0||t>1||u<0||u>1)return null;
  return {x:a.x+u*sx,y:a.y+u*sy,t:u,order:t,normalSpeed:Math.abs(denom)/Math.hypot(sx,sy)};
}

// Karplus–Strong. A first-order allpass supplies the fractional part of
// the period after accounting for the one-pole averaging filter's delay.
export function createVoice(rate,hz,velocity,tone,point,length){
  const brightness=clamp(.54*tone+.54*velocity);
  const blend=.5-.28*brightness;
  const period=rate/hz, n=Math.floor(period-blend), frac=period-blend-n;
  const a=(1-frac)/(1+frac), ring=new Float32Array(n);
  const loss=Math.pow(.001,1/((2.5+1.1*velocity)*hz));
  const excite=new Float32Array(n);
  let prev=0,sum=0,power=0;
  const filter=.2+.68*brightness, offset=Math.round(n*clamp(point,.12,.88));
  for(let i=0;i<n*2;i++){
    prev+=filter*(Math.random()*2-1-prev);
    excite[i%n]=prev;
  }
  for(let i=0;i<n;i++){
    const s=excite[i]-.76*excite[(i+offset)%n];
    ring[i]=s;sum+=s;power+=s*s;
  }
  const gain=(.067+.142*velocity)/Math.max(.04,Math.sqrt(power/n));
  for(let i=0;i<n;i++)ring[i]=(ring[i]-sum/n)*gain;
  return {ring,blend,a,loss,prev:ring[n-1],idx:0,x1:0,y1:0,age:0,length,attack:rate*.0015,release:rate*.07};
}

// The live processor renders one audio quantum at a time. The fallback can
// use the identical algorithm for an entire AudioBuffer.
export function renderVoice(v,out){
  const {ring,blend,a,loss,attack,release,length}=v;
  let {prev,idx,x1,y1,age}=v;
  const count=Math.min(out.length,length-age);
  for(let i=0;i<count;i++,age++){
    const x=ring[idx],low=x*(1-blend)+prev*blend;
    const y=a*(low-y1)+x1;
    ring[idx]=loss*y;
    prev=x;x1=low;y1=y;
    if(++idx===ring.length)idx=0;
    out[i]=x*Math.min(1,age/attack,(length-age)/release);
  }
  v.prev=prev;v.idx=idx;v.x1=x1;v.y1=y1;v.age=age;
  return count;
}
export function synthesize(out,rate,hz,velocity,tone,point){
  renderVoice(createVoice(rate,hz,velocity,tone,point,out.length),out);
}

export class HarpSound{
  constructor(){this.volume=.75;this.space=.32;this.tone=.55;this.voices=new Set()}
  unlock(){
    if(!this.context){
      const Context=window.AudioContext||window.webkitAudioContext;
      if(!Context)return false;
      const ctx=this.context=new Context({latencyHint:'interactive'});
      this.dry=ctx.createGain();this.wet=ctx.createGain();this.master=ctx.createGain();
      const reverb=ctx.createConvolver(),limit=ctx.createDynamicsCompressor();
      const impulse=ctx.createBuffer(2,Math.floor(ctx.sampleRate*1.95),ctx.sampleRate);
      for(let ch=0;ch<2;ch++){
        const wave=impulse.getChannelData(ch);
        let last=0;
        for(let i=0;i<wave.length;i++){
          last=.68*last+.32*(2*Math.random()-1);
          wave[i]=last*(1-i/wave.length)**3*Math.min(1,i/(ctx.sampleRate*.014));
        }
      }
      reverb.buffer=impulse;
      this.dry.connect(reverb).connect(this.wet).connect(limit);
      this.dry.connect(limit);limit.connect(this.master).connect(ctx.destination);
      limit.threshold.value=-13;limit.ratio.value=6;limit.knee.value=9;
      limit.attack.value=.002;limit.release.value=.22;
      this.master.gain.value=this.volume;this.wet.gain.value=this.space*1.6;
      if(ctx.audioWorklet&&typeof AudioWorkletNode==='function'){
        ctx.audioWorklet.addModule(new URL('./plucks.js',import.meta.url).href).then(()=>{
          const node=new AudioWorkletNode(ctx,'harp-plucks',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2]});
          node.onprocessorerror=()=>{node.disconnect();this.processor=null};
          node.connect(this.dry);
          this.processor=node;
        }).catch(()=>{this.processor=null});
      }
    }
    if(this.context.state!=='running')this.context.resume().catch(()=>{});
    return true;
  }
  update(){
    if(!this.context)return;
    const now=this.context.currentTime;
    this.master.gain.setTargetAtTime(this.volume,now,.012);
    this.wet.gain.setTargetAtTime(this.space*1.6,now,.025);
  }
  play(note,velocity,point,pan,delay=0){
    const ctx=this.context;
    if(!ctx||!this.volume)return;
    const hz=scale[note].hz;
    if(this.processor&&delay===0){
      this.processor.port.postMessage({hz,velocity,point,pan:clamp(pan,-1,1)*.36,tone:this.tone});
      return;
    }
    const buf=ctx.createBuffer(1,Math.floor(ctx.sampleRate*(hz>700?1.7:3.25)),ctx.sampleRate);
    synthesize(buf.getChannelData(0),ctx.sampleRate,hz,velocity,this.tone,point);
    const src=ctx.createBufferSource();src.buffer=buf;
    if(ctx.createStereoPanner){
      const panner=ctx.createStereoPanner();panner.pan.value=clamp(pan,-1,1)*.36;
      src.connect(panner).connect(this.dry);
    }else src.connect(this.dry);
    if(this.voices.size>=32){
      const first=this.voices.values().next().value;first.stop();this.voices.delete(first);
    }
    src.onended=()=>{this.voices.delete(src);src.disconnect()};
    this.voices.add(src);src.start(ctx.currentTime+delay);
  }
}
