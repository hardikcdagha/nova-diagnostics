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
const A = randomUUID(),
  B = randomUUID(),
  guest = randomUUID();
const auth = (id) => "set role authenticated;set mock.uid='" + id + "';";
const payload = (owner, visit = "lab") =>
  JSON.stringify({
    owner,
    consent: true,
    full_name: "Test visitor",
    patient_age: 27,
    patient_sex: "other",
    mobile: "9000000000",
    visit_mode: visit,
    contact_email: "test@example.invalid",
    report_email: "",
    area_location: "Vashi",
    full_address: "Synthetic address",
    pincode: "400703",
    preferred_time_slot: "9:30 to 10:30 am",
    items: [
      { code: "CBC", price_inr: 200 },
      { code: "THYROID", price_inr: 550 },
    ],
  });
const day = "((now() at time zone 'Asia/Kolkata')::date+1)";
const keyA = randomUUID(),
  keyB = randomUUID(),
  lab = randomUUID(),
  home = randomUUID(),
  alt = randomUUID();
const submit = (id, key, window = lab, body = payload(id)) =>
  auth(id) +
  "select nova_appointment('submit','" +
  key +
  "','" +
  window +
  "','" +
  body +
  "'::jsonb||jsonb_build_object('preferred_date'," +
  day +
  "));";
