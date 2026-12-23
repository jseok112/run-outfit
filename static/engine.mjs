export const DEFAULT_MAPPING = [
  {min:80, label:'80°F and up', top:'Sports bra', bottom:'Shorts', layer:''},
  {min:70, label:'70–79°F', top:'Tank top', bottom:'Shorts', layer:''},
  {min:60, label:'60–69°F', top:'T-shirt', bottom:'Shorts', layer:''},
  {min:38, label:'38 to <60°F', top:'Long sleeve', bottom:'Shorts', layer:''},
  {min:35, label:'35 to <38°F', top:'Long sleeve', bottom:'Leggings', layer:''},
  {min:30, label:'30 to <35°F', top:'Short sleeve', bottom:'Leggings', layer:'Wind layer'},
  {min:25, label:'25 to <30°F', top:'Long sleeve', bottom:'Leggings', layer:'Wind layer'},
  {min:20, label:'20 to <25°F', top:'Long sleeve', bottom:'Thermal leggings', layer:''},
  {min:10, label:'10–19°F', top:'Long sleeve + cotton long sleeve', bottom:'Thermal leggings', layer:''},
];

export function upgradeMapping(mapping) {
  if(!Array.isArray(mapping) || !mapping.length) return DEFAULT_MAPPING;
  const original=mapping.some(t=>t.min===40);
  const firstRevision=mapping.some(t=>t.min===31);
  const had50=mapping.some(t=>t.min===50);
  const retiredTop='Long / short sleeve';
  const previousDefaults=original?{
    38:{min:40,top:'Long sleeve',bottom:'Leggings'},
    35:{min:30,top:retiredTop,bottom:'Leggings'},
    30:{min:30,top:retiredTop,bottom:'Leggings'},
    25:{min:20,top:'Long sleeve',bottom:'Thermal leggings'},
  }:{
    35:{min:31,top:'Short sleeve',bottom:'Leggings'},
    30:{min:31,top:'Short sleeve',bottom:'Leggings'},
    25:{min:30,top:'Long sleeve',bottom:'Leggings'},
  };
  const defaults=had50?DEFAULT_MAPPING.flatMap(tier=>tier.min===38?[
    {...tier,min:50,label:'50–59°F'},{...tier,label:'38 to <50°F'},
  ]:[tier]):DEFAULT_MAPPING;
  const migrated=original || firstRevision?defaults.map(tier=>{
    const oldDefault=previousDefaults[tier.min]??tier;
    const previous=mapping.find(t=>t.min===oldDefault.min);
    return {...tier,
      top:previous?.top && previous.top!==oldDefault.top && previous.top!==retiredTop?previous.top:tier.top,
      bottom:previous?.bottom && previous.bottom!==oldDefault.bottom?previous.bottom:tier.bottom};
  }):mapping;
  const cooler=migrated.findIndex(t=>t.min===38);
  const warmer=migrated[cooler-1];
  if(warmer?.min!==50) return migrated;
  const merged=migrated[cooler];
  if(!['top','bottom','layer'].every(key=>warmer[key]===merged[key]))return migrated;
  return [...migrated.slice(0,cooler-1),{...merged,label:'38 to <60°F'},...migrated.slice(cooler+1)];
}

export const tierText=t=>[t.top,t.bottom,t.layer].filter(Boolean).join(' + ');

export function tierFor(temp, mapping=DEFAULT_MAPPING) {
  return mapping.find(t=>temp>=t.min) || mapping[mapping.length-1];
}

export function learningOffset(runs, effort) {
  const rated = runs.filter(r=>r.effort===effort && ['cold','right','warm'].includes(r.feedback)).slice(0,12);
  if(rated.length<3) return {offset:0, count:rated.length};
  const score = rated.reduce((n,r)=>n+({cold:-2,right:0,warm:2}[r.feedback]),0);
  return {offset:Math.max(-5,Math.min(5,score)), count:rated.length};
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

const isSnow=code=>(code>=71 && code<=77) || code===85 || code===86;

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
  const rainBuckets=buckets.filter(({i})=>hourly.precipitation[i]!==null);
  const totalRain=rainBuckets.length?rainBuckets.reduce((sum,{i,weight})=>
    sum+(isSnow(hourly.weather_code[i])?0:hourly.precipitation[i]*weight/3600),0):null;
  const precipCodes=buckets.map(b=>hourly.weather_code[b.i]).filter(c=>c>=51);
  const instantCodes=samples.map(s=>s.weather_code).filter(c=>c!==null && c<51);
  avg.weather_code=Math.max(0,...precipCodes,...instantCodes);
  // Measure time in sustained wind, not the worst gust anywhere in the window.
  let windySeconds=0;
  for(let i=1;i<samples.length;i++) {
    const a=samples[i-1].wind_speed_10m,b=samples[i].wind_speed_10m;
    if(a===null || b===null)continue;
    const seconds=samples[i].time-samples[i-1].time;
    if(a>=15 && b>=15)windySeconds+=seconds;
    else if((a<15)!==(b<15))windySeconds+=seconds*(Math.max(a,b)-15)/Math.abs(b-a);
  }
  return {start:samples[0],end:samples.at(-1),samples,avg,
    strongWindFraction:windySeconds/(end-start),
    hasStorm:precipCodes.some(c=>c>=95),
    maxGust:max('wind_gusts_10m',true),maxRain:max('precipitation_probability',true),
    maxPrecip:max('precipitation',true),totalRain,maxUV:max('uv_index')};
}

