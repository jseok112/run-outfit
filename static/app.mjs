import {DEFAULT_MAPPING,tierFor,windowFor,recommend,weatherName} from './engine.mjs';

const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const KEY='run-outfit-v1';
const clone=v=>JSON.parse(JSON.stringify(v));
const newId=()=>globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
const initial=()=>({location:null,mapping:clone(DEFAULT_MAPPING),runs:[]});
let state=initial(),storageOK=true;
try {
  const stored=JSON.parse(localStorage.getItem(KEY));
  if(stored && Array.isArray(stored.runs) && Array.isArray(stored.mapping) && stored.mapping.length===8) state={...initial(),...stored};
  localStorage.setItem(`${KEY}-check`,'1');localStorage.removeItem(`${KEY}-check`);
} catch {storageOK=false;}
let forecast=null,runWindow=null,outfits={},feedbackId=null,weatherVersion=0,locationVersion=0;
let toastTimeout;
let selectedStamp=null;
const example={name:'New York',admin1:'New York',country:'United States',latitude:40.7128,longitude:-74.006};
const location=()=>state.location||example;
// Read/modify/write under an origin-wide lock so two open tabs do not replace
// each other's run history. The callback edits the latest persisted state.
const save=async change=>{
  const write=()=>{
    let next=clone(state);
    if(storageOK)try {const raw=localStorage.getItem(KEY);next=raw?JSON.parse(raw):initial();}catch{}
    change(next);state=next;
    try {localStorage.setItem(KEY,JSON.stringify(next));return true;}
    catch{storageOK=false;$('storage-warning').classList.remove('hidden');return false;}
  };
  return navigator.locks?.request ? navigator.locks.request(KEY,write):write();
};
if(!storageOK)$('storage-warning').classList.remove('hidden');
const toast=message=>{$('toast').textContent=message;$('toast').classList.remove('hidden');clearTimeout(toastTimeout);toastTimeout=setTimeout(()=>$('toast').classList.add('hidden'),4000);};
const dateFormat=(stamp,options={})=>new Intl.DateTimeFormat('en-US',{timeZone:forecast?.timezone||'UTC',...options}).format(new Date(stamp*1000));
const dayKey=stamp=>dateFormat(stamp,{year:'numeric',month:'2-digit',day:'2-digit'});
const timeLabel=stamp=>dateFormat(stamp,{hour:'numeric',minute:'2-digit'});
const deg=value=>`${Math.round(value)}°`;
const hidden=(id,value)=>$(id).classList.toggle('hidden',value);

async function getJSON(url) {
  const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),30000);
  try {const response=await fetch(url,{signal:controller.signal});const data=await response.json();if(!response.ok)throw new Error(data.error||'Something went wrong. Please try again.');return data;}
  catch(error){if(error.name==='AbortError')throw new Error('That took too long. Check your connection and try again.');throw error;}
  finally{clearTimeout(timeout);}
}

function showLocation() {
  $('location-name').textContent=location().name;
  $('location-example').textContent=state.location ? [location().admin1,location().country].filter(Boolean).join(', ')||'Saved on this device' : 'Example location · change to yours';
}

async function loadWeather() {
  const version=++weatherVersion;
  forecast=null;runWindow=null;outfits={};$('duration').disabled=true;
  showLocation();hidden('loading',false);hidden('weather-error',true);hidden('forecast-content',true);
  $('run-day').disabled=true;$('run-time').disabled=true;
  try {
    const place=location();
    const data=await getJSON(`/api/forecast?lat=${encodeURIComponent(place.latitude)}&lon=${encodeURIComponent(place.longitude)}`);
    if(version!==weatherVersion)return;
    if(!data.hourly?.time?.length)throw new Error('No hourly forecast is available here. Try a nearby city.');
    forecast=data;$('duration').disabled=false;setupDays();hidden('loading',true);renderForecast();
  }catch(error){if(version!==weatherVersion)return;forecast=null;hidden('loading',true);hidden('weather-error',false);$('weather-error').querySelector('span').textContent=error.message;}
}

