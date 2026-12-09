/** Same weekday clock as CRM: São Paulo, 24 hours per weekday, no holidays. */
export function processDeadline(since:string|Date|null|undefined,minutes:number|null|undefined,clock:'business'|'elapsed'='business'):string|null {
 let cursor=new Date(since||'').getTime();
 if(!Number.isFinite(cursor)||!minutes||minutes<0||minutes>5256000)return null;
 let remaining=minutes*60000;
 if(clock==='elapsed')return new Date(cursor+remaining).toISOString();
 const day=86400000,offset=10800000;
 while(remaining>0){
  const local=cursor-offset,next=(Math.floor(local/day)+1)*day+offset;
  const weekday=new Date(local).getUTCDay();
  if(weekday!==0&&weekday!==6){const used=Math.min(remaining,next-cursor);remaining-=used;cursor+=used;}else cursor=next;
 }
 return new Date(cursor).toISOString();
}
export function deadlineDay(value:string|null){return value?new Date(Date.parse(value)-10800000).toISOString().slice(0,10):null;}
