import assert from 'node:assert/strict';
import test from 'node:test';
import {FramePump,createDetector} from '../detector.js';
import {createVoice,renderVoice,synthesize,scale,HarpSound} from '../instrument.js';
import {Gestures} from '../tracking.js';

test('a slow detector gets only the newest available frame, with one operation in flight',async()=>{
  const requests=[],results=[],jobs=[];
  const pump=new FramePump(time=>{
    requests.push(time);return new Promise(resolve=>jobs.push(resolve));
  },(value,time)=>results.push([value,time]),assert.fail);
  const processing=pump.offer(1);
  for(let time=2;time<=12;time++)pump.offer(time);
  assert.deepEqual(requests,[1]);
  jobs.shift()('a');await Promise.resolve();
  assert.deepEqual(requests,[1,12]);
  jobs.shift()('b');await processing;
  assert.deepEqual(results,[['a',1],['b',12]]);
  assert.equal(pump.busy,false);
});

test('camera stop invalidates both outstanding and queued work',async()=>{
  let done,calls=0;
  const pump=new FramePump(()=>{calls++;return new Promise(r=>{done=r})},assert.fail,assert.fail);
  const processing=pump.offer(1);pump.offer(2);pump.reset();done([]);await processing;
  assert.equal(calls,1);assert.equal(pump.busy,false);
});

test('a detector failure frees the pipeline for the CPU fallback',async()=>{
  const errors=[],results=[];
  const pump=new FramePump(()=>{throw Error('lost context')},v=>results.push(v),e=>errors.push(e.message));
  await pump.offer(1);pump.detect=async()=>[21,21];await pump.offer(2);
  assert.deepEqual(errors,['lost context']);assert.deepEqual(results,[[21,21]]);
});

test('worker forwards a single bitmap and returns landmarks without buffering video',async t=>{
  let closed=false,transfers=0,stamp;
  globalThis.OffscreenCanvas=class {};
  globalThis.createImageBitmap=async video=>({width:video.videoWidth,height:video.videoHeight});
  globalThis.Worker=class {
    constructor(url){assert.ok(url.href.endsWith('tracker-worker.js'));queueMicrotask(()=>this.onmessage({data:{ready:true}}))}
    postMessage({bitmap,time},transfer){
      assert.equal(bitmap.width,640);assert.equal(transfer[0],bitmap);transfers++;stamp=time;
      queueMicrotask(()=>this.onmessage({data:{landmarks:[[1],[2]]}}));
    }
    terminate(){closed=true}
  };
  t.after(()=>{delete globalThis.OffscreenCanvas;delete globalThis.Worker;delete globalThis.createImageBitmap});
  const tracker=await createDetector();
  assert.equal(tracker.background,true);
  const result=await tracker.detect({videoWidth:640,videoHeight:480},40);
  assert.deepEqual(result,[[1],[2]]);assert.equal(transfers,1);assert.equal(stamp,40);
  tracker.close();assert.ok(closed);
});

test('control motion follows a quick reversal with less than a frame of smoothing',()=>{
  const g=new Gestures({sweep(){},place(){}});
  const hand=x=>Array.from({length:21},(_,i)=>({x:x+(i===4?65:0),y:i===0?180:80}));
  for(const [i,x] of [10,24,38,52,38,24].entries()){
    g.step([hand(x)],i*33);
    assert.ok(Math.abs(g.hands[0].pts[8].x-x)<1);
  }
});

test('streamed note samples match complete Karplus–Strong buffers for all 24 pitches',()=>{
  const random=Math.random;
  try{
    let seed;
    Math.random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
    for(const {hz} of scale){
      const wave=new Float32Array(12517),live=new Float32Array(wave.length);
      seed=37;synthesize(wave,48000,hz,.83,.57,.39);
      seed=37;const v=createVoice(48000,hz,.83,.57,.39,wave.length);
      for(let i=0;i<live.length;i+=128)renderVoice(v,live.subarray(i,i+128));
      assert.deepEqual(live,wave);
    }
  }finally{Math.random=random}
});

test('the worklet generates stereo audio on the first block and releases every voice',async t=>{
  let Processor;
  globalThis.AudioWorkletProcessor=class {port={}};
  globalThis.sampleRate=48000;
  globalThis.registerProcessor=(name,ctor)=>{assert.equal(name,'harp-plucks');Processor=ctor};
  t.after(()=>{delete globalThis.AudioWorkletProcessor;delete globalThis.registerProcessor;delete globalThis.sampleRate});
  await import('../plucks.js');
  const processor=new Processor(),sound=new HarpSound();
  sound.context={};sound.processor={port:{postMessage:data=>processor.port.onmessage({data})}};
  for(let i=0;i<8;i++)sound.play(i+5,.9,.51,.3);
  assert.equal(processor.voices.length,8);
  const left=new Float32Array(128),right=new Float32Array(128);
  processor.process([],[[left,right]]);
  assert.ok(left.some(v=>Math.abs(v)>.002));assert.ok(right.some(v=>Math.abs(v)>.002));
  for(let i=0;i<1220;i++)processor.process([],[[left.fill(0),right.fill(0)]]);
  assert.equal(processor.voices.length,0);
  assert.ok(!left.some(Boolean)&&!right.some(Boolean));
});

test('the direct AudioBuffer path plays when no worklet is available',()=>{
  const sound=new HarpSound();
  let started=false;
  sound.context={sampleRate:44100,currentTime:1.5,
    createBuffer:(_,length)=>({getChannelData:()=>new Float32Array(length)}),
    createBufferSource:()=>({connect(){},start(when){started=when===1.5}})
  };
  sound.play(4,.53,.4,.2);
  assert.ok(started);
});
