## src/lib rules
- The organisation card (organization* tables) is admin-only by RLS; documents get its values through readOrganizationSource (service role) only after the document row was read as the caller.
- Excel import is parsed in the browser by src/lib/xlsx.ts (fflate) and saved through the admin catalog server function; no spreadsheet library, to keep the server bundle ES-module only.
- The client form suggests genitive forms from src/lib/declension.ts and overwrites a dependent field only while it still holds the previous suggestion, so manual corrections survive.
- Document templates are .docx files filled by src/lib/docx-template.ts (fflate, pure) on the server; the browser uses the same module only to validate an upload, so one variable catalog serves both and no Word library enters the server bundle.
- Each generation inserts a document_files row (version, template version, data snapshot) and a new stored file; nothing rewrites an issued file, so later edits to cards, services or templates cannot change it.
- Proposal numbers come from a database trigger with a per-year counter and are frozen on update; app code never composes a proposal number.
- A document preview is the template filled in the browser (same docx-template module) and drawn by src/vendor/docx-preview.js inside a shadow root; the server only returns the values and a signed template link, so no preview file is stored and the Word renderer never enters the server bundle.
