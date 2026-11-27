"use client";

import { ReactNode, useEffect, useRef } from "react";
import { useMutation, useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { api } from "../../convex/_generated/api";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { Eye, Gem, Loader2, Lock, LogOut, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AccessProvider } from "@/components/access-context";
import { canOpenPath } from "@/lib/page-access";
import { NAV_SECTIONS } from "@/lib/nav-data";
import { hasAnyWrite, isFullRole } from "../../convex/lib/permissions";
import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { AppTopbar } from "@/components/app-topbar";
import { AppLockGate } from "@/components/app-lock-gate";
import { Toaster } from "@/components/toaster";

/** The expanded / collapsed choice the user last made (the sidebar saves it in a cookie); expanded the first time. */
function savedSidebarOpen() {
  if (typeof document === "undefined") return true;
  return !/(?:^|;\s*)sidebar_state=false(?:;|$)/.test(document.cookie);
}

/** What a login the Owner / Admin has locked sees instead of the app. */
function AccountLocked({ locked }: { locked: { companyName: string; phone: string; ownerName: string; reason: string } }) {
  const { signOut } = useAuthActions();
  return (
    <CenteredState>
      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-destructive/10">
        <Lock className="h-7 w-7 text-destructive" />
      </div>
      <h1 className="text-xl font-semibold">Account locked</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        Your account has been locked by {locked.ownerName}{locked.companyName ? ` (${locked.companyName})` : ""}.
        Please contact the owner to unlock it.
      </p>
      {locked.reason && <p className="max-w-sm rounded-md bg-muted px-3 py-2 text-sm">Reason: {locked.reason}</p>}
      {locked.phone && (
        <p className="flex items-center gap-2 text-sm font-medium">
          <Phone className="h-4 w-4" />
          {locked.phone}
        </p>
      )}
      <Button variant="outline" onClick={() => void signOut()}>
        <LogOut className="h-4 w-4" />
        Sign out
      </Button>
    </CenteredState>
  );
}

function CenteredState({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-3 bg-background p-6 text-center">
      {children}
    </div>
  );
}

/**
 * Gates the authenticated app behind an organization membership: bootstraps
 * the first-ever user as Owner of a new org, shows a pending screen for any
 * later signup with no membership, and otherwise renders the app shell.
 */
export function AccessGate({ children }: { children: ReactNode }) {
  const access = useQuery(api.organizations.getMyAccess);
  const ensureBootstrapped = useMutation(api.organizations.ensureBootstrapped);
  const attempted = useRef(false);
  const pathname = usePathname();

  useEffect(() => {
    if (access && access.membership === null && !("locked" in access && access.locked) && !attempted.current) {
      attempted.current = true;
      void ensureBootstrapped({});
    }
  }, [access, ensureBootstrapped]);

  if (access === undefined || access === null) {
    return (
      <CenteredState>
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </CenteredState>
    );
  }

  if ("locked" in access && access.locked) return <AccountLocked locked={access.locked} />;

  if (access.membership === null) {
    return (
      <CenteredState>
        <Gem className="h-8 w-8 text-primary" />
        <h1 className="text-lg font-semibold">Setting up your workspace…</h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          If this takes more than a moment, your login has no company open to it right now.
          Ask the Owner to give your login access to a company in Settings → Users.
        </p>
      </CenteredState>
    );
  }

  const full = isFullRole(access.membership.role);
  const viewOnly = !full && !hasAnyWrite(access.permissions);
  const blocked = !canOpenPath(pathname, access.permissions, full);
  // Where a blocked screen sends the login: its first menu it may open.
  const firstOpen = NAV_SECTIONS.flatMap((s) => [s.href, ...(s.items ?? []).map((i) => i.href)]).find((href) => canOpenPath(href, access.permissions, full));

  return (
    <AccessProvider role={access.membership.role} permissions={access.permissions}>
    <AppLockGate userId={access.membership.userId}>
        <SidebarProvider defaultOpen={savedSidebarOpen()} className="erp-shell">
          <AppSidebar role={access.membership.role} />
          {/* min-w-0: let wide tables scroll inside their own box instead of widening the whole page. */}
          <SidebarInset className="min-w-0">
            <AppTopbar
              organizationName={access.organization?.name}
              userName={access.user?.name ?? access.user?.email}
              role={access.membership.role}
              companies={access.companies}
              activeOrganizationId={access.organization?._id}
            />
            {viewOnly && (
              <div role="status" className="flex items-center gap-2 border-b bg-amber-50 px-4 py-2 text-sm text-amber-900 print:hidden dark:bg-amber-950/40 dark:text-amber-200">
                <Eye className="h-4 w-4 shrink-0" />
                <span><strong>View only.</strong> You can see records but cannot add, edit or delete. Ask the Owner for changes.</span>
              </div>
            )}
            <main className="erp-main flex-1 overflow-y-auto p-3 sm:p-4 lg:p-5 print:overflow-visible print:p-0">
              {blocked ? (
                <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
                  <Lock className="h-8 w-8 text-muted-foreground" />
                  <h1 className="text-lg font-semibold">No access to this screen</h1>
                  <p className="text-sm text-muted-foreground">Your login has not been given access here. Ask the Owner to tick it in Settings → Users and Roles.</p>
                  {firstOpen && <Link href={firstOpen} className="text-sm font-medium text-primary underline-offset-4 hover:underline">Go to an allowed screen</Link>}
                </div>
              ) : (
                children
              )}
            </main>
            <Toaster />
          </SidebarInset>
        </SidebarProvider>
    </AppLockGate>
    </AccessProvider>
  );
}
