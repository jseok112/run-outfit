import test from 'node:test';
import assert from 'node:assert/strict';
import {DATA_REPO,GitHubRunStore,mergeRunData,validateRunData,encodeData,decodeData} from '../static/repository.mjs';
import {forecastURL,locationSearchURL} from '../static/weather.mjs';
const run=(id='one',updated=100)=>({id,created:50,updated,start:1000,end:4600,duration:60,timezone:'UTC',effort:'easy',location:{name:'Example',latitude:40,longitude:-74},weather:{avg:{apparent_temperature:50}},outfit:{tier:{top:'Long sleeve',bottom:'Shorts',layer:''},accessories:[]},feedback:null,sweat:false,note:'été / 雨',actualOutfit:''});
const data=(runs=[],deletedRuns={})=>({version:1,runs,deletedRuns});
const response=(body,status=200)=>({ok:status>=200&&status<300,status,json:async()=>body});
const file=(value,sha='sha')=>response({type:'file',encoding:'base64',sha,content:encodeData(value)});
const repo=()=>response({private:true,full_name:DATA_REPO});

test('merge preserves unrelated devices, later edits and deletion tombstones',()=>{
  const a=data([run('a',100),run('b',100)]),b=data([run('a',200),run('c',150)],{b:200});
  const merged=mergeRunData(a,b);
  assert.deepEqual(merged.runs.map(r=>r.id),['a','c']);assert.equal(merged.runs[0].updated,200);
  assert.deepEqual(mergeRunData(merged,a),merged);
  assert.deepEqual(mergeRunData(a,b),mergeRunData(b,a));
  assert.equal(mergeRunData(data([run('a',200)]),data([],{a:200})).runs.length,0);
});
test('invalid data cannot replace a private log; Unicode survives export encoding',()=>{
  assert.deepEqual(decodeData(encodeData(data([run()]))),data([run()]));
  assert.throws(()=>validateRunData({version:1,runs:[{id:'bad'}]}));
  assert.throws(()=>validateRunData(data([run()],{one:'bad'})));
  assert.deepEqual(mergeRunData(data([run('__proto__')])).runs.map(r=>r.id),['__proto__']);
});
test('new private log is created only in the fixed private data repository',async()=>{
  const calls=[],responses=[repo(),response({},404),response({},201)];
  const store=new GitHubRunStore('synthetic-test-credential',async(url,options)=>{calls.push({url,options});return responses.shift();});
  assert.deepEqual(await store.sync(data([run()])),data([run()]));
  assert.ok(calls.every(c=>c.url.startsWith(`https://api.github.com/repos/${DATA_REPO}`)));
  const body=JSON.parse(calls[2].options.body);assert.ok(!('sha' in body));
  assert.deepEqual(decodeData(body.content),data([run()]));
  assert.ok(!JSON.stringify(decodeData(body.content)).includes('synthetic-test-credential'));
});
test('public repository or inaccessible token never receives a write',async()=>{
  for(const initial of [response({private:false,full_name:DATA_REPO}),response({},401),response({},404)]) {
    let calls=0;const store=new GitHubRunStore('synthetic',async()=>{calls++;return initial;});
    await assert.rejects(store.sync(data([run()])));assert.equal(calls,1);
  }
});
test('fetch keeps the global receiver required by browser Web IDL',async()=>{
  const responses=[repo(),file(data([run()]))];
  const browserFetch=function(){assert.equal(this,globalThis);return Promise.resolve(responses.shift());};
  await new GitHubRunStore('synthetic',browserFetch).sync(data([run()]));
});
test('conflicting SHA retries re-read and merge another device without overwriting',async()=>{
  const calls=[],responses=[repo(),file(data([run('remote')]),'old'),response({},409),file(data([run('remote'),run('other')]),'new'),response({},200)];
  const store=new GitHubRunStore('synthetic',async(url,options)=>{calls.push({url,options});return responses.shift();});
  const result=await store.sync(data([run('local')]));assert.equal(result.runs.length,3);
  const writes=calls.filter(c=>c.options.method==='PUT').map(c=>JSON.parse(c.options.body));
  assert.equal(writes[1].sha,'new');assert.equal(decodeData(writes[1].content).runs.length,3);
});
test('unchanged history does not produce a redundant commit',async()=>{
  let count=0;const responses=[repo(),file(data([run()]))];
  const store=new GitHubRunStore('synthetic',async()=>{count++;return responses.shift();});
  await store.sync(data([run()]));assert.equal(count,2);
});
test('large history raw reads are pinned to the observed blob SHA',async()=>{
  const calls=[],responses=[repo(),response({type:'file',encoding:'none',sha:'blob-sha'}),response(data([run()]))];
  const store=new GitHubRunStore('synthetic',async(url)=>{calls.push(url);return responses.shift();});
  await store.sync(data([run()]));assert.ok(calls[2].endsWith('/git/blobs/blob-sha'));
});
test('malformed remote file and failed writes are errors, never fake success',async()=>{
  for(const responses of [[repo(),file({version:1,runs:[{}]})],[repo(),response({},404),response({},403)]]) {
    const store=new GitHubRunStore('synthetic',async()=>responses.shift());
    await assert.rejects(store.sync(data([run()])));
  }
});
test('static weather URLs keep all units and avoid app-origin API routes',()=>{
  const url=new URL(forecastURL({latitude:40.7128,longitude:-74.006}));
  assert.equal(url.origin,'https://api.open-meteo.com');assert.equal(url.searchParams.get('timeformat'),'unixtime');
  assert.equal(url.searchParams.get('latitude'),'40.713');assert.equal(url.searchParams.get('temperature_unit'),'fahrenheit');
  assert.ok(url.searchParams.get('hourly').includes('apparent_temperature'));
  assert.equal(new URL(locationSearchURL('A & B')).searchParams.get('name'),'A & B');
});
