import {HarpSound,clamp,distance,nearest,crossing} from './instrument.js';
import {Stage} from './view.js';
import {cameraBox,playArea,project,fitString,makeDraft} from './geometry.js';
import {Gestures} from './tracking.js';
import {FramePump,createDetector} from './detector.js';

const $=sel=>document.querySelector(sel), canvas=$('#harp'),stage=new Stage(canvas,$("#strings")),audio=new HarpSound();
const modes=[...document.querySelectorAll('[data-mode]')],hint=$('#hint'),feed=$('#feed'),cam=$('#camera');
const pointers=new Map(), history=[];
let w,h,area,box,strings=[],hover=null,mode='play',changes=0;
let tracker,stream,session=0,camera='off',lastFrame=-1,lastCheck=0;
const gestures=new Gestures({place:(a,b)=>addString(a,b),sweep:(p,q,dt)=>sweep(p,q,dt,true)});
const pump=new FramePump(time=>tracker.detect(feed,time),receiveHands,detectorFailed);
let frameHandle=null,failedWorker=false,lastDraw=-Infinity;
function layout(){
  w=canvas.clientWidth;h=canvas.clientHeight;stage.resize(w,h);hover=null;
  const top=$('header').getBoundingClientRect().bottom+4;
  const bottom=(hint.offsetHeight?hint:$('.dock')).getBoundingClientRect().top-(h<500?38:46);
  box=null;
  if(camera==='on'&&feed.videoWidth&&feed.videoHeight){
    box=cameraBox(w,h,feed.videoWidth,feed.videoHeight,top,bottom);
    Object.assign(feed.style,{left:box.x+'px',top:box.y+'px',width:box.width+'px',height:box.height+'px'});
  }
  area=playArea(w,h,top,bottom,box);
  for(const s of strings)fit(s);
  pointers.clear();gestures.reset();pump.reset();
}
function fit(s){return fitString(s,area)}
function defaults(){
  strings=Array.from({length:8},(_,i)=>fit({slot:i,note:i+5,color:i}));
  changes=8;
}
window.addEventListener('resize',layout);
feed.addEventListener('resize',()=>{if(camera==='on')layout()});
layout();defaults();
document.fonts.ready.then(layout);
function pluck(s,t,v,delay=0){
  const now=performance.now();
  const x=s.a.x+(s.b.x-s.a.x)*t,y=s.a.y+(s.b.y-s.a.y)*t;
  audio.play(s.note,v,t,2*x/w-1,delay);
  stage.pluck(s,{x,y,t},v,now+delay*1000);
  hint.classList.toggle('quiet',mode==='play'&&camera==='off');
}
function find(p,tolerance=19){
  let best=null;
  for(const s of strings){
    const n=nearest(p,s.a,s.b);
    if(n.d<tolerance){best={s,t:n.t};tolerance=n.d}
  }
  return best;
}
function sweep(a,b,dt,hand=false){
  const hits=[],now=performance.now();
  for(const s of strings){
    const hit=crossing(a,b,s.a,s.b);
    if(!hit||now-(s.hit?.now??-Infinity)<(hand?86:65))continue;
    hits.push({...hit,s});
  }
  hits.sort((p,q)=>p.order-q.order);
  for(const hit of hits){
    const speed=hit.normalSpeed/Math.max(6,dt)*800/Math.max(440,w);
    pluck(hit.s,hit.t,clamp(.18+Math.sqrt(speed)*.64),0);
  }
}
canvas.addEventListener('pointerdown',e=>{
  if(e.button!==0)return;
  canvas.setPointerCapture(e.pointerId);
  audio.unlock();const p={x:e.clientX,y:e.clientY};
  pointers.set(e.pointerId,{start:p,p,time:e.timeStamp});
  const target=find(p,e.pointerType==='touch'?25:19);
  if(mode==='play'&&target)pluck(target.s,target.t,.65);
  if(mode==='erase'&&target)removeString(target.s);
});
canvas.addEventListener('pointermove',e=>{
  const cur=pointers.get(e.pointerId),q={x:e.clientX,y:e.clientY};
  hover=mode==='draw'?null:find(q)?.s;
  canvas.classList.toggle('hover',!!hover);
  if(!cur)return;
  if(mode==='play')sweep(cur.p,q,e.timeStamp-cur.time);
  else if(mode==='erase'&&hover)removeString(hover);
  cur.p=q;cur.time=e.timeStamp;
});
canvas.addEventListener('pointerup',e=>{
  const cur=pointers.get(e.pointerId);
  if(!cur)return;
  const p={x:e.clientX,y:e.clientY};
  if(mode==='draw')addString(cur.start,p);
  else if(mode==='play')sweep(cur.p,p,e.timeStamp-cur.time);
  pointers.delete(e.pointerId);
  if(e.pointerType!=='mouse')hover=null;
});
canvas.addEventListener('pointerleave',()=>hover=null);
canvas.addEventListener('lostpointercapture',e=>pointers.delete(e.pointerId));
function frame(now){
  requestAnimationFrame(frame);
  if(camera==='on')processCamera(now);
  if(camera==='on'&&stage.lastHands===gestures.hands&&now-lastDraw<14)return;
  lastDraw=now;
  let drafts=[];
  if(mode==='draw')for(const pointer of pointers.values())drafts.push(draft(pointer.start,pointer.p));
  if(camera==='on'&&gestures.draft)drafts.push(draft(...gestures.draft));
  stage.render(now,strings,drafts,gestures.hands,hover,mode==='erase');
}
requestAnimationFrame(frame);

