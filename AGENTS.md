<!-- LOVABLE:BEGIN -->

> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.

<!-- LOVABLE:END -->

## CRM architecture

- Keep CRM entity reads and writes in authenticated server functions with database RLS; every CRM page lives under src/routes/_authenticated (client-only gate, shell rendered there) and only /auth and /reset-password are public — there is no guest or demo view, and anon has no table access beyond the logo.
- Store one-to-one profile fields in profiles and privileges exclusively in user_roles; public sign-up stays disabled and accounts are created only by an admin server function (service-role client after a has_role check); the auth trigger creates the profile, directory entry and manager role, and only an existing admin promotes others (no self-service first admin).
- Sign-in is e-mail and password only; social providers stay disabled. New employees are invited by e-mail and set their own password on /reset-password?setup=1, so no password passes through an admin.
- readCrm refuses a caller for whom crm_is_active() is false and the store signs that browser out: a blocked employee's still-valid token must not keep a session open.
- Enforce ownership in database triggers, not only in server functions: the record owner is derived from the responsible employee, child rows inherit the client's owner, and role rows cannot be self-edited or leave the app without an admin — direct API calls must hit the same rules.
- Server functions return Russian, user-actionable errors through friendlyError and log the technical text server-side only.
- Persist document positions as JSON on the document and recompute totals in a database trigger; positions share their parent document's lifecycle and access rules.
- Use a single root auth subscriber and CRM query provider; identity transitions invalidate the router and cache without refetching protected data on sign-out.
- Keep the shared CRM shell, forms and section views outside route files; leaf routes own their metadata and render the appropriate view.
- Use clients.address for the legal address of both organisations and entrepreneurs in validation, forms and cards, so the saved value follows the same document substitution path.
- Store the app logo as a data URL in the single-row app_settings table, changed only by admins via a server function; public storage buckets are blocked in this workspace.
- Service catalog: two-level directions (parent_id) → services, characteristics as JSON; document positions copy service fields, so catalog edits never change issued documents. A direction's training flag (inherited from its parent) decides the card kind in the database trigger, so hours and issued documents cannot be forged.
- Keep a person as one contacts row linked to clients through client_contacts (position, primary mark and link status live on the link); a contact made from a person-client mirrors that client's name, phones and e-mail via a database trigger, so shared data cannot drift between cards.
- Search for duplicate clients in a server function with the service-role client after auth, applying the pure duplicateClients rule; a manager must be warned about cards they cannot read, and only the number, title and responsible employee are returned.
- Client attachments live in the private client-files bucket under <client id>/<uuid> and are uploaded, signed for download and deleted only through server functions; storage policies follow access to the client row.
- Gate every table and storage policy on public.crm_is_active() (restrictive policy per table) and call it before any service-role read in server code; a blocked employee's session token stays valid, so the ban alone does not cut access.
- Import only ES-module packages from app code; a CommonJS-only package is copied into src/vendor as an ES module, because a CommonJS import in app code makes the published server bundle crash on start ("__commonJSMin is not a function").
- Contact persons entered in the new-client form are saved after the client through the same contact server function the card uses, one call per person; a failed contact is reported to the user and never rolls back the created card.
- Templates and generated files live in the private crm-documents bucket with no storage policies: only server functions reach it with the service role, after reading the template or document row through the caller's session.
- Downloads from storage are fetched and saved in the browser under the stored file name (saveFile), because a signed-link download mangles Cyrillic names.
- The contract window keeps its main actions in the header and the document in a scrolling viewer; zoom is a DocumentSheet prop (fit follows the first page), so other document previews can reuse it instead of scaling on their own.
- Every form date is the DateField component (typed ДД.ММ.ГГГГ, value ГГГГ-ММ-ДД), never a native date input: one look and validation on every device.
- The documents trigger validates and freezes documents.contract_type; a framework contract stores quantity 0 and total 0, so sums branch on the kind, not the numbers.

- Share ServiceSelection in document forms to keep bulk selection consistent.
