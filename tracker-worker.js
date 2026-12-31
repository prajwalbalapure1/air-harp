// MediaPipe's WASM bootstrap uses importScripts, so this is a classic worker.
let tracker;
async function initialize(){
  if(typeof OffscreenCanvas!=='function')throw new Error('No worker canvas');
  const {loadTracker}=await import('./tracking.js');
  try{tracker=await loadTracker('GPU')}
  catch{tracker=await loadTracker('CPU')}
  self.postMessage({ready:true});
}
self.onmessage=({data:{bitmap,time}})=>{
  try{
    const {landmarks}=tracker.detectForVideo(bitmap,time);
    self.postMessage({landmarks});
  }catch{
    self.postMessage({error:true});
  }finally{bitmap.close()}
};
initialize().catch(()=>self.postMessage({error:true}));
