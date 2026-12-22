import test from 'node:test';
import assert from 'node:assert/strict';
import {checkInOptions,recordedOutfit} from '../static/garments.mjs';

const run={outfit:{tier:{top:'Short sleeve',bottom:'Leggings',layer:'Wind layer'},accessories:['Gloves']}};
const checked=run=>checkInOptions(run).filter(option=>option.checked).map(option=>option.item);

test('check-in preselects the planned outfit and can save a different set of garments',()=>{
  assert.deepEqual(checked(run),['Short sleeve','Leggings','Wind layer','Gloves']);
  assert.ok(checkInOptions(run).some(option=>option.item==='Shorts' && !option.checked));
  const actualOutfit=recordedOutfit(['Long sleeve','Shorts'],'');
  assert.equal(actualOutfit,'Long sleeve, Shorts');
  assert.deepEqual(checked({...run,actualOutfit}),['Long sleeve','Shorts']);
  assert.deepEqual(checked({...run,actualOutfit:'',feedback:'right'}),[]);
});

test('legacy free text stays unchanged on resave and custom garments remain selectable',()=>{
  const actualOutfit='short sleeve,  Wind layer, my old fleece\nwith pockets';
  const legacyRun={...run,actualOutfit};
  const items=checked(legacyRun);
  assert.deepEqual(items,['short sleeve','Wind layer','my old fleece\nwith pockets']);
  assert.equal(checkInOptions(legacyRun).filter(option=>/short sleeve/i.test(option.item)).length,1);
  assert.equal(recordedOutfit(items,actualOutfit),actualOutfit);
  assert.equal(recordedOutfit(items.slice(1),actualOutfit),'Wind layer, my old fleece\nwith pockets');
  const ambiguous={outfit:{...run.outfit,tier:{...run.outfit.tier,top:'Long / short sleeve'}}};
  assert.ok(!checkInOptions(ambiguous).some(option=>option.item==='Long / short sleeve'));
});
