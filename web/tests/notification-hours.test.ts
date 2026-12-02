import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {dailyNotificationsAllowed,reminderDueSql} from '../lib/tasks/notification-hours';
test('daily alerts start at 06:00 Brasília, not UTC midnight',()=>{
 for(const hour of ['03:00:00','08:59:59'])assert.equal(dailyNotificationsAllowed(new Date('2026-12-02T'+hour+'Z')),false);
 for(const hour of ['09:00:00','23:00:00'])assert.equal(dailyNotificationsAllowed(new Date('2026-12-02T'+hour+'Z')),true);
});
test('midnight reminders wait six hours without moving explicitly scheduled times',async()=>{
 const db=new PGlite();try{
 const expression=reminderDueSql('scheduled_at').replace('<=now()',"<=timestamptz '2026-12-02T08:59:59Z'");
 const rows=(await db.query<{due:boolean}>(`SELECT ${expression} due FROM (VALUES(timestamptz '2026-12-02T03:00:00Z'),(timestamptz '2026-12-02T08:00:00Z')) t(scheduled_at)`)).rows;
 assert.deepEqual(rows.map(r=>r.due),[false,true]);
 }finally{await db.close()}
});
