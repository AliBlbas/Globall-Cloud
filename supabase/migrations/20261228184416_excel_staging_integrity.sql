-- Excel is a review area only. These functions never create shipments or ledger entries.
-- Preserve historic duplicate and unclassified files so staff can decide which ones to reject.
create function public.gc_excel_row_ready_v1(kind text, notices jsonb, candidates jsonb)
returns boolean language sql immutable security invoker set search_path = '' as $$
  select coalesce(
    kind in ('cash_ledger','expenses','receivables','shipment_intake')
    and notices = '[]'::jsonb
    and (kind not in ('receivables','shipment_intake') or
      case when jsonb_typeof(candidates->'gc_codes') = 'array'
        then jsonb_array_length(candidates->'gc_codes') = 1 and (candidates->'gc_codes'->>0) ~ '^GC-[0-9]{1,12}$'
        else false end),
    false
  )
$$;

create view public.gc_excel_batches_v1 with (security_invoker = true) as
select b.id,b.source_filename,b.source_sha256,b.source_size_bytes,b.import_status,b.source_row_count,
       b.warning_count,b.created_by,b.approved_by,b.approved_at,b.notes,b.created_at,b.updated_at,
       b.import_status <> 'rejected' and exists (
         select 1 from public.excel_import_batches other
         where other.id<>b.id and other.import_status<>'rejected'
           and lower(other.source_sha256)=lower(b.source_sha256)
       ) as duplicate_active,
       jsonb_build_object(
         'rows',count(r.id),
         'unreviewed',count(*) filter(where r.review_status='unreviewed'),
         'accepted',count(*) filter(where r.review_status='accepted'),
         'rejected',count(*) filter(where r.review_status='rejected'),
         'needs_mapping',count(*) filter(where r.review_status='needs_mapping'),
         'warnings',count(*) filter(where r.warnings <> '[]'::jsonb),
         'blocked',count(*) filter(where r.review_status='accepted'
           and not public.gc_excel_row_ready_v1(r.source_category,r.warnings,r.normalized_candidates))
       ) as review
from public.excel_import_batches b left join public.excel_import_rows r on r.batch_id=b.id
group by b.id;