export function recommend(window,effort,{mapping=DEFAULT_MAPPING,runs=[],minutes=60}={}) {
  const w=window.avg;
  const personal=learningOffset(runs,effort);
  // Open-Meteo's apparent temperature already includes solar radiation.
  const strongSun=w.is_day>=.5 && w.shortwave_radiation>=350 && w.cloud_cover<40;
  const effortShift=effort==='workout'?12:0;
  const adjusted=w.apparent_temperature+effortShift+personal.offset;
  const rainy=window.maxRain>=40 || window.maxPrecip>=.01;
  const coldRain=rainy && w.temperature_2m<50;
  const tierForRun=temp=>{
    const tier={...tierFor(temp,mapping)};
    if(rainy)tier.top=tier.top.replace('cotton long sleeve','non-cotton long sleeve');
    if(coldRain)tier.layer='Wind / rain shell';
    return tier;
  };
  const tier=tierForRun(adjusted);
  const accessories=[];
  const reasons=[];
  const alerts=[];
  if(strongSun) reasons.push('Strong sun · already in feels-like');
  if(effortShift) reasons.push('Harder effort · less insulation');
  if(w.dew_point_2m>=60) {reasons.push('Muggy air · expect more sweat');alerts.push('Muggy air can make cooling harder.');}
  if(window.strongWindFraction>=.5) alerts.push('Strong wind expected for much of the run.');
  if(rainy) reasons.push('Rain possible · skip cotton');
  if(coldRain) alerts.push('Wet cold: choose a loop where you can get home quickly.');
  if(adjusted<40) accessories.push('Gloves');
  if(adjusted<=35) accessories.push('Buff');
  if(adjusted<=32) accessories.push('Warm headband');
  if(window.maxUV>=3) accessories.push('Sunscreen');
  if(window.maxUV>=6) accessories.push('Brimmed hat');
  if(minutes>=90) reasons.push('Longer run · compare start and finish');
  if(personal.offset) reasons.push(`Your feedback · ${personal.offset>0?'lighter':'warmer'} by ${Math.abs(personal.offset)}°F`);
  if(!reasons.length) reasons.push('Your usual feels-like mapping');
  if(w.temperature_2m>=90 || w.apparent_temperature>=95) alerts.push('High heat: consider a cooler time or an indoor run.');
  if(w.apparent_temperature<10) alerts.push('Below your mapped range: extra cold-weather planning needed.');
  if(window.maxGust>=35) alerts.push('Strong gusts: consider a sheltered route or indoor run.');
  if(window.totalRain>=.30) alerts.push(`Heavy rain forecast (about ${window.totalRain.toFixed(2)} in during your run): consider running indoors.`);
  if(window.hasStorm) alerts.push('Thunderstorms forecast: move the run indoors or choose another time.');
  const endpoint=s=>tierForRun(s.apparent_temperature+effortShift+personal.offset);
  const startTier=endpoint(window.start),endTier=endpoint(window.end);
  return {effort,tier,accessories:[...new Set(accessories)],reasons,alerts,
    adjusted,personal,strongSun,effortShift,
    changing:['top','bottom','layer'].some(key=>startTier[key]!==endTier[key]),
    startTier,endTier};
}

export function weatherName(code,isDay=1) {
  if(code>=95)return 'Thunderstorms';
  if(isSnow(code))return 'Snow possible';
  if(code>=51)return 'Rain possible';
  if(code>=45)return 'Foggy';
  if(code>=3)return 'Overcast';
  if(code>=1)return 'Partly cloudy';
  return isDay?'Clear skies':'Clear night';
}
