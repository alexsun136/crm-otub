DROP POLICY crm_client_files_read ON storage.objects;
CREATE POLICY crm_client_files_read ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'client-files'
  AND EXISTS (
    SELECT 1 FROM public.clients c
    WHERE c.id::text = (storage.foldername(objects.name))[1]
      AND NOT c.demo
      AND (c.owner_id = (SELECT auth.uid()) OR (SELECT public.is_supervisor()))
  )
);