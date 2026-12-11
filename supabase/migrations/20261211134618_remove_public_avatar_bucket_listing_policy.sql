-- Public avatar URLs remain readable from this public bucket.
-- The broad SELECT policy also exposed object listing to public users;
-- the application reads profiles by stored object path and does not list the bucket.
-- Keep owner-scoped INSERT/UPDATE/DELETE policies unchanged.
DROP POLICY IF EXISTS "Avatar images are publicly viewable" ON storage.objects;
