import {test} from 'node:test';
import assert from 'node:assert/strict';
import {equipmentForActivity} from '../lib/equipment-management/activity-filter';

test('activity status filters links as well as machines',()=>{
 const equipment={id:'10',clients:[{active:false,inactivation:{reason:'Vendido'},name:'Antigo'},{active:true,inactivation:null,name:'Atual'}]};
 assert.deepEqual(equipmentForActivity(equipment,'active')?.clients.map(c=>c.name),['Atual']);
 assert.deepEqual(equipmentForActivity(equipment,'inactive')?.clients.map(c=>c.name),['Antigo']);
 assert.deepEqual(equipmentForActivity(equipment,'all')?.clients.map(c=>c.name),['Antigo','Atual']);
 assert.equal(equipmentForActivity({clients:[{active:false,inactivation:null}]},'active'),null);
 assert.equal(equipmentForActivity({clients:[{active:true,inactivation:null}]},'inactive'),null);
 assert.equal(equipmentForActivity({inactivation:{reason:'Venda'},clients:[{active:true,inactivation:null}]},'active'),null);
 assert.ok(equipmentForActivity({inactivation:{reason:'Venda'},clients:[]},'inactive'));
});
