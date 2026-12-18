-- Apply only after both site clients support authenticated reads. Change
-- bucket configuration only. No existing object, owner, key or profile moves.
-- Old archives must still be restorable by the private restore service.
do $$
begin
  if not exists (select from storage.buckets where id='avatars' and name='avatars') then
    raise exception 'The profile bucket must be configured first';
  end if;
  if exists (select from storage.objects where bucket_id='avatars'
      and case when metadata->>'size' ~ '^[0-9]{1,15}$'
        then (metadata->>'size')::bigint>5242880 else true end) then
    raise exception 'Check compatibility with the existing files before setting the upload limit';
  end if;
end $$;

-- Bucket visibility and size are deployed with the same configuration-only
-- migration pattern as the private receipt buckets. Leave object DML to Storage.
update storage.buckets
   set public=false, file_size_limit=least(coalesce(file_size_limit,5242880),5242880)
 where id='avatars' and (public or file_size_limit is null or file_size_limit>5242880);

-- Restrict new client writes, even in the presence of a permissive upsert
-- policy. Do not impose an image-only bucket setting on legacy restore files.
-- Storage can first test a key with no metadata, before the final upload.
do $$
declare valid_image constant text := $rule$
  bucket_id <> 'avatars' or (
    split_part(name,'/',1) = (select auth.uid())::text
    and name ~* '^[0-9a-f-]{36}/[a-z0-9_-][a-z0-9._-]{0,240}[.](png|jpe?g|webp)$'
    and (metadata->>'mimetype' is null or
      case lower(substring(name from '[.]([A-Za-z]+)$'))
        when 'png' then metadata->>'mimetype'='image/png'
        when 'webp' then metadata->>'mimetype'='image/webp'
        when 'jpg' then metadata->>'mimetype'='image/jpeg'
        when 'jpeg' then metadata->>'mimetype'='image/jpeg'
        else false
      end)
    and case when metadata->>'size' is null then true
             when metadata->>'size' ~ '^[0-9]{1,15}$' then (metadata->>'size')::bigint between 1 and 5242880
             else false end
  )
$rule$;
begin
  execute 'create policy gc_avatar_image_insert on storage.objects as restrictive for insert to authenticated with check ('||valid_image||')';
  execute 'create policy gc_avatar_image_update on storage.objects as restrictive for update to authenticated with check ('||valid_image||')';
  if not exists (select from storage.buckets where id='avatars' and public is false and file_size_limit between 1 and 5242880) then
    raise exception 'Private profile bucket configuration was not applied';
  end if;
end $$;