function validTimes() {
  if(!forecast)return [];
  const end=forecast.hourly.time.at(-1)-Number($('duration').value)*60;
  return forecast.hourly.time.filter(t=>t<=end && t>=Math.floor(Date.now()/1000)-86400);
}

function setupDays() {
  const times=validTimes();const keys=[...new Set(times.map(dayKey))];
  const target=selectedStamp && times.includes(selectedStamp)?selectedStamp:times.find(t=>t>=Date.now()/1000)||times[0];
  const today=dayKey(Date.now()/1000);
  const tomorrow=dayKey(Date.now()/1000+86400);
  $('run-day').innerHTML=keys.map(key=>{const stamp=times.find(t=>dayKey(t)===key);return `<option value="${esc(key)}">${key===today?'Today':key===tomorrow?'Tomorrow':esc(dateFormat(stamp,{weekday:'short',month:'short',day:'numeric'}))}</option>`;}).join('');
  if(target)$('run-day').value=dayKey(target);
  $('run-day').disabled=false;setupTimes(target);
}

function setupTimes(target=selectedStamp) {
  const times=validTimes().filter(t=>dayKey(t)===$('run-day').value);
  $('run-time').innerHTML=times.map(t=>`<option value="${t}">${esc(timeLabel(t))}</option>`).join('');
  if(times.includes(target))$('run-time').value=target;
  $('run-time').disabled=false;
  selectedStamp=Number($('run-time').value);
}

function metric(label,value,icon) {return `<div class="metric"><span class="metric-icon" aria-hidden="true">${icon}</span><div><strong>${esc(value)}</strong><span>${esc(label)}</span></div></div>`;}

function renderForecast() {
  if(!forecast)return;
  selectedStamp=Number($('run-time').value);
  try {
    runWindow=windowFor(forecast.hourly,selectedStamp,Number($('duration').value));
    const w=runWindow.avg;
    $('feels-like').textContent=Math.round(w.apparent_temperature);
    $('weather-description').textContent=`· ${weatherName(Math.round(w.weather_code),w.is_day>=.5)} · ${deg(w.temperature_2m)} air`;
    $('weather-symbol').textContent=w.is_day<.5?'☾':w.cloud_cover>70?'☁':'☀';
    $('start-temp').textContent=`${deg(runWindow.start.apparent_temperature)}F`;
    $('end-temp').textContent=`${deg(runWindow.end.apparent_temperature)}F`;
    $('weather-caption').textContent=`${dateFormat(selectedStamp,{weekday:'short'})} · ${timeLabel(selectedStamp)}–${timeLabel(runWindow.end.time)}`;
    $('weather-metrics').innerHTML=metric('Wind · gusts',w.wind_speed_10m===null || runWindow.maxGust===null?'Unavailable':`${Math.round(w.wind_speed_10m)} · ${Math.round(runWindow.maxGust)} mph`,'≋')+metric('Dew point',w.dew_point_2m===null?'Unavailable':`${deg(w.dew_point_2m)}F`,'◌')+metric('Rain chance',runWindow.maxRain===null?'Unavailable':`${Math.round(runWindow.maxRain)}%`,'☂')+metric('Humidity',w.relative_humidity_2m===null?'Unavailable':`${Math.round(w.relative_humidity_2m)}%`,'⋮');
    $('forecast-meta').textContent=`${forecast.timezone.replaceAll('_',' ')} · updated ${dateFormat(forecast.fetched_at,{hour:'numeric',minute:'2-digit'})}`;
    outfits={};
    for(const effort of ['easy','workout'])outfits[effort]=recommend(runWindow,effort,{mapping:state.mapping,runs:state.runs,minutes:Number($('duration').value)});
    $('outfits').innerHTML=['easy','workout'].map(outfitCard).join('');
    const alerts=[...new Set(Object.values(outfits).flatMap(o=>o.alerts))];
    $('run-advisories').innerHTML=alerts.map(s=>`<p>${esc(s)}</p>`).join('');hidden('run-advisories',!alerts.length);
    $('learning-summary').textContent='After 3 rated runs of the same effort, your check-ins can nudge suggestions warmer or lighter by up to 5°F. Sweat notes are saved for later insights, not used to predict cycles.';
    hidden('forecast-content',false);hidden('weather-error',true);
  }catch(error){hidden('forecast-content',true);hidden('weather-error',false);$('weather-error').querySelector('span').textContent=error.message;}
}

