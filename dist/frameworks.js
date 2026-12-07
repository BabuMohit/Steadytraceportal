'use strict';
// Author in millimetres on portrait A4, then normalize each axis for SPECS.
function tracePoint(x,y) {
  return {x:Number((x/210).toFixed(6)),y:Number((y/297).toFixed(6))};
}
function sampledPath(segments,pointAt) {
  return Array.from({length:segments+1},(_,i)=>tracePoint(...pointAt(i/segments)));
}
function splitPath(path) {
  const mid = Math.floor(path.length/2);
  return [path.slice(0,mid+1),path.slice(mid)];
}
function tracingParts(preset,count) {
  if (![2,3,4].includes(count)) throw Error('Choose two, three or four parts.');
  if (preset === 'Archimedes Spiral' || preset === 'BIT-C Trail Sweep (1→6)') {
    // Four steps use two complete tracks with a shared midpoint per track.
    const tracks = count === 4 ? 2 : count;
    const paths = Array.from({length:tracks},(_,i)=>{
      const cy = 297*(i+0.5)/tracks;
      if (preset === 'Archimedes Spiral') return sampledPath(160,t=>{
        const angle = t*Math.PI*5;
        const radius = 2+t*(297/tracks*0.39);
        return [105+radius*Math.cos(angle),cy+radius*Math.sin(angle)];
      });
      return sampledPath(90,t=>[10+190*t,cy+9*Math.sin(2*Math.PI*t)]);
    });
    return count === 4 ? paths.flatMap(splitPath) : paths;
  }
  if (preset === 'Beery VMI Shapes') {
    const circle = sampledPath(72,t=>[105+30*Math.cos(2*Math.PI*t),55+30*Math.sin(2*Math.PI*t)]);
    const square = [[75,110],[135,110],[135,170],[75,170],[75,110]].map(p=>tracePoint(...p));
    const triangle = [[105,193],[144,258],[66,258],[105,193]].map(p=>tracePoint(...p));
    if (count === 2) return [circle,square];
    return count === 3 ? [circle,square,triangle] : [...splitPath(circle),square,triangle];
  }
  if (preset !== 'Signature & Bird ADL') throw Error('Select a framework.');
  const bird = [[27,143],[47,148],[64,146],[74,139],[67,130],[52,106],[42,80],
    [62,99],[86,115],[105,123],[123,119],[134,105],[148,99],[159,103],[165,111],
    [186,118],[163,121],[158,135],[145,149],[128,159],[106,165],[83,163],
    [67,157],[44,163],[27,166],[42,153],[27,143]].map(p=>tracePoint(...p));
  let outline = [bird];
  if (count === 3) outline = splitPath(bird);
  if (count === 4) outline = [bird.slice(0,10),bird.slice(9,19),bird.slice(18)];
  return [...outline,[tracePoint(22,223),tracePoint(188,223)]];
}
function selectedParts() {
  return tracingParts(el('preset').value,Number(el('part-count').value));
}
function previewParts() {
  const canvas = el('parts-preview');
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0,0,canvas.width,canvas.height);
  const parts = selectedParts();
  ctx.globalAlpha = Number(el('new-opacity').value);
  ctx.lineWidth = {wide:7,medium:4,fine:2}[el('new-width').value];
  ctx.lineCap = ctx.lineJoin = 'round';
  parts.forEach((part,index)=>{
    ctx.strokeStyle = ['#186149','#4867a5','#a26531','#805094'][index];
    ctx.beginPath();
    part.forEach(({x,y},i)=>ctx[i?'lineTo':'moveTo'](x*canvas.width,y*canvas.height));
    ctx.stroke();
  });
  el('preview-caption').textContent = 'A4 preview · '+parts.length+' parts';
  el('new-opacity-value').textContent = ctx.globalAlpha.toFixed(2);
}
async function appendPrescription(db,payload) {
  // Ignore only conflicts on the queue position. A collision re-reads the max.
  for (let attempt=0;attempt<5;attempt++) {
    const highest = await db.from('assignments').select('step_order').eq('patient_code',code)
      .order('step_order',{ascending:false,nullsFirst:false}).limit(1).maybeSingle();
    if (highest.error) throw Error(highest.error.message);
    const next = Number(highest.data?.step_order ?? 0)+1;
    const inserted = await db.from('assignments').upsert({...payload,step_order:next},{
      onConflict:'patient_code,step_order',ignoreDuplicates:true
    }).select(assignmentFields).maybeSingle();
    if (inserted.error?.code === '42P10') throw Error('This project needs a unique index on assignments (patient_code, step_order).');
    if (inserted.error) throw Error(inserted.error.message);
    if (inserted.data) return inserted.data;
  }
  throw Error('Other assignments were added at the same time. Please submit again.');
}
async function prescribe(event) {
  event.preventDefault();
  const feedback = el('add-status');
  if (writing) { feedback.textContent = 'A queue change is saving. Try again in a moment.'; return; }
  const db = queueClient;
  if (!db && config) {feedback.textContent = 'Reconnect your saved project in Supabase Settings before adding an assignment.';return;}
  const framework = el('preset').value;
  const payload = {patient_code:code,title:framework,clinical_framework:framework,template_type:'stepped',
    parts_json:selectedParts(),guide_width:el('new-width').value,default_opacity:Number(el('new-opacity').value),
    break_seconds:el('framework-break').value,doctor_note:el('new-note').value.trim(),status:'pending',is_active:true};
  writing = true;
  revision++;
  el('prescription-fields').disabled = true;
  el('settings').disabled = true;
  feedback.textContent = 'Adding assignment…';
  try {
    const added = db ? await appendPrescription(db,payload) : {...payload,id:crypto.randomUUID(),
      step_order:queueRows.reduce((max,row)=>Math.max(max,row.step_order),0)+1};
    queueRows.push(added);
    drawQueue();
    el('new-note').value = '';
    feedback.textContent = db ? 'Added at step #'+added.step_order+'.' :
      'Added at step #'+added.step_order+' in the sample preview only.';
    if (db) {
      try {queueRows = await fetchAssignments(db); drawQueue();}
      catch {feedback.textContent += ' Saved to Supabase. Use Refresh to reload the full queue.';}
    }
  } catch (err) {feedback.textContent = 'Could not confirm the assignment. '+err.message;}
  finally {
    writing = false;
    el('settings').disabled = false;
    el('prescription-fields').disabled = false;
  }
}
el('framework-panel').addEventListener('input',previewParts);
el('framework-panel').addEventListener('submit',prescribe);
previewParts();
