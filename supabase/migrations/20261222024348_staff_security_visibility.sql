-- Passive staff portal monitoring. No triggers on Auth, orders or results.
-- Only browser profiles that open the staff workspace report activity.
begin;

create schema nova_monitor;
revoke all on schema nova_monitor from public, anon, authenticated;
grant usage on schema nova_monitor to authenticated;

create table nova_monitor.browsers (
  id bigint generated always as identity primary key,
  browser_key uuid unique not null,
  label text check (length(label) between 1 and 40)
);
create table nova_monitor.visits (
  id bigint generated always as identity primary key,
  session_id uuid unique not null,
  account uuid not null,
  browser_id bigint references nova_monitor.browsers,
  browser text not null,
  platform text not null,
  signed_in timestamptz not null,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  new_browser boolean not null
);
create index on nova_monitor.visits (account, browser_id);
create index on nova_monitor.visits (last_seen);
alter table nova_monitor.browsers enable row level security;
alter table nova_monitor.visits enable row level security;
revoke all on nova_monitor.browsers, nova_monitor.visits from public, anon, authenticated;

-- Check the current server-side session as well as the active role. In
-- particular, an old access token after sign-out must not read this dashboard.
create function nova_monitor.current_session(admin_only boolean)
returns uuid language sql stable security invoker set search_path = '' as $$
  select a.id from auth.sessions a
  join public.staff_users s on s.user_id = a.user_id and s.active
  where a.user_id = auth.uid() and a.id = (auth.jwt()->>'session_id')::uuid
    and (a.not_after is null or a.not_after > now())
    and (not admin_only or s.role::text = 'admin')
$$;

-- A browser key is a local, resettable label only. It never grants access.
-- Account, session and timestamps always come from the server.
create function nova_monitor.seen(p_browser uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  sid uuid := nova_monitor.current_session(false);
  uid uuid := auth.uid();
  bid bigint;
  ua text;
  started timestamptz;
begin
  if sid is null then raise insufficient_privilege; end if;
  select created_at, lower(coalesce(nullif(current_setting('request.headers', true),'')::jsonb->>'user-agent', user_agent, ''))
    into strict started, ua from auth.sessions where id = sid;
  if exists (select 1 from nova_monitor.visits where session_id = sid) then
    update nova_monitor.visits set last_seen = now()
      where session_id = sid and last_seen < now() - interval '30 seconds';
  else
    if p_browser is not null then
      insert into nova_monitor.browsers(browser_key) values (p_browser) on conflict do nothing;
      select id into bid from nova_monitor.browsers where browser_key = p_browser;
    end if;
    insert into nova_monitor.visits(session_id,account,browser_id,browser,platform,signed_in,new_browser)
    values (
      sid, uid, bid,
      case
        when ua ~ 'edg(e|a|ios)?/' then 'Edge'
        when ua ~ 'opr/' then 'Opera'
        when ua ~ 'firefox/|fxios/' then 'Firefox'
        when ua ~ 'chrome/|crios/' then 'Chrome'
        when ua ~ 'safari/' then 'Safari'
        else 'Other browser' end,
      case
        when ua ~ 'iphone|ipod' then 'iPhone'
        when ua ~ 'ipad|macintosh.*mobile' then 'iPad'
        when ua ~ 'android' then 'Android'
        when ua ~ 'windows' then 'Windows'
        when ua ~ 'cros' then 'ChromeOS'
        when ua ~ 'macintosh' then 'macOS'
        when ua ~ 'linux' then 'Linux'
        else 'Unknown system' end,
      started,
      bid is not null and exists (
        select 1 from nova_monitor.visits where account = uid and browser_id is not null
          and last_seen >= now() - interval '30 days'
      ) and not exists (
        select 1 from nova_monitor.visits where account = uid and browser_id = bid
          and last_seen >= now() - interval '30 days'
      )
    ) on conflict (session_id) do update set last_seen = now();
  end if;
  -- Collect idle history on use, including when all staff keep long sessions.
  delete from nova_monitor.visits where last_seen < now() - interval '30 days';
  if found then
    delete from nova_monitor.browsers b where not exists (
      select 1 from nova_monitor.visits v where v.browser_id = b.id
    );
  end if;
end;
$$;

create function nova_monitor.label_browser(p_id bigint, p_label text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if nova_monitor.current_session(true) is null then raise insufficient_privilege; end if;
  update nova_monitor.browsers set label = nullif(btrim(p_label), '') where id = p_id;
  if not found then raise exception 'Browser no longer available'; end if;
end;
$$;

create function nova_monitor.overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  sid uuid := nova_monitor.current_session(true);
begin
  if sid is null then raise insufficient_privilege; end if;
  return (
    with accounts as (
      select s.user_id, s.role::text, s.active,
        coalesce(nullif(btrim(s.full_name),''), u.email, s.email, 'Staff account') as name
      from public.staff_users s left join auth.users u on u.id = s.user_id
    ), sessions as (
      select v.id, s.name, s.role, v.browser_id, b.label, v.browser, v.platform,
        v.signed_in, v.first_seen, v.last_seen, v.new_browser, v.session_id = sid as current,
        s.active and a.id is not null and (a.not_after is null or a.not_after > now()) as open,
        dense_rank() over (order by s.user_id) as account
      from nova_monitor.visits v join accounts s on s.user_id = v.account
      left join nova_monitor.browsers b on b.id = v.browser_id
      left join auth.sessions a on a.id = v.session_id and a.user_id = v.account
      where v.last_seen >= now() - interval '30 days'
    ), edits as (
      -- Use only actor, timestamp and prior status. Never read test values or patient information.
      select h.changed_by, h.changed_at,
        count(*) over (partition by h.changed_by order by h.changed_at
          range between interval '10 minutes' preceding and current row) as changes
      from public.lab_result_history h
      where h.old_status = 'verified' and h.changed_at >= now() - interval '7 days 10 minutes'
    ), bursts as (
      select distinct on (e.changed_by, (e.changed_at at time zone 'Asia/Kolkata')::date)
        s.name, e.changed_at as at, e.changes
      from edits e join accounts s on s.user_id = e.changed_by
      where e.changes >= 5 and e.changed_at >= now() - interval '7 days'
      order by e.changed_by, (e.changed_at at time zone 'Asia/Kolkata')::date, e.changes desc, e.changed_at desc
    )
    select jsonb_build_object(
      'as_of', now(),
      'sessions', coalesce((select jsonb_agg(s order by s.last_seen desc) from sessions s), '[]'::jsonb),
      'bursts', coalesce((select jsonb_agg(b order by b.at desc) from bursts b), '[]'::jsonb)
    )
  );
end;
$$;

-- Only the invoker wrappers are exposed through the Data API.
revoke all on all functions in schema nova_monitor from public, anon, authenticated;
grant execute on function nova_monitor.seen(uuid), nova_monitor.label_browser(bigint,text), nova_monitor.overview() to authenticated;
create function public.staff_portal_seen(p_browser uuid)
returns void language sql security invoker set search_path = '' as $$
  select nova_monitor.seen(p_browser)
$$;
create function public.staff_security_overview()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select nova_monitor.overview()
$$;
create function public.staff_label_browser(p_id bigint, p_label text)
returns void language sql security invoker set search_path = '' as $$
  select nova_monitor.label_browser(p_id, p_label)
$$;
revoke all on function public.staff_portal_seen(uuid), public.staff_security_overview(), public.staff_label_browser(bigint,text) from public, anon;
grant execute on function public.staff_portal_seen(uuid), public.staff_security_overview(), public.staff_label_browser(bigint,text) to authenticated;

commit;
