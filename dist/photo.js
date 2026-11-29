'use strict';
const photoPanel = el('photo-panel');
const outline = el('outline');
const overlay = el('strokes');
const photoStatus = el('photo-status');
let edgeMap = null;
let strokes = [];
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

function sobelMap(pixels,w,h) {
  const gray = new Float32Array(w*h);
  const edges = new Float32Array(w*h);
  for (let i=0;i<gray.length;i++) {
    const k=i*4, alpha=pixels[k+3]/255;
    gray[i]=(0.299*pixels[k]+0.587*pixels[k+1]+0.114*pixels[k+2])*alpha+255*(1-alpha);
  }
  for (let y=1;y<h-1;y++) for (let x=1;x<w-1;x++) {
    const i=y*w+x, top=i-w, bottom=i+w;
    const gx=gray[top+1]+2*gray[i+1]+gray[bottom+1]-gray[top-1]-2*gray[i-1]-gray[bottom-1];
    const gy=gray[bottom-1]+2*gray[bottom]+gray[bottom+1]-gray[top-1]-2*gray[top]-gray[top+1];
    edges[i]=Math.hypot(gx,gy);
  }
  return edges;
}
function fitPhoto(image) {
  const scale=Math.min((outline.width-24)/image.naturalWidth,(outline.height-24)/image.naturalHeight);
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
  canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
  const ctx=canvas.getContext('2d');
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  const rgba=ctx.getImageData(0,0,canvas.width,canvas.height).data;
  return {edges:sobelMap(rgba,canvas.width,canvas.height),width:canvas.width,height:canvas.height};
}
function paintOutline() {
  const ctx=outline.getContext('2d');
  const frame=ctx.createImageData(outline.width,outline.height);
  hasEdges=false;
  if (edgeMap) {
    const {edges,width,height}=edgeMap;
    const left=Math.floor((outline.width-width)/2), top=Math.floor((outline.height-height)/2);
    const radius={fine:0,medium:1,wide:2}[el('photo-width').value];
    const threshold=Number(el('threshold').value);
    for (let y=1;y<height-1;y++) for (let x=1;x<width-1;x++) {
      if (edges[y*width+x]<threshold) continue;
      hasEdges=true;
      for (let dy=-radius;dy<=radius;dy++) for (let dx=-radius;dx<=radius;dx++) {
        if (dx*dx+dy*dy>radius*radius) continue;
        const k=4*((top+y+dy)*outline.width+left+x+dx);
        frame.data[k+1]=240;frame.data[k+2]=255;frame.data[k+3]=255;
      }
    }
  }
  ctx.putImageData(frame,0,0);
  el('threshold-value').textContent=el('threshold').value;
  updateDrawing();
}
function updateDrawing() {
  const drawing=el('draw-parts').checked;
  overlay.classList.toggle('drawing',drawing && !!edgeMap && !savingPhoto);
  el('drawing-tools').hidden=!drawing;
  el('undo-part').disabled=el('clear-parts').disabled=!strokes.length || savingPhoto || !!activeStroke;
  el('draw-parts').disabled=!edgeMap || savingPhoto;
  el('photo-save').disabled=savingPhoto || !!activeStroke || !(hasEdges || (drawing && strokes.length));
  el('part-status').textContent=strokes.length===4?'4 of 4 parts drawn':'Draw Part '+(strokes.length+1)+' of 4';
  const ctx=overlay.getContext('2d');
  ctx.clearRect(0,0,overlay.width,overlay.height);
  if (!drawing) return;
  const paths=activeStroke ? [...strokes,activeStroke.points] : strokes;
  paths.forEach((points,index)=>{
    const color=['#0f504a','#5d4786','#97501b','#1b568f'][index];
    ctx.strokeStyle=color;ctx.lineWidth=4;ctx.lineJoin=ctx.lineCap='round';
    ctx.beginPath();
    points.forEach(({x,y},i)=>ctx[i?'lineTo':'moveTo'](x*overlay.width,y*overlay.height));
    ctx.stroke();
    const x=Math.max(16,Math.min(overlay.width-16,points[0].x*overlay.width));
    const y=Math.max(16,Math.min(overlay.height-16,points[0].y*overlay.height));
    ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,15,0,2*Math.PI);ctx.fill();
    ctx.fillStyle='white';ctx.font='bold 21px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(index+1),x,y);
  });
}
async function loadPhoto() {
  const version=++fileVersion;
  edgeMap=null;strokes=[];activeStroke=null;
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
    if (!hasEdges) photoStatus.textContent='No edges at this threshold. Lower it or draw stepped parts.';
  } catch (err) {
    if (version===fileVersion) photoStatus.textContent=err.message || 'Could not decode the image.';
  } finally {URL.revokeObjectURL(url);}
}
function addPoint(event) {
  const rect=overlay.getBoundingClientRect();
  const clamp=n=>Math.max(0,Math.min(1,Number(n.toFixed(5))));
  const point={x:clamp((event.clientX-rect.left)/rect.width),y:clamp((event.clientY-rect.top)/rect.height)};
  const previous=activeStroke.points.at(-1);
  if (!previous || previous.x!==point.x || previous.y!==point.y) activeStroke.points.push(point);
}
overlay.onpointerdown=event=>{
  if (!el('draw-parts').checked || !edgeMap || savingPhoto || activeStroke || strokes.length>=4 || event.button!==0) return;
  overlay.setPointerCapture(event.pointerId);
  activeStroke={pointer:event.pointerId,points:[]};addPoint(event);updateDrawing();
};
overlay.onpointermove=event=>{
  if (activeStroke?.pointer!==event.pointerId) return;
  addPoint(event);updateDrawing();
};
overlay.onpointerup=event=>{
  if (activeStroke?.pointer!==event.pointerId) return;
  addPoint(event);
  if (activeStroke.points.length>1) strokes.push(activeStroke.points);
  activeStroke=null;updateDrawing();
};
overlay.onpointercancel=overlay.onlostpointercapture=event=>{
  if (activeStroke?.pointer===event.pointerId) {activeStroke=null;updateDrawing();}
};
el('draw-parts').onchange=()=>{activeStroke=null;updateDrawing();};
el('undo-part').onclick=()=>{strokes.pop();updateDrawing();};
el('clear-parts').onclick=()=>{strokes=[];updateDrawing();};
el('photo-file').onchange=loadPhoto;
el('threshold').oninput=el('photo-width').onchange=()=>{
  paintOutline();
  photoStatus.textContent=edgeMap && !hasEdges?'No edges at this threshold. Lower it or draw stepped parts.':'';
};
el('photo-alpha').oninput=()=>{
  outline.style.opacity=el('photo-alpha').value;
  el('photo-alpha-value').textContent=Number(el('photo-alpha').value).toFixed(2);
};
el('photo-alpha').oninput();

async function savePhoto(event) {
  event.preventDefault();
  if (writing) {photoStatus.textContent='Another queue change is saving. Try again in a moment.';return;}
  if (!edgeMap || activeStroke) return;
  const title=el('photo-title').value.trim();
  if (!title) {photoStatus.textContent='Enter an assignment title.';return;}
  const db=queueClient;
  if (!db && config) {photoStatus.textContent='Reconnect in Supabase Settings before saving.';return;}
  const stepped=el('draw-parts').checked && strokes.length>0;
  if (!stepped && !hasEdges) return;
  const payload={patient_code:code,title,clinical_framework:stepped?'Custom Stepped Guide':'ART Photo Outline',
    template_type:stepped?'stepped':'image',parts_json:stepped?strokes:[],image_url:null,
    guide_width:el('photo-width').value,default_opacity:Number(el('photo-alpha').value),
    is_active:true,status:'pending',doctor_note:el('photo-note').value.trim()};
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
