import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {crossing,nearest,noteFor,initialLength,scale,distance,synthesize} from '../instrument.js';
import {cameraBox,playArea,project,fitString,makeDraft} from '../geometry.js';
import {Gestures} from '../tracking.js';
import {FilesetResolver} from '../vision/vision_bundle.js';

function hand(x,pinch=false){
  const pts=Array.from({length:21},()=>({x:x-45,y:210}));
  pts[0].y+=120;pts[8]={x,y:125};pts[4]={x:x+(pinch?9:80),y:125};
  return pts;
}
const a={x:160,y:34},b={x:160,y:156};
function simulate(){
  const hits=[],placements=[];
  const g=new Gestures({
    place:(...p)=>placements.push(p),
    sweep:(p,q,dt)=>{const hit=crossing(p,q,a,b);if(hit)hits.push({hit,dt})}
  });
  return {g,hits,placements};
}
test('a slow fingertip at one pixel per frame plucks once',()=>{
  const {g,hits}=simulate();
  for(let n=0;n<=50;n++)g.step([hand(135+n)],n*33);
  assert.equal(hits.length,1);assert.ok(hits[0].dt>33);
});
test('subpixel jitter near a string stays silent',()=>{
  const {g,hits}=simulate();
  for(let n=0;n<30;n++)g.step([hand(160+Math.sin(n)*.5)],n*33);
  assert.equal(hits.length,0);
});
test('a fast strum hits three strings in spatial order and misses the fourth',()=>{
  const hits=[140,100,180,220].map(x=>crossing({x:90,y:80},{x:190,y:80},{x,y:40},{x,y:120}));
  assert.deepEqual(hits.filter(Boolean).sort((l,r)=>l.order-r.order).map(e=>e.x),[100,140,180]);
  assert.equal(crossing({x:140,y:170},{x:170,y:170},a,b),null);
  assert.equal(crossing({x:140,y:39},{x:140,y:150},a,b),null);
  assert.equal(nearest({x:160,y:159},a,b).d,3);
});
test('one placement after pinch, release and reordered hand detections',()=>{
  const {g,placements,hits}=simulate();
  g.step([hand(60,true),hand(250,true)],0);
  g.step([hand(250,true),hand(60,true)],75);
  assert.ok(g.draft);g.step([hand(60),hand(250)],115);g.step([hand(60),hand(250)],180);
  assert.equal(placements.length,1);assert.equal(hits.length,0);
  assert.ok(distance(...placements[0])>185);
});
test('lost hands or a stalled camera discard the previous pinch',()=>{
  for(const loss of [false,true]){
    const {g,placements,hits}=simulate();
    g.step([hand(60,true),hand(250,true)],0);g.step([hand(60,true),hand(250,true)],75);
    assert.ok(g.draft);
    if(loss)g.step([],680);
    g.step([hand(60),hand(250)],2000);
    assert.equal(placements.length,0);assert.equal(hits.length,0);
  }
});
const screens=[[320,568,60,337],[390,844,61,593],[430,932,95,685],[568,320,55,220],[844,390,55,272],[768,1024,92,800],[1366,768,79,570],[1920,1080,96,850]];
const cameras=[[960,720],[1280,720],[720,1280],[720,960]];
test('camera positions and every initial string stay in view in 32 layouts',()=>{
  for(const [w,h,top,bottom] of screens)for(const [vw,vh] of cameras){
    const box=cameraBox(w,h,vw,vh,top,bottom);
    const area=playArea(w,h,top,bottom,box);
    const l=project({x:1,y:0},box),r=project({x:0,y:1},box);
    assert.ok(l.x>=-1e-6&&l.y>=-1e-6&&r.x<=w+1e-6&&r.y<=h+1e-6);
    assert.ok(Math.abs(box.width/box.height-vw/vh)<1e-6);
    for(let slot=0;slot<8;slot++){
      const s=fitString({slot},area);
      assert.ok(s.a.x>=l.x&&s.a.x<=r.x&&s.a.y>=Math.max(l.y,top)&&s.b.y<=Math.min(r.y,bottom)+1e-6);
      assert.equal(noteFor(distance(s.a,s.b),area.reference),slot+5);
    }
  }
});
test('all 24 notes can be drawn in each tested touch layout',()=>{
  for(const [w,h,top,bottom] of screens){
    const area=playArea(w,h,top,bottom);
    const length=Math.hypot(w-26,bottom-top);
    for(let i=0;i<24;i++){
      const k=initialLength(i-5,area.reference)/length;
      const s=makeDraft({x:13,y:top},{x:13+(w-26)*k,y:top+(bottom-top)*k},area,0);
      assert.ok(distance(s.a,s.b)>=Math.max(12,area.reference*.095));
      assert.equal(s.note,i);
    }
  }
});
test('drawn strings retain pitch and relative position when rotating',()=>{
  const portrait=playArea(390,844,60,593),landscape=playArea(844,390,55,272);
  const s=makeDraft({x:60,y:80},{x:240,y:315},portrait,3);
  const saved=structuredClone(s);
  fitString(s,landscape);assert.equal(s.note,saved.note);fitString(s,portrait);
  assert.ok(distance(s.a,saved.a)<.001&&distance(s.b,saved.b)<.001);
});
test('24 pitches are audible, finite and in tune at 44.1 and 48 kHz',()=>{
  // Fix the excitation noise so regressions are reproducible.
  const random=Math.random;let seed=129;
  Math.random=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
  try{
    assert.equal(scale.length,24);
    for(const rate of [44100,48000])for(const {label,hz} of scale){
      const wave=new Float32Array(rate);
      synthesize(wave,rate,hz,.7,.55,.5);
      assert.ok(wave.every(Number.isFinite));assert.ok(wave.some(x=>Math.abs(x)>.04));
      const period=rate/hz;
      let error=Infinity,best;
      for(let p=Math.floor(.9*period);p<=Math.ceil(1.1*period);p++){
        let e=0;
        for(let t=900;t<4200;t++)e+=(wave[t+p]-wave[t])**2;
        if(e<error){best=p;error=e}
      }
      assert.ok(Math.abs(best-period)<1,label+' at '+rate);
    }
  }finally{Math.random=random}
});
test('MediaPipe model bundle, loaders and both WASM variants are present',async()=>{
  const path=new URL('../vision/',import.meta.url);
  const spec=await FilesetResolver.forVisionTasks(path.href.slice(0,-1));
  for(const f of [spec.wasmLoaderPath,spec.wasmBinaryPath])assert.ok(fs.existsSync(new URL(f)));
  for(const name of ['vision_wasm_internal','vision_wasm_nosimd_internal']){
    assert.ok(fs.existsSync(new URL(name+'.js',path)));
    assert.ok(WebAssembly.validate(fs.readFileSync(new URL(name+'.wasm',path))));
  }
  const bundle=fs.readFileSync(new URL('hands.task',path));
  assert.ok(bundle.includes('hand_detector.tflite'));assert.ok(bundle.includes('hand_landmarks_detector.tflite'));
});
test('fast plucks have more energy and high-frequency content than gentle ones',()=>{
  const random=Math.random;
  try{
    function measure(velocity){
      let seed=889,energy=0,high=0;
      Math.random=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
      const wave=new Float32Array(4800);
      synthesize(wave,48000,scale[7].hz,velocity,.55,.5);
      for(let i=1;i<wave.length;i++){energy+=wave[i]**2;high+=(wave[i]-wave[i-1])**2}
      return {energy,ratio:high/energy};
    }
    const loud=measure(.9),quiet=measure(.2);
    assert.ok(loud.energy>quiet.energy);assert.ok(loud.ratio>quiet.ratio);
  }finally{Math.random=random}
});
test('HTML assets and control IDs resolve and icons have matching symbols',()=>{
  const url=new URL('../index.html',import.meta.url);
  const html=fs.readFileSync(url,'utf8');
  const app=fs.readFileSync(new URL('app.js',url),'utf8');
  const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(ids.length,new Set(ids).size);
  for(const [,name] of app.matchAll(/\$\('#([^']+)'\)/g))assert.ok(ids.includes(name),name);
  for(const [,ref] of html.matchAll(/(?:href|src)="([^"]+)"/g)){
    if(ref.startsWith('#'))assert.ok(ids.includes(ref.slice(1)),ref);
    else assert.ok(fs.existsSync(new URL(ref,url)),ref);
  }
});

