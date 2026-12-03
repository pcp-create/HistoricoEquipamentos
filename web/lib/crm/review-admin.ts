import 'server-only';
import {priceManager} from './price-manager';

/** Resolve review authority from the active account, never from client input. */
export async function isReviewManager(db: {query: (sql:string, values:any[])=>Promise<any>}, actor:string) {
 const result=await db.query('SELECT * FROM web_user_access WHERE email=$1 AND enabled=true',[actor]);
 return priceManager(result.rows[0]);
}
