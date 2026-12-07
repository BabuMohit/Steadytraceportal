'use strict';
const el = id => document.getElementById(id);
const code = 'rajesh-01';
const storageKey = 'steadytrace.connection.v1';
const sample = {
  patient: {full_name:'Rajesh Kumar', age:62, condition_note:'Hand-steadiness practice with guided AR tracing tasks.'},
  logs: [
    ['Wide arc tracing',3,0,312,'steady','2026-11-27T09:30:00'],
    ['Guided loop sequence',3,1,348,'energized','2026-11-25T10:15:00'],
    ['Wide path warm-up',2,1,244,'tired','2026-11-23T09:45:00'],
    ['Gentle curve tracing',2,0,286,'steady','2026-11-21T10:00:00'],
    ['Arc and hold',2,1,262,'steady','2026-11-19T09:30:00']
  ].map(([assignment_title,parts_completed,replays_used,duration_seconds,mood,completed_at]) =>
    ({assignment_title,parts_completed,replays_used,duration_seconds,mood,completed_at}))
};
const signs = {steady:'≈',energized:'ϟ',tired:'☾'};
function moodName(value) {
  const mood = String(value || '').trim().toLowerCase();
  return Object.hasOwn(signs,mood) ? mood : 'unrecorded';
}
function element(tag, value, className) {
  const node = document.createElement(tag);
  node.textContent = value ?? '—';
  if (className) node.className = className;
  return node;
}
function badge(mood) {
  const name = moodName(mood);
  const node = element('span',name[0].toUpperCase()+name.slice(1),'badge '+name);
  const icon = element('b', signs[name] || '·');
  icon.setAttribute('aria-hidden','true');
  node.prepend(icon);
  return node;
}
function display({patient,logs}, source) {
  el('source').textContent = source;
  el('name').textContent = patient.full_name || 'Demo profile';
  el('age').textContent = patient.age == null ? '' : patient.age+' years old';
  el('condition').textContent = patient.condition_note || 'No condition note recorded.';
  el('recent').replaceChildren(...logs.slice(0,3).map(row=>badge(row.mood)));
  if (!logs.length) el('recent').textContent = 'No check-ins yet';
  const mood = moodName(logs[0]?.mood);
  el('advice').textContent = mood === 'tired' ? 'Choose a lighter, two-task session' :
    mood === 'unrecorded' ? 'Await a mood check-in' : 'Advance to a medium session';
  el('reason').textContent = mood === 'tired' ? 'The latest check-in was tired. Use wide tracing paths for the next demo session.' :
    mood === 'unrecorded' ? 'A recorded mood will guide the next demo session.' :
    'The latest check-in was '+mood+'. Try medium-width tracing paths next.';
  el('count').textContent = logs.length+' session'+(logs.length === 1 ? '' : 's');
  el('empty').hidden = logs.length > 0;
  el('rows').replaceChildren(...logs.map(row=>{
    const tr = document.createElement('tr');
    const date = new Date(row.completed_at);
    const valid = row.completed_at && Number.isFinite(date.getTime());
    const completed = element('td',valid ? date.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}) : '—');
    if (valid) completed.append(element('span',date.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}),'time'));
    const seconds = row.duration_seconds;
    const duration = seconds == null ? '—' : Math.floor(seconds/60)+'m '+Math.floor(seconds%60)+'s';
    const moodCell = document.createElement('td');
    moodCell.append(badge(row.mood));
    tr.append(completed,...[row.assignment_title,row.parts_completed,row.replays_used,duration].map(v=>element('td',v)),moodCell);
    return tr;
  }));
}
function validate({url,key}) {
  const project = new URL(url);
  if (project.protocol !== 'https:' || project.username || project.password || project.pathname !== '/' || project.search || project.hash)
    throw Error('Enter the HTTPS origin of your Supabase project.');
  let anon = false;
  try { anon = JSON.parse(atob(key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).role === 'anon'; } catch {}
  if (!anon && !/^sb_publishable_[\w-]+$/.test(key)) throw Error('Use an anon or publishable key for this browser connection.');
}
async function openClient(config) {
  validate(config);
  const {createClient} = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm');
  return createClient(config.url,config.key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
}
async function readProject(db) {
  const profile = await db.from('patients').select('patient_code, full_name, age, condition_note').eq('patient_code',code).maybeSingle();
  if (profile.error) throw Error('Could not read patients. Check the URL, key and anonymous read policy.');
  if (!profile.data) throw Error('The fictional rajesh-01 profile is missing or unavailable to this key.');
  const logs = [];
  let total;
  do {
    const result = await db.from('session_logs').select('assignment_title, parts_completed, replays_used, duration_seconds, mood, completed_at',{count:'exact'})
      .eq('patient_code',code).order('completed_at',{ascending:false,nullsFirst:false}).range(logs.length,logs.length+499);
    if (result.error) throw Error('Could not read session_logs. Check its patient_code column and anonymous read policy.');
    logs.push(...result.data);
    total = result.count;
    if (!result.data.length) break;
  } while (logs.length < total);
  return {patient:profile.data,logs,assignments:await fetchAssignments(db)};
}
const dialog = document.querySelector('dialog');
let config;
let generation = 0;
function status(message,error=false) {
  el('status').textContent = message;
  el('status').dataset.error = String(error);
}
function busy(state) {
  for (const control of el('form').querySelectorAll('input,button')) control.disabled = state;
}
async function connect(save) {
  if (!el('form').reportValidity()) return;
  const draft = {url:el('url').value.trim(),key:el('key').value.trim()};
  busy(true);
  status('Checking profile and session access…');
  try {
    const client = await openClient(draft);
    const data = await readProject(client);
    if (save) {
      localStorage.setItem(storageKey,JSON.stringify(draft));
      config = draft;
      generation++;
      activateQueue(client,data);
      dialog.close();
    }
    status('Connected · Demo profile and session history are readable.');
  } catch (err) { status(err.message,true); }
  finally { busy(false); }
}
el('settings').onclick = () => {
  el('url').value = config?.url || '';
  el('key').value = config?.key || '';
  status('Test access to the rajesh-01 demo profile.');
  dialog.showModal();
};
el('close').onclick = ()=>dialog.close();
dialog.addEventListener('cancel',e=>{if(el('test').disabled)e.preventDefault();});
el('form').oninput = ()=>status('Settings changed. Test the connection to verify access.');
el('test').onclick = ()=>connect(false);
el('form').onsubmit = e=>{e.preventDefault();connect(true);};
display(sample,'Fictional sample data');
async function restore() {
  try {
    config = JSON.parse(localStorage.getItem(storageKey));
    if (!config) return;
    el('source').textContent = 'Sample data · Connecting…';
    const version = generation;
    const client = await openClient(config);
    const data = await readProject(client);
    if (version === generation) activateQueue(client,data);
  } catch {
    if (!generation) {
      el('source').textContent = 'Sample data · Connection unavailable';
      queueMessage('Saved connection failed. Refresh to retry or check Supabase Settings.');
    }
  }
}
initQueue();
restore();
// Layered tracing paths echo the motor exercise shown in the session log.
function drawTrace() {
  const canvas = el('trace');
  const w = canvas.clientWidth, h = canvas.clientHeight, scale = devicePixelRatio || 1;
  canvas.width = w*scale; canvas.height = h*scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale,scale);
  ctx.fillStyle = '#7db99c44';
  for(let x=0;x<w;x+=16) for(let y=0;y<h;y+=16) ctx.fillRect(x,y,1,1);
  for(let line=0;line<46;line++){
    ctx.beginPath();
    for(let i=0;i<=240;i++){
      const t=i*Math.PI/120, radius=12+line*3;
      const r=radius*(1+.13*Math.sin(3*t+line*.016)+.07*Math.cos(2*t));
      const x=w*.56+Math.cos(t)*r*1.45+Math.sin(t)*r*.37;
      const y=h*.52+Math.sin(t)*r*.83-Math.cos(t)*r*.29;
      if(!i)ctx.moveTo(x,y);else ctx.lineTo(x,y);
    }
    ctx.closePath();ctx.strokeStyle=line%9===0?'#c3f5aa':'#79c39c';ctx.lineWidth=line%9===0?1.35:.7;ctx.stroke();
  }
}
new ResizeObserver(drawTrace).observe(el('trace'));
