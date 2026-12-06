export const DEFAULT_MAPPING = [
  {min:80, label:'80°F and up', top:'Sports bra', bottom:'Shorts', layer:''},
  {min:70, label:'70–79°F', top:'Tank top', bottom:'Shorts', layer:''},
  {min:60, label:'60–69°F', top:'T-shirt', bottom:'Shorts', layer:''},
  {min:50, label:'50–59°F', top:'Long sleeve', bottom:'Shorts', layer:''},
  {min:40, label:'40–49°F', top:'Long sleeve', bottom:'Leggings', layer:''},
  {min:30, label:'30–39°F', top:'Long / short sleeve', bottom:'Leggings', layer:'Wind layer'},
  {min:20, label:'20–29°F', top:'Long sleeve', bottom:'Thermal leggings', layer:'Wind layer'},
  {min:10, label:'10–19°F', top:'Long sleeve + cotton long sleeve', bottom:'Thermal leggings', layer:'Wind layer'},
];

export function tierFor(temp, mapping=DEFAULT_MAPPING) {
  return mapping.find(t=>temp>=t.min) || mapping[mapping.length-1];
}

export function learningOffset(runs, effort) {
  const rated = runs.filter(r=>r.effort===effort && ['cold','right','warm'].includes(r.feedback)).slice(0,12);
  if(rated.length<3) return {offset:0, count:rated.length};
  const score = rated.reduce((n,r)=>n+({cold:-2,right:0,warm:2}[r.feedback]),0);
  return {offset:Math.max(-5,Math.min(5,score)), count:rated.length};
}

export function runStartOptions(hourly, minutes, now) {
  const quarter=15*60;
  const first=hourly.time[0],last=hourly.time.at(-1)-minutes*60;
  const lower=Math.max(first,now-86400);
  const times=[];
  for(let t=first+Math.ceil((lower-first)/quarter)*quarter;t<=last;t+=quarter) times.push(t);
  const defaultTime=times.find(t=>t>=now)??times.at(-1);
  const current=Math.floor(now/60)*60;
  const nowTime=current>=first && current<=last?current:null;
  if(nowTime!==null && !times.includes(nowTime)) {
    const next=times.findIndex(t=>t>nowTime);
    times.splice(next===-1?times.length:next,0,nowTime);
  }
  return {times,nowTime,defaultTime:defaultTime??nowTime};
}

export function sampleAt(hourly, stamp) {
  const times=hourly.time;
  if(stamp<times[0] || stamp>times.at(-1)) throw new Error('This run ends beyond the available forecast. Choose an earlier start.');
  const upper=times.findIndex(t=>t>=stamp);
  const lower=Math.max(0,upper-1);
  const ratio=upper===lower ? 0 : (stamp-times[lower])/(times[upper]-times[lower]);
  const result={time:stamp};
  for(const key of Object.keys(hourly).filter(k=>k!=='time')) {
    const a=hourly[key][lower],b=hourly[key][upper];
    result[key]=ratio===1?b:ratio===0?a:a===null || b===null ? null : ['is_day','weather_code'].includes(key) ? (ratio<.5?a:b) : a+(b-a)*ratio;
  }
  if(result.apparent_temperature===null) throw new Error('Feels-like forecast is missing for this time. Please choose another hour.');
  return result;
}

export function windowFor(hourly,start,minutes) {
  const end=start+minutes*60;
  const stamps=[start,...hourly.time.filter(t=>t>start && t<end),end];
  const samples=stamps.map(t=>sampleAt(hourly,t));
  const avg={};
  // Time-weighted trapezoids avoid over-weighting partial hours.
  for(const key of Object.keys(hourly).filter(k=>k!=='time')) {
    let sum=0,weight=0;
    for(let i=1;i<samples.length;i++) {
      const a=samples[i-1][key],b=samples[i][key],w=samples[i].time-samples[i-1].time;
      if(a!==null && b!==null) {sum+=(a+b)/2*w;weight+=w;}
    }
    avg[key]=weight?sum/weight:null;
  }
  // Open-Meteo labels these aggregates at the END of their preceding hour.
  // Include every overlapping bucket whole for hazard maxima; use overlap
  // weights for means. Never interpolate a gust maximum or rain probability.
  const buckets=hourly.time.map((time,i)=>({i,weight:Math.max(0,Math.min(time,end)-Math.max(time-3600,start))})).filter(b=>b.weight>0);
  for(const key of ['wind_gusts_10m','precipitation_probability','precipitation','shortwave_radiation']) {
    const usable=buckets.filter(b=>hourly[key][b.i]!==null);
    const weight=usable.reduce((n,b)=>n+b.weight,0);
    avg[key]=weight?usable.reduce((n,b)=>n+hourly[key][b.i]*b.weight,0)/weight:null;
  }
  const max=(key,interval=false)=>{const values=(interval?buckets.map(b=>hourly[key][b.i]):samples.map(s=>s[key])).filter(v=>v!==null);return values.length?Math.max(...values):null;};
  const precipCodes=buckets.map(b=>hourly.weather_code[b.i]).filter(c=>c>=51);
  const instantCodes=samples.map(s=>s.weather_code).filter(c=>c!==null && c<51);
  avg.weather_code=Math.max(0,...precipCodes,...instantCodes);
  return {start:samples[0],end:samples.at(-1),samples,avg,
    hasStorm:precipCodes.some(c=>c>=95),
    maxGust:max('wind_gusts_10m',true),maxRain:max('precipitation_probability',true),
    maxPrecip:max('precipitation',true),maxUV:max('uv_index')};
}

