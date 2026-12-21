// Run from the repository root. Uses an isolated throwaway PostgreSQL server.
// No project credentials, production data, orders, notifications or exposed ports.
import { spawn, execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
const container = "nova-check-" + randomUUID();
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", stdio: "pipe" }).trim();
const db = (sql) =>
  new Promise((resolve, reject) => {
    const p = spawn("docker", [
      "exec",
      "-i",
      container,
      "psql",
      "-XqAt",
      "-U",
      "postgres",
      "-v",
      "ON_ERROR_STOP=on",
    ]);
    let out = "",
      err = "";
    p.stdout.on("data", (s) => (out += s));
    p.stderr.on("data", (s) => (err += s));
    p.on("close", (code) => (code ? reject(Error(err)) : resolve(out.trim())));
    p.stdin.end(sql);
  });
function migration(suffix) {
  const dir = "supabase/migrations/";
  return readFileSync(dir + readdirSync(dir).find((file) => file.endsWith(suffix + ".sql")), "utf8");
}
const staff = randomUUID(),
  owner = randomUUID(),
  other = randomUUID(),
  test = randomUUID();
const asUser = (id) => "set role authenticated;set mock.uid='" + id + "';";
const asStaff = asUser(staff);
try {
  docker(
    "run",
    "-d",
    "--rm",
    "--name",
    container,
    "--network",
    "none",
    "--tmpfs",
    "/var/lib/postgresql/data",
    "-e",
    "POSTGRES_HOST_AUTH_METHOD=trust",
    "postgres:16-alpine",
  );
  for (let i = 0; i < 80; i++) {
    try {
      docker("exec", container, "pg_isready", "-U", "postgres", "-h", "127.0.0.1");
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  await db(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema nova_checkout;
    grant usage on schema auth,nova_checkout to authenticated;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz,phone text,phone_confirmed_at timestamptz,created_at timestamptz default now());
    create function auth.uid() returns uuid language sql as $$select nullif(current_setting('mock.uid',true),'')::uuid$$;
    create function auth.email() returns text language sql security definer as $$select email from auth.users where id=auth.uid()$$;
    create table staff_users(user_id uuid,role text,active boolean);
    create function is_staff_or_admin() returns boolean language sql stable security definer as $$select exists(select from public.staff_users where active and user_id=auth.uid())$$;
    create table patients(id uuid primary key default gen_random_uuid(),full_name text not null,mobile text not null,email text,date_of_birth date,age int,gender text,normalized_mobile text,source text,last_seen_at timestamptz,updated_at timestamptz,created_at timestamptz default now());
    create table reports(id uuid primary key default gen_random_uuid(),report_number text unique,patient_id uuid references patients,patient_name text,patient_mobile text not null,patient_email text,patient_age int,patient_dob date,patient_sex text,patient_address text,test_name text,report_date date,file_path text,token_hash text,token text,status text default 'ready',uploaded_by uuid,created_at timestamptz default now(),download_count int default 0,revoked_at timestamptz,expires_at timestamptz);
    create table patient_details(owner_id uuid primary key,full_name text,mobile text,birth_date date,sex text);
    create table patient_addresses(owner_id uuid,house text,building text,locality text,landmark text,pincode text);
    create table home_collection_requests(id uuid primary key);
    alter table reports enable row level security;alter table patients enable row level security;
    grant select,insert,update on reports,patients to authenticated;
    create policy staff_reports on reports for all to authenticated using(is_staff_or_admin());
    create policy staff_patients on patients for all to authenticated using(is_staff_or_admin());
    create policy reports_patient_read_own on reports for select to authenticated using(patient_email=auth.email());
    ${migration("_nova_lab_core")}
    ${migration("_lab_visit_birthdate")}
    ${migration("_lab_number_format")}
    ${migration("_lab_number_edit")}
    ${migration("_lab_number_at_creation")}
    ${migration("_patient_smart_report")}
    ${migration("_verified_profile_autofill")}
    ${migration("_verified_email_directory")}
    begin;${migration("_linked_patient_orders")} commit;
    begin;${migration("_historical_patient_reports")} commit;
    begin;${migration("_staff_order_report_delivery")} commit;
    ${migration("_v10_phase1_accounts_bookings_catalogue")
      .split("create table if not exists public.family_members (")
      .map((s, i) => (i ? "create table public.family_members (" + s.split(");")[0] + ");" : ""))
      .join("")}
    begin;${migration("_family_report_consent")} commit;
    grant select,insert,update,delete on family_members to authenticated;
    begin;${migration("_verify_family_contacts")} commit;
    begin;${migration("_stage_family_booking_codes")} commit;
    begin;${migration("_verified_family_mobile_update")} commit;
    insert into auth.users(id,email,email_confirmed_at) values ('${staff}','staff@example.invalid',now()),('${owner}','varshu@example.invalid',now()),('${other}','other@example.invalid',now());
    insert into staff_users values('${staff}','admin',true);
    insert into patient_details values ('${owner}','Varshu','9000000001','1999-01-01','female',null);
    insert into lab_tests(id,code,name,price_inr) values ('${test}','DEMO','Demo',240);
    insert into lab_parameters(code,name,unit) values('EXAMPLE','Synthetic parameter','units');
    insert into lab_test_components(test_id,parameter_id) select '${test}',id from lab_parameters where code='EXAMPLE';
  `);

  const order = {
    online_profile_id: owner,
    patient_name: "Mrs. Varshu",
    age_years: 27,
    date_of_birth: "1999-01-01",
    sex: "female",
    mobile: "9000000001",
    email: "varshu@example.invalid",
    tests: [{ test_id: test, price_inr: 240 }],
  };
  const reg = async (o = order, no = null) =>
    JSON.parse(
      await db(
        asStaff +
          `select ${no ? "lab_register_visit_as" : "lab_register_visit"}('${JSON.stringify(o)}'${no ? ",'" + no + "'" : ""});`,
      ),
    );
  const visible = async (id) =>
    JSON.parse(await db(asUser(id) + "select coalesce(json_agg(t),'[]') from nova_my_reports() t;"));
  const history = async (id) => JSON.parse(await db(asUser(id) + "select patient_lab_history();"));
  const count = async (table) => Number(await db("select count(*) from " + table));
  const get = async (id) => JSON.parse(await db("select to_json(v) from lab_visits v where id='" + id + "'"));
  const releaseData = async (id) => {
    const v = await get(id),
      number = "NOVA-" + randomUUID();
    return {
      visit_id: id,
      previous: v.report_id,
      updated_at: v.updated_at,
      lab_no: v.lab_no,
      patient_id: v.patient_id,
      name: v.patient_name,
      mobile: v.mobile,
      email: v.email,
      number,
      label: "Demo",
      hash: randomUUID(),
      token: randomUUID(),
    };
  };
  const publish = async (data, who = staff) =>
    db(asUser(who) + "select nova_publish_lab_report('" + JSON.stringify(data) + "');");
  await assert.rejects(
    db(asUser(owner) + "select lab_register_visit('" + JSON.stringify(order) + "');"),
    /Staff only/,
  );
  await assert.rejects(reg({ ...order, patient_name: "Mrs. Another" }), /NOVA_PROFILE_CHANGED/);
  await assert.rejects(reg({ ...order, email: "other@example.invalid" }), /NOVA_PROFILE_CHANGED/);
  await assert.rejects(reg({ ...order, sex: "male" }), /NOVA_PROFILE_CHANGED/);
  await assert.rejects(reg({ ...order, patient_id: randomUUID() }), /NOVA_PROFILE_CHANGED/);
  await assert.rejects(reg({ ...order, tests: [{ test_id: randomUUID() }] }), /Unknown test/);
  assert.equal(await count("patients"), 0);
  assert.equal(await count("nova_checkout.patient_accounts"), 0);
  const [first, second] = await Promise.all([reg(), reg({ ...order, patient_name: "Varshu" })]);
  const repeat = await reg(order, "NV-00006");
  assert.equal(repeat.lab_no, "NV-00006");
  const plain = await reg({ ...order, online_profile_id: null, patient_name: "VARSHU" });
  const patients = await Promise.all(
    [first, second, repeat, plain].map(async (v) => (await get(v.visit_id)).patient_id),
  );
  assert.equal(new Set(patients).size, 1);
  assert(patients[0] && patients[0] !== owner);
  assert.equal(await count("patients"), 1);
  assert.equal(await count("lab_visits"), 4);
  assert.equal(await count("nova_checkout.patient_accounts"), 1);
  assert.deepEqual(await visible(owner), []);
  assert.deepEqual(await history(owner), []);
  console.log(
    "PASS concurrent first visits, repeat orders, chosen number, title variants, mismatches and rollback.",
  );
  await db(
    asStaff + "update lab_results set status='verified',value_num=7 where visit_id='" + first.visit_id + "'",
  );
  const ready = await releaseData(first.visit_id);
  await assert.rejects(publish(ready, owner), /Staff only/);
  await assert.rejects(publish({ ...ready, name: "Another" }), /NOVA_ORDER_CHANGED/);
  assert.equal(await count("reports"), 0);
  const report = await publish(ready);
  assert.equal((await visible(owner))[0].id, report);
  assert.equal((await history(owner))[0].visit_id, first.visit_id);
  assert.equal((await history(owner))[0].results[0].value_num, 7);
  assert.deepEqual(await visible(other), []);
  assert.deepEqual(await visible(staff), []);
  await assert.rejects(publish(ready), /NOVA_ORDER_CHANGED/);
  assert.equal(await count("reports"), 1);
  await db(
    "update auth.users set email='new@example.invalid' where id='" +
      owner +
      "'; update auth.users set email='varshu@example.invalid' where id='" +
      other +
      "';",
  );
  assert.equal((await visible(owner))[0].id, report);
  assert.equal((await history(owner)).length, 1);
  assert.deepEqual(await visible(other), []);
  assert.deepEqual(await history(other), []);
  assert.equal(await db(asUser(other) + "select count(*) from reports"), "0");
  assert.equal(await db(asUser(owner) + "select count(*) from reports"), "1");
  await assert.rejects(
    db(asUser(owner) + "select * from nova_checkout.patient_accounts"),
    /permission denied/,
  );
  await assert.rejects(db("set role anon;select * from nova_my_reports()"), /permission denied/);
  await db("update auth.users set email_confirmed_at=null where id='" + owner + "'");
  assert.deepEqual(await visible(owner), []);
  await db("update auth.users set email_confirmed_at=now() where id='" + owner + "'");
  const corrected = await publish(await releaseData(first.visit_id));
  assert.deepEqual(
    (await visible(owner)).map((x) => x.id),
    [corrected],
  );
  assert.deepEqual(await visible(other), []);
  await db("update reports set revoked_at=now() where id='" + corrected + "'");
  assert.deepEqual(await visible(owner), []);
  assert.deepEqual(await history(owner), []);
  await db(
    "update reports set revoked_at=null,expires_at=now()-interval '1 minute' where id='" + corrected + "'",
  );
  assert.deepEqual(await visible(owner), []);
  console.log(
    "PASS publication, dashboard, results, account email change, unrelated user, corrections, revocation and expiry.",
  );
  assert.deepEqual(JSON.parse(await db(asUser(other) + "select nova_my_profile()")), { state: "unlinked" });
  assert.equal(await count("nova_checkout.order_accounts"), 4);
  await db(`update patient_details set mobile='9000000002' where owner_id='${owner}'`);
  const changed = await reg({ ...order, mobile: "9000000002", email: "new@example.invalid" });
  assert.equal((await get(changed.visit_id)).patient_id, patients[0]);
  assert.equal(await count("patients"), 1);
  const old = await db(
    "insert into reports(report_number,patient_name,patient_mobile,patient_email,test_name,report_date) values('PRIOR','Varshu','9000000001','new@example.invalid','Test',current_date) returning id;",
  );
  assert.equal((await visible(owner))[0].id, old);
  const otherPerson = {
    ...order,
    online_profile_id: null,
    patient_name: "Mr. Another",
    sex: "male",
    date_of_birth: null,
    email: "varshu@example.invalid",
  };
  const relative = await reg(otherPerson);
  assert.notEqual((await get(relative.visit_id)).patient_id, patients[0]);
  const otherRelease = await publish(await releaseData(relative.visit_id));
  assert.deepEqual(
    (await visible(other)).map((x) => x.id),
    [otherRelease],
  );
  assert.deepEqual(
    (await visible(owner)).map((x) => x.id),
    [old],
  );
  const family = randomUUID();
  await db(`insert into auth.users(id,email,email_confirmed_at) values('${family}','family@example.invalid',now());
insert into patient_details(owner_id,full_name,mobile,sex) values('${family}','Another','9000000001','male');
update patients set email='family@example.invalid' where full_name='Mr. Another';`);
  const match = { ...otherPerson, email: "family@example.invalid", online_profile_id: family };
  const existing = await reg(match);
  assert.equal((await get(existing.visit_id)).patient_id, (await get(relative.visit_id)).patient_id);
  assert.equal(await count("patients"), 2);
  assert.deepEqual(await visible(family), []);
  const existingRelease = await publish(await releaseData(existing.visit_id));
  assert.deepEqual(
    (await visible(family)).map((x) => x.id),
    [existingRelease],
  );
  console.log(
    "PASS same account after contact edits, shared family mobile, retained legacy delivery, existing chart reuse, no historical takeover.",
  );
  const third = randomUUID();
  await db(`insert into auth.users(id,email,email_confirmed_at) values('${third}','third@example.invalid',now());
insert into patient_details(owner_id,full_name,mobile,sex) values('${third}','Third','9000000004','male');
insert into patients(full_name,mobile,email) values ('Mr. Third','9000000004','third@example.invalid'),('Third','9000000004','third@example.invalid');`);
  const n = await count("lab_visits");
  await assert.rejects(
    reg({
      ...match,
      patient_name: "Third",
      online_profile_id: third,
      mobile: "9000000004",
      email: "third@example.invalid",
    }),
    /NOVA_PATIENT_AMBIGUOUS/,
  );
  assert.equal(await count("lab_visits"), n);
  console.log("PASS ambiguous match stops before a new chart or order.");

  // Ten pre-signup reports. Two have only a visit chart key, one is a
  // standalone upload and one has a previous address. No self-edited data.
  const chart = randomUUID(),
    newcomer = randomUUID(),
    relativeChart = randomUUID();
  await db(`insert into patients(id,full_name,mobile,email,gender,date_of_birth)
    values('${chart}','Mrs. Varshu','9000000011',' Varshu.History@example.invalid ','female','1999-01-01');
    insert into reports(report_number,patient_id,patient_name,patient_mobile,patient_email,patient_sex,patient_dob,test_name,report_date)
    select 'PAST-0'||g,case when g not in (7,8,10) then '${chart}'::uuid end,
      case when g=3 then 'Ms. Varshu' else 'Varshu' end,'9000000011',
      case when g in (1,5,10) then 'VARSHU.HISTORY@example.invalid' when g=6 then 'prior-address@example.invalid' end,
      'female','1999-01-01','Past test '||g,current_date-g
    from generate_series(1,10) g;
    insert into lab_visits(lab_no,patient_id,patient_name,age_years,sex,email,report_id,status,published_at)
    select report_number,'${chart}','Varshu',26,'female',null,id,'published',now()
    from reports where report_number in ('PAST-07','PAST-08','PAST-09');
    insert into reports(report_number,patient_id,patient_name,patient_mobile,test_name,report_date)
    select 'OMIT-'||g,'${chart}',case when g=1 then 'A relative' else 'Varshu' end,'9000000011','Excluded',current_date
    from generate_series(1,7) g;
    update reports set revoked_at=now() where report_number='OMIT-2';
    update reports set expires_at=now() where report_number='OMIT-3';
    update reports set status='draft' where report_number='OMIT-4';
    update reports set patient_dob='1990-01-01' where report_number='OMIT-5';
    update reports set patient_sex='male' where report_number='OMIT-6';
    insert into lab_visits(lab_no,patient_id,patient_name,age_years,sex,report_id,status)
    select report_number,'${chart}','Varshu',26,'female',id,'cancelled' from reports where report_number='OMIT-7';`);
  await db(`insert into auth.users(id,email) values('${newcomer}','varshu.history@example.invalid');`);
  const direct = async (id) => Number(await db(asUser(id) + "select count(*) from reports;"));
  const verify = async (args = "") =>
    JSON.parse(await db(asUser(newcomer) + "select nova_my_profile(" + args + ");"));
  assert.deepEqual(await visible(newcomer), []);
  assert.deepEqual(await history(newcomer), []);
  assert.equal(await direct(newcomer), 0);
  await db("update auth.users set email_confirmed_at=now() where id='" + newcomer + "'");
  // Check directly after confirmation, before even reading the profile.
  await db(`insert into reports(report_number,patient_id,patient_name,patient_mobile,patient_email,test_name,report_date,file_path)
    values('REPLACED','${chart}','Varshu','9000000011','varshu.history@example.invalid','Superseded',current_date,'REPLACED/PAST-07.pdf');
    update reports set patient_mobile='' where report_number='PAST-07';`);
  const numbers = async () => (await visible(newcomer)).map((r) => r.report_number);
  const expected = Array.from({ length: 10 }, (_, i) => "PAST-0" + (i + 1));
  assert.deepEqual(await numbers(), expected);
  assert.equal(await direct(newcomer), 10);
  assert.equal((await history(newcomer)).length, 3);
  const auto = await verify();
  assert.equal(auto.state, "linked");
  assert(!("chart" in auto));
  assert.deepEqual(await numbers(), expected);
  assert.equal(await count("nova_checkout.profile_links"), 0);
  assert.equal(await count("patient_details where owner_id='" + newcomer + "'"), 0);
  assert.equal(await count("nova_checkout.patient_accounts where owner_id='" + newcomer + "'"), 0);
  await assert.rejects(
    db(
      asUser(other) +
        "select * from nova_checkout.report_identity('" +
        newcomer +
        "','varshu.history@example.invalid',null)",
    ),
    /permission denied/,
  );
  await db("update auth.users set banned_until=now()+interval '1 day' where id='" + newcomer + "'");
  assert.equal(await direct(newcomer), 0);
  await db("update auth.users set banned_until=null where id='" + newcomer + "'");
  console.log(
    "PASS signup and verification 0 to 10 historical reports, three lab visits, no duplicates or new patient, no draft, revoked, expired, cancelled or conflicting records.",
  );
  await db(`insert into patients(id,full_name,mobile,email,gender)
    values('${relativeChart}','Another patient','9000000011','varshu.history@example.invalid','female');
    insert into reports(report_number,patient_id,patient_name,patient_mobile,patient_email,test_name,report_date)
    values('SIBLING','${relativeChart}','Another patient','9000000011','varshu.history@example.invalid','Private sibling test',current_date);`);
  assert.equal((await verify()).state, "ambiguous");
  assert.equal(await direct(newcomer), 0);
  assert.deepEqual(await numbers(), []);
  assert.deepEqual(await history(newcomer), []);
  assert.equal((await verify("'receipt','PAST-01','9000000099'")).state, "unmatched");
  assert.equal((await verify("'receipt','PAST-01','9000000011'")).state, "linked");
  // Only the verified chart, never the sibling or the unattached upload.
  assert.deepEqual(await numbers(), expected.slice(0, 9));
  assert.equal(await direct(newcomer), 9);
  assert.equal((await history(newcomer)).length, 3);
  await db("update reports set revoked_at=now() where report_number='PAST-01'");
  assert.equal((await verify()).state, "reverify");
  assert.equal(await direct(newcomer), 0);
  const staffCode = await db(
    asStaff +
      "select nova_issue_profile_code('record','" +
      chart +
      "','varshu.history@example.invalid','Varshu');",
  );
  assert.equal((await verify("'staff','" + staffCode + "',null")).state, "linked");
  assert.deepEqual(await numbers(), expected.slice(1, 9));
  assert.equal((await verify("'disconnect'")).state, "disconnected");
  assert.equal(await direct(newcomer), 0);
  await db(
    "update patients set full_name='Varshu' where id='" +
      relativeChart +
      "';update reports set patient_name='Varshu' where report_number='SIBLING';",
  );
  assert.equal((await verify("'resume'")).state, "ambiguous");
  assert.deepEqual(await numbers(), []);
  console.log(
    "PASS shared inbox, same-name patients, report proof, invalidation, staff verification and disconnect.",
  );

  const contactA = randomUUID(),
    contactB = randomUUID(),
    noMail = randomUUID();
  await db(`insert into patients(id,full_name,mobile) values ('${noMail}','New Example','9000000012');
    insert into reports(report_number,patient_id,patient_name,patient_mobile,patient_email,test_name,report_date)
      select 'CONTACT-'||g,'${noMail}','New Example','9000000012',case when g<>3 then 'contact'||g||'@example.invalid' end,'Past',current_date
      from generate_series(1,3) g;
    insert into auth.users(id,email,email_confirmed_at) values ('${contactA}','contact1@example.invalid',now()),('${contactB}','contact2@example.invalid',now());`);
  assert.deepEqual(
    (await visible(contactA)).map((r) => r.report_number),
    ["CONTACT-1"],
  );
  assert.deepEqual(
    (await visible(contactB)).map((r) => r.report_number),
    ["CONTACT-2"],
  );
  await db("update patients set email='contact2@example.invalid' where id='" + noMail + "';");
  assert.deepEqual(await visible(contactA), []);
  assert.deepEqual((await visible(contactB)).map((r) => r.report_number).sort(), ["CONTACT-2", "CONTACT-3"]);
  console.log("PASS conflicting historical recipients cannot inherit each other's PDFs.");

  // The mailbox is only the recipient of new releases. A relative never
  // becomes "Me", even if both people use the same phone as well.
  const daughter = randomUUID(),
    stranger = randomUUID();
  await db(`insert into auth.users(id,email,email_confirmed_at) values
    ('${daughter}','household@example.invalid',now()),('${stranger}','different@example.invalid',now());
    insert into patient_details(owner_id,full_name,mobile,birth_date,sex)
    values ('${daughter}','Varshu','9111111111','1999-01-01','female');`);
  const selfOrder = await reg({
    ...order,
    mobile: "9111111111",
    online_profile_id: daughter,
    email: "household@example.invalid",
  });
  const selfReport = await publish(await releaseData(selfOrder.visit_id));
  const parent = {
    ...order,
    online_profile_id: null,
    patient_name: "Mrs. Harshu",
    date_of_birth: "1970-01-01",
    age_years: 56,
    mobile: "9111111111",
    email: "  HOUSEHOLD@EXAMPLE.INVALID ",
  };
  const beforeDelivery = await count("nova_checkout.profile_links");
  const mother = await reg(parent);
  const momId = (await get(mother.visit_id)).patient_id;
  assert.notEqual(momId, (await get(selfOrder.visit_id)).patient_id);
  assert.equal(await count("nova_checkout.patient_accounts where patient_id='" + momId + "'"), 0);
  assert.deepEqual(
    (await visible(daughter)).map((r) => r.id),
    [selfReport],
  );
  await db(
    asStaff +
      "update lab_results set value_num=12,status='verified' where visit_id='" +
      mother.visit_id +
      "';",
  );
  const momReport = await publish(await releaseData(mother.visit_id));
  const mine = async () => (await visible(daughter)).map((r) => r.id).sort();
  assert.deepEqual(await mine(), [selfReport, momReport].sort());
  assert.equal((await visible(daughter)).find((r) => r.id === momReport).patient_name, "Mrs. Harshu");
  assert.equal(
    (await history(daughter)).find((v) => v.visit_id === mother.visit_id).results[0].value_num,
    12,
  );
  assert.equal(await direct(daughter), 2);
  assert.equal(await direct(stranger), 0);
  assert.deepEqual(await history(stranger), []);
  assert.equal(await count("nova_checkout.profile_links"), beforeDelivery);
  assert.equal(await db("select full_name from patient_details where owner_id='" + daughter + "'"), "Varshu");
  await assert.rejects(
    db(asUser(daughter) + "select * from nova_checkout.mail_releases"),
    /permission denied/,
  );
  await assert.rejects(
    db(asUser(daughter) + "select * from nova_checkout.order_delivery"),
    /permission denied/,
  );
  await db("update auth.users set email_confirmed_at=null where id='" + daughter + "'");
  assert.equal(await direct(daughter), 0);
  await db("update auth.users set email_confirmed_at=now() where id='" + daughter + "'");
  const replacement = await publish(await releaseData(mother.visit_id));
  assert.deepEqual(await mine(), [selfReport, replacement].sort());
  await db("update reports set revoked_at=now() where id='" + replacement + "'");
  assert.deepEqual(await mine(), [selfReport]);
  await db(
    "update reports set revoked_at=null,expires_at=now()-interval '1 second' where id='" + replacement + "'",
  );
  assert.deepEqual(await mine(), [selfReport]);
  assert.equal((await history(daughter)).length, 1);
  console.log(
    "PASS staff release to shared email without Family or a second proof, separate patients, direct access, results, corrections, revocation and expiry.",
  );

  const emailOnly = await reg({ ...parent, mobile: null });
  const withoutChart = await publish(await releaseData(emailOnly.visit_id));
  assert.deepEqual(await mine(), [selfReport, withoutChart].sort());
  await db(
    asStaff +
      "update lab_visits set email='different@example.invalid' where id='" +
      emailOnly.visit_id +
      "';",
  );
  assert.deepEqual(await mine(), [selfReport]);
  assert.deepEqual(await visible(stranger), []);
  const correctedAddress = await publish(await releaseData(emailOnly.visit_id));
  assert.deepEqual(
    (await visible(stranger)).map((r) => r.id),
    [correctedAddress],
  );
  const typo = await reg({ ...parent, patient_id: momId, email: "different@example.invalid" });
  await db(
    asStaff + "update lab_visits set email='household@example.invalid' where id='" + typo.visit_id + "';",
  );
  const correctedBeforeRelease = await publish(await releaseData(typo.visit_id));
  assert.deepEqual(await mine(), [selfReport, correctedBeforeRelease].sort());
  assert.deepEqual(
    (await visible(stranger)).map((r) => r.id),
    [correctedAddress],
  );
  const otherAccount = randomUUID();
  await db(`update auth.users set email='renamed@example.invalid' where id='${daughter}';
    insert into auth.users(id,email,email_confirmed_at) values('${otherAccount}','household@example.invalid',now());`);
  assert.deepEqual(await mine(), [selfReport, correctedBeforeRelease].sort());
  assert.deepEqual(await visible(otherAccount), []);
  assert.deepEqual(await history(otherAccount), []);
  console.log(
    "PASS email-only orders, address corrections before/after release, no transfer to a recycled address.",
  );

  // Adding a recipient on a walk-in registration must neither hide the
  // recipient's old reports nor unlock the relative's other chart history.
  const oldAccount = randomUUID(),
    ownChart = randomUUID();
  await db(`insert into patients(id,full_name,mobile,email) values
    ('${ownChart}','Varshu','9111111113','past-owner@example.invalid');
    insert into reports(report_number,patient_id,patient_name,patient_mobile,test_name,report_date)
    values ('OLDER-OWN','${ownChart}','Varshu','9111111113','Earlier release',current_date);
    insert into auth.users(id,email,email_confirmed_at) values('${oldAccount}','past-owner@example.invalid',now());`);
  const oldNumbers = async () => (await visible(oldAccount)).map((r) => r.report_number).sort();
  assert.deepEqual(await oldNumbers(), ["OLDER-OWN"]);
  const newParent = await reg({ ...parent, mobile: "9111111115", email: "past-owner@example.invalid" });
  const newChart = (await get(newParent.visit_id)).patient_id;
  await db(
    "insert into reports(report_number,patient_id,patient_name,patient_mobile,test_name,report_date) values ('OLDER-OTHER','" +
      newChart +
      "','Harshu','9111111115','Unaddressed',current_date);",
  );
  assert.deepEqual(await oldNumbers(), ["OLDER-OWN"]);
  const addressed = await releaseData(newParent.visit_id);
  await publish(addressed);
  assert.deepEqual(await oldNumbers(), ["OLDER-OWN", addressed.number].sort());
  assert.equal(
    JSON.parse(await db(asUser(oldAccount) + "select nova_my_profile();")).details.person,
    "Varshu",
  );
  console.log(
    "PASS older personal history and Me retained. A new delivery does not unlock a relative's other reports.",
  );

  // The account owner can request, but never grant themselves, family access.
  const viewer = randomUUID(),
    member = randomUUID(),
    digest = "a".repeat(64);
  await db(`insert into auth.users(id,email,email_confirmed_at) values ('${viewer}','viewer@example.invalid',now());
insert into family_members(id,account_user_id,full_name,relation,date_of_birth,sex,mobile)
values ('${member}','${viewer}','Varshu','parent','1999-01-01','female','9111111111');`);
  const decide = async (op, who = viewer, hash = digest) =>
    JSON.parse(
      await db(
        "set role service_role;select nova_family_decision('" +
          op +
          "'," +
          (who ? "'" + who + "'" : "null") +
          ",'" +
          member +
          "','" +
          hash +
          "')",
      ),
    );
  const status = async (who) => JSON.parse(await db(asUser(who) + "select nova_family_status()"));
  const index = async (who) =>
    JSON.parse(await db(asUser(who) + "select coalesce(json_agg(s),'[]') from nova_report_index() s;"));
  const consentChart = (await get(selfOrder.visit_id)).patient_id;
  const addPdf = async (num, name = "Varshu") =>
    db(`insert into reports(report_number,patient_id,patient_name,patient_mobile,patient_sex,test_name,report_date) values
('${num}','${consentChart}','${name}','9111111111','female','Example',current_date)`);
  await addPdf("BEFORE", "Varshu");
  await addPdf("NOT-THE-SAME", "Different");
  await addPdf("WITHDRAWN");
  await db("update reports set revoked_at=now() where report_number='WITHDRAWN'");
  await assert.rejects(
    db(asUser(viewer) + "select nova_family_decision('approve',null,null,'" + digest + "')"),
    /permission denied/,
  );
  await assert.rejects(
    db(asUser(viewer) + "select * from nova_checkout.family_permissions"),
    /permission denied/,
  );
  await assert.rejects(db("set role anon;select * from nova_report_index()"), /permission denied/);
  assert.equal((await decide("request", stranger)).state, "unavailable");
  assert.deepEqual(await visible(viewer), []);
  assert.equal((await decide("request")).to, "household@example.invalid");
  assert.equal((await decide("request")).state, "limited");
  assert.deepEqual(await status(viewer), { [member]: "pending" });
  assert.deepEqual(await status(stranger), {});
  assert.equal((await decide("review", null)).state, "pending");
  assert.equal((await decide("approve", null, "b".repeat(64))).state, "invalid");
  assert.deepEqual(await visible(viewer), []);
  assert.deepEqual(await history(viewer), []);
  assert.equal((await decide("approve", null)).state, "approved");
  assert.deepEqual(await status(viewer), { [member]: "approved" });
  const shared = await index(viewer);
  assert.equal(shared.length, 2);
  assert(
    shared.every(
      (r) =>
        r.patient_name === "Mrs. Varshu" &&
        r.person_key === shared[0].person_key &&
        r.member_id === member &&
        r.patient_mobile === null,
    ),
  );
  assert.equal((await history(viewer))[0].person_key, shared[0].person_key);
  assert.equal(await db(asUser(viewer) + "select count(*) from public.reports"), "0");
  assert.deepEqual(
    (await visible(stranger)).map((r) => r.id),
    [correctedAddress],
  );
  await addPdf("AFTER", "Miss Varshu");
  assert.equal((await visible(viewer)).length, 3);
  await db(
    "update nova_checkout.family_permissions set requested_at=now()-interval '2 days' where member_id='" +
      member +
      "'",
  );
  assert.equal((await decide("review", null)).state, "approved");
  await decide("remove", stranger);
  assert.equal((await visible(viewer)).length, 3);
  assert.equal((await decide("revoke", null)).state, "removed");
  assert.equal((await decide("approve", null)).state, "invalid");
  assert.deepEqual(await visible(viewer), []);
  assert.deepEqual(await history(viewer), []);
  assert((await visible(daughter)).some((r) => r.id === selfReport));
  const renew = async () => {
    await db("delete from nova_checkout.family_requests");
    assert.equal((await decide("request")).state, "send");
  };
  await renew();
  await db("update nova_checkout.family_permissions set requested_at=now()-interval '16 minutes'");
  assert.equal((await decide("approve", null)).state, "invalid");
  assert.deepEqual(await status(viewer), {});
  await renew();
  await decide("approve", null);
  await db("update family_members set full_name='Someone else' where id='" + member + "'");
  assert.deepEqual(await visible(viewer), []);
  await db("update family_members set full_name='Varshu' where id='" + member + "'");
  assert.equal((await decide("approve", null)).state, "invalid");
  await renew();
  await decide("approve", null);
  await db("update patients set email='correction@example.invalid' where id='" + consentChart + "'");
  assert.deepEqual(await visible(viewer), []);
  await db("update patients set email='household@example.invalid' where id='" + consentChart + "'");
  await renew();
  await decide("approve", null);
  await decide("remove");
  assert.deepEqual(await visible(viewer), []);
  await renew();
  await decide("approve", null);
  await db("delete from family_members where id='" + member + "'");
  assert.deepEqual(await visible(viewer), []);
  console.log(
    "PASS email-only approval, past & future, same chart title variants, no cross-patient results, RLS, expiry, edits and both revocation paths.",
  );
  for (const [sex, years, title] of [
    ["male", 17, "Master"],
    ["male", 18, "Mr."],
    ["female", 17, "Miss"],
    ["female", 18, "Mrs."],
  ]) {
    await db(
      `update patients set gender='${sex}',date_of_birth=((now() at time zone 'Asia/Kolkata')::date-interval '${years} years')::date where id='${consentChart}'`,
    );
    const data = await index(daughter);
    assert.equal(data.find((r) => r.id === selfReport)?.patient_name, title + " Varshu");
  }
  console.log("PASS Master/Miss through age 17 and Mr./Mrs. on the 18th birthday.");

  // Codes must confirm exactly the entered record. No browser role can write a raw row.
  const applicant = randomUUID(),
    guest = randomUUID();
  await db(`insert into auth.users(id,email,email_confirmed_at,phone,phone_confirmed_at) values
 ('${applicant}','self@example.invalid',now(),'+919101010101',now()),
 ('${guest}','guest@example.invalid',now(),null,null);
insert into patients(full_name,mobile,email,date_of_birth,gender) values ('Mr. Sample Contact','9101010102','contact@example.invalid','1988-10-08','male');
insert into patient_details(owner_id,full_name,mobile) values ('${guest}','Untrusted','9101010101');`);
  const checkContact = async (
    op,
    values,
    challenge = randomUUID(),
    emailHash = "a",
    phoneHash = "b",
    who = applicant,
  ) => {
    const arg = (s) => (s ? "'" + s.repeat(64) + "'" : "null");
    return JSON.parse(
      await db(
        `set role service_role;select nova_family_contact('${op}','${who}','${JSON.stringify(values)}','${challenge}',${arg(emailHash)},${arg(phoneHash)});`,
      ),
    );
  };
  const contact = {
    full_name: "Sample Contact",
    relation: "other",
    sex: "male",
    date_of_birth: "1988-10-08",
    mobile: "9101010102",
    email: "contact@example.invalid",
  };
  const codeReset = () => db("delete from nova_checkout.family_codes;");
  const roster = () => count("family_members where account_user_id='" + applicant + "'");
  await assert.rejects(
    db(
      asUser(applicant) +
        "insert into family_members(account_user_id,full_name) values('" +
        applicant +
        "','Blocked')",
    ),
    /permission denied/,
  );
  await assert.rejects(
    db(asUser(applicant) + "update family_members set email='any@example.invalid'"),
    /permission denied/,
  );
  await assert.rejects(
    db(asUser(applicant) + "select nova_family_contact('start',null,'{}',null,null,null)"),
    /permission denied/,
  );
  assert.equal((await checkContact("start", { ...contact, mobile: null, email: null })).state, "invalid");
  assert.equal((await checkContact("start", { ...contact, preferred: "mobile" })).email, null);
  await codeReset();
  const ticket = randomUUID();
  assert.deepEqual(await checkContact("start", contact, ticket), {
    state: "send",
    email: contact.email,
    mobile: null,
  });
  assert.equal(await roster(), 0);
  assert.equal((await checkContact("finish", contact, ticket, "a", null, guest)).state, "expired");
  assert.equal(
    (await checkContact("finish", { ...contact, full_name: "Other" }, ticket, "a", null)).state,
    "expired",
  );
  const firstContact = await checkContact("finish", contact, ticket, "a", null);
  assert.equal(firstContact.state, "saved");
  assert.equal(await roster(), 1);
  assert.deepEqual(await status(applicant), {});
  assert.equal((await checkContact("start", contact)).state, "duplicate");
  await codeReset();
  const fresh = {
    ...contact,
    full_name: "Fresh Contact",
    mobile: "9101010103",
    email: "fresh@example.invalid",
  };
  const freshTicket = randomUUID();
  assert.deepEqual(await checkContact("prepare", fresh), { state: "choose", email: true, mobile: true });
  assert.equal(await count("nova_checkout.family_codes"), 0);
  assert.deepEqual(await checkContact("start", fresh, freshTicket), {
    state: "send",
    mobile: null,
    email: fresh.email,
  });
  assert.equal((await checkContact("start", fresh)).state, "limited");
  const next = { ...fresh, previous: freshTicket };
  assert.equal((await checkContact("next", next)).state, "expired");
  assert.equal((await checkContact("only", fresh, freshTicket)).state, "expired");
  assert.equal((await checkContact("finish", fresh, freshTicket, null, "b")).state, "incorrect");
  assert.equal((await checkContact("finish", fresh, freshTicket, "a", null)).state, "more");
  assert.equal((await checkContact("finish", fresh, freshTicket)).state, "expired");
  assert.equal(
    (await checkContact("only", { ...fresh, mobile: "9101000099" }, freshTicket)).state,
    "expired",
  );
  assert.equal((await checkContact("next", { ...next, mobile: "9101000099" })).state, "expired");
  assert.equal((await checkContact("next", next, randomUUID(), "a", "b", guest)).state, "expired");
  assert.equal(await roster(), 1);
  const secondTicket = randomUUID();
  assert.deepEqual(await checkContact("next", next, secondTicket), {
    state: "send",
    email: null,
    mobile: fresh.mobile,
  });
  assert.equal((await checkContact("next", next)).state, "limited");
  assert.equal((await checkContact("finish", fresh, secondTicket, "a", null)).state, "incorrect");
  const savedFresh = await checkContact("finish", fresh, secondTicket, null, "b");
  assert.equal(savedFresh.state, "saved");
  assert.equal(await roster(), 2);
  assert.equal((await checkContact("only", fresh, freshTicket)).state, "duplicate");
  await codeReset();
  const editFresh = { ...fresh, id: savedFresh.id, mobile: "9101010123" };
  assert.deepEqual(await checkContact("prepare", editFresh), { state: "choose", email: false, mobile: true });
  const editFreshTicket = randomUUID();
  assert.deepEqual(await checkContact("start", editFresh, editFreshTicket), {
    state: "send",
    email: null,
    mobile: editFresh.mobile,
  });
  assert.equal((await checkContact("finish", editFresh, editFreshTicket, null, "b")).state, "saved");
  assert.equal((await checkContact("prepare", { ...editFresh, relation: "parent" })).state, "saved");
  assert.deepEqual(await checkContact("prepare", { ...editFresh, full_name: "Different Person" }), {
    state: "choose",
    email: true,
    mobile: true,
  });
  await codeReset();
  const editContact = { ...contact, id: firstContact.id, email: "changed@example.invalid", mobile: null };
  const editingTicket = randomUUID();
  assert.deepEqual(await checkContact("start", editContact, editingTicket), {
    state: "send",
    email: editContact.email,
    mobile: null,
  });
  assert.equal((await checkContact("finish", editContact, editingTicket, "a", null)).state, "saved");
  assert.equal((await checkContact("finish", editContact, editingTicket, "a", null)).state, "expired");
  assert.equal(await roster(), 2);
  await codeReset();
  const own = {
    ...fresh,
    full_name: "Using My Contacts",
    email: "self@example.invalid",
    mobile: "9101010101",
  };
  const mixed = { ...own, email: "new-contact@example.invalid" };
  assert.deepEqual(await checkContact("prepare", mixed), { state: "choose", email: true, mobile: false });
  assert.deepEqual(await checkContact("prepare", { ...own, mobile: "9101010198" }), {
    state: "choose",
    email: false,
    mobile: true,
  });
  assert.equal((await checkContact("start", { ...mixed, delivery: "mobile" })).state, "expired");
  assert.equal(await count("nova_checkout.family_codes"), 0);
  assert.equal((await checkContact("prepare", own)).state, "saved");
  assert.equal(
    (await checkContact("start", { ...own, email: "guest@example.invalid" }, randomUUID(), "a", "b", guest))
      .mobile,
    own.mobile,
  );
  assert.equal(await roster(), 3);
  const phoneOnly = { ...contact, email: null, mobile: "9101010104", full_name: "Phone Only" };
  const phoneTicket = randomUUID();
  assert.deepEqual(await checkContact("start", phoneOnly, phoneTicket), {
    state: "send",
    mobile: phoneOnly.mobile,
    email: null,
  });
  for (let tries = 1; tries <= 5; tries++)
    assert.equal(
      (await checkContact("finish", phoneOnly, phoneTicket, null, "a")).state,
      tries === 5 ? "expired" : "incorrect",
    );
  assert.equal((await checkContact("finish", phoneOnly, phoneTicket)).state, "expired");
  await codeReset();
  const otpEmailOnly = { ...fresh, mobile: null, full_name: "Email Only" };
  const emailTicket = randomUUID();
  assert.deepEqual(await checkContact("start", otpEmailOnly, emailTicket), {
    state: "send",
    email: fresh.email,
    mobile: null,
  });
  await db("update nova_checkout.family_codes set requested_at=now()-interval '11 minutes'");
  assert.equal((await checkContact("finish", otpEmailOnly, emailTicket)).state, "expired");
  assert.equal(await roster(), 3);
  console.log(
    "PASS matching lab contacts, sequential codes, single channel, trusted self exception, editable phone rejected, replay, expiry, throttle, raw writes blocked.",
  );
  // Missing DOB is permitted for booking, even when the chart includes it.
  // A conflicting DOB/sex, ambiguous pair or changed contact still needs both proofs.
  await codeReset();
  await db("delete from family_members where account_user_id='" + applicant + "'");
  await assert.rejects(
    db(asUser(applicant) + "select nova_checkout.family_booking_pair('A','B','C',null,null)"),
    /permission denied/,
  );
  const blank = { ...contact, date_of_birth: null, sex: null };
  const choose = { state: "choose", email: true, mobile: true };
  const proveOne = async (value, expected = "more") => {
    await codeReset();
    const id = randomUUID();
    const isMobile = value.preferred === "mobile";
    assert.deepEqual(await checkContact("prepare", value), choose);
    assert.deepEqual(await checkContact("start", value, id), {
      state: "send",
      email: isMobile ? null : value.email,
      mobile: isMobile ? value.mobile : null,
    });
    const answer = await checkContact("finish", value, id, isMobile ? null : "a", isMobile ? "b" : null);
    assert.equal(answer.state, expected);
    return { id, saved: answer.id };
  };
  for (const preferred of ["email", "mobile"]) {
    const details = { ...blank, preferred };
    const result = await proveOne(details, "saved");
    assert.equal(
      await count("family_members where email='contact@example.invalid' and mobile='9101010102'"),
      1,
    );
    assert.equal(await count("nova_checkout.family_source('" + applicant + "','" + result.saved + "')"), 0);
    assert.deepEqual(await status(applicant), {});
    assert.equal(
      (await checkContact("prepare", { ...details, id: result.saved, date_of_birth: contact.date_of_birth }))
        .state,
      "saved",
    );
    await db("delete from family_members where account_user_id='" + applicant + "'");
  }
  const switchEmail = randomUUID(),
    switchPhone = randomUUID();
  await codeReset();
  assert.equal(
    (await checkContact("start", { ...blank, delivery: "email" }, switchEmail)).email,
    contact.email,
  );
  assert.equal(
    (await checkContact("start", { ...blank, delivery: "mobile" }, switchPhone)).mobile,
    contact.mobile,
  );
  assert.equal((await checkContact("finish", blank, switchEmail)).state, "expired");
  await db("update patients set mobile='9101010199' where email='contact@example.invalid'");
  assert.equal((await checkContact("finish", blank, switchPhone)).state, "more");
  await db("update patients set mobile='9101010102' where email='contact@example.invalid'");
  await proveOne({ ...contact, date_of_birth: "1988-10-09" });
  await proveOne({ ...contact, sex: "female" });
  await proveOne({ ...contact, full_name: "Other Contact" });
  const changedMobile = { ...blank, mobile: "9101010188" };
  const changedEmail = { ...blank, email: "unused@example.invalid", preferred: "mobile" };
  const { id: proof } = await proveOne(changedMobile);
  assert.equal(await roster(), 0);
  const failedTicket = randomUUID();
  assert.equal(
    (await checkContact("next", { ...changedMobile, previous: proof }, failedTicket)).mobile,
    changedMobile.mobile,
  );
  await checkContact("failed", changedMobile, failedTicket);
  assert.equal((await checkContact("finish", changedMobile, failedTicket)).state, "expired");
  assert.equal((await checkContact("only", changedMobile, proof)).state, "saved");
  assert.equal(await count("family_members where mobile is null and email='contact@example.invalid'"), 1);
  await db("delete from family_members where account_user_id='" + applicant + "'");
  assert.equal((await checkContact("only", changedMobile, proof)).state, "expired");
  const { id: reverse } = await proveOne(changedEmail);
  assert.equal((await checkContact("only", changedEmail, reverse)).state, "saved");
  assert.equal(await count("family_members where email is null and mobile='9101010102'"), 1);
  await db("delete from family_members where account_user_id='" + applicant + "'");
  const late = await proveOne(changedMobile);
  await db("update nova_checkout.family_codes set verified_at=now()-interval '21 minutes'");
  assert.equal((await checkContact("next", { ...changedMobile, previous: late.id })).state, "expired");
  assert.equal((await checkContact("only", changedMobile, late.id)).state, "expired");
  await db(
    "insert into patients(full_name,mobile,email,date_of_birth,gender) values ('Sample Contact','9101010102','contact@example.invalid','1999-01-01','male')",
  );
  await proveOne(blank);
  assert.equal(await roster(), 0);
  assert.deepEqual(await status(applicant), {});
  assert.equal(await count("patients where mobile='9101010102' and email='contact@example.invalid'"), 2);
  console.log(
    "PASS blank birth date, both directions, changed contact, conflicting details, failure recovery, single-contact save, member-scoped proof, ambiguous pairs, no staff or report changes.",
  );
  // Codes issued for bookings never retroactively authorize a patient record change.
  const motherId = randomUUID(),
    separateId = randomUUID(),
    oldMobile = "9111020304",
    sharedMobile = "9111020305";
  const profile = {
    full_name: "Demo Parent",
    relation: "parent",
    email: "unique-parent@example.invalid",
    sex: "female",
    date_of_birth: "1965-01-02",
    mobile: oldMobile,
  };
  await db(`insert into patients(id,full_name,email,mobile,normalized_mobile,gender,date_of_birth)
    values ('${motherId}','Mrs. Demo Parent','${profile.email}','${oldMobile}','${oldMobile}','female','1965-01-02'),
    ('${separateId}','Different Person','separate@example.invalid','${sharedMobile}','${sharedMobile}','male','1975-01-02');
    insert into reports(patient_id,report_number,patient_name,patient_mobile,patient_sex,test_name,report_date)
      values ('${motherId}','PAST-ONE','Demo Parent','${oldMobile}','female','Example',current_date),
             ('${separateId}','UNRELATED','Different Person','${sharedMobile}','male','Example',current_date);`);
  const currentMobile = () => db("select mobile from patients where id='" + motherId + "'");
  const wipeFamily = async () => {
    await codeReset();
    await db("delete from family_members where account_user_id='" + applicant + "'");
  };
  const dual = {
    ...profile,
    mobile: sharedMobile,
    authorization: { purpose: "both", consent_ticket: "6".repeat(64) },
    delivery: "email",
  };
  const bothProofs = async (form, beforeSecond = async () => {}) => {
    await wipeFamily();
    const a = randomUUID(),
      b = randomUUID();
    const started = await checkContact("start", form, a);
    assert.equal(started.email, form.email);
    assert.equal((await checkContact("finish", form, a, "a", null)).state, "more");
    assert.equal(await roster(), 0);
    assert.equal(
      (await checkContact("next", { ...form, previous: a, delivery: "mobile" }, b)).mobile,
      form.mobile,
    );
    await beforeSecond();
    return checkContact("finish", form, b, null, "b");
  };
  const reportOnly = { ...profile, authorization: { purpose: "reports", consent_ticket: "7".repeat(64) } };
  await wipeFamily();
  const oldId = randomUUID();
  await checkContact("start", profile, oldId);
  assert.equal((await checkContact("finish", reportOnly, oldId)).state, "expired");
  assert.equal((await checkContact("finish", profile, oldId)).reports_shared, false);
  assert.deepEqual(await status(applicant), {});
  await wipeFamily();
  const consentId = randomUUID();
  assert.equal((await checkContact("start", reportOnly, consentId)).requester, "self@example.invalid");
  const singleGrant = await checkContact("finish", reportOnly, consentId, "a", null);
  assert.equal(singleGrant.reports_shared, true);
  assert.equal(singleGrant.mobile_updated, false);
  assert.equal((await index(applicant)).length, 1);
  assert.equal((await decide("revoke", null, "7".repeat(64))).state, "removed");
  assert.deepEqual(await index(applicant), []);
  const totalPatients = await count("patients");
  const unchanged = await bothProofs({ ...dual, authorization: { purpose: "booking" } });
  assert.equal(unchanged.mobile_updated, false);
  assert.equal(unchanged.reports_shared, false);
  for (const changes of [
    { date_of_birth: null },
    { date_of_birth: "1966-01-02" },
    { sex: "male" },
    { full_name: "Someone Else" },
    { email: "unknown@example.invalid" },
  ]) {
    const refused = await bothProofs({ ...dual, ...changes });
    assert.equal(refused.mobile_updated, false);
    assert.equal(refused.reports_shared, false);
    assert.equal(await currentMobile(), oldMobile);
  }
  const conflict = await bothProofs(dual, () =>
    db("update patients set mobile='9111020398' where id='" + motherId + "'"),
  );
  assert.equal(conflict.state, "expired");
  assert.equal(await roster(), 0);
  await db("update patients set mobile='" + oldMobile + "' where id='" + motherId + "'");
  const duplicateId = randomUUID();
  await db(
    "insert into patients(id,full_name,email,mobile) values('" +
      duplicateId +
      "','Another Parent','" +
      profile.email +
      "','9111020388')",
  );
  const ambiguousUpdate = await bothProofs(dual);
  assert.equal(ambiguousUpdate.mobile_updated, false);
  assert.equal(ambiguousUpdate.reports_shared, false);
  await db("delete from patients where id='" + duplicateId + "'");
  assert.equal(await count("nova_checkout.family_mobile_changes"), 0);
  const approvedUpdate = await bothProofs(dual);
  assert.equal(approvedUpdate.mobile_updated, true);
  assert.equal(approvedUpdate.reports_shared, true);
  assert.equal(await currentMobile(), sharedMobile);
  assert.equal(await count("patients where mobile='" + sharedMobile + "' and normalized_mobile=mobile"), 2);
  assert.equal(await count("patients"), totalPatients);
  assert.equal(await count("nova_checkout.family_mobile_changes where patient_id='" + motherId + "'"), 1);
  assert.equal(
    await count("reports where patient_id='" + motherId + "' and patient_mobile='" + oldMobile + "'"),
    1,
  );
  await assert.rejects(
    db(asUser(applicant) + "select * from nova_checkout.family_mobile_changes"),
    /permission denied/,
  );
  const nextOrder = {
    ...order,
    online_profile_id: null,
    patient_name: profile.full_name,
    mobile: sharedMobile,
    email: profile.email,
    date_of_birth: profile.date_of_birth,
  };
  const kept = await reg(nextOrder);
  assert.equal((await get(kept.visit_id)).patient_id, motherId);
  await assert.rejects(reg({ ...nextOrder, mobile: oldMobile }), /NOVA_PROFILE_CHANGED/);
  assert.equal(await count("patients"), totalPatients);
  await publish(await releaseData(kept.visit_id));
  const granted = await index(applicant);
  assert.equal(granted.length, 2);
  assert(granted.every((r) => r.member_id === approvedUpdate.id && r.patient_name.includes("Demo Parent")));
  assert.equal((await decide("revoke", null, "6".repeat(64))).state, "removed");
  assert.deepEqual(await index(applicant), []);
  const unused = await bothProofs({
    ...dual,
    date_of_birth: null,
    mobile: "9111020306",
    authorization: { purpose: "mobile" },
  });
  assert.equal(unused.mobile_updated, true);
  assert.equal(unused.reports_shared, false);
  assert.equal(await count("patients where id='" + separateId + "' and mobile='" + sharedMobile + "'"), 1);
  assert.equal(await count("patients"), totalPatients);
  console.log(
    "PASS single email consent, revocation, dual-proof mobile sync, shared number + DOB, ambiguous email, stale chart, untouched reports, repeat order on original chart and family isolation.",
  );
} catch (e) {
  console.error(e.message.slice(0, 520));
  process.exitCode = 1;
} finally {
  docker("stop", container);
}
