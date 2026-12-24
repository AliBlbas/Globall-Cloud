import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite();
const sql=fs.readFileSync('supabase/migrations/20261222172900_customer_whatsapp_group_links.sql','utf8');
const assign=fs.readFileSync('supabase/migrations/20260826110000_sync_customer_gc_identity.sql','utf8');
const norm=fs.readFileSync('supabase/migrations/20261125004000_fix_logistics_rate_keys_and_warehouse_directory.sql','utf8');
await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE TABLE public.customer_directory(id uuid primary key default gen_random_uuid(),code text unique not null,gc_code text,normalized_gc_code text unique,name text,purchase_first_name text,purchase_last_name text,whatsapp_group_name text unique,is_active boolean not null default true,auth_user_id uuid,customer_status text not null default 'active',email text,
constraint customer_directory_gc_format_chk check (normalized_gc_code is null or normalized_gc_code ~ '^GC-[0-9]+$'), constraint customer_directory_status_chk check (customer_status in ('active','inactive','blocked','vip')));
CREATE SEQUENCE public.customer_gc_number_seq START 105;
CREATE FUNCTION public.generate_gc_customer_code() returns text language sql as $$ SELECT 'GC-'||nextval('public.customer_gc_number_seq')::text $$;
GRANT ALL on public.customer_directory to service_role,authenticated;
CREATE TABLE public.notification_outbox (customer_user_id uuid);
CREATE FUNCTION public.enqueue_customer_account_created_notification() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$ BEGIN IF NEW.auth_user_id IS NULL OR COALESCE(NEW.is_active,true) IS DISTINCT FROM true THEN RETURN NEW; END IF; INSERT INTO public.notification_outbox(customer_user_id) VALUES (NEW.auth_user_id);RETURN NEW;END $$;
CREATE TRIGGER customer_account_created_notification_outbox AFTER INSERT ON public.customer_directory FOR EACH ROW EXECUTE FUNCTION public.enqueue_customer_account_created_notification();
CREATE FUNCTION public.set_customer_gc_code() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $fn$ BEGIN
IF nullif(trim(coalesce(new.gc_code,'')),'') is null and nullif(trim(coalesce(new.code,'')),'') is null THEN new.gc_code:=public.generate_gc_customer_code();new.code:=new.gc_code;
ELSIF nullif(trim(coalesce(new.gc_code,'')),'') is not null THEN new.gc_code:=upper(regexp_replace(trim(new.gc_code),'\\s+','','g'));IF new.gc_code !~ '^GC-[A-Z0-9-]{2,30}$' THEN RAISE EXCEPTION 'Invalid Customer Code';END IF;IF tg_op='INSERT' THEN new.code:=new.gc_code;END IF;
ELSE new.code:=upper(regexp_replace(trim(new.code),'\\s+','','g'));IF new.code !~ '^GC-[A-Z0-9-]{2,30}$' THEN RAISE EXCEPTION 'Invalid Customer Code';END IF;IF tg_op='INSERT' THEN new.gc_code:=new.code;END IF;END IF;
new.normalized_gc_code:=upper(regexp_replace(coalesce(new.gc_code,new.code,''),'\\s+','','g'));RETURN NEW;END;$fn$;
CREATE TRIGGER trg_customer_gc_code BEFORE INSERT OR UPDATE OF code,gc_code ON public.customer_directory FOR EACH ROW EXECUTE FUNCTION public.set_customer_gc_code();
`);
await db.exec(assign.slice(assign.indexOf('create or replace function public.assign_customer_gc_identity()'),assign.indexOf('create unique index if not exists customer_directory_code_ci_uidx')));
await db.exec(norm.slice(norm.indexOf('CREATE OR REPLACE FUNCTION public.normalize_customer_identity()'),norm.indexOf('\nUPDATE public.customer_directory\nSET whatsapp_group_name')));
await db.exec("CREATE TRIGGER trg_customer_identity_contract BEFORE INSERT OR UPDATE OF gc_code,name,whatsapp_group_name ON public.customer_directory FOR EACH ROW EXECUTE FUNCTION public.normalize_customer_identity(); INSERT INTO public.customer_directory(code,gc_code,name,is_active) VALUES('GC-104','GC-104','Fictional GC',true);");
let n=0;
const insertion="INSERT INTO public.customer_directory(code,gc_code,name,is_active,customer_status) VALUES('GCN-104','GCN-104','Fictional China',false,'inactive')";
await assert.rejects(db.exec(insertion));n++;
await db.exec(sql);
await db.exec("SET ROLE service_role;"+insertion+"; INSERT INTO public.customer_whatsapp_group_links(customer_id,gc_code,invite_url) SELECT id,code,'https://chat.whatsapp.com/FictionalChinaLink1234' FROM public.customer_directory WHERE code='GCN-104'; RESET ROLE;");
assert.deepEqual((await db.query('select code,gc_code,normalized_gc_code,is_active,customer_status from public.customer_directory order by code')).rows.map(x=>[x.code,x.gc_code,x.normalized_gc_code,x.is_active,x.customer_status]),[['GC-104','GC-104','GC-104',true,'active'],['GCN-104','GCN-104','GCN-104',false,'inactive']]);n++;
await db.exec("INSERT INTO customer_directory(name) VALUES('Auto GC');");
assert.equal((await db.query("select code from customer_directory where name='Auto GC'")).rows[0].code,'GC-105');n++;
assert.equal((await db.query('select count(*)::int n from notification_outbox')).rows[0].n,0);n++;
for(const q of [
 "UPDATE customer_directory SET is_active=true WHERE code='GCN-104'",
 "UPDATE customer_directory SET customer_status='active' WHERE code='GCN-104'",
 "UPDATE customer_directory SET auth_user_id=gen_random_uuid() WHERE code='GCN-104'",
 "UPDATE customer_directory SET normalized_gc_code='GC-104' WHERE code='GCN-104'",
 "INSERT INTO customer_directory(code,gc_code,name,is_active,customer_status) VALUES('GCN-104','GCN-104','Duplicate',false,'inactive')",
 "INSERT INTO customer_directory(code,gc_code,name,is_active,customer_status) VALUES('GCN-108','GC-108','Crossed',false,'inactive')",
 "INSERT INTO customer_directory(code,gc_code,name,is_active,customer_status) VALUES('GCN-ABCD1234-C001','GCN-ABCD1234-C001','Carton',false,'inactive')",
 "INSERT INTO customer_directory(code,gc_code,name,is_active,customer_status) VALUES('GCN-106','GCN-106','Invalid activation',true,'inactive')"
]){await assert.rejects(db.exec(q));n++;}
await db.exec('SET ROLE authenticated');await assert.rejects(db.exec("INSERT INTO customer_directory(code,gc_code,name,is_active,customer_status) VALUES('GCN-106','GCN-106','Unauthorized',false,'inactive')"));n++;
await assert.rejects(db.query("SELECT invite_url FROM customer_whatsapp_group_links"));n++;
await db.exec('RESET ROLE');
assert.equal((await db.query("select count(*)::int n from customer_whatsapp_group_links")).rows[0].n,1);n++;
await db.close();console.log(n+' production-contract fixture checks passed; both legacy triggers and format constraint included; no outbox event');
