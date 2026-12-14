-- Stored-file paths are trusted by server code that signs and removes files with the service role,
-- so only that server code may write them, and a path must sit in its own contract's folder.
REVOKE INSERT, UPDATE ON public.contract_files FROM authenticated;
ALTER TABLE public.contract_files ADD CONSTRAINT contract_files_path_check CHECK (path LIKE 'contracts/' || document_id::text || '/%');