let noticeTimer;
function notice(text,action,callback,duration=4200){
  const box=$('#message'),button=box.querySelector('button');
  clearTimeout(noticeTimer);box.hidden=false;
  box.querySelector('span').textContent=text;
  button.hidden=!action;button.textContent=action||'';
  button.onclick=()=>{box.hidden=true;callback?.()};
  box.querySelector('.icon-button').onclick=()=>box.hidden=true;
  noticeTimer=setTimeout(()=>box.hidden=true,duration);
}
function updateHint(){
  let text='Tap or drag across the strings to play';
  if(mode==='draw')text='Drag to draw. Longer strings sound lower.';
  if(mode==='erase')text='Tap a string to erase it';
  if(!strings.length&&mode!=='draw')text='Select Draw to add a string';
  if(camera==='on'&&mode==='play')text=gestures.draft?'Release your pinch to set the string':'Pinch with both hands to draw. Swipe to play.';
  if(camera==='loading')text=stream?'Loading hand tracking…':'Allow camera access to play with your hands';
  if(hint.textContent!==text)hint.textContent=text;
  hint.classList.remove('quiet');
}
function setMode(to){
  mode=to;canvas.className=to;gestures.reset();pump.reset();
  pointers.clear();hover=null;
  modes.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)));
  updateHint();
}
modes.forEach(b=>b.onclick=()=>setMode(b.dataset.mode));
function snapshot(){
  history.push({strings:strings.map(({note,color,slot,start,end})=>({note,color,slot,start,end})),changes});
  if(history.length>40)history.shift();
  $('#message').hidden=true;
}
function undo(){
  if(!history.length)return;
  const prev=history.pop();
  strings=prev.strings.map(fit);changes=prev.changes;hover=null;
  setMode(strings.length||camera==='on'?'play':'draw');
  notice('Edit undone');
}
function draft(p,q){return makeDraft(p,q,area,changes)}
function addString(p,q){
  const s=draft(p,q);
  if(distance(s.a,s.b)<Math.max(12,area.reference*.095)){
    notice('Stretch a little farther to create a string');return;
  }
  if(strings.length>=24){notice('You have 24 strings. Erase one to add another.');return}
  snapshot();
  strings.push(s);changes++;
  pluck(s,.5,.46);updateHint();
}
function removeString(s){
  snapshot();strings=strings.filter(item=>item!==s);hover=null;updateHint();
}
$('#reset').onclick=()=>{
  snapshot();defaults();setMode('play');
  notice('Original strings restored','Undo',undo);
};
$('#clear').onclick=()=>{
  snapshot();strings=[];changes=0;$('#options').close();setMode(camera==='on'?'play':'draw');
  notice('Strings cleared','Undo',undo);
};
$('#undo').onclick=()=>{$('#options').close();undo()};
function showDialog(element){
  $('#message').hidden=true;
  pointers.clear();hover=null;gestures.reset();pump.reset();updateHint();element.showModal();
}
$('#help').onclick=()=>showDialog($('#guide'));
$('#settings').onclick=()=>{
  $('#clear').disabled=!strings.length;$('#undo').disabled=!history.length;
  showDialog($('#options'));
};
for(const dlg of document.querySelectorAll('dialog')){
  dlg.querySelector('.close').onclick=()=>dlg.close();
  dlg.addEventListener('click',e=>{
    if(e.target!==dlg)return;
    const r=dlg.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dlg.close();
  });
}
let lastLevel=75;
function setIcon(button,name,title){
  button.querySelector('use').setAttribute('href','#i-'+name);
  button.setAttribute('aria-label',title);button.title=title;
}
function slider(el,n){
  el.value=n;el.style.setProperty('--val',n+'%');
  el.setAttribute('aria-valuetext',n+'%');
  const label=document.querySelector('output[for="'+el.id+'"]');
  if(label)label.textContent=n+'%';
}
function setVolume(n){
  if(n>0)lastLevel=n;
  slider($('#volume'),n);slider($('#level'),n);audio.volume=n/100;audio.update();
  setIcon($('#mute'),n?'volume':'mute',n?'Mute':'Unmute');
}
$('#mute').onclick=()=>setVolume(audio.volume?0:lastLevel);
for(const id of ['#volume','#level'])$(id).oninput=e=>setVolume(+e.target.value);
for(const [id,key] of [['#reverb','space'],['#brightness','tone']]){
  const el=$(id);
  el.oninput=()=>{slider(el,+el.value);audio[key]=el.value/100;audio.update()};
  el.oninput();
}
setVolume(+$('#volume').value);
$('#labels').onchange=e=>stage.labels=e.target.checked;
$('#skeleton').onchange=e=>stage.landmarks=e.target.checked;
const full=$('#fullscreen');
if(!document.fullscreenEnabled&&!document.webkitFullscreenEnabled)full.hidden=true;
full.onclick=async()=>{
  try{
    if(document.fullscreenElement||document.webkitFullscreenElement)
      await (document.exitFullscreen||document.webkitExitFullscreen).call(document);
    else{
      const root=document.documentElement;
      await (root.requestFullscreen||root.webkitRequestFullscreen).call(root);
    }
  }catch{notice('Open this app in a browser tab to use full screen.')}
};
function fullChanged(){
  const active=document.fullscreenElement||document.webkitFullscreenElement;
  setIcon(full,active?'small':'full',active?'Exit full screen':'Enter full screen');
}
for(const event of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(event,fullChanged);
window.addEventListener('keydown',e=>{
  if(e.repeat||e.altKey||$('dialog[open]'))return;
  const key=e.key.toLowerCase();
  if(e.ctrlKey||e.metaKey){
    if(key==='z'){e.preventDefault();undo()}
    return;
  }
  const index=/^[1-9]$/.test(key)?Number(key)-1:'asdfghjk'.indexOf(key);
  if(index>=0&&strings[index]){
    e.preventDefault();audio.unlock();pluck(strings[index],.5,.7);
  }
  if(key==='escape')setMode('play');
});

const status=$('#status');
let trackerLoad=null;
function setCamera(state){
  camera=state;stage.live=state==='on';gestures.reset();pump.reset();
  $('#stage').classList.toggle('live',stage.live);
  status.hidden=!stage.live;
  cam.classList.toggle('busy',state==='loading');
  cam.querySelector('span').textContent=state==='off'?'Start camera':state==='loading'?'Cancel':'Stop camera';
  if(stage.live)status.textContent='Looking for hands';
  updateHint();layout();
  if(frameHandle!==null)feed.cancelVideoFrameCallback?.(frameHandle);
  frameHandle=null;
  if(stage.live&&feed.requestVideoFrameCallback)frameHandle=feed.requestVideoFrameCallback(onVideoFrame);
}
function closeCamera(){
  session++;
  if(stream)stream.getTracks().forEach(t=>t.stop());
  stream=null;feed.pause();feed.srcObject=null;lastFrame=-1;
  setCamera('off');
}
async function startCamera(){
  if(!navigator.mediaDevices?.getUserMedia||!window.isSecureContext){
    notice('Open the secure site in your browser to use the camera. Touch and mouse still work.',null,null,8000);return;
  }
  $('#message').hidden=true;
  const mine=++session;
  setMode('play');setCamera('loading');
  let granted=false,loadTimer;
  try{
    const input=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'user'},width:{ideal:640},height:{ideal:480},frameRate:{ideal:60,max:60}},audio:false});
    if(mine!==session){input.getTracks().forEach(t=>t.stop());return}
    granted=true;
    stream=input;
    input.getVideoTracks()[0].onended=()=>{if(mine===session){closeCamera();notice('Camera disconnected')}};
    feed.srcObject=stream;
    hint.textContent='Loading hand tracking…';
    trackerLoad??=createDetector(!failedWorker).catch(err=>{trackerLoad=null;throw err});
    const timeout=new Promise((_,reject)=>{
      loadTimer=setTimeout(()=>reject(new Error('Hand tracking took too long')),45000);
    });
    const [model]=await Promise.race([Promise.all([trackerLoad,feed.play()]),timeout]);
    if(mine!==session)return;
    tracker=model;
    setCamera('on');
  }catch(error){
    if(mine!==session)return;
    closeCamera();
    const reasons={
      NotAllowedError:'Camera access is blocked. Open the site in your browser and allow camera access in site settings.',
      NotFoundError:'No camera found. You can still play by touch, mouse or keyboard.',
      NotReadableError:'Your camera is busy. Close other apps using it, then try again.',
      AbortError:'The camera was interrupted. Start it again when ready.'
    };
    const msg=granted?'Hand tracking could not start. Check your connection and WebGL support, then try again.':reasons[error.name]||'Could not access the camera. Try again in a browser tab.';
    notice(msg,'Retry',()=>cam.click(),9000);
  }finally{clearTimeout(loadTimer)}
}
function acceptingFrames(){
  return camera==='on'&&mode==='play'&&tracker&&box&&!$('dialog[open]');
}
function onVideoFrame(){
  if(camera!=='on')return;
  frameHandle=feed.requestVideoFrameCallback(onVideoFrame);
  submitVideo(performance.now());
}
function submitVideo(now){
  if(!acceptingFrames()||feed.readyState<2)return;
  // Leave the UI thread breathing room on browsers without worker video.
  if(now-lastCheck<(tracker.background?1:27))return;
  lastFrame=feed.currentTime;lastCheck=now;
  pump.offer(now);
}
function processCamera(now){
  if(mode!=='play'){
    if(status.textContent!=='Gestures paused')status.textContent='Gestures paused';
    return;
  }
  if(frameHandle===null&&feed.currentTime!==lastFrame)submitVideo(now);
  if(now-lastCheck>320&&(gestures.hands.length||gestures.draft)){
    gestures.reset();pump.reset();updateHint();status.textContent='Waiting for video';
  }
}
function receiveHands(landmarks,time){
  if(!acceptingFrames()||performance.now()-time>320)return;
  const pts=landmarks.map(hand=>hand.map(p=>project(p,box)));
  const drawing=!!gestures.draft;
  gestures.step(pts,time);
  const label=!pts.length?'Looking for hands':gestures.draft?'Drawing a string':pts.length===2?'2 hands tracked':'1 hand tracked';
  if(label!==status.textContent)status.textContent=label;
  if(drawing!==!!gestures.draft)updateHint();
}
async function detectorFailed(){
  const fallback=tracker?.background;
  if(fallback)failedWorker=true;
  try{tracker?.close()}catch{}
  tracker=null;trackerLoad=null;
  gestures.reset();pump.reset();
  if(camera!=='on')return;
  if(fallback){
    status.textContent='Restarting tracking…';
    const mine=session;
    try{
      trackerLoad=createDetector(false).catch(err=>{trackerLoad=null;throw err});
      const detector=await trackerLoad;
      if(mine===session)tracker=detector;
      return;
    }catch{if(mine!==session)return}
  }
  closeCamera();
  notice('Hand tracking stopped. You can restart the camera or play by touch.','Retry',()=>cam.click(),8000);
}
cam.onclick=()=>{
  if(camera!=='off')closeCamera();
  else{audio.unlock();startCamera()}
};
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){
    if(camera!=='off')closeCamera();
    pointers.clear();hover=null;
  }
});
window.addEventListener('pagehide',closeCamera);
