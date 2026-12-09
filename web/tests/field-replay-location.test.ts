import {test} from 'node:test';
import assert from 'node:assert/strict';
import {replayLocation} from '../lib/service-scheduling/replay-location';
const b={requestId:'9c7f097d-560b-49d6-8a2b-bc5c7b34d7fe',operationId:'04060caa-fa1e-41a5-b0f4-608d5298c96c',action:'stop',sessionId:'d7f90751-fa78-4eb2-8200-58d2b1189e6b',offline:{owner:'rjcompressores.valdir@gmail.com',capturedAt:'2026-12-08T16:09:16.809Z'},location:{latitude:-27.2006888,longitude:-49.6137977,accuracy:18.222999572753906,at:'2026-12-08T15:05:39.758Z'}};
test('authorized historical replay preserves original GPS and event time and audits divergence',()=>{
 const result=replayLocation(b,b.offline.owner,Date.parse(b.offline.capturedAt));
 assert.deepEqual(result.location,b.location);
 assert.equal(result.exception?.ageSeconds,3817.051);
 assert.equal(result.exception?.kind,'authorized_stale_gps_replay');
});
test('exception cannot bypass new actions, other actors, changed timestamps or coordinates',()=>{
 for(const changed of [{...b,requestId:'another'},{...b,action:'start_work'},{...b,offline:undefined},{...b,location:{...b.location,latitude:0}},{...b,sessionId:'another'},{...b,offline:{...b.offline,capturedAt:'2026-12-08T16:10:00Z'}}])
  assert.throws(()=>replayLocation(changed,b.offline.owner,Date.parse(b.offline.capturedAt)),/localização/);
 assert.throws(()=>replayLocation(b,'another',Date.parse(b.offline.capturedAt)),/localização/);
});
test('normal fresh GPS still follows standard validation',()=>{
 const result=replayLocation({...b,requestId:'new'},b.offline.owner,Date.parse(b.location.at));
 assert.equal(result.exception,undefined);
});
