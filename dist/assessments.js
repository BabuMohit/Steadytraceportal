'use strict';
(() => {
  const fields = 'id,assignment_title,completed_at,parts_completed,duration_seconds,replays_used,mood,snapshot_url,clinician_note';
  const noteColumn = 'note_text';
  const sampleRows = sample.logs.map((row,i)=>({...row,id:'sample-'+i,snapshot_url:null,clinician_note:''}));
  const sampleNotes = new Map();
  const drafts = new Map();
  const pending = new Set();
  const today = () => dateKey(new Date());
  function dateKey(date) {
    return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
  }
  function fromKey(key) {return new Date(key+'T12:00:00');}
  const tabs=[el('workspace-tab'),el('review-tab')];
  let selected=today(), month=fromKey(selected), logs=[], notes=new Map(), revision=0;
  let loading=false, failed=false, visible=false, initialized=false;
  const feedback=el('review-feedback');
  function showView(review) {
    visible=review;
    tabs.forEach((tab,i)=>{
      const active=review===Boolean(i);
      tab.setAttribute('aria-selected',String(active));
      tab.tabIndex=active?0:-1;
      el(tab.getAttribute('aria-controls')).hidden=!active;
    });
    if(review){
      if(!initialized){
        selected=(!queueClient && !config && sampleRows.length)?dateKey(new Date(sampleRows[0].completed_at)):today();
        month=fromKey(selected);initialized=true;
      }
      loadMonth();
    }
  }
  tabs.forEach((tab,i)=>{
    tab.onclick=()=>showView(Boolean(i));
    tab.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
      e.preventDefault();
      const next=e.key==='Home'?0:e.key==='End'?1:1-i;
      tabs[next].focus();showView(Boolean(next));
    };
  });
  document.querySelector('.brand').addEventListener('click',()=>showView(false));
  window.addEventListener('steadytrace-project',()=>{
    revision++;drafts.clear();pending.clear();logs=[];notes.clear();initialized=false;
    if(visible)showView(true);
  });
  el('refresh').addEventListener('click',()=>{
    if(visible)loadMonth();
  });
  function navigate(date) {
    selected=dateKey(date);
    if(date.getMonth()===month.getMonth() && date.getFullYear()===month.getFullYear()){
      draw();return;
    }
    month=date;loadMonth();
  }
  el('prev-month').onclick=()=>navigate(new Date(month.getFullYear(),month.getMonth()-1,1));
  el('next-month').onclick=()=>navigate(new Date(month.getFullYear(),month.getMonth()+1,1));
  el('jump-today').onclick=()=>navigate(new Date());
  async function loadMonth(){
    const version=++revision;
    const start=new Date(month.getFullYear(),month.getMonth(),1);
    const end=new Date(month.getFullYear(),month.getMonth()+1,1);
    const client=queueClient;
    loading=true;failed=false;logs=[];notes=new Map();feedback.textContent='';
    el('review-source').textContent=client?'Supabase connected':config?'Connection unavailable':'Fictional sample data';
    draw();
    try{
      if(!client && config)throw Error('Reconnect through Supabase Settings to load assessments.');
      if(!client){
        logs=sampleRows.filter(row=>new Date(row.completed_at)>=start && new Date(row.completed_at)<end);
        notes=new Map(sampleNotes);
      }else{
        const dailyQuery=client.from('clinician_daily_notes').select('note_date,'+noteColumn)
          .eq('patient_code',code).gte('note_date',dateKey(start)).lt('note_date',dateKey(end));
        const [entries,daily]=await Promise.all([readLogs(client,start,end),dailyQuery]);
        if(version!==revision)return;
        if(daily.error)throw Error(daily.error.message);
        logs=entries;
        notes=new Map(daily.data.map(row=>[row.note_date,row[noteColumn]??'']));
      }
    }catch(error){
      if(version!==revision)return;
      failed=true;feedback.textContent='Could not load this month. '+error.message;
    }finally{
      if(version===revision){loading=false;draw();}
    }
  }
  async function readLogs(client,start,end){
    const rows=[];
    while(true){
      const result=await client.from('session_logs').select(fields,{count:'exact'})
        .eq('patient_code',code).gte('completed_at',start.toISOString()).lt('completed_at',end.toISOString())
        .order('completed_at',{ascending:false}).order('id').range(rows.length,rows.length+499);
      if(result.error)throw Error(result.error.message);
      rows.push(...result.data);
      if(!result.data.length || rows.length>=result.count)return rows;
    }
  }
  function draw(){
    const grouped=new Map();
    for(const row of logs){
      const key=dateKey(new Date(row.completed_at));
      if(!grouped.has(key))grouped.set(key,[]);
      grouped.get(key).push(row);
    }
    drawCalendar(grouped);
    const rows=grouped.get(selected)??[];
    el('review-day').textContent=fromKey(selected).toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric'});
    el('day-stats').replaceChildren();el('day-editor').replaceChildren();el('daily-logs').replaceChildren();
    if(loading||failed){
      el('day-stats').textContent=loading?'Loading assessments…':'Assessments unavailable';
      return;
    }
    const sum=field=>rows.reduce((total,row)=>total+Number(row[field]??0),0);
    const moods=rows.map(row=>moodName(row.mood)).filter(name=>name!=='unrecorded');
    el('day-stats').append(element('strong',rows.length+' completed'),element('span',duration(sum('duration_seconds'))+' total'),
      element('span',sum('replays_used')+' replays'),element('span',moods.length+' moods logged'));
    for(const mood of new Set(moods)){
      const chip=badge(mood);
      chip.append(' × '+moods.filter(value=>value===mood).length);
      el('day-stats').append(chip);
    }
    el('day-editor').append(editor(null));
    if(!rows.length)el('daily-logs').textContent='No assignments logged on this date.';
    else el('daily-logs').append(...rows.map(reviewRow));
  }
  function drawCalendar(grouped){
    el('month-label').textContent=month.toLocaleDateString(undefined,{month:'long',year:'numeric'});
    const grid=el('days');grid.replaceChildren();
    for(const day of ['Su','Mo','Tu','We','Th','Fr','Sa'])grid.append(element('span',day,'weekday'));
    const year=month.getFullYear(),m=month.getMonth(),first=new Date(year,m,1);
    for(let i=0;i<first.getDay();i++)grid.append(document.createElement('span'));
    const last=new Date(year,m+1,0).getDate();
    for(let d=1;d<=last;d++){
      const key=dateKey(new Date(year,m,d)),rows=grouped.get(key)??[],hasNote=Boolean(notes.get(key)?.trim());
      const moods=[...new Set(rows.map(r=>moodName(r.mood)))].filter(v=>v!=='unrecorded');
      const button=element('button',d);
      button.dataset.date=key;button.dataset.active=String(rows.length>0);
      button.setAttribute('aria-pressed',String(key===selected));
      if(key===today())button.setAttribute('aria-current','date');
      button.setAttribute('aria-label',[key,rows.length+' completed',...moods,hasNote?'daily note':''].filter(Boolean).join(', '));
      if(rows.length)button.append(element('span',rows.length,'date-count'));
      const dots=element('span','','dots');
      for(const mood of moods)dots.append(element('i','',mood+'-dot'));
      if(hasNote)dots.append(element('span','✎'));
      button.append(dots);button.onclick=()=>{selected=key;feedback.textContent='';draw();};
      grid.append(button);
    }
  }
  function duration(seconds){
    const n=Math.max(0,Math.floor(Number(seconds)||0));
    return Math.floor(n/60)+'m '+n%60+'s';
  }
  function reviewRow(row){
    const card=element('article','','review-row');
    const stamp=new Date(row.completed_at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
    card.append(element('h4',row.assignment_title),element('p',stamp+' · '+(row.parts_completed??'—')+' parts completed · '+duration(row.duration_seconds)+' · '+(row.replays_used??0)+' replays'),badge(row.mood));
    const snapshotUrl=typeof row.snapshot_url==='string'?row.snapshot_url.trim():'';
    const allowedSnapshot=/^https:\/\//i.test(snapshotUrl) ||
      /^data:image\/(?:jpeg|png|svg\+xml);base64,[a-z0-9+/]+=*$/i.test(snapshotUrl);
    if(snapshotUrl && allowedSnapshot){
      const button=element('button','','snapshot-frame');button.setAttribute('aria-label','Zoom canvas snapshot for '+row.assignment_title);
      const img=document.createElement('img');img.alt='Drawing for '+row.assignment_title;img.loading='lazy';
      img.onerror=()=>button.replaceWith(element('p','Canvas snapshot could not be loaded.','snapshot-empty'));
      img.src=snapshotUrl;button.append(img);card.append(button);
      button.onclick=()=>{
        el('snapshot-title').textContent=row.assignment_title+' · Canvas snapshot';
        el('zoom-image').src=snapshotUrl;el('snapshot-modal').showModal();
      };
    }else if(!snapshotUrl)card.append(element('p','No canvas snapshot captured','snapshot-empty'));
    else card.append(element('p','Canvas snapshot URL is not supported.','snapshot-empty'));
    card.append(editor(row));
    return card;
  }
  el('snapshot-close').onclick=()=>el('snapshot-modal').close();
  el('snapshot-modal').onclose=()=>el('zoom-image').removeAttribute('src');
  function editor(row){
    const day=selected,key=row?'log-'+row.id:'day-'+day;
    const box=element('form','','note-editor');
    const label=element('label',row?'Private assignment note':'Day-Level Clinical Observation');
    const input=document.createElement('textarea');input.rows=2;
    input.value=drafts.get(key)??(row?row.clinician_note:notes.get(day))??'';
    input.oninput=()=>drafts.set(key,input.value);
    label.append(input);
    const button=element('button','Save Note');button.type='submit';
    input.disabled=button.disabled=pending.has(key);
    box.append(label,button);
    box.onsubmit=async event=>{
      event.preventDefault();
      if(pending.has(key))return;
      const client=queueClient,value=input.value.trim();
      if(!client && config){feedback.textContent='Reconnect through Supabase Settings before saving.';return;}
      pending.add(key);input.disabled=button.disabled=true;
      try{
        if(client){
          const result=row?await client.from('session_logs').update({clinician_note:value})
            .eq('patient_code',code).eq('id',row.id).select('id').single():
            await client.from('clinician_daily_notes').upsert({patient_code:code,note_date:day,[noteColumn]:value,updated_at:new Date().toISOString()},
              {onConflict:'patient_code,note_date'}).select('note_date').single();
          if(result.error)throw Error(result.error.message);
        }
        if(client!==queueClient)return;
        if(row){
          row.clinician_note=value;
          const current=logs.find(r=>r.id===row.id);if(current)current.clinician_note=value;
        }else{
          notes.set(day,value);if(!client)sampleNotes.set(day,value);
        }
        drafts.delete(key);
        feedback.textContent=client?'Note saved.':'Sample note saved for this preview.';
      }catch(error){
        if(client===queueClient)feedback.textContent='Could not save note. '+error.message;
      }finally{
        if(client===queueClient){pending.delete(key);draw();}
      }
    };
    return box;
  }
})();
