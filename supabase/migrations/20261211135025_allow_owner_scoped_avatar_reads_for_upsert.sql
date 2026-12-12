-- Avatar assets stay in a public bucket for direct public profile URLs.
-- Do not restore public bucket listing: permit authenticated users to list/read
-- only objects stored under their own auth.uid() folder. This also allows the
-- profile UI's upsert flow to satisfy Storage's SELECT + INSERT + UPDATE checks.
CREATE POLICY "Users can read their own avatar objects"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'avatars'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);
