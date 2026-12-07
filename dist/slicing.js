'use strict';
// A position is a vertex index plus the fraction along its following edge.
function pointAt(path,position) {
  const i=Math.floor(position);
  return mixPoint(path[i],path[Math.min(i+1,path.length-1)],position-i);
}
function subcurve(path,start,end) {
  const points=[pointAt(path,start)];
  for(let i=Math.floor(start)+1;i<end;i++)points.push(path[i]);
  points.push(pointAt(path,end));
  return points;
}
function curveLength(path) {
  return path.slice(1).reduce((n,b,i)=>n+Math.hypot(b.x-path[i].x,b.y-path[i].y),0);
}
function assignmentCurve(record) {
  const path=paths[record.id];
  return record.ranges.flatMap(([a,b],i)=>subcurve(path,a,b).slice(i?1:0));
}
function paintRanges(id,part,ranges) {
  // Give the newest selection ownership of its intervals. Other parts keep
  // every untouched portion of the same underlying curve.
  const next=[];
  for(const old of selections){
    if(old.id!==id){next.push(old);continue;}
    let remaining=old.ranges;
    for(const [lo,hi] of ranges){
      remaining=remaining.flatMap(([a,b])=>{
        if(hi<=a||lo>=b)return [[a,b]];
        const pieces=[];
        if(a<lo)pieces.push([a,lo]);
        if(b>hi)pieces.push([hi,b]);
        return pieces;
      });
    }
    if(remaining.length===old.ranges.length && remaining.every(([a,b],i)=>a===old.ranges[i][0] && b===old.ranges[i][1]))next.push(old);
    else for(const range of remaining)next.push({id,part:old.part,ranges:[range]});
  }
  next.push({id,part,ranges});
  selections=next;
}
function snapPosition(path,p) {
  let distance=Infinity,position=0;
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],dx=b.x-a.x,dy=b.y-a.y;
    const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));
    const d=Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
    if(d<distance){distance=d;position=i-1+t;}
  }
  return {distance,position};
}
function sliceClick(id,point,part) {
  if(id<0)return;
  if(pin && id!==pin.id){
    photoStatus.textContent='Choose point B on the pinned line.';return;
  }
  const path=paths[id],position=snapPosition(path,point).position;
  if(!pin){
    pin={id,position};lastArc=null;photoStatus.textContent='Point A set. Choose point B on this line.';return;
  }
  const lo=Math.min(pin.position,position),hi=Math.max(pin.position,position);
  const direct=[[lo,hi]],length=curveLength(subcurve(path,lo,hi));
  const total=curveLength(path);
  if(length<1 || (isLoop(path) && total-length<1)){
    photoStatus.textContent='Move point B farther along the line.';return;
  }
  let ranges=direct;
  if(isLoop(path)){
    const around=[[hi,path.length-1],[0,lo]].filter(([a,b])=>b>a);
    const choices=length<=total/2?[direct,around]:[around,direct];
    lastArc={id,part,before:selections,choices,index:0};
    ranges=choices[0];
  }
  paintRanges(id,part,ranges);
  pin=null;photoStatus.textContent='Curve assigned to Part '+(part+1)+'.';
}
