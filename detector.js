import {loadTracker} from './tracking.js';

// Capture only when the detector is free. While it works, store a single
// timestamp and replace it on every video frame, never a queue of images.
export class FramePump{
  constructor(detect,receive,fail){
    this.detect=detect;this.receive=receive;this.fail=fail;
    this.busy=false;this.latest=null;this.generation=0;
  }
  reset(){this.generation++;this.latest=null}
  async offer(time){
    if(this.busy){this.latest=time;return}
    this.busy=true;
    try{
      do{
        this.latest=null;
        const generation=this.generation;
        const hands=await this.detect(time);
        if(generation===this.generation)this.receive(hands,time);
        time=this.latest;
      }while(time!==null);
    }catch(err){
      this.latest=null;
      this.fail(err);
    }finally{this.busy=false}
  }
}

async function workerDetector(){
  const worker=new Worker(new URL('./tracker-worker.js',import.meta.url));
  let waiting,closed=false;
  function fail(){
    closed=true;
    worker.terminate();
    if(waiting){
      clearTimeout(waiting.timer);
      waiting.reject(new Error('Background detector unavailable'));
      waiting=null;
    }
  }
  function replyWithin(ms){
    return new Promise((resolve,reject)=>{
      waiting={resolve,reject,timer:setTimeout(fail,ms)};
    });
  }
  worker.onerror=worker.onmessageerror=fail;
  worker.onmessage=({data})=>{
    if(data.error)return fail();
    if(!waiting)return;
    clearTimeout(waiting.timer);
    waiting.resolve(data.landmarks);
    waiting=null;
  };
  await replyWithin(28000);
  return {
    background:true,
    async detect(video,time){
      if(closed)throw new Error('Worker unavailable');
      const bitmap=await createImageBitmap(video);
      if(closed){bitmap.close();throw new Error('Worker closed')}
      try{worker.postMessage({bitmap,time},[bitmap])}
      catch(err){bitmap.close();throw err}
      return replyWithin(4000);
    },
    close:fail
  };
}

export async function createDetector(background=true){
  if(background&&typeof Worker==='function'&&typeof OffscreenCanvas==='function'&&typeof createImageBitmap==='function'){
    try{return await workerDetector()}catch{/* CPU path for browsers without worker support. */}
  }
  const tracker=await loadTracker();
  return {
    background:false,
    detect:(video,time)=>tracker.detectForVideo(video,time).landmarks,
    close:()=>tracker.close()
  };
}
