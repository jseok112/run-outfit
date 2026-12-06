import {DEFAULT_MAPPING,windowFor,recommend,weatherName} from './engine.mjs';
import {garmentKind,garmentSvg} from './garments.mjs';
import {forecastURL,locationSearchURL} from './weather.mjs';
import {DATA_REPO,GitHubRunStore,mergeRunData,validateRunData} from './repository.mjs';

const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const KEY='run-outfit-v1';
const clone=v=>JSON.parse(JSON.stringify(v));
const newId=()=>globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
const initial=()=>({location:null,mapping:clone(DEFAULT_MAPPING),runs:[],deletedRuns:{}});
let state=initial(),storageOK=true;
try {
  const stored=JSON.parse(localStorage.getItem(KEY));
  if(stored && Array.isArray(stored.runs) && Array.isArray(stored.mapping) && stored.mapping.length===8) state={...initial(),...stored};
  localStorage.setItem(`${KEY}-check`,'1');localStorage.removeItem(`${KEY}-check`);
} catch {storageOK=false;}
let forecast=null,runWindow=null,outfits={},feedbackId=null,weatherVersion=0,searchVersion=0;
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
// Credentials intentionally live outside state: exports and repository data
// contain run history, never the GitHub token.
const TOKEN_KEY='run-outfit-github-token';
let repository=null,syncPromise=null,syncRequested=false,syncTimer;
const runData=value=>({version:1,runs:value.runs,deletedRuns:value.deletedRuns||{}});
function syncStatus(message) {
  $('repository-status').textContent=message;$('log-sync-status').textContent=message;
  $('disconnect-repository').disabled=!repository;$('sync-repository').disabled=!repository;
}
function queueSync() {if(repository){clearTimeout(syncTimer);syncTimer=setTimeout(syncRepository,200);}}
function syncRepository() {
  if(!repository)return Promise.resolve(false);
  if(syncPromise){syncRequested=true;return syncPromise;}
  const current=repository;
  syncPromise=(async()=>{
    try {
      do {
        syncRequested=false;syncStatus('Syncing your private GitHub run log…');
        const result=await current.sync(runData(state));
        if(repository!==current)return false;
        await save(next=>{if(repository!==current)return;const merged=mergeRunData(runData(next),result);next.runs=merged.runs;next.deletedRuns=merged.deletedRuns;});
        if(repository!==current)return false;
        renderLog();renderForecast();
      }while(syncRequested);
      syncStatus(`Saved to private ${DATA_REPO} · ${new Date().toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})}`);
      return true;
    }catch(error){if(repository===current)syncStatus(`GitHub sync pending. Your local runs are safe. ${error.message}`);return false;}
    finally{syncPromise=null;}
  })();
  return syncPromise;
}
function disconnectRepository() {
  repository=null;clearTimeout(syncTimer);
  try{localStorage.removeItem(TOKEN_KEY);}catch{}
  $('repository-token').value='';syncStatus('Saved only in this browser. Connect GitHub to back up and share your run log.');
}

async function getJSON(url) {
  const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),30000);
  try {const response=await fetch(url,{signal:controller.signal});const data=await response.json();if(!response.ok)throw new Error(data.error||'Something went wrong. Please try again.');return data;}
  catch(error){if(error.name==='AbortError')throw new Error('That took too long. Check your connection and try again.');throw error;}
  finally{clearTimeout(timeout);}
}

function showLocation() {
  $('location-name').textContent=location().name;
  $('location-example').textContent=state.location?'':'Example';
  hidden('location-example',Boolean(state.location));
}

