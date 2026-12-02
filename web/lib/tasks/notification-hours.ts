/** Daily automation starts at 06:00 in Brasília, independently of the server timezone. */
export function dailyNotificationsAllowed(now=new Date()){
 return Number(new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(now))>=6;
}
/** Existing midnight reminders remain pending until 06:00 on their scheduled local day. */
export function reminderDueSql(column:string){
 return `(CASE WHEN (${column} AT TIME ZONE 'America/Sao_Paulo')::time = time '00:00' THEN ${column}+interval '6 hours' ELSE ${column} END)<=now()`;
}
