#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
name=$(docker run --network none --rm -e POSTGRES_HOST_AUTH_METHOD=trust -d postgres:16-alpine)
trap 'docker rm -fv "$name" >/dev/null' EXIT
until docker exec "$name" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1;do sleep .25;done
run_sql(){ docker exec -i "$name" psql -1 -qX -U postgres -v ON_ERROR_STOP=1 < "$1"; }
for f in crm/tests/integration/base.sql supabase/migrations/*.sql crm/tests/integration/seed.sql;do
 if [[ "$f" == *online_test_booking* ]]; then run_sql crm/tests/integration/catalogue.sql; fi
 if [[ "$f" == *crm_campaign_clock* || "$f" == *crm_receipt_clock* ]]; then continue; fi
 run_sql "$f"
done
for f in crm/tests/integration/{roundtrip,campaigns,email,status,retries,receipts}.sql;do
 docker exec -i "$name" psql -qX -U postgres -v ON_ERROR_STOP=1 < "$f"
 echo "$f passed"
done
# Race two independent dispatch transactions against the same synthetic sender.
sql(){ docker exec -i "$name" psql -qXAt -U postgres -v ON_ERROR_STOP=1 "$@"; }
sql <<'SQL'
set request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001"}';
update crm_messaging.config set whatsapp=true,email=true,checked=now() where singleton;
insert into patients(full_name,mobile) values ('Concurrent A','9999999981'),('Concurrent B','9999999982');
insert into crm_records(workspace,title,kind,related,stage,details)
 select 'nova',full_name,'consents','patients:'||id,'Granted',jsonb_build_object('Phone',mobile,'Evidence','fixture','Channel','WhatsApp','Purpose','Marketing')
 from patients where full_name like 'Concurrent %';
select count(crm_patient_campaign('schedule',jsonb_build_object('id',gen_random_uuid(),'channel','WhatsApp','purpose','Marketing','body','Offer','subject','Test','audience',jsonb_build_array(jsonb_build_object('id',id,'destination','91'||mobile)))))
 from patients where full_name like 'Concurrent %';
SQL
claim="select crm_dispatch('claim',jsonb_build_object('secret',secret))->>'channel' from crm_messaging.config"
sql -c "begin; $claim; select pg_sleep(1); commit;" >/dev/null &
first=$!
sql -c "$claim" >/dev/null
wait "$first"
test "$(sql -c "select count(*) from crm_messaging.delivery where state='sending'")" = 1
test "$(sql -c "select count(*) from crm_messaging.delivery where state='pending'")" = 1
echo 'Concurrent WhatsApp claims passed'
sql <<'SQL'
set request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001"}';
update patients set email=id::text||'@example.invalid' where full_name like 'Concurrent %';
insert into crm_records(workspace,title,kind,related,stage,details)
 select 'nova',full_name,'consents','patients:'||id,'Granted',jsonb_build_object('Email',email,'Evidence','fixture','Channel','Email','Purpose','Marketing')
 from patients where full_name like 'Concurrent %';
select count(crm_patient_campaign('schedule',jsonb_build_object('id',gen_random_uuid(),'channel','Email','purpose','Marketing','body','Offer','subject','Test','audience',jsonb_build_array(jsonb_build_object('id',id,'destination',email)))))
 from patients where full_name like 'Concurrent %';
update crm_messaging.config set email_usage='{"status":200,"daily":{"limit":100,"used":25},"monthly":{"limit":3000,"used":100}}' where singleton;
SQL
test -z "$(sql -c "$claim")"
sql -c "update crm_messaging.config set email_usage=jsonb_set(email_usage,'{daily,used}','24') where singleton"
sql -c "begin; $claim; select pg_sleep(1); commit;" >/dev/null &
first=$!
sql -c "$claim" >/dev/null
wait "$first"
test "$(sql -c "select count(*) from crm_messaging.email_attempts")" = 1
test "$(sql -c "select count(*) from crm_messaging.delivery d join crm_messaging.campaign c on c.id=d.campaign where c.channel='Email' and d.state='pending'")" = 1
echo 'Email reserve and concurrent email claims passed'
# Both staff sessions saw the same rejected attempt. Only one may requeue it.
sql <<'SQL'
update crm_messaging.delivery d set state='failed',reason='Rate limited'
 from crm_messaging.campaign c where d.campaign=c.id and c.channel='Email' and d.state='sending';
create view public.simulated_failure as
 select d.campaign,jsonb_build_array(jsonb_build_object('id',d.id,'revision',0)) failures
 from crm_messaging.delivery d join crm_messaging.campaign c on d.campaign=c.id
 where c.channel='Email' and d.reason='Rate limited' or (c.channel='Email' and d.revision>0);
grant select on public.simulated_failure to authenticated;
SQL
retry="set local role authenticated; set local request.jwt.claims='{\"sub\":\"00000000-0000-4000-8000-000000000001\"}'; select crm_retry_campaign(campaign,failures) from simulated_failure"
sql -c "begin; $retry; select pg_sleep(1);commit;" >/dev/null &
first=$!
sql -c "begin; $retry;commit;" >/dev/null
wait "$first"
test "$(sql -c "select count(*) from crm_messaging.retries")" = 1
test "$(sql -c "select count(*) from crm_messaging.delivery where revision=1 and state='pending'")" = 1
test "$(sql -c "select count(*) from crm_messaging.email_attempts")" = 1
test -z "$(sql -c "$claim")"
echo 'Concurrent email retries preserved one pending delivery and the original quota reservation'