function garmentSvg(type) {
  if(type==='top')return '<svg viewBox="0 0 110 110" fill="none" aria-hidden="true"><path d="M36 18 15 32l12 23 12-6v43h36V49l12 6 12-23-23-14c-4 10-12 13-20 13s-15-3-20-13Z" fill="currentColor" fill-opacity=".12" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M39 49V30m36 19V30M40 81h34" stroke="currentColor" stroke-width="1.5" opacity=".5"/></svg>';
  if(type==='shorts')return '<svg viewBox="0 0 110 110" fill="none" aria-hidden="true"><path d="M29 24h54l7 59-29 5-6-36-5 36-29-5 8-59Z" fill="currentColor" fill-opacity=".12" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M29 32h54M55 33v18m-8-18 5 10m11-10-5 10" stroke="currentColor" stroke-width="1.5" opacity=".5"/></svg>';
  return '<svg viewBox="0 0 110 110" fill="none" aria-hidden="true"><path d="M33 15h46l-4 80H59l-4-52-4 52H35l-2-80Z" fill="currentColor" fill-opacity=".12" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M33 24h46M36 81h15m9 0h15" stroke="currentColor" stroke-width="1.5" opacity=".5"/></svg>';
}

function outfitCard(effort) {
  const o=outfits[effort],isEasy=effort==='easy';
  const changing=o.changing?`<p class="changing-note">Start: ${esc(o.startTier.top)} + ${esc(o.startTier.bottom)}. Finish: ${esc(o.endTier.top)} + ${esc(o.endTier.bottom)}. Plan a layer change.</p>`:'';
  return `<article class="outfit-card ${isEasy?'easy-card':'workout-card'}"><div class="outfit-heading"><div><span class="eyebrow">${isEasy?'KEEP IT COMFORTABLE':'TURN UP THE EFFORT'}</span><h3>${isEasy?'Easy run':'Hard workout'}</h3></div><span class="effort-symbol" aria-hidden="true">${isEasy?'↝':'↗'}</span></div><div class="garment-art">${garmentSvg('top')}${garmentSvg(o.tier.bottom==='Shorts'?'shorts':'leggings')}</div><div class="outfit-items"><div><span class="item-label">ON TOP</span><strong>${esc(o.tier.top)}</strong></div><div><span class="item-label">ON BOTTOM</span><strong>${esc(o.tier.bottom)}</strong></div>${o.tier.layer?`<div><span class="item-label">LAYER</span><strong>${esc(o.tier.layer)}</strong></div>`:''}</div>${o.accessories.length?`<div class="extras"><span class="item-label">BRING ALONG</span><p>${o.accessories.map(esc).join(' · ')}</p></div>`:''}<div class="outfit-reasons">${o.reasons.map(r=>`<p><span aria-hidden="true">↳</span> ${esc(r)}</p>`).join('')}${changing}</div><button class="save-run-button ${isEasy?'primary-button':'outline-button'}" data-save="${effort}" ${!state.location?'disabled':''}>Save ${isEasy?'easy run':'workout'} <span aria-hidden="true">+</span></button>${!state.location?'<p class="example-save-note">Choose your location to save</p>':''}</article>`;
}

