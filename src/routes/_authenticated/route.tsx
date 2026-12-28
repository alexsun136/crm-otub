import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { CrmShell } from "@/components/crm/shell";
// Every CRM section lives under this gate: without a session only /auth and /reset-password open.
// Client-only, because the session is kept in the browser; server functions check the caller themselves.
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
  },
  component: () => (
    <CrmShell>
      <Outlet />
    </CrmShell>
  ),
});
