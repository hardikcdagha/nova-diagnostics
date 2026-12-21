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
  "reset role; insert into auth.users values(auth.uid()),('00000000-0000-0000-0000-000000000002')",
);
await db.exec(
  readFileSync(
    "supabase/migrations/20261221143317_crm_service_workflows.sql",
    "utf8",
  ),
);
await db.exec("set role authenticated");
await assert.rejects(insert("campaigns"), /Campaign approval/);
const sql = async (q) => (await db.query(q)).rows;
await db.exec(
  "insert into crm_records(workspace,kind,title,stage,due,details) values('nova','tasks','Repeat','Open','2026-12-31','{\"Repeat\":\"Monthly\"}')",
);
await db.exec("update crm_records set stage='Completed' where title='Repeat'");
assert.equal(
  (
    await sql(
      "select due::text from crm_records where title='Repeat' and stage='Open'",
    )
  )[0].due,
  "2027-01-31",
);
await insert("documents");
await db.exec(
  "insert into crm_files(workspace,record_id,filename,content) select workspace,id,'a.pdf','YWJj' from crm_records where kind='documents'",
);
await assert.rejects(
  db.exec("update crm_files set content='ZWZl'"),
  /permission denied/,
);
await db.exec(
  "insert into crm_records(workspace,kind,title,stage,amount) values('nova','invoices','Invoice','Issued',100)",
);
const receive = (n) =>
  "select crm_receive(id,workspace,updated_at," +
  n +
  ",'cash','receipt') from crm_records where kind='invoices'";
await assert.rejects(db.exec(receive(101)), /Invalid payment/);
await db.exec(receive(50));
assert.equal(
  (await sql("select stage from crm_records where kind='invoices'"))[0].stage,
  "Part paid",
);
await db.exec(receive(50));
await assert.rejects(db.exec(receive(50)), /Refresh invoice/);
await db.exec(
  "insert into crm_requests(subject,message) values('Synthetic','Question');update crm_requests set response='Reply'",
);
await assert.rejects(
  db.exec("select crm_prepare_campaign(gen_random_uuid(),'nova')"),
  /Manager required/,
);
await db.exec(`reset role;update staff_users set role='admin';set role authenticated;
insert into crm_records(workspace,kind,title,stage,details) values ('nova','campaigns','News','Approved','{"Channel":"Email","Audience":"A","Body":"Test"}'),('nova','contacts','C','Active','{"Segment":"A","Email":"c@example.invalid"}');
`);
const prepare = async () =>
  (
    await sql(
      "select crm_prepare_campaign(id,'nova') n from crm_records where kind='campaigns'",
    )
  )[0].n;
assert.equal(await prepare(), 0);
await db.exec(
  `insert into crm_records(workspace,kind,title,stage,related,details) select 'nova','consents','Consent','Granted','contacts:'||id,'{"Channel":"Email","Purpose":"Marketing","Evidence":"Synthetic","Email":"c@example.invalid"}' from crm_records where title='C'`,
);
assert.equal(await prepare(), 1);
assert.equal(await prepare(), 0);
const claim =
  "select crm_claim_email(id,updated_at) from crm_records where kind='calls'";
await db.exec("update crm_records set stage='Withdrawn' where kind='consents'");
await assert.rejects(db.exec(claim), /Consent required/);
await db.exec("update crm_records set stage='Granted' where kind='consents'");
await db.exec(claim);
await assert.rejects(db.exec(claim), /Check draft/);
await db.exec(
  "reset role; insert into crm_requests(customer,subject,message) values('00000000-0000-0000-0000-000000000002','Other','Private')",
);
await db.exec(
  "reset role;update staff_users set active=false; set role authenticated",
);
assert.equal((await db.query("select * from crm_records")).rows.length, 0);
assert.equal((await sql("select * from crm_requests")).length, 1);
assert.equal(
  (await sql("update crm_requests set status='Resolved' returning id")).length,
  0,
);
assert.equal((await sql("select * from crm_files")).length, 0);
await db.exec("reset role; update staff_users set active=true;");
await db.exec(
  readFileSync(
    "supabase/migrations/20261221143813_crm_service_renewals.sql",
    "utf8",
  ),
);
await db.exec("set role authenticated");
const [plan] = await sql(
  `insert into crm_records(workspace,title,kind,stage,amount,due,details) values('nova','Maintenance','subscriptions','Active',450,'2026-12-01','{"Customer":"Fixture","Billing period":"Monthly"}') returning id,updated_at::text as stamp`,
);
const renewal = () =>
  db.query("select crm_renew('nova',$1,$2)", [plan.id, plan.stamp]);
await renewal();
await assert.rejects(renewal(), /Check service plan/);
assert.equal(
  (await sql("select due::text from crm_records where kind='subscriptions'"))[0]
    .due,
  "2027-01-01",
);
assert.equal(
  (
    await sql(
      "select count(*)::int as n from crm_records where kind='invoices' and stage='Draft'",
    )
  )[0].n,
  1,
);
await db.exec("set role anon");
await assert.rejects(
  db.query("select * from crm_records"),
  /permission denied/,
);
console.log("CRM policies and automation OK");
await db.close();