async function loadWeather() {
  const version=++weatherVersion;
  forecast=null;runWindow=null;outfits={};$('duration').disabled=true;
  hidden('details-content',true);hidden('details-empty',false);
  showLocation();hidden('loading',false);hidden('weather-error',true);hidden('forecast-content',true);
  $('run-day').disabled=true;$('run-time').disabled=true;
  try {
    const place=location();
    const data=await getJSON(forecastURL(place));data.fetched_at=Math.floor(Date.now()/1000);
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
    $('air-temp').textContent=Math.round(w.temperature_2m);
    $('feels-like').textContent=Math.round(w.apparent_temperature);
    $('weather-description').textContent=weatherName(Math.round(w.weather_code),w.is_day>=.5);
    $('start-temp').textContent=`${deg(runWindow.start.temperature_2m)}F`;
    $('end-temp').textContent=`${deg(runWindow.end.temperature_2m)}F`;
    $('start-feels').textContent=`Feels like ${deg(runWindow.start.apparent_temperature)}F`;
    $('end-feels').textContent=`Feels like ${deg(runWindow.end.apparent_temperature)}F`;
    $('weather-caption').textContent=`${location().name}${state.location?'':' (example)'} · ${dateFormat(selectedStamp,{weekday:'short',month:'short',day:'numeric'})} · ${timeLabel(selectedStamp)}–${timeLabel(runWindow.end.time)}`;
    $('run-summary').textContent=`${$('run-day').selectedOptions[0].textContent} · ${timeLabel(selectedStamp)} · ${$('duration').value} min`;
    $('weather-metrics').innerHTML=metric('Wind · gusts',w.wind_speed_10m===null || runWindow.maxGust===null?'Unavailable':`${Math.round(w.wind_speed_10m)} · ${Math.round(runWindow.maxGust)} mph`,'≋')+metric('Dew point',w.dew_point_2m===null?'Unavailable':`${deg(w.dew_point_2m)}F`,'◌')+metric('Rain chance',runWindow.maxRain===null?'Unavailable':`${Math.round(runWindow.maxRain)}%`,'☂')+metric('Humidity',w.relative_humidity_2m===null?'Unavailable':`${Math.round(w.relative_humidity_2m)}%`,'⋮');
    $('forecast-meta').textContent=`${forecast.timezone.replaceAll('_',' ')} · updated ${dateFormat(forecast.fetched_at,{hour:'numeric',minute:'2-digit'})}`;
    outfits={};
    for(const effort of ['easy','workout'])outfits[effort]=recommend(runWindow,effort,{mapping:state.mapping,runs:state.runs,minutes:Number($('duration').value)});
    $('outfits').innerHTML=['easy','workout'].map(outfitCard).join('');
    $('outfit-reasons').innerHTML=['easy','workout'].map(effort=>{
      const o=outfits[effort];
      return `<section><h2>${effort==='easy'?'Easy run':'Workout'}</h2><ul>${o.reasons.map(r=>`<li>${esc(r)}</li>`).join('')}</ul>${o.changing?`<p class="muted small">Start: ${esc(o.startTier.top)} + ${esc(o.startTier.bottom)}. Finish: ${esc(o.endTier.top)} + ${esc(o.endTier.bottom)}.</p>`:''}</section>`;
    }).join('');
    const alerts=[...new Set(Object.values(outfits).flatMap(o=>o.alerts))];
    $('run-advisories').innerHTML=alerts.map(s=>`<p>${esc(s)}</p>`).join('');hidden('run-advisories',!alerts.length);
    const important=alerts.filter(s=>/High heat|Below your mapped|Strong gusts|Thunderstorms/.test(s));
    $('home-advisory').textContent=important.join(' ');hidden('home-advisory',!important.length);
    $('learning-summary').textContent='After 3 rated runs of the same effort, your check-ins can nudge suggestions warmer or lighter by up to 5°F. Sweat notes are saved for later insights, not used to predict cycles.';
    hidden('forecast-content',false);hidden('weather-error',true);hidden('details-content',false);hidden('details-empty',true);
  }catch(error){hidden('forecast-content',true);hidden('details-content',true);hidden('details-empty',false);hidden('weather-error',false);$('weather-error').querySelector('span').textContent=error.message;}
}

function outfitCard(effort) {
  const o=outfits[effort],isEasy=effort==='easy';
  return `<button type="button" class="outfit-card ${isEasy?'easy-card':'workout-card'}" data-save="${effort}"><span class="outfit-heading">${isEasy?'Easy run':'Workout'}</span><span class="garment-art">${garmentSvg(garmentKind(o.tier.top))}${garmentSvg(o.tier.bottom==='Shorts'?'shorts':'leggings')}</span><span class="garment-name">${esc(o.tier.top)}</span><span class="garment-name">${esc(o.tier.bottom)}</span>${o.tier.layer?`<span class="worn-layer">${esc(o.tier.layer)}</span>`:''}${o.accessories.length?`<span class="worn-extras">${o.accessories.map(esc).join(' · ')}</span>`:''}<span class="outfit-action">Choose →<span class="sr-only"> and save to run log</span></span></button>`;
}

