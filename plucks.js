import {createVoice,renderVoice} from './instrument.js';

class HarpPlucks extends AudioWorkletProcessor {
  constructor(){
    super();
    this.voices=[];
    this.block=new Float32Array(128);
    this.port.onmessage=({data})=>{
      const {hz,velocity,tone,point,pan}=data;
      const voice=createVoice(sampleRate,hz,velocity,tone,point,Math.floor(sampleRate*(hz>700?1.7:3.25)));
      const angle=(pan+1)*Math.PI/4;
      voice.left=Math.cos(angle);voice.right=Math.sin(angle);
      if(this.voices.length>=32)this.voices.shift();
      this.voices.push(voice);
    };
  }
  process(inputs,outputs){
    const [left,right]=outputs[0];
    if(this.block.length!==left.length)this.block=new Float32Array(left.length);
    let active=0;
    for(let i=0;i<this.voices.length;i++){
      const voice=this.voices[i];
      const count=renderVoice(voice,this.block);
      for(let k=0;k<count;k++){
        left[k]+=this.block[k]*voice.left;
        right[k]+=this.block[k]*voice.right;
      }
      if(voice.age<voice.length)this.voices[active++]=voice;
    }
    this.voices.length=active;
    return true;
  }
}
registerProcessor('harp-plucks',HarpPlucks);