export function recommend(window,effort,{mapping=DEFAULT_MAPPING,runs=[],minutes=60}={}) {
  const w=window.avg;
  const personal=learningOffset(runs,effort);
  const sun=w.is_day>=.5 && w.shortwave_radiation>=350 && w.cloud_cover<40 ? 5:0;
  const effortShift=effort==='workout'?12:0;
  const adjusted=w.apparent_temperature+sun+effortShift+personal.offset;
  const tier={...tierFor(adjusted,mapping)};
  const accessories=[];
  const reasons=[];
  const alerts=[];
  if(sun) reasons.push('Strong sun · dress lighter');
  if(effortShift) reasons.push('Harder effort · less insulation');
  if(w.dew_point_2m>=60) {reasons.push('Muggy air · expect more sweat');alerts.push('Bring water; sweat may evaporate slowly.');}
  if(window.maxGust>15 && adjusted<60) {
    if(!tier.layer) tier.layer='Pack a wind layer';
    reasons.push('Gusty stretches · block the wind');
  }
  if(window.maxRain>=40 || window.maxPrecip>=.01) {
    accessories.push('Brimmed hat');reasons.push('Rain possible · skip cotton');
    tier.top=tier.top.replace('cotton long sleeve','non-cotton long sleeve');
    if(w.temperature_2m<50) {tier.layer='Wind / rain shell';alerts.push('Wet cold: choose a loop where you can get home quickly.');}
  }
  if(adjusted<40) accessories.push('Gloves');
  if(adjusted<=35) accessories.push('Buff');
  if(adjusted<=32) accessories.push('Warm headband');
  if(window.samples.some(s=>s.is_day===0)) accessories.push('Reflective gear + headlamp');
  if(window.maxUV>=3) accessories.push('Sunscreen');
  if(minutes>=90) reasons.push('Longer run · choose layers you can shed');
  if(personal.offset) reasons.push(`Your feedback · ${personal.offset>0?'lighter':'warmer'} by ${Math.abs(personal.offset)}°F`);
  if(!reasons.length) reasons.push('Your usual feels-like mapping');
  if(w.temperature_2m>=90 || w.apparent_temperature>=95) alerts.push('High heat: consider a cooler time or an indoor run.');
  if(w.apparent_temperature<10) alerts.push('Below your mapped range: extra cold-weather planning needed.');
  if(window.maxGust>=35) alerts.push('Strong gusts: consider a sheltered route or indoor run.');
  if(window.hasStorm) alerts.push('Thunderstorms forecast: move the run indoors or choose another time.');
  const endpoint=s=>tierFor(s.apparent_temperature+sun+effortShift+personal.offset,mapping);
  return {effort,tier,accessories:[...new Set(accessories)],reasons,alerts,
    adjusted,personal,sun,effortShift,
    changing:endpoint(window.start).min!==endpoint(window.end).min,
    startTier:endpoint(window.start),endTier:endpoint(window.end)};
}

export function weatherName(code,isDay=1) {
  if(code>=95)return 'Thunderstorms';
  if((code>=71 && code<=77) || code===85 || code===86)return 'Snow possible';
  if(code>=51)return 'Rain possible';
  if(code>=45)return 'Foggy';
  if(code>=3)return 'Overcast';
  if(code>=1)return 'Partly cloudy';
  return isDay?'Clear skies':'Clear night';
}