create function public.gc_excel_stage_v1(p_staff uuid,p_action text,p_payload jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  actor_name text;
  batch public.excel_import_batches%rowtype;
  item public.excel_import_rows%rowtype;
  filename text;
  sha text;
  target uuid;
  decision text;
  result jsonb;
  log_action text;
  log_details jsonb := '{}'::jsonb;
  row_count_expected integer;
  snapshot public.gc_excel_batches_v1%rowtype;
begin
  select full_name into actor_name from public.staff
   where id=p_staff and is_active and role in ('admin','super_admin','accountant','finance') for share;
  if not found then raise exception 'excel_forbidden'; end if;
  if p_action='upload_batch' then
    filename := nullif(btrim(p_payload->>'source_filename'),'');
    sha := lower(btrim(p_payload->>'source_sha256'));
    if filename is null or length(filename)>512 or sha is null or sha !~ '^[0-9a-f]{64}$'
       or jsonb_typeof(p_payload->'rows') is distinct from 'array' then raise exception 'excel_invalid'; end if;
    row_count_expected := jsonb_array_length(p_payload->'rows');
    if row_count_expected not between 1 and 10000 then raise exception 'excel_invalid'; end if;
    -- Serialize two workstations importing the same bytes, even under different filenames.
    perform pg_advisory_xact_lock(hashtextextended('gc-excel:'||sha,0));
    select * into batch from public.excel_import_batches
      where lower(source_sha256)=sha and import_status<>'rejected'
      order by created_at desc, id desc limit 1;
    if found then
      return jsonb_build_object('batch',jsonb_build_object('id',batch.id),'duplicate',true);
    end if;
    if exists (
      select 1 from jsonb_array_elements(p_payload->'rows') e
      where nullif(btrim(e->>'source_sheet'),'') is null
         or coalesce((e->>'source_row')::integer,0) not between 1 and 1048576
         or jsonb_typeof(e->'warnings') is distinct from 'array'
         or jsonb_typeof(e->'normalized_candidates') is distinct from 'object'
         or coalesce(jsonb_typeof(e->'raw_values'),'') not in ('array','object')
    ) then raise exception 'excel_invalid'; end if;
    insert into public.excel_import_batches
      (source_filename,source_sha256,source_size_bytes,import_status,source_row_count,warning_count,created_by,notes)
    values (filename,sha,(p_payload->>'source_size_bytes')::bigint,'reviewing',row_count_expected,
      (select sum(jsonb_array_length(e->'warnings')) from jsonb_array_elements(p_payload->'rows') e),
      p_staff,case when jsonb_typeof(p_payload->'workbook_profile')='object'
        then jsonb_build_object('workbook_profile',p_payload->'workbook_profile')::text end)
    returning * into batch;
    insert into public.excel_import_rows
      (batch_id,source_sheet,source_row,source_category,raw_values,normalized_candidates,warnings,review_status)
    select batch.id,x.source_sheet,x.source_row,coalesce(x.source_category,'unclassified'),
           x.raw_values,x.normalized_candidates,x.warnings,'unreviewed'
      from jsonb_to_recordset(p_payload->'rows') x(source_sheet text,source_row integer,
        source_category text,raw_values jsonb,normalized_candidates jsonb,warnings jsonb);
    log_action := 'batch_uploaded';
    log_details := jsonb_build_object('rows',row_count_expected,'warnings',batch.warning_count);
    result := jsonb_build_object('batch',jsonb_build_object('id',batch.id),'duplicate',false);
  elsif p_action in ('review_row','approve_batch','reject_batch') then
    if p_action='review_row' then
      select batch_id into target from public.excel_import_rows where id=(p_payload->>'id')::bigint;
    else
      target := (p_payload->>'batch_id')::uuid;
    end if;
    -- All row reviews lock the same parent as final approval.
    select * into batch from public.excel_import_batches where id=target for update;
    if not found or batch.import_status not in ('prepared','uploaded','reviewing') then
      raise exception 'excel_closed';
    end if;
    if p_action='review_row' then
      decision := p_payload->>'review_status';
      if decision is null or decision not in ('accepted','rejected','unreviewed','needs_mapping') then
        raise exception 'excel_invalid';
      end if;
      select * into item from public.excel_import_rows
        where id=(p_payload->>'id')::bigint and batch_id=batch.id for update;
      if not found or item.mapped_record_id is not null or
        (p_payload ? 'expected_status' and (p_payload->>'expected_status') is distinct from item.review_status) then
        raise exception 'excel_changed';
      end if;
      if decision='accepted' and not public.gc_excel_row_ready_v1(item.source_category,item.warnings,item.normalized_candidates)
        then raise exception 'excel_mapping_required'; end if;
      update public.excel_import_rows set review_status=decision, reviewed_by=p_staff, reviewed_at=now()
        where id=item.id;
      log_action := 'row_reviewed';
      log_details := jsonb_build_object('id',item.id,'sheet',item.source_sheet,'row',item.source_row,'before',item.review_status,'status',decision);
      result := jsonb_build_object('row',jsonb_build_object('id',item.id,'batch_id',batch.id,'review_status',decision));
    else
      if p_action='approve_batch' then
        select * into snapshot from public.gc_excel_batches_v1 where id=batch.id;
        if snapshot.duplicate_active then raise exception 'excel_duplicate'; end if;
        if (snapshot.review->>'rows')::int is distinct from batch.source_row_count
           or (snapshot.review->>'accepted')::int=0
           or (snapshot.review->>'unreviewed')::int>0
           or (snapshot.review->>'needs_mapping')::int>0
           or (snapshot.review->>'blocked')::int>0 then raise exception 'excel_pending'; end if;
        decision := 'approved';
      else
        decision := 'rejected';
      end if;
      update public.excel_import_batches set import_status=decision,
        approved_by=case when decision='approved' then p_staff else null end,
        approved_at=case when decision='approved' then now() else null end
        where id=batch.id;
      log_action := 'batch_'||decision;
      result := jsonb_build_object('batch',jsonb_build_object('id',batch.id,'import_status',decision));
    end if;
  else
    raise exception 'excel_invalid';
  end if;
  insert into public.staff_activity_log (staff_id,staff_name,action,target_id,details)
    values (p_staff,actor_name,'excel_import.'||log_action,batch.id::text,log_details::text);
  return result;
end;
$$;

revoke all on function public.gc_excel_row_ready_v1(text,jsonb,jsonb) from public,anon,authenticated;
revoke all on function public.gc_excel_stage_v1(uuid,text,jsonb) from public,anon,authenticated;
revoke all on public.gc_excel_batches_v1 from public,anon,authenticated;
grant execute on function public.gc_excel_row_ready_v1(text,jsonb,jsonb) to service_role;
grant execute on function public.gc_excel_stage_v1(uuid,text,jsonb) to service_role;
grant select on public.gc_excel_batches_v1 to service_role;