async function saveRun(effort) {
  if(!state.location){$('location-dialog').showModal();toast('Choose your location first.');return;}
  if(!runWindow || !outfits[effort])return;
  const duplicate=state.runs.find(r=>r.start===selectedStamp && r.effort===effort && r.location.latitude===location().latitude && r.location.longitude===location().longitude);
  if(duplicate){toast('This run is already in your log.');navigate('log');return;}
  const o=outfits[effort];
  const run={id:newId(),created:Date.now(),start:selectedStamp,end:runWindow.end.time,timezone:forecast.timezone,
    duration:Number($('duration').value),effort,location:clone(location()),weather:clone(runWindow),outfit:clone(o),feedback:null,sweat:false,note:'',actualOutfit:''};
  const persisted=await save(next=>{if(!next.runs.some(r=>r.start===run.start && r.effort===run.effort && r.location.latitude===run.location.latitude && r.location.longitude===run.location.longitude))next.runs.unshift(run);});queueSync();renderLog();navigate('log');toast(repository?'Run saved on this phone. Syncing to GitHub…':persisted?'Run saved. Check in when you’re back.':'Run kept for this visit only. Storage is blocked.');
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
  const select=(choices,value,name,label)=>`<select name="${name}" aria-label="${esc(label)}">${[...new Set([...choices,value])].map(s=>`<option value="${esc(s)}" ${s===value?'selected':''}>${esc(s||'No layer')}</option>`).join('')}</select>`;
  $('mapping-rows').innerHTML=state.mapping.map((t,i)=>`<fieldset class="mapping-row"><legend>${esc(t.label)}</legend><label><span class="item-label">TOP</span>${select(topChoices,t.top,`top-${i}`,`${t.label} top`)}</label><label><span class="item-label">BOTTOM</span>${select(bottomChoices,t.bottom,`bottom-${i}`,`${t.label} bottom`)}</label></fieldset>`).join('');
}

