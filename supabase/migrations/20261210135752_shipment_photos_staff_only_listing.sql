-- shipment-photos stays a PUBLIC bucket, so existing object URLs from getPublicUrl()
-- keep working (public downloads do not go through storage.objects RLS).
-- Only the ability to LIST/enumerate objects through the API is removed for anon and
-- ordinary customers. Staff keep SELECT, which upsert uploads also need.
DROP POLICY IF EXISTS shipment_photos_public_read ON storage.objects;
DROP POLICY IF EXISTS shipment_photos_staff_read ON storage.objects;
CREATE POLICY shipment_photos_staff_read ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'shipment-photos' AND public.is_staff());
