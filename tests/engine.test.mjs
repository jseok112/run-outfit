import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_MAPPING,upgradeMapping,tierFor,tierText,learningOffset,sampleAt,windowFor,recommend} from '../static/engine.mjs';

function hourly(temp=55,overrides={}) {
  const flat={apparent_temperature:temp,temperature_2m:temp,relative_humidity_2m:40,dew_point_2m:35,wind_speed_10m:5,wind_gusts_10m:8,precipitation_probability:0,precipitation:0,cloud_cover:70,uv_index:1,shortwave_radiation:100,is_day:1,weather_code:3,...overrides};
  return {time:[0,3600,7200,10800],...Object.fromEntries(Object.entries(flat).map(([k,v])=>[k,Array.isArray(v)?v:[v,v,v,v]]))};
}
const outfit=(temp,effort='easy',weather={},options={})=>recommend(windowFor(hourly(temp,weather),0,60),effort,options);
const previousMapping=()=>DEFAULT_MAPPING.flatMap(t=>t.min===38?[
  {...t,min:50,label:'50–59°F'},{...t,label:'38 to <50°F'},
]:[t]);

test('personal mapping is exact at all boundaries, including original cotton layer',()=>{
  for(const [i,tier] of DEFAULT_MAPPING.entries()){assert.equal(tierFor(tier.min).min,tier.min);if(tier.min!==10)assert.equal(tierFor(tier.min-.01).min,DEFAULT_MAPPING[i+1].min);}
  assert.equal(tierFor(15).top,'Long sleeve + cotton long sleeve');
  assert.equal(tierFor(100).top,'Sports bra');
});
test('finer cool bands pair each sleeve with a wind layer and lighten the warmer bottom',()=>{
  const pieces=(temp,effort)=>{const {top,bottom,layer}=outfit(temp,effort).tier;return [top,bottom,layer];};
  assert.deepEqual(pieces(24.99),['Long sleeve','Thermal leggings','']);
  assert.deepEqual(pieces(25),['Long sleeve','Leggings','Wind layer']);
  assert.deepEqual(pieces(30),['Short sleeve','Leggings','Wind layer']);
  assert.deepEqual(pieces(35),['Long sleeve','Leggings','']);
  assert.deepEqual(pieces(38),['Long sleeve','Shorts','']);
  assert.deepEqual(pieces(38,'workout'),['Long sleeve','Shorts','']);
  assert.equal(outfit(31,'easy',{precipitation_probability:65}).tier.layer,'Wind / rain shell');
});
test('fresh and saved defaults use one long-sleeve and shorts row from 38 to below 60°F',()=>{
  for(const mapping of [DEFAULT_MAPPING,upgradeMapping(previousMapping())]){
    const rows=mapping.filter(t=>tierText(t)==='Long sleeve + Shorts');
    assert.equal(rows.length,1);
    assert.equal(rows[0].label,'38 to <60°F');
    for(const temp of [38,49.99,50,59.99])assert.equal(tierFor(temp,mapping),rows[0]);
    assert.equal(tierFor(60,mapping).top,'T-shirt');
  }
});
test('saved mappings keep a distinct customized outfit on either side of 50°F',()=>{
  for(const min of [38,50]){
    const mapping=previousMapping().map(t=>t.min===min?{...t,top:'Tank top'}:t);
    const migrated=upgradeMapping(mapping);
    assert.equal(tierFor(49.99,migrated).top,min===38?'Tank top':'Long sleeve');
    assert.equal(tierFor(50,migrated).top,min===50?'Tank top':'Long sleeve');
  }
});
test('saved mappings adopt new defaults without losing customized clothing',()=>{
  const old=previousMapping().filter(t=>![25,35].includes(t.min)).map(t=>t.min===38?{...t,min:40,bottom:'Leggings',top:'Tank top'}:
    t.min===30?{...t,top:'Long / short sleeve',bottom:'Thermal leggings'}:t);
  const migrated=upgradeMapping(old);
  assert.deepEqual(migrated.map(t=>t.min),previousMapping().map(t=>t.min));
  assert.equal(tierFor(25,migrated).bottom,'Leggings');
  assert.equal(tierFor(30,migrated).top,'Short sleeve');
  assert.equal(tierFor(30,migrated).bottom,'Thermal leggings');
  assert.equal(tierFor(35,migrated).top,'Long sleeve');
  assert.equal(tierFor(38,migrated).top,'Tank top');
  assert.equal(tierFor(38,migrated).bottom,'Shorts');
  assert.equal(tierFor(50,migrated).top,'Long sleeve');
  assert.equal(upgradeMapping(migrated),migrated);
});
test('saved mappings from the first band revision adopt the approved thresholds',()=>{
  const previous=previousMapping().filter(t=>t.min!==35).map(t=>t.min===30?{...t,min:31,bottom:'Shorts'}:
    t.min===25?{...t,min:30,top:'Tank top'}:t);
  const migrated=upgradeMapping(previous);
  assert.deepEqual(migrated.map(t=>t.min),DEFAULT_MAPPING.map(t=>t.min));
  assert.equal(tierFor(25,migrated).top,'Tank top');
  assert.equal(tierFor(30,migrated).bottom,'Shorts');
  assert.equal(tierFor(35,migrated).top,'Long sleeve');
  assert.equal(tierFor(35,migrated).layer,'');
});
test('retired sleeve choices in any original band fall back to the new default top',()=>{
  const old=previousMapping().filter(t=>![25,35].includes(t.min)).map(t=>({...t,min:t.min===38?40:t.min,top:'Long / short sleeve'}));
  const migrated=upgradeMapping(old);
  assert.deepEqual(migrated.map(t=>t.top),DEFAULT_MAPPING.map(t=>t.top));
});
test('workout uses a 12°F shift and never recommends a colder temperature tier',()=>{
  for(let t=10;t<=95;t++){const easy=outfit(t);const hard=outfit(t,'workout');assert.equal(hard.adjusted-easy.adjusted,12);assert.ok(hard.tier.min>=easy.tier.min);}
  assert.equal(outfit(55,'workout').tier.top,'T-shirt');
});
test('humidity / dew point warn without double-counting apparent temperature',()=>{
  const muggy=outfit(70,'easy',{dew_point_2m:65,relative_humidity_2m:90});
  assert.equal(muggy.adjusted,70);assert.match(muggy.reasons.join(),/Muggy/);assert.ok(muggy.alerts.length);
});
test('solar radiation is already in apparent temperature and is never counted twice',()=>{
  const sunny=outfit(56,'easy',{shortwave_radiation:500,cloud_cover:10});
  assert.equal(sunny.tier.min,38);assert.equal(sunny.adjusted,56);assert.match(sunny.reasons.join(),/already in feels-like/);
  assert.equal(outfit(56,'easy',{shortwave_radiation:500,cloud_cover:10,is_day:0}).tier.min,38);
  assert.equal(outfit(56,'easy',{shortwave_radiation:500,cloud_cover:90}).tier.min,38);
});
test('sustained wind is noted at any temperature without changing the outfit',()=>{
  const wind={wind_speed_10m:20,wind_gusts_10m:22};
  for(const temp of [24,25,29.99,30,34.99,35,45,75]){
    const result=outfit(temp,'easy',wind);
    assert.equal(result.adjusted,temp);
    assert.deepEqual(result.tier,outfit(temp).tier);
    assert.match(result.alerts.join(),/Strong wind expected/);
  }
  const gusty=outfit(45,'easy',{wind_gusts_10m:22});
  assert.equal(gusty.tier.layer,'');
  assert.doesNotMatch(gusty.alerts.join(),/Strong wind expected/);
  assert.equal(outfit(24).tier.layer,'');
});
test('the wind advisory requires at least half the selected run, including partial hours',()=>{
  const data=hourly(45,{wind_speed_10m:[5,25,5,5],wind_gusts_10m:30});
  const alerts=minutes=>recommend(windowFor(data,0,minutes),'easy').alerts.join();
  assert.doesNotMatch(alerts(30),/Strong wind expected/);
  assert.match(alerts(60),/Strong wind expected/);
  assert.doesNotMatch(alerts(180),/Strong wind expected/);
  assert.doesNotMatch(outfit(45,'easy',{wind_speed_10m:null,wind_gusts_10m:30}).alerts.join(),/Strong wind expected/);
});
test('recommendations never ask the runner to pack or carry extras',()=>{
  const result=outfit(25,'easy',{wind_speed_10m:20,dew_point_2m:65},{minutes:120});
  assert.doesNotMatch(JSON.stringify(result),/bring|pack|carry|shed|layer change/i);
});
test('rain replaces cotton and adds a shell, not a hat, in cold weather',()=>{
  const result=outfit(15,'easy',{precipitation_probability:65});
  assert.equal(result.tier.top,'Long sleeve + non-cotton long sleeve');
  assert.equal(result.tier.layer,'Wind / rain shell');assert.ok(!result.accessories.includes('Brimmed hat'));
});
test('heavy rain advice uses total precipitation in the overlapping run hours',()=>{
  const data=hourly(55,{precipitation:[1,.16,.22,.24]});
  const window=windowFor(data,1800,120);
  assert.ok(Math.abs(window.totalRain-.42)<1e-9);
  assert.match(recommend(window,'easy').alerts.join(),/Heavy rain.*0.42 in.*indoors/);
  assert.doesNotMatch(recommend(windowFor(data,1800,60),'easy').alerts.join(),/Heavy rain/);
  assert.match(outfit(55,'easy',{precipitation:.30}).alerts.join(),/Heavy rain/);
  assert.doesNotMatch(outfit(55,'easy',{precipitation_probability:90}).alerts.join(),/Heavy rain/);
  assert.doesNotMatch(outfit(30,'easy',{precipitation:.6,weather_code:73}).alerts.join(),/Heavy rain/);
  assert.equal(windowFor(hourly(55,{precipitation:null}),0,60).totalRain,null);
});
test('cold accessories are added progressively in the stated order',()=>{
  assert.deepEqual(outfit(39).accessories,['Gloves']);
  assert.deepEqual(outfit(35).accessories,['Gloves','Buff']);
  assert.deepEqual(outfit(32).accessories,['Gloves','Buff','Warm headband']);
  assert.deepEqual(outfit(20).accessories,['Gloves','Buff','Warm headband']);
});
test('darkness does not suggest unowned visibility gear; UV adds sunscreen',()=>{
  assert.ok(!outfit(55,'easy',{is_day:[0,1,1,1]}).accessories.some(item=>/reflective|headlamp/i.test(item)));
  assert.ok(outfit(55,'easy',{uv_index:5}).accessories.includes('Sunscreen'));
});
test('a brimmed hat is only recommended at high UV, not in strong winds or moderate UV',()=>{
  assert.ok(!outfit(45,'easy',{uv_index:5.9,wind_speed_10m:25}).accessories.includes('Brimmed hat'));
  assert.ok(outfit(45,'easy',{uv_index:[2,6,0,0]}).accessories.includes('Brimmed hat'));
});
test('window interpolates boundaries and reports tier changes over a warming run',()=>{
  const data=hourly(55,{apparent_temperature:[45,55,65,75]});
  assert.equal(sampleAt(data,1800).apparent_temperature,50);
  const window=windowFor(data,1800,90);assert.equal(window.end.apparent_temperature,65);assert.equal(window.avg.apparent_temperature,57.5);
  const result=recommend(window,'easy');assert.ok(result.changing);assert.equal(result.startTier.min,38);assert.equal(result.endTier.min,60);
});
test('start and finish guidance distinguishes paired layers without repeating identical outfits',()=>{
  const paired=recommend(windowFor(hourly(32,{apparent_temperature:[29,30,30,30]}),0,60),'easy');
  assert.ok(paired.changing);
  assert.equal(paired.startTier.layer,'Wind layer');
  assert.equal(paired.endTier.layer,'Wind layer');
  const unchanged=recommend(windowFor(hourly(50,{apparent_temperature:[49,50,50,50]}),0,60),'easy');
  assert.equal(unchanged.changing,false);
});
test('windy start and finish outfits use only their own temperature bands for wind layers',()=>{
  const conditions={apparent_temperature:[34,36,36,36]};
  const calm=recommend(windowFor(hourly(35,conditions),0,60),'easy');
  assert.equal(calm.endTier.layer,'');
  const windy=recommend(windowFor(hourly(35,{...conditions,wind_speed_10m:20}),0,60),'easy');
  assert.equal(windy.tier.layer,'');
  assert.equal(windy.startTier.layer,'Wind layer');
  assert.equal(windy.endTier.layer,'');
  assert.ok(windy.changing);
  const warmer=recommend(windowFor(hourly(60,{apparent_temperature:[59,60,60,60],wind_speed_10m:20}),0,60),'easy');
  assert.equal(warmer.startTier.layer,'');
  assert.equal(warmer.endTier.layer,'');
});
test('rain substitutions apply to both start and finish outfits',()=>{
  const rain=(start,end)=>recommend(windowFor(hourly(35,{apparent_temperature:[start,end,end,end],precipitation_probability:65,wind_speed_10m:20}),0,60),'easy');
  const paired=rain(29,30);
  assert.ok(paired.changing);
  assert.equal(paired.startTier.top,'Long sleeve');
  assert.equal(paired.endTier.top,'Short sleeve');
  for(const tier of [paired.tier,paired.startTier,paired.endTier])assert.equal(tier.layer,'Wind / rain shell');
  assert.equal(rain(15,21).startTier.top,'Long sleeve + non-cotton long sleeve');
  assert.equal(rain(21,15).endTier.top,'Long sleeve + non-cotton long sleeve');
  assert.equal(tierFor(15).top,'Long sleeve + cotton long sleeve');
});
test('partial hour weighting does not give short segments equal weight',()=>{
  const data=hourly(55,{apparent_temperature:[0,100,100,100]});
  assert.equal(windowFor(data,1800,90).avg.apparent_temperature,275/3);
});
test('forecast bounds are never silently extrapolated',()=>{
  assert.throws(()=>sampleAt(hourly(),-1),/beyond/);
  assert.throws(()=>windowFor(hourly(),10000,60),/beyond/);
});
test('missing apparent temperature blocks a false recommendation',()=>assert.throws(()=>sampleAt(hourly(55,{apparent_temperature:null}),0),/missing/));
test('feedback waits for 3 rated runs, stays effort-specific and is capped',()=>{
  const run=(feedback,effort='easy')=>({feedback,effort});
  assert.equal(learningOffset([run('warm'),run('warm')],'easy').offset,0);
  assert.equal(learningOffset([run('warm'),run('warm'),run('warm')],'easy').offset,5);
  assert.equal(learningOffset([run('cold'),run('cold'),run('cold')],'easy').offset,-5);
  assert.equal(learningOffset([run('warm'),run('warm'),run('warm')],'workout').offset,0);
  assert.equal(learningOffset([run('warm'),run('cold'),run('right')],'easy').offset,0);
  assert.equal(learningOffset(Array.from({length:20},()=>run('right')),'easy').count,12);
});
test('feedback shifts warmer runners into lighter clothing and preserves original mapping',()=>{
  const runs=Array.from({length:3},()=>({effort:'easy',feedback:'warm'}));
  assert.equal(outfit(57,'easy',{}, {runs}).tier.top,'T-shirt');
  assert.equal(DEFAULT_MAPPING[0].top,'Sports bra');
});
test('below-range cold, extreme gusts, heat and storms produce actionable advisories',()=>{
  assert.match(outfit(-5).alerts.join(),/mapped range/);
  assert.match(outfit(95).alerts.join(),/High heat/);
  assert.match(outfit(55,'easy',{wind_gusts_10m:40}).alerts.join(),/Strong gusts/);
  assert.match(outfit(55,'easy',{weather_code:95}).alerts.join(),/Thunderstorms/);
});
test('preceding-hour hazards exclude the hour before a run and preserve partial-hour maxima',()=>{
  const old=hourly(55,{wind_gusts_10m:[40,40,8,8],precipitation_probability:[90,90,0,0],precipitation:[1,1,0,0],weather_code:[95,95,0,0]});
  const oldWindow=windowFor(old,3600,30);
  assert.equal(oldWindow.maxGust,8);assert.equal(oldWindow.maxRain,0);assert.equal(oldWindow.hasStorm,false);assert.equal(oldWindow.avg.weather_code,0);
  const incoming=hourly(55,{wind_gusts_10m:[8,8,40,8],precipitation_probability:[0,0,90,0],weather_code:[0,0,95,0]});
  const incomingWindow=windowFor(incoming,3600,10);
  assert.equal(incomingWindow.maxGust,40);assert.equal(incomingWindow.maxRain,90);assert.equal(incomingWindow.hasStorm,true);
  assert.match(recommend(incomingWindow,'easy').alerts.join(),/Thunderstorms/);
});
test('reference list text shows every garment and omits an empty layer',()=>{
  assert.equal(tierText(tierFor(65)),'T-shirt + Shorts');
  assert.equal(tierText(tierFor(32)),'Short sleeve + Leggings + Wind layer');
});
