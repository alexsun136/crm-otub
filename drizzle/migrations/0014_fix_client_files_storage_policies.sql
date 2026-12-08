DROP POLICY crm_client_files_read ON storage.objects;
DROP POLICY crm_client_files_insert ON storage.objects;
DROP POLICY crm_client_files_delete ON storage.objects;
CREATE POLICY crm_client_files_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'client-files' AND EXISTS (SELECT 1 FROM public.clients c WHERE c.id::text = (storage.foldername(objects.name))[1] AND NOT c.demo));
CREATE POLICY crm_client_files_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'client-files' AND EXISTS (SELECT 1 FROM public.clients c WHERE c.id::text = (storage.foldername(objects.name))[1] AND NOT c.demo));
CREATE POLICY crm_client_files_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'client-files' AND EXISTS (SELECT 1 FROM public.clients c WHERE c.id::text = (storage.foldername(objects.name))[1] AND NOT c.demo));