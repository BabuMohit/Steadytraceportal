'use strict';
const assignmentFields = 'id,step_order,title,clinical_framework,template_type,doctor_note,status,is_active,guide_width,default_opacity,image_url,break_seconds';
const demoQueue = [
  {id:'a',step_order:1,title:'Wide arc warm-up',clinical_framework:'Guided motor practice',template_type:'stepped',doctor_note:'Follow each arc at a comfortable pace.',status:'completed',is_active:true,guide_width:'wide',default_opacity:0.8},
  {id:'b',step_order:2,title:'Leaf outline tracing',clinical_framework:'Visual–motor coordination',template_type:'image',doctor_note:'Trace the leaf outline, pausing at the tip.',status:'in_progress',is_active:true,guide_width:'medium',default_opacity:0.7},
  {id:'c',step_order:3,title:'Loop and release',clinical_framework:'Movement sequencing',template_type:'stepped',doctor_note:'Trace each loop once before moving to the next.',status:'pending',is_active:false,guide_width:'wide',default_opacity:0.6}
];
let queueRows = demoQueue;
let queueClient = null;
let fetching = false;
let writing = false;
let revision = 0;
async function fetchAssignments(db) {
  const rows = [];
  let total;
  do {
    const result = await db.from('assignments').select(assignmentFields,{count:'exact'})
      .eq('patient_code',code).order('step_order').order('id').range(rows.length,rows.length+499);
    if (result.error) throw Error('Could not load assignments. '+result.error.message);
    rows.push(...result.data);
    total = result.count;
    if (!result.data.length) break;
  } while (rows.length < total);
  return rows;
}
function queueMessage(message) { el('queue-status').textContent = message; }
function activateQueue(client,data) {
  queueClient = client;
  window.dispatchEvent(new Event('steadytrace-project'));
  revision++;
  display(data,'Supabase connected');
  queueRows = data.assignments;
  drawQueue();
  queueMessage('');
}
function drawQueue() {
  const list = el('assignments');
  list.replaceChildren(...queueRows.map((row,index)=>{
    const card = document.createElement('article');
    card.className = 'assignment';
    card.dataset.id = row.id;
    card.innerHTML = `<div class="assignment-heading"><span class="step"></span><h3></h3><span class="badge template"></span><span class="badge rest"></span><span class="badge state"></span></div>
      <p class="framework"></p><p class="note"></p>
      <div class="row-controls"><div class="moves"><button data-action="up">Move Up</button><button data-action="down">Move Down</button></div>
      <label><input type="checkbox" data-field="is_active"> Active Today</label>
      <label>Guide Width <select data-field="guide_width"><option value="wide">Wide</option><option value="medium">Medium</option><option value="fine">Fine</option></select></label>
      <label>Opacity <input type="range" data-field="default_opacity" min="0.2" max="1" step="0.01"><output></output></label>
      <rest-break-selector data-field="break_seconds"></rest-break-selector>
      <button class="delete" data-action="delete">Delete</button></div>`;
    const find = selector=>card.querySelector(selector);
    const seconds = row.break_seconds ?? 0;
    find('.rest').textContent = 'Rest: '+seconds+'s';
    find('rest-break-selector').setAttribute('seconds',String(seconds));
    find('.step').textContent = '#'+row.step_order;
    if (row.template_type === 'image' && row.image_url) {
      const thumb = document.createElement('img');
      thumb.className = 'guide-thumb';
      thumb.loading = 'lazy';
      thumb.alt = 'Guide thumbnail for '+row.title;
      thumb.src = row.image_url;
      find('.assignment-heading').insertBefore(thumb,find('h3'));
    }
    find('h3').textContent = row.title;
    find('.framework').textContent = row.clinical_framework || 'Framework unspecified';
    find('.note').textContent = row.doctor_note || 'No doctor note.';
    find('.template').textContent = row.template_type || 'Unspecified';
    find('.state').textContent = String(row.status || 'Unknown').replaceAll('_',' ');
    find('.state').dataset.state = row.status;
    find('[data-action=up]').disabled = index === 0;
    find('[data-action=down]').disabled = index === queueRows.length-1;
    find('[type=checkbox]').checked = row.is_active;
    find('[data-field=guide_width]').value = row.guide_width;
    find('[type=range]').value = row.default_opacity ?? 1;
    find('output').textContent = find('[type=range]').value;
    return card;
  }));
  if (!queueRows.length) list.append(element('p','No assignments for this demo profile.','assignment'));
}
async function refreshQueue(manual=false) {
  if (fetching || writing || (!manual && (!el('live').checked || document.hidden))) return;
  if (!queueClient) {
    if (manual && config) await restore();
    else if (manual) queueMessage('Showing the fictional sample queue.');
    return;
  }
  fetching = true;
  const version = revision;
  try {
    const data = await readProject(queueClient);
    if (version !== revision) return;
    display(data,'Supabase connected');
    if (JSON.stringify(data.assignments) !== JSON.stringify(queueRows)) {
      queueRows = data.assignments;
      drawQueue();
    }
    if (manual || el('queue-status').dataset.refreshError) queueMessage('Queue and session history refreshed.');
    delete el('queue-status').dataset.refreshError;
  } catch (err) {
    if (version === revision) {
      queueMessage('Refresh failed. '+err.message);
      el('queue-status').dataset.refreshError = 'true';
    }
  } finally { fetching = false; }
}
async function editQueue(event) {
  const control = event.target.closest('[data-action],[data-field]');
  if (!control || writing || (event.type === 'click') !== !!control.dataset.action) return;
  const index = queueRows.findIndex(row=>String(row.id) === control.closest('article').dataset.id);
  if (index < 0) return;
  const row = queueRows[index];
  const {action,field} = control.dataset;
  const neighbor = queueRows[index + (action === 'up' ? -1 : 1)];
  const moving = action === 'up' || action === 'down';
  if (moving && !neighbor) return;
  if (action === 'delete' && !window.confirm('Delete “'+row.title+'” from this queue?')) return;
  const value = field === 'is_active' ? control.checked : field === 'default_opacity' ? Number(control.value) : control.value;
  writing = true;
  revision++;
  const db = queueClient;
  el('assignments').inert = true;
  el('settings').disabled = true;
  try {
    if (db) {
      if (moving) {
        const result = await db.rpc('steadytrace_swap_steps',{first_id:String(row.id),second_id:String(neighbor.id),first_step:row.step_order,second_step:neighbor.step_order});
        if (result.error) throw Error(result.error.code === 'PGRST202' ? 'Install the supplied steadytrace_swap_steps SQL function in the demo project.' : result.error.message);
      } else {
        const table = db.from('assignments');
        const query = action === 'delete' ? table.delete() : table.update({[field]:value});
        const result = await query.eq('id',row.id).eq('patient_code',code).select('id').single();
        if (result.error) throw Error(result.error.message);
      }
    }
    if (moving) {
      [row.step_order,neighbor.step_order] = [neighbor.step_order,row.step_order];
      queueRows.sort((a,b)=>a.step_order-b.step_order);
    } else if (action === 'delete') queueRows.splice(index,1);
    else row[field] = value;
    queueMessage(db ? 'Queue updated.' : 'Sample queue updated for this preview.');
  } catch (err) { queueMessage('Could not confirm the change. '+err.message); }
  finally {
    writing = false;
    el('assignments').inert = false;
    el('settings').disabled = false;
    drawQueue();
  }
}
function initQueue() {
  drawQueue();
  const list = el('assignments');
  list.addEventListener('click',editQueue);
  list.addEventListener('change',editQueue);
  list.addEventListener('input',e=>{
    if (e.target.type === 'range') e.target.nextElementSibling.textContent = e.target.value;
  });
  el('refresh').onclick = ()=>refreshQueue(true);
  el('live').onchange = ()=>{if (el('live').checked) refreshQueue();};
  setInterval(refreshQueue,3000);
}