function navigate(view) {if(window.location.hash!==`#${view}`)window.location.hash=view;else showView();}
function showView() {
  const view=['log','settings','details'].includes(window.location.hash.slice(1))?window.location.hash.slice(1):'plan';
  for(const name of ['plan','log','settings','details'])hidden(`${name}-view`,view!==name);
  const tab=view==='details'?'plan':view;
  document.querySelectorAll('[data-view]').forEach(a=>{a.classList.toggle('active',a.dataset.view===tab);if(a.dataset.view===tab)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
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

$('location-button').addEventListener('click',()=>{$('location-dialog').showModal();$('city-search').focus();});
$('plan-settings').addEventListener('click',()=>$('plan-dialog').showModal());
$('location-search').addEventListener('submit',async event=>{
  event.preventDefault();const version=++searchVersion;const query=$('city-search').value.trim();$('location-results').replaceChildren();$('location-status').textContent='Searching…';
  try {const data=await getJSON(locationSearchURL(query));if(version!==searchVersion)return;
    $('location-status').textContent=data.results?.length?'Choose your running location:':'No places found. Try a nearby city.';
    for(const place of data.results||[]){const button=document.createElement('button');button.className='location-result';button.innerHTML=`<strong>${esc(place.name)}</strong><span>${esc([place.admin1,place.country].filter(Boolean).join(', '))}</span><span aria-hidden="true">↗</span>`;button.addEventListener('click',()=>chooseLocation(place));$('location-results').append(button);}
  }catch(error){if(version===searchVersion)$('location-status').textContent=error.message;}
});
$('use-location').addEventListener('click',()=>{
  if(!navigator.geolocation){$('location-status').textContent='Location is not supported here. Search for your city instead.';return;}
  $('use-location').disabled=true;$('location-status').textContent='Waiting for location permission…';
  navigator.geolocation.getCurrentPosition(position=>{$('use-location').disabled=false;chooseLocation({name:'Current location',latitude:position.coords.latitude,longitude:position.coords.longitude});},()=>{$('use-location').disabled=false;$('location-status').textContent='Location wasn’t available. Search for your city instead.';},{timeout:12000,maximumAge:300000});
});
document.querySelectorAll('.close-dialog').forEach(button=>button.addEventListener('click',()=>button.closest('dialog').close()));
document.querySelectorAll('dialog').forEach(dialog=>dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom)dialog.close();}}));
$('run-day').addEventListener('change',()=>{setupTimes();renderForecast();});
$('run-time').addEventListener('change',renderForecast);
$('duration').addEventListener('change',()=>{if(forecast){setupDays();renderForecast();}});
$('refresh-weather').addEventListener('click',loadWeather);$('retry-weather').addEventListener('click',loadWeather);
$('outfits').addEventListener('click',event=>{const button=event.target.closest('[data-save]');if(button)saveRun(button.dataset.save);});
$('run-list').addEventListener('click',async event=>{const feedback=event.target.closest('[data-feedback]');const remove=event.target.closest('[data-delete-run]');if(feedback)openFeedback(feedback.dataset.feedback);if(remove){await save(next=>{next.runs=next.runs.filter(r=>r.id!==remove.dataset.deleteRun);next.deletedRuns??={};next.deletedRuns[remove.dataset.deleteRun]=Date.now();});queueSync();renderLog();renderForecast();toast(repository?'Run removed. Syncing the deletion to GitHub…':'Run removed from this device.');}});
$('feedback-form').addEventListener('submit',async event=>{
  event.preventDefault();const run=state.runs.find(r=>r.id===feedbackId);if(!run)return;
  const data=new FormData(event.target);const changes={feedback:data.get('feeling'),sweat:$('extra-sweat').checked,note:$('run-note').value.trim(),actualOutfit:$('actual-outfit').value.trim(),updated:Date.now()};const persisted=await save(next=>{const latest=next.runs.find(r=>r.id===feedbackId);if(latest)Object.assign(latest,changes);});queueSync();$('feedback-dialog').close();renderLog();renderForecast();toast(repository?'Check-in saved on this phone. Syncing to GitHub…':persisted?'Check-in saved. A little wiser for next time.':'Check-in kept for this visit only. Storage is blocked.');
});
$('mapping-form').addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.target);const mapping=state.mapping.map((t,i)=>({...t,top:data.get(`top-${i}`),bottom:data.get(`bottom-${i}`)}));const persisted=await save(next=>{next.mapping=mapping;});renderForecast();$('mapping-saved').textContent=persisted?'Your mapping is saved. Forecast outfits are updated.':'Updated for this visit only. Browser storage is blocked.';});
$('reset-mapping').addEventListener('click',async()=>{await save(next=>{next.mapping=clone(DEFAULT_MAPPING);});renderMapping();renderForecast();$('mapping-saved').textContent='Original mapping restored.';});
$('export-data').addEventListener('click',()=>download('run-outfit-data.json',JSON.stringify({version:1,exportedAt:new Date().toISOString(),...state},null,2),'application/json'));
$('delete-data').addEventListener('click',()=>$('confirm-dialog').showModal());
$('confirm-delete').addEventListener('click',async()=>{disconnectRepository();await save(next=>{Object.assign(next,initial());});selectedStamp=null;$('confirm-dialog').close();renderLog();renderMapping();loadWeather();toast('This browser is cleared. Your private GitHub copy is unchanged.');});
$('repository-form').addEventListener('submit',async event=>{
  event.preventDefault();const token=$('repository-token').value.trim();if(!token)return;
  $('connect-repository').disabled=true;await syncPromise;repository=new GitHubRunStore(token);$('repository-token').value='';
  if(await syncRepository())try{localStorage.setItem(TOKEN_KEY,token);}catch{syncStatus('Synced to GitHub. Token is remembered for this visit only because browser storage is blocked.');}
  $('connect-repository').disabled=false;
});
$('sync-repository').addEventListener('click',syncRepository);
$('disconnect-repository').addEventListener('click',disconnectRepository);
$('import-data').addEventListener('change',async event=>{
  const file=event.target.files[0];if(!file)return;
  try {
    if(file.size>10000000)throw new Error('Choose a run-history export smaller than 10 MB.');
    const imported=JSON.parse(await file.text());const data=validateRunData({version:imported.version,runs:imported.runs,deletedRuns:imported.deletedRuns||{}});
    const persisted=await save(next=>{const merged=mergeRunData(runData(next),data);next.runs=merged.runs;next.deletedRuns=merged.deletedRuns;});
    queueSync();renderLog();renderForecast();toast(persisted?'Run history imported. Your token is never part of an export.':'Imported for this visit only. Connect GitHub or export before closing.');
  }catch(error){toast(`Import failed: ${error instanceof SyntaxError?'Choose a valid JSON export.':error.message}`);}
  finally{event.target.value='';}
});
$('install-settings').addEventListener('click',()=>$('install-dialog').showModal());
$('calendar-reminder').addEventListener('click',calendarReminder);
window.addEventListener('hashchange',showView);
window.addEventListener('online',()=>{if(!forecast)loadWeather();queueSync();});
window.addEventListener('storage',event=>{
  // Once persistence fails, this tab owns a session-only copy. Do not replace
  // its unsaved runs with a different tab's older persisted snapshot.
  if(event.key!==KEY || !storageOK)return;
  try{const raw=localStorage.getItem(KEY);const next=raw?JSON.parse(raw):initial();const moved=JSON.stringify(next.location)!==JSON.stringify(state.location);state=next;renderLog();if(moved){selectedStamp=null;loadWeather();}else renderForecast();}catch{}
});
renderLog();renderMapping();showView();loadWeather();
syncStatus('Saved only in this browser. Connect GitHub to back up and share your run log.');
try{const token=localStorage.getItem(TOKEN_KEY);if(token){repository=new GitHubRunStore(token);syncRepository();}}catch{}
