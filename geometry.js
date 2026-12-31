import {clamp,distance,noteFor,initialLength} from './instrument.js';

// Keep the whole camera image on screen, with the optical axis as close
// to the middle of the playing area as the screen edges allow.
export function cameraBox(w,h,vw,vh,top,bottom){
  const ratio=Math.min(w/vw,h/vh);
  const width=Math.min(w,vw*ratio),height=Math.min(h,vh*ratio);
  return {x:(w-width)/2,y:clamp((top+bottom-height)/2,0,h-height),width,height};
}
export function project(p,box){
  return {x:box.x+(1-p.x)*box.width,y:box.y+p.y*box.height};
}
export function playArea(w,h,top,bottom,box){
  const x=box?.x??0,width=box?.width??w;
  const y=Math.max(top,box?.y??0);
  const height=Math.max(1,Math.min(bottom,box?box.y+box.height:h)-y);
  // The longest available diagonal should be enough for the lowest note.
  const reference=Math.min(height*.805*(width<500 ? .94 : 1),Math.hypot(Math.max(1,width-26),height)/2**(5/8));
  return {x,y,width,height,reference};
}
export function fitString(s,area){
  const {x,y,width,height,reference}=area;
  if(s.slot!=null){
    const n=s.slot;
    const span=Math.min(width*(width<660 ? .844 : .704),1130);
    const ax=x+width/2+span*(n/7-.5);
    const ay=y+height*[.106,.132,.178,.246,.32,.375,.4,.392][n];
    s.a={x:ax,y:ay};s.b={x:ax,y:ay+initialLength(n,reference)};
  }else{
    const pixel=p=>({x:x+p.x*width,y:y+p.y*height});
    s.a=pixel(s.start);s.b=pixel(s.end);
  }
  s.hit=null;
  return s;
}
export function makeDraft(p,q,area,changes){
  const {x,y,width,height,reference}=area;
  const bound=a=>({x:clamp(a.x,x+13,x+width-13),y:clamp(a.y,y,y+height)});
  const a=bound(p),b=bound(q);
  const norm=p=>({x:(p.x-x)/width,y:(p.y-y)/height});
  return {a,b,note:noteFor(distance(a,b),reference),color:changes%8,start:norm(a),end:norm(b)};
}