// Exercise the app's event handlers in isolation with camera and display doubles.
test('touch, keyboard, undo, blocked camera and cancelled camera requests',async t=>{
  const events=new Map();
  function element(id){
    if(events.has(id))return events.get(id);
    const handlers=new Map();
    const e={id,value:75,style:{setProperty(){}},classList:{toggle(){},remove(){}},
      setAttribute(k,v){this[k]=v},querySelector(q){return element(id+' '+q)},
      addEventListener(k,cb){handlers.set(k,cb)},fire(k,ev){handlers.get(k)(ev)},
      pause(){},setPointerCapture(){},close(){},getContext(){return {canvas:this,setTransform(){}}},
      getBoundingClientRect(){return {top:644,bottom:57}},offsetHeight:40,
      clientWidth:390,clientHeight:844};
    events.set(id,e);
    return e;
  }
  const restore=[];
  function stub(k,v){
    const prev=Object.getOwnPropertyDescriptor(globalThis,k);
    restore.push(()=>prev?Object.defineProperty(globalThis,k,prev):delete globalThis[k]);
    Object.defineProperty(globalThis,k,{configurable:true,value:v});
  }
  t.after(()=>{for(const f of restore)f()});
  const buttons=['play','draw','erase'].map(mode=>Object.assign(element(mode),{dataset:{mode}}));
  const doc=element('document'),win=element('window');
  doc.fonts={ready:Promise.resolve()};
  doc.querySelector=q=>q==='dialog[open]'?null:element(q);
  doc.querySelectorAll=q=>q==='[data-mode]'?buttons:[];
  win.isSecureContext=true;
  let frame,strings,calls=[],getMedia;
  stub('document',doc);stub('window',win);stub('matchMedia',()=>({matches:false}));
  stub('devicePixelRatio',2);stub('requestAnimationFrame',fn=>{frame=fn});
  stub('setTimeout',()=>0);stub('clearTimeout',()=>{});
  stub('navigator',{mediaDevices:{getUserMedia:params=>{calls.push(params);return getMedia()}}});
  const {Stage}=await import('../view.js');
  t.mock.method(Stage.prototype,'render',(_now,s)=>{strings=s});
  await import('../app.js');
  frame(0);assert.equal(strings.length,8);
  const c=element('#harp');
  function drag(x,y,X,Y){
    const props={button:0,pointerId:1,pointerType:'touch'};
    c.fire('pointerdown',{...props,clientX:x,clientY:y,timeStamp:0});
    c.fire('pointermove',{...props,clientX:X,clientY:Y,timeStamp:30});
    c.fire('pointerup',{...props,clientX:X,clientY:Y,timeStamp:31});
    frame(40);
  }
  drag(0,340,390,340);assert.ok(strings.every(s=>s.hit));
  win.fire('keydown',{key:'a',preventDefault(){}});assert.equal(strings[0].hit.v,.7);
  buttons[1].onclick();drag(58,188,307,266);assert.equal(strings.length,9);
  const ninth=strings[8].note;
  buttons[2].onclick();drag(58,188,58,188);assert.equal(strings.length,8);
  element('#undo').onclick();frame(90);assert.equal(strings.length,9);assert.equal(strings[8].note,ninth);
  element('#clear').onclick();frame(100);assert.equal(strings.length,0);
  element('#reset').onclick();frame(110);assert.equal(strings.length,8);
  element('#mute').onclick();assert.equal(element('#volume').value,0);
  element('#mute').onclick();assert.equal(element('#level').value,75);
  const camera=element('#camera');
  const tick=()=>new Promise(r=>setImmediate(r));
  assert.equal(calls.length,0);
  getMedia=async()=>{throw new DOMException('Blocked','NotAllowedError')};
  camera.onclick();await tick();
  assert.match(element('#message span').textContent,/blocked/);
  assert.equal(element('#camera span').textContent,'Start camera');
  assert.equal(calls[0].audio,false);
  let grant,stopped=false;
  getMedia=()=>new Promise(r=>{grant=r});
  camera.onclick();assert.equal(element('#camera span').textContent,'Cancel');
  camera.onclick();grant({getTracks:()=>[{stop(){stopped=true}}]});await tick();
  assert.ok(stopped);assert.equal(element('#camera span').textContent,'Start camera');
  assert.equal(element('#feed').srcObject,null);
  drag(0,340,390,340);assert.ok(strings.every(s=>s.hit));
});
