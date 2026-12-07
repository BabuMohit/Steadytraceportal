'use strict';
const photoPanel = el('photo-panel');
const outline = el('outline');
const overlay = el('strokes');
const photoStatus = el('photo-status');
let edgeMap = null;
let paths = [], selections = [];
let pin = null, lastArc = null;
let detailMode = "details-mode", hovered = -1;
let activeStroke = null;
let fileVersion = 0;
let hasEdges = false;
let savingPhoto = false;

const assignmentTabs = [el('framework-tab'),el('photo-tab')];
function selectTab(tab) {
  for (const item of assignmentTabs) {
    const selected = item === tab;
    item.setAttribute('aria-selected',String(selected));
    item.tabIndex = selected ? 0 : -1;
    el(item.getAttribute('aria-controls')).hidden = !selected;
  }
}
assignmentTabs.forEach(tab=>{
  tab.onclick = ()=>selectTab(tab);
  tab.onkeydown = event=>{
    const keys = ['ArrowLeft','ArrowRight','Home','End'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? assignmentTabs[0] : event.key === 'End' ? assignmentTabs[1] : assignmentTabs.find(item=>item!==tab);
    selectTab(next);
    next.focus();
  };
});

function fitPhoto(image) {
  const scale=Math.min((outline.width-24)/image.naturalWidth,(outline.height-24)/image.naturalHeight);
  const canvas=document.createElement('canvas');
  const w=canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
  const h=canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,w,h);ctx.drawImage(image,0,0,w,h);
  const pixels=ctx.getImageData(0,0,w,h).data;
  const gray=new Uint8Array(outline.width*outline.height).fill(255);
  const left=Math.floor((outline.width-w)/2),top=Math.floor((outline.height-h)/2);
  const light=i=>0.299*pixels[i]+0.587*pixels[i+1]+0.114*pixels[i+2];
  // Match light-on-dark drawings to the same ink polarity as paper sketches.
  const border=[];
  for(let x=0;x<w;x++){border.push(light(4*x),light(4*((h-1)*w+x)));}
  for(let y=0;y<h;y++){border.push(light(4*y*w),light(4*(y*w+w-1)));}
  border.sort((a,b)=>a-b);
  const invert=border[Math.floor(border.length/2)]<115;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const v=light(4*(y*w+x));
    gray[(top+y)*outline.width+left+x]=invert?255-v:v;
  }
  return gray;
}
function strokePath(ctx,path,color,width) {
  ctx.beginPath();ctx.moveTo(path[0].x,path[0].y);
  for(let i=1;i<path.length;i++)ctx.lineTo(path[i].x,path[i].y);
  ctx.lineJoin=ctx.lineCap='round';ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
}
function renderOutline() {
  const ctx=outline.getContext('2d');
  ctx.clearRect(0,0,outline.width,outline.height);
  const width={wide:6,medium:3,fine:1.5}[el('photo-width').value];
  paths.forEach(path=>strokePath(ctx,path,'#00F0FF',width));
  const frame=ctx.getImageData(0,0,outline.width,outline.height);
  for(let i=0;i<frame.data.length;i+=4) {
    const on=frame.data[i+3]>=80;
    frame.data[i]=0;frame.data[i+1]=on?240:0;frame.data[i+2]=frame.data[i+3]=on?255:0;
  }
  ctx.putImageData(frame,0,0);
  updateDrawing();
}
function paintOutline() {
  const threshold=el('threshold');
  const level=(Number(threshold.value)-Number(threshold.min))/(Number(threshold.max)-Number(threshold.min));
  paths=edgeMap?extractLines(edgeMap,outline.width,outline.height,level,detailMode):[];
  selections=[];pin=null;lastArc=null;hovered=-1;activeStroke=null;
  hasEdges=paths.length>0;
  el('threshold-value').textContent=threshold.value;
  renderOutline();
}
const partColors=['#116c52','#7944aa','#b1511c','#285dab'];
function updateDrawing() {
  const drawing=el('draw-parts').checked;
  const selected=Number(el('active-part').value);
  overlay.classList.toggle('drawing',drawing && hasEdges && !savingPhoto);
  el('drawing-tools').hidden=!drawing;
  el('active-part').disabled=savingPhoto;
  el('clear-part').disabled=savingPhoto || !selections.some(s=>s.part===selected);
  el('clear-parts').disabled=savingPhoto || !selections.length;
  el('draw-parts').disabled=!edgeMap || savingPhoto;
  el('photo-save').disabled=savingPhoto || !!activeStroke || !!pin || !hasEdges || (drawing && !selections.length);
  el('cancel-pin').hidden=!pin;
  el('flip-arc').hidden=!lastArc;
  el('flip-arc').disabled=savingPhoto;
  el('selection-mode').disabled=savingPhoto;
  const count=selections.filter(s=>s.part===selected).length;
  el('part-status').textContent='Part '+(selected+1)+' · '+count+' selected '+(count===1?'line':'lines');
  el('active-part').style.color=partColors[selected];
  const ctx=overlay.getContext('2d');
  ctx.clearRect(0,0,overlay.width,overlay.height);
  if(!drawing)return;
  paths.forEach((path,i)=>{

    if(i===hovered)strokePath(ctx,path,'rgba(25,65,78,.55)',7);
  });
  for(const record of selections)strokePath(ctx,assignmentCurve(record),partColors[record.part],6);
  if(pin){
    const p=pointAt(paths[pin.id],pin.position);
    ctx.fillStyle=partColors[selected];ctx.beginPath();ctx.arc(p.x,p.y,13,0,2*Math.PI);ctx.fill();
    ctx.fillStyle='white';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 17px sans-serif';ctx.fillText('A',p.x,p.y);
  }
  if(activeStroke){
    const {start,end}=activeStroke;
    ctx.fillStyle='rgba(27,83,72,.10)';ctx.strokeStyle='#235c50';ctx.lineWidth=2;
    ctx.fillRect(start.x,start.y,end.x-start.x,end.y-start.y);
    ctx.strokeRect(start.x,start.y,end.x-start.x,end.y-start.y);
  }
}
async function loadPhoto() {
  const version=++fileVersion;
  setDetailMode('details-mode');
  el('threshold').value=el('threshold').defaultValue;
  edgeMap=null;activeStroke=null;
  el('photo-placeholder').hidden=false;
  el('draw-parts').checked=false;
  photoStatus.textContent='';
  paintOutline();
  const file=el('photo-file').files[0];
  if (!file) return;
  const url=URL.createObjectURL(file);
  try {
    const bytes=new Uint8Array(await file.slice(0,8).arrayBuffer());
    const jpeg=bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
    const png=[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
    if (!jpeg && !png) throw Error('Choose a JPG or PNG image.');
    const image=new Image();image.src=url;await image.decode();
    if (version!==fileVersion) return;
    edgeMap=fitPhoto(image);
    el('photo-placeholder').hidden=true;
    paintOutline();
    if (!hasEdges) photoStatus.textContent='No edges at this threshold. Lower the threshold or choose another image.';
  } catch (err) {
    if (version===fileVersion) photoStatus.textContent=err.message || 'Could not decode the image.';
  } finally {URL.revokeObjectURL(url);}
}
function canvasPoint(e){
  const r=overlay.getBoundingClientRect();
  return {x:Math.max(0,Math.min(overlay.width,(e.clientX-r.left)*overlay.width/r.width)),
    y:Math.max(0,Math.min(overlay.height,(e.clientY-r.top)*overlay.height/r.height))};
}
function nearestLine(point) {
  let hit=-1,limit=7*overlay.width/overlay.getBoundingClientRect().width;
  paths.forEach((path,id)=>{
    for(let i=1;i<path.length;i++){
      const dist=segmentDistance(point,path[i-1],path[i]);
      if(dist<limit){limit=dist;hit=id;}
    }
  });
  return hit;
}
function crossesBox(a,b,start,end){
  let enter=0,exit=1;
  for(const axis of ['x','y']){
    const low=Math.min(start[axis],end[axis]),high=Math.max(start[axis],end[axis]);
    const d=b[axis]-a[axis];
    if(!d){if(a[axis]<low || a[axis]>high)return false;continue;}
    const u=(low-a[axis])/d,v=(high-a[axis])/d;
    enter=Math.max(enter,Math.min(u,v));exit=Math.min(exit,Math.max(u,v));
  }
  return enter<=exit;
}
overlay.onpointerdown=e=>{
  if(!el('draw-parts').checked || !hasEdges || savingPhoto || activeStroke || e.button!==0)return;
  overlay.setPointerCapture(e.pointerId);
  const point=canvasPoint(e);
  activeStroke={pointer:e.pointerId,start:point,end:point};hovered=-1;updateDrawing();
};
overlay.onpointermove=e=>{
  const point=canvasPoint(e);
  if(activeStroke){if(activeStroke.pointer!==e.pointerId)return;activeStroke.end=point;}
  else {const next=nearestLine(point);if(next===hovered)return;hovered=next;}
  updateDrawing();
};
overlay.onpointerleave=()=>{hovered=-1;updateDrawing();};
overlay.onpointerup=e=>{
  if(activeStroke?.pointer!==e.pointerId)return;
  const start=activeStroke.start,end=canvasPoint(e),part=Number(el('active-part').value);
  const scale=overlay.width/overlay.getBoundingClientRect().width;
  if(Math.hypot(start.x-end.x,start.y-end.y)<4*scale){
    let hit=nearestLine(end);
    if(el('selection-mode').value==='slice'){
      if(pin && snapPosition(paths[pin.id],end).distance<=7*scale)hit=pin.id;
      sliceClick(hit,end,part);
    }else if(hit>=0){resetSlice();paintRanges(hit,part,[[0,paths[hit].length-1]]);}
  }else{
    resetSlice();
    paths.forEach((path,id)=>{
      if(path.some((b,i)=>i>0 && crossesBox(path[i-1],b,start,end)))paintRanges(id,part,[[0,path.length-1]]);
    });
  }
  activeStroke=null;updateDrawing();
};
overlay.onpointercancel=overlay.onlostpointercapture=e=>{
  if(activeStroke?.pointer===e.pointerId){activeStroke=null;updateDrawing();}
};
function resetSlice(){pin=null;lastArc=null;photoStatus.textContent='';}
el('draw-parts').onchange=()=>{resetSlice();activeStroke=null;hovered=-1;el('selection-mode').value='slice';updateDrawing();};
el('active-part').onchange=el('selection-mode').onchange=el('cancel-pin').onclick=()=>{resetSlice();updateDrawing();};
el('flip-arc').onclick=()=>{
  if(!lastArc || savingPhoto)return;
  lastArc.index=1-lastArc.index;selections=lastArc.before;
  paintRanges(lastArc.id,lastArc.part,lastArc.choices[lastArc.index]);updateDrawing();
};
el('clear-part').onclick=()=>{resetSlice();selections=selections.filter(s=>s.part!==Number(el('active-part').value));updateDrawing();};
el('clear-parts').onclick=()=>{resetSlice();selections=[];updateDrawing();};
el('photo-file').onchange=loadPhoto;
el('photo-width').onchange=renderOutline;
el('threshold').oninput=()=>{
  el('threshold-value').textContent=el('threshold').value;
  paintOutline();
  photoStatus.textContent=edgeMap && !hasEdges?'No lines at this threshold. Try a lower value.':'';
};
const detailButtons=['details-mode','outline-mode','diagram-mode'];
function setDetailMode(id){
  detailMode=id;
  for(const button of detailButtons)el(button).setAttribute('aria-pressed',String(button===id));
}
for(const id of detailButtons)el(id).onclick=()=>{
  if(id===detailMode)return;
  setDetailMode(id);
  el('threshold').oninput();
};
el('photo-alpha').oninput=()=>{
  outline.style.opacity=el('photo-alpha').value;
  el('photo-alpha-value').textContent=Number(el('photo-alpha').value).toFixed(2);
};
el('photo-alpha').oninput();

async function savePhoto(event) {
  event.preventDefault();
  if (writing) {photoStatus.textContent='Another queue change is saving. Try again in a moment.';return;}
  if (!edgeMap || activeStroke || pin) return;
  const title=el('photo-title').value.trim();
  if (!title) {photoStatus.textContent='Enter an assignment title.';return;}
  const db=queueClient;
  if (!db && config) {photoStatus.textContent='Reconnect in Supabase Settings before saving.';return;}
  const stepped=el('draw-parts').checked;
  const groups=[[],[],[],[]];
  if(stepped){
    for(const record of selections){
      groups[record.part].push(assignmentCurve(record).map(p=>({x:p.x/outline.width,y:p.y/outline.height})));
    }
    while(groups.length && !groups.at(-1).length)groups.pop();
    if(!groups.length || groups.some(group=>!group.length)){
      photoStatus.textContent='Assign lines to consecutive parts starting with Part 1.';return;
    }
  }
  if (!stepped && !hasEdges) return;
  const payload={patient_code:code,title,clinical_framework:stepped?'Custom Stepped Guide':'ART Photo Outline',
    template_type:stepped?'stepped':'image',parts_json:stepped?groups:[],image_url:null,
    guide_width:el('photo-width').value,default_opacity:Number(el('photo-alpha').value),
    is_active:true,status:'pending',break_seconds:el('photo-break').value,doctor_note:el('photo-note').value.trim()};
  savingPhoto=writing=true;revision++;
  el('settings').disabled=el('photo-fields').disabled=true;updateDrawing();
  photoStatus.textContent='Saving guide…';
  let bucket,path,uploaded=false,confirmed=false;
  try {
    if (!stepped) {
      const blob=await new Promise((resolve,reject)=>outline.toBlob(value=>value?resolve(value):reject(Error('Could not export PNG.')),'image/png'));
      if (db) {
        bucket=db.storage.from('rehab-templates');
        path=code+'/'+Date.now()+'-'+crypto.randomUUID()+'.png';
        const upload=await bucket.upload(path,blob,{contentType:'image/png',upsert:false});
        if (upload.error) throw Error(upload.error.message);
        uploaded=true;
        payload.image_url=bucket.getPublicUrl(path).data.publicUrl;
      } else payload.image_url=URL.createObjectURL(blob);
    }
    const added=db ? await appendPrescription(db,payload) : {...payload,id:crypto.randomUUID(),
      step_order:queueRows.reduce((max,row)=>Math.max(max,row.step_order),0)+1};
    confirmed=true;
    queueRows.push(added);drawQueue();
    photoStatus.textContent=db ? 'Saved to the glasses queue at step #'+added.step_order+'.' :
      'Added to the sample queue only. Connect Supabase to send guides to glasses.';
    if (db) {
      try {queueRows=await fetchAssignments(db);drawQueue();}
      catch {photoStatus.textContent+=' Use Refresh to reload the full queue.';}
    }
  } catch (err) {
    photoStatus.textContent='Could not confirm the save. '+err.message;
    if (uploaded && !confirmed) {
      // A response can be lost after an insert commits. Keep any referenced PNG.
      const check=await db.from('assignments').select('id').eq('patient_code',code).eq('image_url',payload.image_url).limit(1);
      if (!check.error && check.data.length) {
        photoStatus.textContent='Guide saved. Refresh the queue to view it.';
      } else if (!check.error) {
        await bucket.remove([path]);
      }
    }
  } finally {
    savingPhoto=writing=false;
    el('settings').disabled=el('photo-fields').disabled=false;updateDrawing();
  }
}
photoPanel.onsubmit=savePhoto;