async function saveRun(effort) {
  if(!state.location || !runWindow || !outfits[effort])return;
  const duplicate=state.runs.find(r=>r.start===selectedStamp && r.effort===effort && r.location.latitude===location().latitude && r.location.longitude===location().longitude);
  if(duplicate){toast('This run is already in your log.');navigate('log');return;}
  const o=outfits[effort];
  const run={id:newId(),created:Date.now(),start:selectedStamp,end:runWindow.end.time,timezone:forecast.timezone,
    duration:Number($('duration').value),effort,location:clone(location()),weather:clone(runWindow),outfit:clone(o),feedback:null,sweat:false,note:'',actualOutfit:''};
  const persisted=await save(next=>{if(!next.runs.some(r=>r.start===run.start && r.effort===run.effort && r.location.latitude===run.location.latitude && r.location.longitude===run.location.longitude))next.runs.unshift(run);});renderLog();navigate('log');toast(persisted?'Run saved. Check in when you’re back.':'Run kept for this visit only. Storage is blocked.');
}

function runLabel(run) {return new Intl.DateTimeFormat('en-US',{timeZone:run.timezone,month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(run.start*1000));}
function outfitText(run) {return [run.outfit.tier.top,run.outfit.tier.bottom,run.outfit.tier.layer,...run.outfit.accessories].filter(Boolean).join(', ');}
function renderLog() {
  $('log-count').textContent=state.runs.length;hidden('log-count',!state.runs.length);
  if(!state.runs.length){$('run-list').innerHTML='<div class="empty-state"><span class="empty-mark" aria-hidden="true">↝</span><h2>Your next run starts here.</h2><p>Save an outfit from your forecast. Come back for a quick check-in after your run.</p><a href="#plan" class="primary-button">Plan a run ↗</a></div>';return;}
  $('run-list').innerHTML=state.runs.map(run=>`<article class="run-entry"><div class="run-entry-heading"><div><p class="eyebrow">${esc(runLabel(run))} · ${run.duration} MIN</p><h2>${run.effort==='easy'?'Easy run':'Hard workout'} <span class="muted">in ${esc(run.location.name)}</span></h2></div><button class="icon-button" data-delete-run="${esc(run.id)}" aria-label="Remove ${esc(runLabel(run))} run">×</button></div><p class="run-outfit-text">${esc(run.actualOutfit||outfitText(run))}</p><div class="run-entry-bottom"><span class="small muted">${deg(run.weather.avg.apparent_temperature)}F feels like${run.feedback?` · ${esc({cold:'Too cold',right:'Just right',warm:'Too warm'}[run.feedback])}${run.sweat?' · Extra sweaty':''}`:run.end*1000>Date.now()?' · Planned':' · Ready for a check-in'}</span><button class="outline-button" data-feedback="${esc(run.id)}">${run.feedback?'Edit check-in':'How did it feel?'} ↗</button></div>${run.note?`<p class="run-note">${esc(run.note)}</p>`:''}</article>`).join('');
}

function openFeedback(id) {
  const run=state.runs.find(r=>r.id===id);if(!run)return;feedbackId=id;$('feedback-form').reset();
  $('feedback-run').textContent=`${run.effort==='easy'?'Easy run':'Workout'} · ${runLabel(run)}. Check in after you’ve finished.`;
  if(run.feedback)$('feedback-form').querySelector(`input[value="${run.feedback}"]`).checked=true;
  $('extra-sweat').checked=run.sweat;$('run-note').value=run.note;$('actual-outfit').value=run.actualOutfit||outfitText(run);$('feedback-dialog').showModal();
}

function renderMapping() {
  const topChoices=['Sports bra','Tank top','T-shirt','Long sleeve','Long / short sleeve','Long sleeve + cotton long sleeve'];
  const bottomChoices=['Shorts','Leggings','Thermal leggings'];
  const layerChoices=['','Wind layer'];
  const select=(choices,value,name,label)=>`<select name="${name}" aria-label="${esc(label)}">${[...new Set([...choices,value])].map(s=>`<option value="${esc(s)}" ${s===value?'selected':''}>${esc(s||'No layer')}</option>`).join('')}</select>`;
  $('mapping-rows').innerHTML=state.mapping.map((t,i)=>`<fieldset class="mapping-row"><legend>${esc(t.label)}</legend><label><span class="item-label">TOP</span>${select(topChoices,t.top,`top-${i}`,`${t.label} top`)}</label><label><span class="item-label">BOTTOM</span>${select(bottomChoices,t.bottom,`bottom-${i}`,`${t.label} bottom`)}</label><label><span class="item-label">LAYER</span>${select(layerChoices,t.layer,`layer-${i}`,`${t.label} layer`)}</label></fieldset>`).join('');
}

function navigate(view) {if(window.location.hash!==`#${view}`)window.location.hash=view;else showView();}
function showView() {
  const view=['log','settings'].includes(window.location.hash.slice(1))?window.location.hash.slice(1):'plan';
  for(const name of ['plan','log','settings'])hidden(`${name}-view`,view!==name);
  document.querySelectorAll('[data-view]').forEach(a=>{a.classList.toggle('active',a.dataset.view===view);if(a.dataset.view===view)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
  if(view==='log')renderLog();if(view==='settings')renderMapping();window.scrollTo(0,0);
}

async function chooseLocation(place) {
  await save(next=>{next.location=place;});selectedStamp=null;$('location-dialog').close();await loadWeather();
}

function download(name,content,type) {
  const url=URL.createObjectURL(new Blob([content],{type}));const anchor=document.createElement('a');anchor.href=url;anchor.download=name;document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function calendarReminder() {
  if(!runWindow)return;
  const icsTime=stamp=>new Date(stamp*1000).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
  const clean=s=>String(s).replaceAll('\\','\\\\').replaceAll('\n','\\n').replaceAll(',','\\,').replaceAll(';','\\;');
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Run outfit//Run reminder//EN','BEGIN:VEVENT',`UID:${newId()}@run-outfit`,`DTSTAMP:${icsTime(Date.now()/1000)}`,`DTSTART:${icsTime(selectedStamp)}`,`DTEND:${icsTime(runWindow.end.time)}`,'SUMMARY:Time for a run',`LOCATION:${clean(location().name)}`,'DESCRIPTION:Check Run outfit for your latest forecast and layers.','BEGIN:VALARM','TRIGGER:-PT15M','ACTION:DISPLAY','DESCRIPTION:Check your run outfit','END:VALARM','END:VEVENT','END:VCALENDAR'];
  download('my-run.ics',lines.join('\r\n'),'text/calendar');toast('Open the downloaded file in your calendar to add it.');
}

$('location-button').addEventListener('click',()=>{
  ++locationVersion;$('location-search').reset();$('location-results').replaceChildren();
  $('location-status').textContent='';$('use-location').disabled=false;$('location-dialog').showModal();
});
const currentLocationRequest=version=>version===locationVersion && $('location-dialog').open;
$('location-search').addEventListener('submit',async event=>{
  event.preventDefault();const version=++locationVersion;const query=$('city-search').value.trim();$('use-location').disabled=false;$('location-results').replaceChildren();$('location-status').textContent='Searching…';
  try {const data=await getJSON(`/api/locations?q=${encodeURIComponent(query)}`);if(!currentLocationRequest(version))return;
    $('location-status').textContent=data.results.length?'Choose your running location:':'No places found. Try a nearby city.';
    for(const place of data.results){const button=document.createElement('button');button.className='location-result';button.innerHTML=`<strong>${esc(place.name)}</strong><span>${esc([place.admin1,place.country].filter(Boolean).join(', '))}</span><span aria-hidden="true">↗</span>`;button.addEventListener('click',()=>chooseLocation(place));$('location-results').append(button);}
  }catch(error){if(currentLocationRequest(version))$('location-status').textContent=error.message;}
});
$('use-location').addEventListener('click',()=>{
  const version=++locationVersion;$('location-results').replaceChildren();
  if(!navigator.geolocation){$('location-status').textContent='Location is not supported here. Search for your city instead.';return;}
  $('use-location').disabled=true;$('location-status').textContent='Waiting for location permission…';
  navigator.geolocation.getCurrentPosition(position=>{
    if(!currentLocationRequest(version))return;
    chooseLocation({name:'Current location',latitude:position.coords.latitude,longitude:position.coords.longitude});
  },error=>{
    if(!currentLocationRequest(version))return;
    $('use-location').disabled=false;
    $('location-status').textContent=error.code===error.PERMISSION_DENIED
      ? 'Location permission was denied. You can still search by city or ZIP code.'
      : 'Location wasn’t available. Search for your city instead.';
  },{timeout:12000,maximumAge:300000});
});
document.querySelectorAll('.close-dialog').forEach(button=>button.addEventListener('click',()=>button.closest('dialog').close()));
document.querySelectorAll('dialog').forEach(dialog=>dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom)dialog.close();}}));
$('run-day').addEventListener('change',()=>{setupTimes();renderForecast();});
$('run-time').addEventListener('change',renderForecast);
$('duration').addEventListener('change',()=>{if(forecast){setupDays();renderForecast();}});
$('refresh-weather').addEventListener('click',loadWeather);$('retry-weather').addEventListener('click',loadWeather);
$('outfits').addEventListener('click',event=>{const button=event.target.closest('[data-save]');if(button)saveRun(button.dataset.save);});
$('run-list').addEventListener('click',async event=>{const feedback=event.target.closest('[data-feedback]');const remove=event.target.closest('[data-delete-run]');if(feedback)openFeedback(feedback.dataset.feedback);if(remove){await save(next=>{next.runs=next.runs.filter(r=>r.id!==remove.dataset.deleteRun);});renderLog();renderForecast();toast('Run removed from this device.');}});
$('feedback-form').addEventListener('submit',async event=>{
  event.preventDefault();const run=state.runs.find(r=>r.id===feedbackId);if(!run)return;
  const data=new FormData(event.target);const changes={feedback:data.get('feeling'),sweat:$('extra-sweat').checked,note:$('run-note').value.trim(),actualOutfit:$('actual-outfit').value.trim()};const persisted=await save(next=>{const latest=next.runs.find(r=>r.id===feedbackId);if(latest)Object.assign(latest,changes);});$('feedback-dialog').close();renderLog();renderForecast();toast(persisted?'Check-in saved. A little wiser for next time.':'Check-in kept for this visit only. Storage is blocked.');
});
$('mapping-form').addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.target);const mapping=state.mapping.map((t,i)=>({...t,top:data.get(`top-${i}`),bottom:data.get(`bottom-${i}`),layer:data.get(`layer-${i}`)}));const persisted=await save(next=>{next.mapping=mapping;});renderForecast();$('mapping-saved').textContent=persisted?'Your mapping is saved. Forecast outfits are updated.':'Updated for this visit only. Browser storage is blocked.';});
$('reset-mapping').addEventListener('click',async()=>{await save(next=>{next.mapping=clone(DEFAULT_MAPPING);});renderMapping();renderForecast();$('mapping-saved').textContent='Original mapping restored.';});
$('export-data').addEventListener('click',()=>download('run-outfit-data.json',JSON.stringify({version:1,exportedAt:new Date().toISOString(),...state},null,2),'application/json'));
$('delete-data').addEventListener('click',()=>$('confirm-dialog').showModal());
$('confirm-delete').addEventListener('click',async()=>{await save(next=>{Object.assign(next,initial());});selectedStamp=null;$('confirm-dialog').close();renderLog();renderMapping();loadWeather();toast('Your data has been cleared from this browser.');});
for(const id of ['install-top','install-settings'])$(id).addEventListener('click',()=>$('install-dialog').showModal());
$('calendar-reminder').addEventListener('click',calendarReminder);
window.addEventListener('hashchange',showView);
window.addEventListener('online',()=>{if(!forecast)loadWeather();});
window.addEventListener('storage',event=>{
  // Once persistence fails, this tab owns a session-only copy. Do not replace
  // its unsaved runs with a different tab's older persisted snapshot.
  if(event.key!==KEY || !storageOK)return;
  try{const raw=localStorage.getItem(KEY);const next=raw?JSON.parse(raw):initial();const moved=JSON.stringify(next.location)!==JSON.stringify(state.location);state=next;renderLog();if(moved){selectedStamp=null;loadWeather();}else renderForecast();}catch{}
});
renderLog();renderMapping();showView();loadWeather();
