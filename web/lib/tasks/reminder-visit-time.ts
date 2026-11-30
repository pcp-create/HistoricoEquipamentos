import "server-only";

/** Use the current appointment time, including any rescheduling, for visit tasks. */
export async function visitReminderTime(client: { query: (...args: any[]) => Promise<any> }, task: { task_id: unknown; source_key?: string }) {
  if (!task.source_key?.startsWith('visit:')) return null;
  const result = await client.query(
    `SELECT v.scheduled_at FROM web_sales_visit_tasks vt JOIN web_sales_visits v ON v.id=vt.visit_id WHERE vt.task_id=$1 LIMIT 1`,
    [task.task_id],
  );
  return result.rows[0]?.scheduled_at || null;
}
