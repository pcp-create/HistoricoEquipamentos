import { stageLimit, stageOverdue, type StageLimits } from "./stage-limits";
export type AnalyticsOpportunity = {
  id: string;
  day: string;
  type_id: string;
  type_name: string;
  seller: string;
  seller_name: string;
  converted: boolean;
  creator?: string;
  creator_name?: string;
};
export type AnalyticsProposal = {
  opportunity_id?: string;
  opportunity_creator?: string;
  estimator?: string;
  estimator_name?: string;
  creator?: string;
  creator_name?: string;
  id: string;
  day: string;
  type_id: string;
  type_name: string;
  seller: string;
  seller_name: string;
  status: string;
  total_cents: number;
  stage_since: string;
  creation_limit_minutes: number | null;
  opportunity_status: string;
  number: string;
  title: string;
};
export function analyticsRange(days: number, now = new Date()) {
  const end = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const start = new Date(end + "T12:00:00Z");
  start.setUTCDate(start.getUTCDate() - days + 1);
  return { start: start.toISOString().slice(0, 10), end };
}
export function aggregateCrmAnalytics(
  opportunities: AnalyticsOpportunity[],
  proposals: AnalyticsProposal[],
  limits: StageLimits,
  range: { start: string; end: string },
  seller = "",
  now = Date.now(),
  filters: { type?: string; status?: string; estimator?: string; day?: string; creator?: string; opportunityCreator?: string } = {},
) {
  const inPeriod = (row: { day: string }) =>
    row.day >= range.start && row.day <= range.end;
  const mine = (row: { seller: string; type_id: string }) =>
    (!seller || row.seller === seller) &&
    (!filters.type || row.type_id === filters.type);
  const matchesStatus = (p: AnalyticsProposal) =>
    (!filters.opportunityCreator || (p.opportunity_creator || "unassigned") === filters.opportunityCreator) &&
    (!filters.creator || (p.creator || "unassigned") === filters.creator) && (!filters.status || p.status === filters.status) && (!filters.estimator || (p.estimator || "unassigned") === filters.estimator);
  const linked = new Set(
    proposals.filter(matchesStatus).map((p) => p.opportunity_id),
  );
  const matchesDay = (row: {day: string}) => !filters.day || row.day === filters.day;
  const periodOs = opportunities.filter(
      (o) => mine(o) && inPeriod(o) && (!filters.opportunityCreator || (o.creator || "unassigned") === filters.opportunityCreator) && (!(filters.status || filters.estimator || filters.creator) || linked.has(o.id)),
    ),
    periodPs = proposals.filter((p) => mine(p) && inPeriod(p) && matchesStatus(p));
  const os = periodOs.filter(matchesDay), ps = periodPs.filter(matchesDay);
  const sellers = Array.from(
    new Map(
      [...opportunities, ...proposals].map((r) => [
        r.seller,
        { id: r.seller, name: r.seller_name },
      ]),
    ).values(),
  ).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const estimators = Array.from(new Map(proposals.map(p=>[p.estimator||"unassigned",{id:p.estimator||"unassigned",name:p.estimator_name||"Não informado"}])).values()).sort((a,b)=>a.name.localeCompare(b.name,"pt-BR"));
  const byOpportunityCreator = new Map<string,{id:string;name:string;count:number}>();
  const byCreator = new Map<string,{id:string;name:string;count:number;value:number}>();
  const byEstimator = new Map<string,{id:string;name:string;count:number;value:number}>();
  const daily = [];
  for (
    let date = new Date(range.start + "T12:00:00Z");
    date.toISOString().slice(0, 10) <= range.end;
    date.setUTCDate(date.getUTCDate() + 1)
  ) {
    const day = date.toISOString().slice(0, 10);
    daily.push({ day, proposals: 0, opportunities: 0 });
  }
  const dates = new Map(daily.map((d) => [d.day, d]));
  for (const p of periodPs) dates.get(p.day)!.proposals++;
  for (const o of periodOs) dates.get(o.day)!.opportunities++;
  const statuses = new Map<string, number>(),
    bySeller = new Map<
      string,
      { id: string; name: string; count: number; value: number }
    >(),
    types = new Map<
      string,
      {
        id: string;
        name: string;
        proposals: number;
        value: number;
        opportunities: number;
        converted: number;
      }
    >();
  function type(row: { type_id: string; type_name: string }) {
    if (!types.has(row.type_id))
      types.set(row.type_id, {
        id: row.type_id,
        name: row.type_name,
        proposals: 0,
        value: 0,
        opportunities: 0,
        converted: 0,
      });
    return types.get(row.type_id)!;
  }
  for (const p of ps) {
    statuses.set(p.status, (statuses.get(p.status) || 0) + 1);
    if (p.status === "cancelled") continue;
    const creatorId=p.creator||"unassigned";
    const creator=byCreator.get(creatorId)||{id:creatorId,name:p.creator_name||"Não informado",count:0,value:0};
    creator.count++;creator.value+=Number(p.total_cents);byCreator.set(creatorId,creator);
    const estimatorId=p.estimator||"unassigned";
    const estimator=byEstimator.get(estimatorId)||{id:estimatorId,name:p.estimator_name||"Não informado",count:0,value:0};
    estimator.count++;estimator.value+=Number(p.total_cents);byEstimator.set(estimatorId,estimator);
    const t = type(p);
    t.proposals++;
    t.value += Number(p.total_cents);
    const s = bySeller.get(p.seller) || {
      id: p.seller,
      name: p.seller_name,
      count: 0,
      value: 0,
    };
    s.count++;
    s.value += Number(p.total_cents);
    bySeller.set(p.seller, s);
  }
  for (const o of os) {
    const id = o.creator || "unassigned";
    const creator = byOpportunityCreator.get(id) || {id, name:o.creator_name || "Não informado", count:0};
    creator.count++;
    byOpportunityCreator.set(id, creator);
    const t = type(o);
    t.opportunities++;
    if (o.converted) t.converted++;
  }
  const valid = ps.filter((p) => p.status !== "cancelled"),
    value = valid.reduce((n, p) => n + Number(p.total_cents), 0);
  const overdue = proposals
    .filter(
      (p) =>
        mine(p) &&
        matchesDay(p) &&
        matchesStatus(p) &&
        stageOverdue(
          { ...p, stage_limit_minutes: stageLimit("proposal", p, limits) },
          now,
        ),
    )
    .sort((a, b) => a.stage_since.localeCompare(b.stage_since));
  const overdueStages = new Map<string, number>();
  for (const p of overdue)
    overdueStages.set(p.status, (overdueStages.get(p.status) || 0) + 1);
  return {
    range,
    updatedAt: new Date(now).toISOString(),
    proposals: [...ps].sort((a,b)=>b.day.localeCompare(a.day)||a.number.localeCompare(b.number,"pt-BR",{numeric:true})).map(p=>({
      id:p.id, number:p.number, title:p.title, day:p.day,
      status:p.status, seller:p.seller_name, value:Number(p.total_cents)/100,
    })),
    sellers,
    estimators,
    byOpportunityCreator: [...byOpportunityCreator.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,"pt-BR")),
    byCreator: [...byCreator.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name)),
    byEstimator: [...byEstimator.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name)),
    summary: {
      proposals: ps.length,
      opportunities: os.length,
      ticket: valid.length ? value / valid.length / 100 : null,
      converted: os.filter((o) => o.converted).length,
      conversion: os.length
        ? (os.filter((o) => o.converted).length / os.length) * 100
        : null,
      overdue: overdue.length,
    },
    daily,
    statuses: [...statuses].map(([name, value]) => ({ name, value })),
    bySeller: [...bySeller.values()].sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name),
    ),
    types: [...types.values()]
      .map((t) => ({
        ...t,
        ticket: t.proposals ? t.value / t.proposals / 100 : null,
        conversion: t.opportunities
          ? (t.converted / t.opportunities) * 100
          : null,
      }))
      .sort(
        (a, b) =>
          b.opportunities - a.opportunities || a.name.localeCompare(b.name),
      ),
    overdueStages: [...overdueStages].map(([name, value]) => ({ name, value })),
    overdue: overdue.slice(0, 10).map((p) => ({
      id: p.id,
      number: p.number,
      title: p.title,
      status: p.status,
      seller: p.seller_name,
      since: p.stage_since,
    })),
  };
}
export type CrmAnalytics = ReturnType<typeof aggregateCrmAnalytics>;
