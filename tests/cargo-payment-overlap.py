"""Two real payment sessions on private, disposable PostgreSQL 17.

Run as a non-root user with PostgreSQL 17 tools on PATH. No application
credentials, network connection, persistent database or extensions are needed.
"""
import os
from pathlib import Path
import subprocess
import tempfile
import time

TESTS = Path(__file__).resolve().parent
SETUP = r"""
\ir support/loads-fixture.sql
\ir ../supabase/migrations/20261226120753_cargo_payment_request_retry.sql
\ir ../supabase/migrations/20261226123522_cargo_payment_status_after_concurrent_correction.sql
insert into public.customer_directory(id,gc_code,name) values (fixture.id(71),'GC-340','Test');
insert into public.cargo_loads(id,load_code,origin,status,arrived_at)
 values (fixture.id(51),'DXB-51','dubai','arrived',now());
insert into public.cargo_load_items(id,load_id,boxes,pieces,directory_customer_id,gc_code,customer_label,
  item_type,weight_kg,rate_usd_per_kg,erbil_arrived_at)
 values (fixture.id(61),fixture.id(51),1,7,fixture.id(71),'GC-340','Test','SHEIN',2.4,10,now());
create function fixture.post(k int, n numeric) returns jsonb language sql as $$
  select public.cargo_record_payment_v2(fixture.id(k),fixture.id(71)::text,fixture.id(71),'GC-340','Test',null,
    'USD',n,null,'transfer',null,current_date,fixture.id(4))
$$;
set local role service_role;
select fixture.post(81,16);
select fixture.check_ok((select payment_status='partial' and amount_usd=24 from public.cargo_load_items),
 'partly paid before the correction');
commit;
"""
CHECK = r"""
set role service_role;
select fixture.check_ok((select count(*)=2 and count(voided_at)=1
  and sum(amount_usd) filter(where voided_at is null)=8 from public.cargo_payments),
 'only eight dollars are still paid');
select fixture.check_ok((select payment_status='partial' from public.cargo_load_items),
 'the line agrees with the receipts after the concurrent correction');
select fixture.check_ok(fixture.post(82,8)->>'replayed'='true','retries still reuse the transfer');
insert into public.cargo_load_items(id,load_id,boxes,pieces,directory_customer_id,gc_code,customer_label,
  item_type,weight_kg,rate_usd_per_kg,erbil_arrived_at)
 values (fixture.id(62),fixture.id(51),1,1,fixture.id(71),'GC-340','Test','BAGS',1,6,now());
select fixture.post(83,17);
select fixture.check_ok((select array_agg(payment_status order by id)=array['paid','partial']
 from public.cargo_load_items),'the remaining dollar goes to the next line');
select fixture.post(84,5);
select fixture.check_ok((select bool_and(payment_status='paid') from public.cargo_load_items),
 'the last transfer settles both lines');
"""


def exercise(env):
    cmd = ['psql', '-XAtq', '-v', 'ON_ERROR_STOP=1', '-d', 'gc_work_test']
    opts = dict(cwd=TESTS, text=True, env=env, stdout=subprocess.PIPE)

    def sql(statement):
        return subprocess.run(cmd, input=statement, check=True, timeout=20, **opts).stdout.strip()

    sql(SETUP)
    with subprocess.Popen(cmd, stdin=subprocess.PIPE, **opts) as correction:
        # Keep the reversal uncommitted, with a lock on the item. A second clerk
        # records $8 before this change is visible. No timing-dependent sleeps.
        correction.stdin.write(r"""
          begin;
          set local idle_in_transaction_session_timeout='15s';
          set local role service_role;
          select (public.cargo_void_payment_v1(
            (select id from public.cargo_payments where request_id=fixture.id(81)),
            fixture.id(1),'Test correction')).voided_at is not null;
        """ + '\n')
        correction.stdin.flush()
        if correction.stdout.readline().strip() != 't':
            raise RuntimeError('Failed to open the reversal')
        with subprocess.Popen(cmd + ['-c', 'set role service_role; select fixture.post(82,8)'],
                              **opts) as payment:
            try:
                deadline = time.monotonic() + 8
                while sql("select exists(select 1 from pg_stat_activity where datname=current_database()"
                          " and cardinality(pg_blocking_pids(pid))>0)") != 't':
                    if payment.poll() is not None or time.monotonic() >= deadline:
                        raise RuntimeError('The two sessions did not overlap')
            finally:
                correction.communicate('commit;\n', timeout=10)
            payment.communicate(timeout=10)
            if correction.returncode or payment.returncode:
                raise RuntimeError('A payment session failed')
    sql(CHECK)


def main():
    with tempfile.TemporaryDirectory(prefix='gc-check-') as home:
        env = {k: v for k, v in os.environ.items() if not k.startswith('PG')}
        env.update(PGHOST=home, PGUSER='fixture_runner', PGDATA=str(Path(home) / 'db'), PGPORT='5432')
        opts = dict(env=env, check=True, stdout=subprocess.DEVNULL)
        subprocess.run(['initdb', '-U', env['PGUSER'], '--encoding=UTF8', '--locale=C',
                        '--no-sync', '--auth-local=trust', '--auth-host=reject'], **opts)
        flags = f"-c listen_addresses='' -k '{home}' -c unix_socket_permissions=0700"
        subprocess.run(['pg_ctl', '-w', '-o', flags, '-l', str(Path(home) / 'pg.log'), 'start'], **opts)
        try:
            subprocess.run(['createdb', 'gc_work_test'], **opts)
            exercise(env)
        finally:
            subprocess.run(['pg_ctl', '-w', '-m', 'fast', 'stop'], **opts)


if __name__ == '__main__':
    main()
