import {test} from "node:test";
import assert from "node:assert/strict";
import {capturedPosition} from "../lib/service-scheduling/captured-position";
test("rejects successful GPS callbacks with stale fixes before queueing",()=>{
 const now=Date.parse("2026-12-08T16:09:16.809Z");
 const point={timestamp:Date.parse("2026-12-08T15:05:39.758Z"),coords:{latitude:-27.2,longitude:-49.6,accuracy:18}} as GeolocationPosition;
 assert.throws(()=>capturedPosition(point,now),/posição antiga/);
 assert.throws(()=>capturedPosition({...point,timestamp:now+60000},now),/posição antiga/);
 assert.equal(capturedPosition({...point,timestamp:now-20000},now).at,new Date(now-20000).toISOString());
});
