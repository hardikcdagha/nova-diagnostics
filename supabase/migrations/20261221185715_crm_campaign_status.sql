-- Staff can monitor delivery without access to the recipient list or campaign composer.
create function public.crm_campaign_status() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 cfg crm_messaging.config;
 manager boolean;
 stamp timestamptz:=statement_timestamp();
 hold text;
 items jsonb;
 channels jsonb;
begin
 if not coalesce(public.crm_access('nova'),false) then raise exception 'Active staff required' using errcode='42501'; end if;
 manager:=coalesce(public.crm_access('nova',true),false);
 select * into cfg from crm_messaging.config where singleton;
 hold:=crm_messaging.email_hold(stamp);

 -- Keep every active campaign in dispatch order, including scheduled work beyond
 -- the history page, so other campaigns ahead of a job count toward its ETA.
 with stats as (
   select c.id,c.subject,c.channel,c.created,c.due,c.cancelled,
    count(*) total,
    count(*) filter(where d.state='pending') pending,
    count(*) filter(where d.state='accepted') accepted,
    count(*) filter(where d.state='failed') failed,
    count(*) filter(where d.state='skipped') skipped,
    count(*) filter(where d.state='cancelled') stopped,
    count(*) filter(where d.state='sending' and d.claimed>=stamp-interval '5 minutes') sending,
    count(*) filter(where d.state='unknown' or (d.state='sending' and d.claimed<stamp-interval '5 minutes')) uncertain
   from crm_messaging.campaign c join crm_messaging.delivery d on d.campaign=c.id group by c.id
 ), recent as (
   select * from stats where pending+sending=0 order by created desc,id limit 100
 ), visible as (
   select * from stats where pending+sending>0 union all select * from recent
 )
 select jsonb_agg(to_jsonb(v) || case when manager then jsonb_build_object('purpose',c.purpose,'body',c.body) else '{}'::jsonb end
   order by (v.pending+v.sending>0) desc,case when v.pending+v.sending>0 then v.due end,
     case when v.pending+v.sending>0 then v.created end,v.created desc,v.id)
 into items from visible v join crm_messaging.campaign c on c.id=v.id;

 with attempts as (
   select 'Email' channel,reserved as ts from crm_messaging.email_attempts where reserved>stamp-interval '720 hours'
   union all
   select 'WhatsApp',d.claimed from crm_messaging.delivery d join crm_messaging.campaign c on c.id=d.campaign
    where c.channel='WhatsApp' and d.claimed>stamp-interval '24 hours'
 ), totals as (
   select c.channel,count(*) filter(where state='accepted' and claimed>stamp-interval '24 hours') sent,
    count(*) filter(where state='pending') pending
   from crm_messaging.campaign c join crm_messaging.delivery d on d.campaign=c.id group by c.channel
 )
 select jsonb_object_agg(x.ch,jsonb_build_object(
   'sent',coalesce(t.sent,0),'pending',coalesce(t.pending,0),
   'daily',x.daily,'monthly',x.monthly,'gap',x.gap,
   'attempts',coalesce((select jsonb_agg(ts order by ts) from attempts where channel=x.ch),'[]'::jsonb)))
 into channels from (values ('Email',20,500,5),('WhatsApp',50,null,10)) x(ch,daily,monthly,gap)
 left join totals t on t.channel=x.ch;

 return jsonb_build_object('items',coalesce(items,'[]'),'channels',channels,'as_of',stamp,
   'email',cfg.email,'whatsapp',cfg.whatsapp,'email_hold',hold,
   'online',coalesce(cfg.checked>stamp-interval '15 minutes',false),
   'checked',cfg.checked,'provider',case when cfg.checked>=stamp-interval '7 minutes' and cfg.email_usage->>'status'='200'
    then jsonb_build_object('daily',cfg.email_usage->'daily','monthly',cfg.email_usage->'monthly') end);
end $$;
revoke all on function public.crm_campaign_status() from public,anon;
grant execute on function public.crm_campaign_status() to authenticated;
