import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aggregateCrmAnalytics,
  analyticsRange,
  type AnalyticsOpportunity,
  type AnalyticsProposal,
} from "../lib/crm/analytics-model";
const now = Date.parse("2026-12-02T15:00:00Z"),
  range = { start: "2026-12-01", end: "2026-12-02" };
const o = (
  id: string,
  extra: Partial<AnalyticsOpportunity> = {},
): AnalyticsOpportunity => ({
  id,
  day: "2026-12-01",
  type_id: "1",
  type_name: "Venda",
  seller: "a",
  seller_name: "Ana",
  converted: false,
  ...extra,
});
const p = (
  id: string,
  extra: Partial<AnalyticsProposal> = {},
): AnalyticsProposal => ({
  id,
  number: id,
  title: "Proposta",
  day: "2026-12-01",
  type_id: "1",
  type_name: "Venda",
  seller: "a",
  seller_name: "Ana",
  status: "creating",
  total_cents: 10000,
  stage_since: "2026-12-01T12:00:00Z",
  creation_limit_minutes: 60,
  opportunity_status: "open",
  ...extra,
});
test("analytics counts creation cohorts, excludes cancelled tickets, avoids duplicate converted opportunities and retains older overdue proposals", () => {
  const result = aggregateCrmAnalytics(
    [o("1", { converted: true }), o("2")],
    [
      p("1"),
      p("2", { total_cents: 30000 }),
      p("3", { status: "cancelled", total_cents: 90000 }),
      p("4", { day: "2026-11-01" }),
      p("5", {
        seller: "b",
        seller_name: "Bia",
        type_id: "2",
        type_name: "Locação",
        total_cents: 50000,
      }),
    ],
    {},
    range,
    "a",
    now,
  );
  assert.deepEqual(result.summary, {
    proposals: 3,
    opportunities: 2,
    ticket: 200,
    converted: 1,
    conversion: 50,
    overdue: 3,
  });
  assert.equal(result.daily.length, 2);
  assert.equal(result.daily[1].proposals, 0);
  assert.equal(result.bySeller[0].count, 2);
  assert.equal(result.types[0].ticket, 200);
  assert.equal(result.types[0].conversion, 50);
  assert.equal(result.sellers.length, 2);
  assert.ok(result.overdue.some((r) => r.id === "4"));
  assert.equal(result.statuses.find((s) => s.name === "cancelled")?.value, 1);
});
test("empty cohorts use null averages; closed and unmonitored proposals are never overdue; negotiation keeps elapsed-time rules", () => {
  const result = aggregateCrmAnalytics(
    [],
    [
      p("1", { status: "lost" }),
      p("2", { status: "order" }),
      p("3", { opportunity_status: "cancelled" }),
      p("4", { creation_limit_minutes: null }),
    ],
    {},
    range,
    "b",
    now,
  );
  assert.equal(result.summary.ticket, null);
  assert.equal(result.summary.conversion, null);
  assert.equal(result.summary.overdue, 0);
  const saturday = Date.parse("2026-12-05T15:00:00Z");
  const rows = [
    p("5", { status: "negotiation", stage_since: "2026-12-05T12:00:00Z" }),
    p("6", { stage_since: "2026-12-05T12:00:00Z" }),
    p("7", { status: "not_selected" }),
    p("8", { status: "creating", opportunity_status: "won" }),
  ];
  const active = aggregateCrmAnalytics(
    [],
    rows,
    { "proposal:negotiation": 60 },
    range,
    "",
    saturday,
  );
  assert.deepEqual(
    active.overdue.map((r) => r.id),
    ["5"],
  );
});
test("date ranges use Brasília and cover exactly 30 days across year boundaries", () => {
  assert.deepEqual(analyticsRange(30, new Date("2027-01-01T01:00:00Z")), {
    start: "2026-12-02",
    end: "2026-12-31",
  });
});