const change = (id, key, action, slot = null) =>
  auth(id) +
  "select nova_appointment('" +
  action +
  "','" +
  key +
  "'," +
  (slot ? "'" + slot + "'" : "null") +
  ");";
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
  const fixture = readFileSync("scripts/check-online-booking.sql", "utf8")
    .split("create role anon;")[1]
    .split("insert into public.lab_tests")[0];
  await db(`create role anon;${fixture}
 create table auth.users(id uuid primary key);
 insert into auth.users values ('${A}'),('${B}');
 create function public.is_staff_or_admin() returns boolean language sql as $$select current_setting('mock.staff',true)='yes'$$;
 insert into public.lab_tests(code,name,price_inr) values('CBC','CBC',200),('THYROID','Thyroid Profile',550);
 ${migration("_online_test_booking")}

 create table public.prescription_requests(id uuid primary key);
 create table public.contact_enquiries(id uuid primary key,inquiry_type text);
 grant insert on public.contact_enquiries,public.prescription_requests to authenticated,anon;
 create table public.lab_invoices(id uuid primary key,visit_id uuid,total_inr numeric,bill_to text);
 create table public.lab_payments(invoice_id uuid,amount_inr numeric);

 ${migration("_patient_checkout")}
 set role authenticated;set mock.staff='yes';
 insert into booking_windows(id,service,day,window_label,capacity,pincodes,test_codes,collector,cutoff_minutes)
 values ('${lab}','lab',${day},'9:30 to 10:30 am',1,'{}','{CBC,THYROID}',null,90),
 ('${alt}','lab',${day}+1,'9:30 to 10:30 am',1,'{}','{CBC,THYROID}',null,90),
 ('${home}','home',${day},'9:30 to 10:30 am',1,'{400703}','{CBC,THYROID}','Demo',90);`);
  const draft = JSON.stringify({
    owner: A,
    selected: ["cbc"],
    prices: { cbc: 200 },
    draft: { person: "me", step: 1 },
  });
  await db(
    auth(A) +
      `insert into patient_details(full_name,birth_date,sex,mobile) values ('Person A','2000-01-01','other','9000000000');
 insert into patient_addresses(label,house,building,locality,pincode) values ('Test','A','B','C','400703');
 select nova_cart('${guest}',0,'${draft}');`,
  );
  assert.equal(await db(auth(A) + `select nova_cart('${guest}')#>>'{data,draft,step}'`), "1");
  assert.equal(
    await db(
      auth(B) +
        `select count(*) from patient_details;select count(*) from patient_addresses;select count(*) from booking_windows;select nova_cart('${guest}')->>'version'`,
    ),
    "0\n0\n0\n0",
  );
  await assert.rejects(db(auth(A) + `select nova_cart('${guest}',0,'${draft}')`), /DRAFT_CHANGED/);
  await assert.rejects(db(auth(B) + `select nova_cart('${guest}',0,'${draft}')`), /DRAFT_CHANGED/);
  const guestData = JSON.parse(
    await db(
      `set role anon;select nova_cart('${guest}',0,'${draft.replace(A, "").replace('"owner":""', '"owner":null')}')`,
    ),
  ).data;
  assert.deepEqual(guestData, { selected: ["cbc"], prices: { cbc: 200 } });
  assert.equal(
    await db(
      "set role anon;select nova_windows('home','400705','{CBC}');select nova_windows('lab','','{TSH}')",
    ),
    "[]\n[]",
  );
  await assert.rejects(db(submit(A, keyA, lab, payload(A).replace("200", "201"))), /BOOKING_PRICE_CHANGED/);
  await assert.rejects(
    db(submit(A, keyA, lab, payload(A).replace('"code":"CBC"', '"slug":"full-body-checkup"'))),
    /Check sign-in/,
  );
  const race = await Promise.allSettled([db(submit(A, keyA)), db(submit(B, keyB))]);
  const win = race.find((r) => r.status === "fulfilled");
  assert.equal(
    race.filter((r) => r.status === "fulfilled").length,
    1,
    JSON.stringify(race.map((r) => r.reason?.message)),
  );
  assert.match(race.find((r) => r.status === "rejected").reason.message, /WINDOW_TAKEN/);
  const [id, key, loser] = win === race[0] ? [A, keyA, B] : [B, keyB, A];
  const receipt = JSON.parse(win.value);
  assert.equal(receipt.total, 712.5);
  assert.equal(receipt.status, "Confirmed");
  assert.equal(JSON.parse(await db(submit(id, key))).reference, receipt.reference);
  assert.equal(JSON.parse(await db(change(id, key, "check"))).reference, receipt.reference);
  await assert.rejects(db(change(loser, key, "cancel")), /Unavailable/);
  assert.equal(await db("select count(*) from home_collection_requests"), "1");
  await assert.rejects(db(change(id, key, "reschedule", home)), /WINDOW_TAKEN/);
  assert.equal(await db("select window_id from home_collection_requests"), lab);
  await db(change(id, key, "reschedule", alt));
  assert.equal(await db("select window_id from home_collection_requests"), alt);
  await db(change(id, key, "cancel"));
  assert.equal(
    await db("set role anon;select jsonb_array_length(nova_windows('lab','','{CBC,THYROID}'))"),
    "2",
  );
  const idHome = randomUUID();
  const bookHome = JSON.parse(await db(submit(A, idHome, home, payload(A, "home"))));
  assert.equal(bookHome.total, 750);
  assert.equal(
    await db("select assigned_collector from home_collection_requests where id='" + idHome + "'"),
    "Demo",
  );
  await db("update home_collection_requests set change_before=now() where id='" + idHome + "'");
  await assert.rejects(db(change(A, idHome, "cancel")), /CHANGE_CLOSED/);
  const register = "insert into lab_visits(home_collection_id,sample_source) values('" + idHome + "','home')";
  await db(register);
  await assert.rejects(db(register), /Already registered/);
  assert.equal(
    await db("select status from home_collection_requests where id='" + idHome + "'"),
    "Sample Collected",
  );
  const quote = randomUUID();
  await db(auth(A) + `insert into prescription_requests values('${quote}');`);
  assert.equal(await db(auth(B) + "select count(*) from booking_reviews"), "0");
  await assert.rejects(db(auth(B) + `select nova_review('${quote}','{CBC}','Test message');`), /Unavailable/);
  const proposal = await db(
    auth(B) + `set mock.staff='yes'; select nova_review('${quote}','{CBC}','Test message');`,
  );
  await assert.rejects(
    db(auth(B) + `select nova_review('${quote}',approved=>'${proposal}')`),
    /latest quote/,
  );
  assert.equal(await db(auth(A) + `select nova_review('${quote}',approved=>'${proposal}')`), proposal);
  const invoice = randomUUID();
  await db(`insert into lab_invoices select '${invoice}',id,750,'patient' from lab_visits;
 insert into lab_payments values ('${invoice}',750);`);
  assert.equal(await db(auth(A) + "select total-paid from nova_payments()"), "0");
  assert.equal(await db(auth(B) + "select count(*) from nova_payments()"), "0");
  console.log("PASS staff proposal, patient acceptance and private payment status.");
  console.log(
    "PASS account isolation, guest privacy, conflicts, prices, eligibility, capacity race, retry recovery, replacement, cancellation, cutoff, home assignment and one lab order.",
  );
  // Fresh calendar in the disposable server. No real bookings or messages.
  await db(
    "truncate booking_windows, home_collection_requests cascade; begin;" +
      migration("_weekly_booking_hours") +
      "commit;",
  );
  const staffDay = async (extra = "") =>
    JSON.parse(await db(auth(B) + "set mock.staff='yes';select nova_staff_day(" + day + extra + ");"));
  const available = async (mode, slot) =>
    JSON.parse(await db("set role anon;select nova_windows('" + mode + "','400703','{CBC}');")).some(
      (s) => s.id === slot,
    );
  assert.equal(
    await db(
      "select count(*) from booking_windows;select count(*) from booking_windows where service='lab';select count(*) from booking_windows where extract(isodow from day)=7;",
    ),
    "445\n356\n25",
  );
  assert.equal(
    await db(
      "select count(*) from booking_windows where window_label='9:45 pm to 10:00 pm';select count(*) from booking_windows where window_label='11:45 am to 12:00 pm';select count(*) from booking_windows where window_label='12:00 pm to 1:00 pm';",
    ),
    "6\n7\n7",
  );
  await assert.rejects(db(auth(A) + "select nova_staff_day(" + day + ");"), /Unavailable/);
  await assert.rejects(db("set role anon;select nova_staff_day(" + day + ");"), /permission denied/);
  const calendar = await staffDay();
  const first = calendar.find((w) => w.label === "8:00 am to 8:15 am");
  const second = calendar.find((w) => w.label === "8:15 am to 8:30 am");
  const field = calendar.find((w) => w.label === "8:00 am to 9:00 am");
  const reserve = (slot, key = randomUUID()) =>
    db(submit(A, key, slot.id, payload(A, slot.service).replace("9:30 to 10:30 am", slot.label)));
  const keys = [randomUUID(), randomUUID(), randomUUID()];
  const outcomes = await Promise.allSettled(keys.map((k) => reserve(first, k)));
  const booked = keys.filter((k, i) => outcomes[i].status === "fulfilled");
  assert.equal(booked.length, 2, JSON.stringify(outcomes.map((o) => String(o.reason))));
  assert.match(String(outcomes.find((o) => o.status === "rejected").reason), /WINDOW_TAKEN/);
  assert.equal(await available("lab", first.id), false);
  assert.equal(await available("home", field.id), true);
  assert.deepEqual(
    Object.values((await staffDay()).find((w) => w.id === first.id).booked).sort(),
    booked.sort(),
  );
  await assert.rejects(staffDay(",'" + first.id + "',1,true"), /WINDOW_TAKEN/);
  await db(change(A, booked[0], "reschedule", second.id));
  assert.equal(await available("lab", first.id), true);
  await db(change(A, booked[1], "cancel"));
  assert.deepEqual((await staffDay()).find((w) => w.id === first.id).booked, {});
  const block = (n, state) => staffDay(",'" + field.id + "'," + n + "," + state);
  await block(1, true);
  await block(2, true);
  assert.equal(await available("home", field.id), false);
  await assert.rejects(reserve(field), /WINDOW_TAKEN/);
  await block(2, false);
  await reserve(field);
  assert.equal(
    await db("select assigned_collector from home_collection_requests where window_id='" + field.id + "'"),
    "Collector 2",
  );
  assert.equal(await available("home", field.id), false);
  await block(1, false);
  assert.equal(await available("home", field.id), true);
  await reserve(field);
  assert.equal(await available("home", field.id), false);
  await db("delete from booking_windows where day=" + day + "+5;");
  await staffDay();
  assert.equal(await db("select count(*) from booking_windows"), "445");
  assert.equal(await available("home", field.id), false);
  console.log(
    "PASS weekly IST schedule, noon, Sunday, roll-forward, isolated teams, simultaneous claims, blocks, staff privacy, moves and cancellations.",
  );
  // Synthetic clinical and Auth rows in this isolated database only.
  const C = randomUUID(),
    D = randomUUID(),
    patient = randomUUID(),
    report = randomUUID(),
    visit = randomUUID();
  await db(`alter table auth.users add column email text,add column phone text,add column phone_confirmed_at timestamptz,add column email_confirmed_at timestamptz,add column deleted_at timestamptz,add column banned_until timestamptz;
create table public.patients(id uuid primary key default gen_random_uuid(),full_name text,mobile text,email text,gender text,age int,date_of_birth date,created_at timestamptz default now(),updated_at timestamptz,last_seen_at timestamptz);
create table public.reports(id uuid primary key default gen_random_uuid(),patient_id uuid,patient_name text,patient_email text,patient_mobile text,patient_age smallint,patient_dob date,patient_sex text,patient_address text,report_number text,report_date date,created_at timestamptz default now(),revoked_at timestamptz,expires_at timestamptz,status text default 'ready');
alter table public.lab_visits add column patient_id uuid,add column patient_name text,add column mobile text,add column email text,add column age_years smallint,add column date_of_birth date,add column sex text,add column visit_date date,add column address text,add column report_id uuid;

    begin; ${migration("_verified_profile_autofill")} commit;
    insert into auth.users(id,email,email_confirmed_at) values ('${C}','me@example.invalid',now()),('${D}','other@example.invalid',null);
    insert into public.patients(id,full_name,email,mobile,gender,date_of_birth) values('${patient}','Parent','me@example.invalid','9000000000','male','1985-02-01');
    insert into reports(id,patient_id,patient_name,patient_email,patient_mobile,report_number,patient_sex) values('${report}','${patient}','Child','ME@example.invalid','9000000000','NOVA-TEST-1','female');
    insert into lab_visits(id,patient_id,patient_name,report_id,email,mobile,sex,status,date_of_birth,address) values('${visit}','${patient}','Child','${report}','me@example.invalid','9000000000','female','published','2009-06-17','Example Street');`);
  const check = async (id, args = "") =>
    JSON.parse(await db(auth(id) + "select nova_my_profile(" + args + ");"));
  const receiptProof = "'receipt','NOVA-TEST-1','+91 90000 00000'";
  const issue = "select nova_issue_profile_code('record','" + patient + "','other@example.invalid','Parent')";
  const asStaff = auth(B) + "set mock.staff='yes';";
  await assert.rejects(db("set role anon;select nova_my_profile()"), /permission denied/);
  await assert.rejects(db(auth(C) + issue), /Unavailable/);
  await assert.rejects(db(auth(C) + "select * from nova_checkout.profile_links"), /permission denied/);
  await assert.rejects(
    db(auth(C) + "select nova_checkout.profile_source('record','" + patient + "')"),
    /permission denied/,
  );
  assert.equal((await check(D, receiptProof)).state, "unverified");
  assert.equal((await check(C)).state, "unlinked");
  assert.equal((await check(C, "'receipt','NOVA-TEST-1','9000000001'")).state, "unmatched");
  const linked = await check(C, receiptProof);
  assert.equal(linked.state, "linked");
  assert.equal(linked.details.dob, "2009-06-17");
  assert.equal(linked.details.sex, "female");
  assert.equal(linked.details.person, "Child");
  assert.equal(linked.details.address, "Example Street");
  assert.equal(linked.details.mail, undefined);
  assert.deepEqual(await check(C), linked);
  await db("update public.reports set revoked_at=now() where id='" + report + "';");
  assert.equal((await check(C)).state, "reverify");
  assert.equal((await check(C, receiptProof)).state, "unmatched");
  await check(C, "'disconnect'");
  await db("update auth.users set email_confirmed_at=now() where id='" + D + "';");
  assert.equal((await check(D, receiptProof)).state, "unmatched");
  const expired = await db(asStaff + issue);
  await db("update nova_checkout.profile_codes set expires_at=now()");
  assert.equal((await check(D, "'staff','" + expired + "'")).state, "unmatched");
  const pin = await db(asStaff + issue);
  assert.equal((await check(C, "'staff','" + pin + "'")).state, "unmatched");
  assert.equal((await check(D, "'staff','" + pin + "'")).details.person, "Parent");
  assert.equal((await check(D)).details.dob, "1985-02-01");
  await db("update auth.users set email='changed@example.invalid' where id='" + D + "';");
  assert.equal((await check(D)).state, "reverify");
  await check(D, "'disconnect'");
  await db("update auth.users set email='other@example.invalid' where id='" + D + "';");
  assert.equal((await check(D, "'staff','" + pin + "'")).state, "unmatched");
  for (let i = 0; i < 4; i++) await check(D, "'staff','INVALID'");
  assert.equal((await check(D, "'staff','INVALID'")).state, "limited");
  await db(`update auth.users set phone='919000000000',phone_confirmed_at=now() where id='${C}';
   delete from nova_checkout.profile_attempts where owner_id='${C}';`);
  assert.equal((await check(C)).state, "unlinked");
  await db(
    "delete from public.lab_visits where id='" + visit + "';delete from reports where id='" + report + "';",
  );
  assert.equal((await check(C)).details.person, "Parent");
  await check(C, "'disconnect'");
  assert.equal((await check(C)).state, "unlinked");
  console.log(
    "PASS verified contacts, shared families, scoped receipt, staff code, expiry, wrong owner, replay, opt-out, revocation and attempt limits.",
  );
  await db(`alter table auth.users add column created_at timestamptz default now();alter table lab_visits add column created_at timestamptz default now();
    begin; ${migration("_verified_email_directory")} commit;`);
  const E = randomUUID(),
    F = randomUUID(),
    entry = randomUUID(),
    order = randomUUID();
  await db(`insert into auth.users(id,email,email_confirmed_at) values
    ('${E}','test-person@example.invalid',now()),('${F}','new-user@example.invalid',null);
    insert into patients(id,full_name,mobile,email,gender,date_of_birth) values
    ('${entry}','Mr. Example User','9000000002',' Test-Person@example.invalid ','male','1995-04-01');`);
  const auto = await check(E);
  assert.equal(auto.method, "email");
  assert.equal(auto.details.phone, "9000000002");
  assert.equal(auto.details.dob, "1995-04-01");
  assert.equal(auto.details.sex, "male");
  assert.equal(auto.details.person, "Mr. Example User");
  assert.equal((await check(C)).state, "disconnected");
  assert.equal((await check(C, "'resume'")).state, "linked");
  await db(`insert into lab_visits(id,patient_name,mobile,email,visit_date,address,status) values
     ('${order}','Example User','+91-9000000002','test-person@example.invalid',current_date,'Example Street','registered');
     insert into reports(patient_name,patient_mobile,patient_email,patient_sex,report_number)
     values('Example User','9000000002','test-person@example.invalid','male','NOVA-EXAMPLE');`);
  assert.equal((await check(E)).details.address, "Example Street");
  await db("update lab_visits set patient_name='Someone Else' where id='" + order + "';");
  assert.deepEqual(await check(E), { state: "ambiguous" });
  assert.equal((await check(E, "'receipt','NOVA-EXAMPLE','9000000002'")).state, "linked");
  assert.equal((await check(E)).details.address, null);
  await check(E, "'disconnect'");
  await db(
    "update lab_visits set patient_name='Example User',date_of_birth='1995-04-02' where id='" + order + "';",
  );
  assert.deepEqual(await check(E, "'resume'"), { state: "ambiguous" });
  await db("update lab_visits set status='cancelled' where id='" + order + "';");
  assert.equal((await check(E)).method, "email");
  await db("update auth.users set email_confirmed_at=null where id='" + E + "';");
  assert.deepEqual(await check(E), { state: "unverified" });
  await db(
    auth(F) +
      "insert into patient_details(full_name,mobile,birth_date,sex) values('Varshu','9000000003','2000-01-01','female');insert into patient_addresses(label,house,building,locality,pincode) values('Home','21','Example','Sector','400703');",
  );
  const directory = async (term) => JSON.parse(await db(asStaff + "select nova_directory('" + term + "')"));
  await assert.rejects(db("set role anon;select nova_directory('Varshu')"), /permission denied/);
  await assert.rejects(db(auth(E) + "select nova_directory('', '" + F + "')"), /Unavailable/);
  await assert.rejects(
    db(auth(F) + "select nova_checkout.email_defaults('test-person@example.invalid','" + E + "')"),
    /permission denied/,
  );
  assert.deepEqual(await directory("varsh"), []);
  await db("update auth.users set email_confirmed_at=now() where id='" + F + "'");
  const [suggestion] = await directory("vArSh");
  assert.equal(suggestion.full_name, "Varshu");
  assert.equal(suggestion.email, "new-user@example.invalid");
  assert.equal(suggestion.mobile, "9000000003");
  assert.equal(suggestion.gender, "female");
  assert.equal(suggestion.address, "21, Example, Sector, 400703");
  assert(suggestion.age >= 25);
  assert.deepEqual(await directory("9000000003"), [suggestion]);
  assert.deepEqual(await directory(""), []);
  await db(auth(F) + "update patient_details set birth_date=null,age_years=31 where owner_id='" + F + "'");
  assert.equal((await directory("varsh"))[0].age, 31);
  assert.equal(await db("select count(*) from patients where full_name='Varshu'"), "0");
  assert.deepEqual(await check(F), { state: "unlinked" });
  await db(
    "insert into lab_visits(patient_name,email,age_years,sex,status) values('Varshu','new-user@example.invalid',31,'female','registered')",
  );
  assert.equal((await check(F)).details.years, 31);
  console.log(
    "PASS verified email, repeated visits, conflict fallback, opt-out, both creation orders, staff search, profile updates and access control.",
  );
} finally {
  docker("rm", "-f", container);
}
