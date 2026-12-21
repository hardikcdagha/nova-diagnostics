import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
grant usage on schema auth to authenticated;
create table staff_users(user_id uuid,role text,active boolean);
grant select on staff_users to authenticated;`);
await db.exec(
  readFileSync("supabase/migrations/20261221141446_nova_crm.sql", "utf8"),
);
await db.exec(`create table lab_visits(patient_id uuid,doctor_id uuid,doctor_name text,visit_date date,status text);
create table lab_invoices(total_inr int,created_at timestamptz);
create table lab_payments(amount_inr int,received_at timestamptz);
grant select on lab_visits,lab_invoices,lab_payments to authenticated;`);
await db.exec(
  readFileSync(
    "supabase/migrations/20261221141550_crm_reporting_and_conversion.sql",
    "utf8",
  ),
);
const insert = (kind, workspace = "nova") =>
  db.exec(
    `insert into crm_records(workspace,kind,title,stage,details) values ('${workspace}','${kind}','test','Active','{"Module":"contacts","When stage becomes":"Active"}')`,
  );
await db.exec("set role authenticated");
await assert.rejects(insert("contacts"), /row-level/);
await db.exec(
  "reset role; insert into staff_users values(auth.uid(),'admin',true);set role authenticated",
);
await insert("rules");
await db.exec(
  "reset role; update staff_users set role='staff';set role authenticated",
);
await assert.rejects(insert("rules"), /row-level/);
await assert.rejects(insert("contacts", "other"), /row-level/);
await insert("contacts");
await db.exec("update crm_records set title='New' where kind='contacts'");
assert.equal(
  (await db.query("select * from crm_records where kind='tasks'")).rows.length,
  1,
);
assert.equal((await db.query("select * from crm_history")).rows.length, 4);
await db.exec(
  "insert into crm_records(workspace,kind,title,stage) values('nova','leads','Synthetic','Converted')",
);
assert.equal(
  (await db.query("select * from crm_records where kind='contacts'")).rows
    .length,
  2,
);
assert.equal(
  (await db.query("select crm_nova_summary(current_date,current_date) as s"))
    .rows[0].s.billed,
  0,
);
await db.exec(
  "reset role;update staff_users set active=false; set role authenticated",
);
assert.equal((await db.query("select * from crm_records")).rows.length, 0);
await db.exec("set role anon");
await assert.rejects(
  db.query("select * from crm_records"),
  /permission denied/,
);
console.log("CRM policies and automation OK");
await db.close();