test("cross filters combine seller, opportunity type and proposal status without duplicating opportunities", () => {
  const opportunities = [
    o("1", { converted: true }),
    o("2", { type_id: "2", type_name: "Locação" }),
    o("3", { seller: "b", seller_name: "Bia" }),
  ];
  const proposals = [
    p("1", { opportunity_id: "1", status: "sent" }),
    p("2", { opportunity_id: "1", status: "sent", total_cents: 30000 }),
    p("3", {
      opportunity_id: "2",
      type_id: "2",
      type_name: "Locação",
      status: "sent",
    }),
    p("4", {
      opportunity_id: "3",
      seller: "b",
      seller_name: "Bia",
      status: "sent",
    }),
    p("5", { opportunity_id: "1", status: "creating" }),
  ];
  const filtered = aggregateCrmAnalytics(
    opportunities,
    proposals,
    { "proposal:sent": 60 },
    range,
    "a",
    now,
    { type: "1", status: "sent" },
  );
  assert.equal(filtered.summary.proposals, 2);
  assert.equal(filtered.summary.opportunities, 1);
  assert.equal(filtered.summary.converted, 1);
  assert.equal(filtered.summary.conversion, 100);
  assert.equal(filtered.summary.ticket, 200);
  assert.equal(filtered.summary.overdue, 2);
  assert.deepEqual(filtered.statuses, [{ name: "sent", value: 2 }]);
  assert.equal(filtered.bySeller.length, 1);
  assert.equal(filtered.types.length, 1);
  assert.equal(filtered.daily[0].proposals, 2);
  const empty = aggregateCrmAnalytics(
    opportunities,
    proposals,
    {},
    range,
    "b",
    now,
    { type: "2", status: "sent" },
  );
  assert.equal(empty.summary.proposals, 0);
  assert.equal(empty.summary.conversion, null);
});

test('day cross-filter combines with seller, type and status, includes overdue and preserves daily context',()=>{
 const result=aggregateCrmAnalytics(
  [o('1'),o('2',{day:'2026-12-02'})],
  [p('1',{opportunity_id:'1'}),p('2',{opportunity_id:'2',day:'2026-12-02'}),p('3',{day:'2026-12-02',seller:'b'}),p('4',{day:'2026-12-02',status:'cancelled'})],
  {},range,'a',now,{day:'2026-12-02',type:'1',status:'creating'},
 );
 assert.equal(result.summary.proposals,1);
 assert.equal(result.summary.opportunities,1);
 assert.equal(result.bySeller[0].count,1);
 assert.equal(result.types[0].proposals,1);
 assert.deepEqual(result.statuses,[{name:'creating',value:1}]);
 assert.ok(result.overdue.every(row=>row.id==='2'));
 assert.deepEqual(result.daily.map(row=>row.proposals),[1,1]);
 const empty=aggregateCrmAnalytics([o('1')],[p('1')],{},range,'',now,{day:'2026-12-02'});
 assert.equal(empty.summary.proposals,0);assert.equal(empty.summary.overdue,0);
 assert.equal(empty.daily[0].proposals,1);
});

test('creator chart uses creator rather than seller and cross-filters opportunities and proposals',()=>{
 const proposals=[p('1',{creator:'creator-a',creator_name:'Criador A',opportunity_id:'1'}),p('2',{creator:'creator-b',creator_name:'Criador B',opportunity_id:'2'}),p('3',{creator:'creator-a',creator_name:'Criador A',status:'cancelled'})];
 const all=aggregateCrmAnalytics([o('1'),o('2')],proposals,{},range,'',now);
 assert.deepEqual(all.byCreator.map(c=>[c.id,c.count]),[['creator-a',1],['creator-b',1]]);
 const filtered=aggregateCrmAnalytics([o('1'),o('2')],proposals,{},range,'a',now,{creator:'creator-b'});
 assert.equal(filtered.summary.proposals,1);assert.equal(filtered.summary.opportunities,1);assert.equal(filtered.bySeller[0].id,'a');assert.equal(filtered.byCreator[0].id,'creator-b');
});

test("opportunity creators count each opportunity once and cross-filter linked proposals independently of proposal creators", () => {
  const opportunities = [o("1",{creator:"a",creator_name:"Ana"}),o("2",{creator:"b",creator_name:"Bia"})];
  const proposals = [p("1",{opportunity_id:"1",opportunity_creator:"a",creator:"c"}),p("2",{opportunity_id:"1",opportunity_creator:"a",creator:"c"}),p("3",{opportunity_id:"2",opportunity_creator:"b",creator:"c"})];
  const all = aggregateCrmAnalytics(opportunities,proposals,{},range,"",now);
  assert.deepEqual(all.byOpportunityCreator.map(c=>[c.id,c.count]),[["a",1],["b",1]]);
  const selected = aggregateCrmAnalytics(opportunities,proposals,{},range,"",now,{opportunityCreator:"a",creator:"c"});
  assert.equal(selected.summary.opportunities,1);
  assert.equal(selected.summary.proposals,2);
  assert.deepEqual(selected.proposals.map(p=>p.id),["1","2"]);
  assert.equal(selected.summary.overdue,2);
  assert.equal(selected.byOpportunityCreator[0].name,"Ana");
});
