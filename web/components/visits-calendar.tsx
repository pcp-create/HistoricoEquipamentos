"use client";
import {useState,type ReactNode} from 'react';
import {ChevronLeft,ChevronRight} from 'lucide-react';
import {brazilDay,type SalesVisit} from '@/lib/visits/model';
import {visitCalendarDay} from '@/lib/visits/calendar-day';
import VisitCalendarTotals from './visit-calendar-totals';
import VisitsPeriodCalendar from './visits-period-calendar';
export default function VisitsCalendar({visits,renderVisit,initialDay,onDayChange}:{visits:SalesVisit[];renderVisit:(visit:SalesVisit)=>ReactNode;initialDay?:string;onDayChange?:(day:string)=>void}){
 const today=brazilDay(new Date());
 const initial=initialDay?brazilDay(initialDay):'';
 const [calendarView,setCalendarView]=useState<'month'|'week'|'day'>('month');
 const [month,setMonth]=useState((initial||today).slice(0,7));
 const [day,updateDay]=useState(initial);
 const setDay=(value:string)=>{updateDay(value);onDayChange?.(value)};
  const monthDate = new Date(month + "-01T12:00:00Z"),
    first = monthDate.getUTCDay(),
    days = new Date(
      Date.UTC(monthDate.getUTCFullYear(), monthDate.getUTCMonth() + 1, 0),
    ).getUTCDate();
  const moveMonth = (delta: number) => {
    setMonth(
      new Date(
        Date.UTC(
          monthDate.getUTCFullYear(),
          monthDate.getUTCMonth() + delta,
          1,
        ),
      )
        .toISOString()
        .slice(0, 7),
    );
    setDay("");
  };
  const calendarVisits = visits
    .filter(
      (v) =>
        brazilDay(v.scheduled_at).startsWith(month) &&
        (!day || brazilDay(v.scheduled_at) === day),
    )
    .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
 return (              <section className="field-calendar sales-visits-calendar" aria-label="Calendário de visitas">
                <div className="sales-actions sales-calendar-controls">{(["month","week","day"] as const).map(mode=><button key={mode} aria-pressed={calendarView===mode} onClick={()=>setCalendarView(mode)}>{mode==="month"?"Mês":mode==="week"?"Semana":"Dia"}</button>)}</div>{calendarView!=="month"?<VisitsPeriodCalendar mode={calendarView} initialDay={day||initial} onDayChange={onDayChange} visits={visits} renderVisit={renderVisit}/>:<>
<div className="field-calendar-heading">
                  <button
                    aria-label="Mês anterior"
                    onClick={() => moveMonth(-1)}
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <strong>
                    {monthDate.toLocaleDateString("pt-BR", {
                      month: "long",
                      year: "numeric",
                      timeZone: "UTC",
                    })}
                  </strong>
                  <button aria-label="Próximo mês" onClick={() => moveMonth(1)}>
                    <ChevronRight size={18} />
                  </button>
                  <button
                    onClick={() => {
                      setMonth(today.slice(0, 7));
                      setDay(today);
                    }}
                  >
                    Hoje
                  </button>
                </div>
                <div className="visit-calendar-legend"><span className="completed">Realizadas</span><span className="neutral">Pendentes</span><span className="overdue">Atrasadas</span></div>
                <div className="field-calendar-grid">
                  {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map(
                    (d) => (
                      <span className="field-calendar-weekday" key={d}>
                        {d}
                      </span>
                    ),
                  )}
                  {Array.from({ length: first }, (_, i) => (
                    <span key={`blank${i}`} />
                  ))}
                  {Array.from({ length: days }, (_, i) => {
                    const d = `${month}-${String(i + 1).padStart(2, "0")}`,
                      summary = visitCalendarDay(visits,d,today);
                    return (
                      <button
                        key={d}
                        aria-label={`${d.split("-").reverse().join("/")}: ${summary.rows.length} visitas`}
                        aria-description={`${summary.completed} realizadas, ${summary.pending} pendentes, ${summary.cancelled} canceladas`}
                        className={"visit-day-"+summary.tone+(summary.tone==="overdue"?" field-calendar-overdue":"")}
                        aria-pressed={day === d}
                        aria-current={today === d ? "date" : undefined}
                        onClick={() => setDay(d)}
                      >
                        <span>{i + 1}</span>
                        <VisitCalendarTotals day={summary}/>
                      </button>
                    );
                  })}
                </div>
                <h2 className="field-calendar-selected">
                  {day
                    ? `Visitas de ${day.split("-").reverse().join("/")}`
                    : "Visitas do mês"}
                </h2>
                <p className="sales-muted">
                  Distribuição pela data agendada; inclui realizadas e
                  canceladas conforme os filtros.
                </p>
                {day && (
                  <button onClick={() => setDay("")}>Ver todo o mês</button>
                )}
                {calendarVisits.map(renderVisit)}
                {!calendarVisits.length && <p>Nenhuma visita neste período.</p>}
              </>}
</section>);
}
