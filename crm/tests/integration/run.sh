#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
name=$(docker run --network none --rm -e POSTGRES_HOST_AUTH_METHOD=trust -d postgres:16-alpine)
trap 'docker rm -fv "$name" >/dev/null' EXIT
until docker exec "$name" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1;do sleep .25;done
run_sql(){ docker exec -i "$name" psql -1 -qX -U postgres -v ON_ERROR_STOP=1 < "$1"; }
for f in crm/tests/integration/base.sql supabase/migrations/*.sql crm/tests/integration/seed.sql;do
 if [[ "$f" == *online_test_booking* ]]; then run_sql crm/tests/integration/catalogue.sql; fi
 if [[ "$f" == *crm_campaign_clock* ]]; then continue; fi
 run_sql "$f"
done
for f in crm/tests/integration/{roundtrip,campaigns}.sql;do
 docker exec -i "$name" psql -qX -U postgres -v ON_ERROR_STOP=1 < "$f"
 echo "$f passed"
done
