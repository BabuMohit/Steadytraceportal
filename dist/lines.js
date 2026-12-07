'use strict';
// Input includes a white margin so all strokes have a background neighbour.
function inkMask(gray,w,h,level) {
  const smooth=new Uint8Array(gray.length).fill(255);
  const hist=new Uint32Array(256);
  let sum=0, count=0;
  for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++) {
    const i=y*w+x;
    const value=Math.round((gray[i-w-1]+2*gray[i-w]+gray[i-w+1]+2*gray[i-1]+4*gray[i]+2*gray[i+1]+gray[i+w-1]+2*gray[i+w]+gray[i+w+1])/16);
    smooth[i]=value;hist[value]++;sum+=value;count++;
  }
  let mass=0,subtotal=0,best=0,cut=128;
  for(let v=0;v<255;v++) {
    mass+=hist[v];subtotal+=hist[v]*v;
    if (!mass || mass===count) continue;
    const contrast=subtotal/mass-(sum-subtotal)/(count-mass);
    const score=mass*(count-mass)*contrast*contrast;
    if(score>best){best=score;cut=v;}
  }
  const mask=new Uint8Array(gray.length);
  const threshold=Math.min(248,Math.max(10,cut+22-44*level));
  for(let i=w+1;i<mask.length-w-1;i++) mask[i]=smooth[i]<=threshold?1:0;
  return mask;
}
function morph(mask,w,h,dilate) {
  const out=new Uint8Array(mask.length);
  const offsets=[-w-1,-w,-w+1,-1,0,1,w-1,w,w+1];
  for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++) {
    const i=y*w+x;
    let value=dilate?0:1;
    for(const d of offsets) if(mask[i+d]===Number(dilate)){value=Number(dilate);break;}
    out[i]=value;
  }
  return out;
}
function outerContour(mask,w,h) {
  // Two dilations and erosions bridge gaps of a few pixels before the fill.
  for(const expand of [true,true,false,false]) mask=morph(mask,w,h,expand);
  const exterior=new Uint8Array(mask.length),queue=new Int32Array(mask.length);
  let head=0,tail=1;exterior[0]=1;
  function visit(i) {
    if(!mask[i] && !exterior[i]){exterior[i]=1;queue[tail++]=i;}
  }
  while(head<tail){
    const i=queue[head++],x=i%w;
    if(x>0)visit(i-1);if(x<w-1)visit(i+1);
    if(i>=w)visit(i-w);if(i<mask.length-w)visit(i+w);
  }
  const boundary=new Uint8Array(mask.length);
  for(let i=w+1;i<mask.length-w-1;i++) if(mask[i] &&
    (exterior[i-1]||exterior[i+1]||exterior[i-w]||exterior[i+w])) boundary[i]=1;
  return boundary;
}
function thinInk(mask,w) {
  // Zhang–Suen deletes each subiteration's candidates simultaneously.
  const ring=[-w,-w+1,1,w+1,w,w-1,-1,-w-1];
  const rules=[new Uint8Array(256),new Uint8Array(256)];
  for(let bits=0;bits<256;bits++){
    const p=ring.map((_,i)=>(bits>>i)&1);
    const n=p.reduce((a,b)=>a+b,0);
    const rises=p.filter((v,i)=>!v && p[(i+1)%8]).length;
    if(n<2||n>6||rises!==1)continue;
    rules[0][bits]=!(p[0]*p[2]*p[4] || p[2]*p[4]*p[6]);
    rules[1][bits]=!(p[0]*p[2]*p[6] || p[0]*p[4]*p[6]);
  }
  const active=new Int32Array(mask.length),remove=new Int32Array(mask.length);
  let size=0;
  for(let i=0;i<mask.length;i++)if(mask[i])active[size++]=i;
  let changed;
  do {
    changed=false;
    for(const rule of rules){
      let kept=0,removed=0;
      for(let k=0;k<size;k++){
        const i=active[k];let bits=0;
        for(let d=0;d<8;d++)bits|=mask[i+ring[d]]<<d;
        if(rule[bits])remove[removed++]=i;
        else active[kept++]=i;
      }
      for(let k=0;k<removed;k++)mask[remove[k]]=0;
      size=kept;changed ||= removed>0;
    }
  }while(changed);
}
function segmentDistance(p,a,b) {
  const dx=b.x-a.x,dy=b.y-a.y;
  const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
}
function simplifyPath(points,tolerance) {
  const keep=new Uint8Array(points.length),last=points.length-1,stack=[[0,last]];
  keep[0]=keep[last]=1;
  while(stack.length){
    const [a,b]=stack.pop();let far=tolerance,pivot=-1;
    for(let i=a+1;i<b;i++){
      const distance=segmentDistance(points[i],points[a],points[b]);
      if(distance>far){far=distance;pivot=i;}
    }
    if(pivot>=0){keep[pivot]=1;stack.push([a,pivot],[pivot,b]);}
  }
  return points.filter((_,i)=>keep[i]);
}
function traceLines(mask,w,minLength,silhouette) {
  const dirs=[1,w+1,w,w-1,-1,-w-1,-w,-w+1];
  const links=new Uint8Array(mask.length),degree=new Uint8Array(mask.length);
  for(let i=0;i<mask.length;i++)if(mask[i]){
    for(let d=0;d<8;d++){
      if(!mask[i+dirs[d]])continue;
      // Don't shortcut around a right angle and invent a junction.
      if(d%2 && (mask[i+dirs[d-1]] || mask[i+dirs[(d+1)%8]]))continue;
      links[i]|=1<<d;degree[i]++;
    }
  }
  const paths=[];
  if(minLength<=1){
    for(let i=0;i<mask.length;i++)if(mask[i] && !degree[i]){
      const x=i%w, y=Math.floor(i/w)+0.5;
      paths.push([{x:x+0.25,y},{x:x+0.75,y}]);
    }
  }
  function walk(start,d){
    let i=start,length=0;
    const points=[{x:i%w+.5,y:Math.floor(i/w)+.5}];
    do{
      links[i]&=~(1<<d);i+=dirs[d];links[i]&=~(1<<((d+4)%8));
      length+=d%2?Math.SQRT2:1;
      points.push({x:i%w+.5,y:Math.floor(i/w)+.5});
      if(degree[i]!==2 || !links[i])break;
      d=31-Math.clz32(links[i]);
    }while(i!==start);
    if(length<minLength)return;
    const smooth=silhouette?points.map((p,k)=>k===0||k===points.length-1?p:{
      x:(points[k-1].x+2*p.x+points[k+1].x)/4,y:(points[k-1].y+2*p.y+points[k+1].y)/4}):points;
    paths.push(simplifyPath(smooth,0.85));
  }
  // Open paths between junctions first, then closed loops with no junctions.
  for(const cycles of [false,true])for(let i=0;i<mask.length;i++){
    if(!cycles && degree[i]===2)continue;
    while(links[i])walk(i,31-Math.clz32(links[i]));
  }
  return paths;
}
function mixPoint(a,b,t) {
  return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};
}
function isLoop(path) {
  return path[0].x===path.at(-1).x && path[0].y===path.at(-1).y;
}
function soften(path) {
  const loop=isLoop(path);
  let points=simplifyPath(path,1.1);
  if(loop && points.length<4)points=path;
  {
    const next=loop?[]:[points[0]];
    for(let i=1;i<points.length;i++){
      next.push(mixPoint(points[i-1],points[i],0.15),mixPoint(points[i-1],points[i],0.85));
    }
    next.push(loop?next[0]:points.at(-1));
    points=next;
  }
  return points;
}
function perimeterArea(path) {
  let area=0;
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i];
    area+=a.x*b.y-b.x*a.y;
  }
  return Math.abs(area)/2;
}
function extractLines(gray,w,h,level,mode) {
  const diagram=mode==='diagram-mode';
  const mask=diagram?Uint8Array.from(gray,v=>Number(v<195-100*level)):inkMask(gray,w,h,level);
  if(mode==='outline-mode'){
    const boundary=outerContour(mask,w,h);
    thinInk(boundary,w);
    const contours=traceLines(boundary,w,4,true);
    const loops=contours.filter(isLoop);
    if(!loops.length)return contours.map(soften);
    const perimeter=loops.reduce((best,path)=>perimeterArea(path)>perimeterArea(best)?path:best);
    return [soften(perimeter)];
  }
  thinInk(mask,w);
  const minLength=diagram?12+18*level:1+135*level**1.5;
  return traceLines(mask,w,minLength,false).map(soften);
}
