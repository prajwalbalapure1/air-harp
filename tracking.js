import {distance,clamp} from './instrument.js';

const tips=[4,8,12,16,20];
export const bones=[[0,1,2,3,4],[0,5,6,7,8],[5,9,10,11,12],[9,13,14,15,16],[13,17,18,19,20],[17,0]];
export async function loadTracker(delegate="CPU"){
  const {FilesetResolver,HandLandmarker}=await import('./vision/vision_bundle.js');
  const fileset=await FilesetResolver.forVisionTasks(new URL('vision',import.meta.url).href);
  const config={baseOptions:{modelAssetPath:new URL('vision/hands.task',import.meta.url).href,delegate},
    runningMode:'VIDEO',numHands:2,minHandDetectionConfidence:.52,minHandPresenceConfidence:.52,minTrackingConfidence:.5};
  return HandLandmarker.createFromOptions(fileset,config);
}
function makeHand(points,last,now){
  const size=Math.max(18,distance(points[0],points[9]),distance(points[5],points[17]));
  const move=last?distance(points[9],last.pts[9]):Infinity;
  if(last&&(now-last.time>180||move>size*1.4))last=null;
  const pts=points.map((p,i)=>{
    if(!last)return p;
    const prev=last.pts[i];
    const alpha=clamp(.50+distance(p,prev)/size*4.2,.50,.98);
    return {x:prev.x+(p.x-prev.x)*alpha,y:prev.y+(p.y-prev.y)*alpha};
  });
  const span=distance(pts[4],pts[8])/size;
  return {pts,pinch:span<(last?.pinch ? .47 : .31),time:now,size,anchors:{},
    center:{x:(pts[4].x+pts[8].x)/2,y:(pts[4].y+pts[8].y)/2},last};
}

export class Gestures{
  constructor(events){this.events=events;this.reset()}
  reset(){
    this.hands=[];this.started=null;this.draft=null;
    this.quietUntil=0;this.lastSeen=0;
  }
  step(points,now){
    // A stalled video may resume directly with two open hands. Expire
    // the previous gesture before interpreting the next frame as a release.
    if(now-this.lastSeen>320){this.started=null;this.draft=null}
    const old=[...this.hands],next=[];
    // Greedy nearest-palm assignment allows a model to reorder its results.
    const pairs=[];
    points.forEach((pts,i)=>old.forEach((hand,j)=>pairs.push({i,j,d:distance(pts[9],hand.pts[9])})));
    const matched=[];
    for(const {i,j} of pairs.sort((a,b)=>a.d-b.d)){
      if(!matched[i]&&old[j]){matched[i]=old[j];old[j]=null}
    }
    points.forEach((pts,i)=>next.push(makeHand(pts,matched[i],now)));
    for(const h of next)if(h.last)h.last.last=null;
    this.hands=next;
    const both=next.length===2, pinched=both&&next.every(h=>h.pinch);
    if(both)this.lastSeen=now;
    if(pinched){
      this.started??=now;
      if(now-this.started>=55)this.draft=next.map(h=>h.center);
      this.quietUntil=now+105;
      return;
    }
    this.started=null;
    if(both&&!pinched){
      if(this.draft){
        this.events.place(...this.draft);
        this.quietUntil=now+135;
      }
      this.draft=null;
    }
    if(this.draft||now<this.quietUntil)return;
    for(const hand of next){
      if(!hand.last)continue;
      for(const i of tips){
        // Accumulate sub-pixel motion instead of throwing away slow swipes.
        const anchor=hand.last.anchors[i]??{point:hand.last.pts[i],time:hand.last.time};
        const p=anchor.point,q=hand.pts[i],d=distance(p,q);
        if(d<Math.max(2,hand.size*.018)){
          hand.anchors[i]=anchor;
          continue;
        }
        if(d<=hand.size*1.4)this.events.sweep(p,q,now-anchor.time);
      }
    }
  }
}
