import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseRoadRoute,googleRouteUrl,validRouteStops} from '../lib/sales-projection/routing';
const response={features:[{properties:{distance:100,time:20,legs:[{distance:100,time:20,steps:[]}]},geometry:{type:'MultiLineString',coordinates:[[[-49,-27],[-50,-28]]]}}]};
test('routing converts longitude/latitude to Leaflet and only returns needed fields',()=>{
 assert.deepEqual(parseRoadRoute(response,1),{distance:100,time:20,legs:[{distance:100,time:20}],lines:[[[-27,-49],[-28,-50]]]});
 assert.throws(()=>parseRoadRoute(response,2));
 assert.throws(()=>parseRoadRoute({features:[]},1));
 assert.throws(()=>parseRoadRoute({features:[{...response.features[0],geometry:{type:'MultiLineString',coordinates:[[[NaN,-27]]]}}]},1));
});
test('Google Maps preserves stop order including return to origin',()=>{
 const a={latitude:-27,longitude:-49},b={latitude:-28,longitude:-50},c={latitude:-29,longitude:-51};
 const url=new URL(googleRouteUrl([a,b,c,a]));
 assert.equal(url.searchParams.get('origin'),'-27,-49');assert.equal(url.searchParams.get('destination'),'-27,-49');assert.equal(url.searchParams.get('waypoints'),'-28,-50|-29,-51');
 assert.equal(new URL(googleRouteUrl([a,b])).searchParams.has('waypoints'),false);
});

test('routing accepts mixed order and custom stops and rejects unsafe inputs',()=>{
 assert.equal(validRouteStops([{kind:'custom',latitude:-27,longitude:-49},{kind:'order',key:'1:12'}]),true);
 for(const stops of [[],[{kind:'order',key:'1:12'}],[{kind:'custom',latitude:NaN,longitude:0},{kind:'order',key:'x'}],[{kind:'custom',latitude:90,longitude:0},{kind:'order',key:'x'}],[{kind:'custom',latitude:0,longitude:181},{kind:'order',key:'x'}],Array(11).fill({kind:'order',key:'x'}),[{kind:'bad'},{kind:'order',key:'x'}]])assert.equal(validRouteStops(stops),false);
});
