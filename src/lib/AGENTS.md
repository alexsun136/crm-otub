## src/lib rules

- Keep branch expansion and snapshot matching in service-selection.ts; matching ignores prices and quantities so bulk additions preserve local edits.
- The organisation card (organization* tables) is admin-only by RLS; documents get its values through readOrganizationSource (service role) only after the document row was read as the caller.
- Excel import is parsed in the browser by src/lib/xlsx.ts (fflate) and saved through the admin catalog server function; no spreadsheet library, to keep the server bundle ES-module only.
- The client form suggests genitive forms from src/lib/declension.ts and overwrites a dependent field only while it still holds the previous suggestion, so manual corrections survive.
- Document templates are .docx files filled by src/lib/docx-template.ts (fflate, pure) on the server; the browser uses the same module only to validate an upload, so one variable catalog serves both and no Word library enters the server bundle.
- Each generation inserts a document_files row (version, template version, data snapshot) and a new stored file; nothing rewrites an issued file, so later edits to cards, services or templates cannot change it.
- Proposal and contract numbers come from a database trigger with a per-year counter per kind and are frozen on update; app code never composes a document number.
- A document preview is the template filled in the browser (same docx-template module) and drawn by src/vendor/docx-preview.js inside a shadow root; the server only returns the values and a signed template link, so no preview file is stored and the Word renderer never enters the server bundle.
- A contract is a documents row; its agreements, invoices and uploaded files are child tables whose row rules follow the contract, read and deleted through the caller's session; a contract_files row is inserted only by server code (employees have no insert or update right) and its path must sit under contracts/<document id>/, because that path is later signed and removed with the service role.
- Proposal, contract and agreement files are all built by storeGeneratedFile from values computed in a pure module (proposal.ts, contract.ts); a new document kind adds its values there, not a second generator.
- Contract values start from every catalog variable set to an empty string, so a variable of another document kind never stays in the text as {{…}}.
- Customer signer abbreviations are derived in contract.ts from the same full name as signer.full_name, with initials before the surname; do not change the surname-first client-card formatter.
- Statuses of proposals and contracts are separate directory kinds (document_status, contract_status), checked per document kind in the database trigger.
- Signature and stamp pictures live in the private crm-documents bucket under facsimile/ and are put into a file only by the server, after requireFacsimile (admin role, or the facsimile mark on the caller's user_roles row read as the caller); the mark is never read from the browser's copy of the roles.
- A picture variable (image: true in the variable catalog) is filled by fillDocx from TemplateImage bytes and is blank without them; it never hides its paragraph and cannot be a required variable, so a document looks the same with and without the pictures.
- A generated file marked facsimile is signed for download only after requireFacsimile, because the pictures can be extracted from it; an uploaded picture must pass isCompletePng before it replaces the stored one.

- Framework positions store catalog direction and service order as snapshots validated by framework_service_directions; framework-groups.ts supplies a single ordered group per name for the UI and Word rows.

- Procurement contracts use documents.kind = «Контракт» and reuse contract children and access rules; tender.ts owns their fields and status mapping to keep them separate from generated agreements.
