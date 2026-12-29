-- Apply after the first successful, verified TNFX read has retired the
-- previous active USD/IQD rows. If they still conflict, abort without
-- changing the schedule. Never backfill a price or edit a historical load.
set local lock_timeout = '3s';

create unique index gc_single_active_usd_iqd
  on public.exchange_rates(base_currency,quote_currency)
  where is_active and base_currency='USD' and quote_currency='IQD';

-- Staff continue to read this setting and manage other keys. Both sides
-- of a rate change must go through the service-only, audited transaction.
create policy gc_rate_setting_update on public.app_settings as restrictive
  for update to authenticated using (key <> 'usd_iqd_rate') with check (key <> 'usd_iqd_rate');
create policy gc_rate_setting_insert on public.app_settings as restrictive
  for insert to authenticated with check (key <> 'usd_iqd_rate');
create policy gc_rate_setting_delete on public.app_settings as restrictive
  for delete to authenticated using (key <> 'usd_iqd_rate');

-- Reuse the existing signed request. Keep its id, name, credentials,
-- target and timeout intact. Never start a stopped job in another project.
do $migration$
declare
  worker bigint;
begin
  if to_regclass('cron.job') is null then return; end if;
  select jobid into worker from cron.job
    where jobname='globall-fx-refresh-daily' and active
      and position('/functions/v1/fx-refresh' in command)>0
      and position('private.edge_worker_secrets' in command)>0
      and position('x-fx-worker-secret' in command)>0;
  if worker is not null then
    perform cron.alter_job(worker,schedule := '11,41 * * * *');
  end if;
end
$migration$;
