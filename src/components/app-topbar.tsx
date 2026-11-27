"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAction, useMutation, useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import {
  ArrowLeft,
  Building2,
  ChevronRight,
  Home,
  KeyRound,
  LockKeyhole,
  LogOut,
  Plus,
  Search,
  Sparkles,
  User,
} from "lucide-react";
import { api } from "../../convex/_generated/api";
import { companyTypeLabel } from "../../convex/lib/companyType";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { TextSizeToggle } from "@/components/text-size-toggle";
import { NAV_SECTIONS } from "@/lib/nav-data";
import { ThemeToggle } from "@/components/theme-toggle";
import { DueRemindersBell } from "@/components/due-reminders";
import { ColorThemePicker } from "@/components/color-theme-picker";
import { getUserErrorMessage } from "@/lib/user-error";
import { Button } from "@/components/ui/button";
import { useAppLock } from "@/components/app-lock-gate";
import { Label } from "@/components/ui/label";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function initials(name: string | undefined) {
  if (!name) return "?";
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function GlobalSearch() {
  const router = useRouter();
  const [term, setTerm] = useState("");
  const [debouncedTerm, setDebouncedTerm] = useState("");
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => setDebouncedTerm(term), 300);
    return () => clearTimeout(id);
  }, [term]);

  const results = useQuery(
    api.search.globalSearch,
    debouncedTerm.trim().length >= 2 ? { term: debouncedTerm } : "skip",
  );

  const hasResults =
    results &&
    (results.customers.length > 0 ||
      results.products.length > 0 ||
      results.sales.length > 0);

  function go(path: string) {
    setTerm("");
    setFocused(false);
    router.push(path);
  }

  return (
    <div className="relative w-full max-w-md">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setTimeout(() => setFocused(false), 180)}
        placeholder="Quick search bills, items, parties..."
        className="h-9 w-full rounded-xl border-border/80 bg-muted/40 pl-9 pr-3 text-xs placeholder:text-muted-foreground/70 focus:bg-background focus:border-[#D4AF37]/60 transition-all"
      />
      {focused && term.trim().length >= 2 && (
        <div className="absolute left-0 right-0 top-11 z-50 overflow-hidden rounded-xl border border-border bg-popover shadow-xl backdrop-blur-md">
          {!results ? (
            <p className="p-3 text-xs text-muted-foreground">Searching database…</p>
          ) : !hasResults ? (
            <p className="p-3 text-xs text-muted-foreground">No matches found for “{term}”.</p>
          ) : (
            <div className="max-h-80 overflow-y-auto py-1 text-xs">
              {results.customers.length > 0 && (
                <div>
                  <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#D4AF37]">
                    Customers & Parties
                  </p>
                  {results.customers.map((c) => (
                    <button
                      key={c.id}
                      className="flex w-full flex-col items-start px-3 py-1.5 text-left hover:bg-accent transition-colors"
                      onClick={() => go("/customers")}
                    >
                      <span className="font-medium text-foreground">{c.label}</span>
                      {c.sublabel && (
                        <span className="text-[11px] text-muted-foreground">
                          {c.sublabel}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
              {results.products.length > 0 && (
                <div>
                  <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#D4AF37]">
                    Inventory Items
                  </p>
                  {results.products.map((p) => (
                    <button
                      key={p.id}
                      className="flex w-full flex-col items-start px-3 py-1.5 text-left hover:bg-accent transition-colors"
                      onClick={() => go("/inventory/products")}
                    >
                      <span className="font-medium text-foreground">{p.label}</span>
                      {p.sublabel && (
                        <span className="text-[11px] text-muted-foreground">
                          {p.sublabel}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
              {results.sales.length > 0 && (
                <div>
                  <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#D4AF37]">
                    Invoices & Bills
                  </p>
                  {results.sales.map((s) => (
                    <button
                      key={s.id}
                      className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-accent transition-colors"
                      onClick={() => go("/sales/invoices")}
                    >
                      <span className="font-medium text-foreground">{s.label}</span>
                      <ChevronRight className="h-3 w-3 text-muted-foreground" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function AppTopbar({
  organizationName,
  userName,
  role,
  companies = [],
  activeOrganizationId,
}: {
  organizationName?: string;
  userName?: string;
  role?: string;
  companies?: { organizationId: string; name: string; role: string; companyType?: string }[];
  activeOrganizationId?: string;
}) {
  const { signOut } = useAuthActions();
  const appLock = useAppLock();
  const changeOwnerPassword = useAction(api.memberships.changeOwnerPassword);
  const selectCompany = useMutation(api.organizations.selectCompany);
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [showMobileSearch, setShowMobileSearch] = useState(false);
  const pathname = usePathname();
  const router = useRouter();

  // Find parent section and current page for breadcrumbs
  let parentSectionTitle: string | null = null;
  let pageTitle = "Workspace";

  for (const section of NAV_SECTIONS) {
    if (section.href === pathname) {
      pageTitle = section.title;
      break;
    }
    const matchedSub = section.items?.find((item) => item.href === pathname);
    if (matchedSub) {
      parentSectionTitle = section.title;
      pageTitle = matchedSub.title;
      break;
    }
  }

  return (
    <header className="sticky top-0 z-30 flex h-14 sm:h-16 shrink-0 items-center justify-between gap-2 sm:gap-4 border-b border-border/80 bg-card/90 px-3 sm:px-5 backdrop-blur-xl lg:px-8 print:hidden transition-all shadow-xs">
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2.5">
        <SidebarTrigger aria-label="Toggle navigation menu" title="Toggle navigation menu" />
        
        {pathname !== "/" && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Go back"
            title="Go back"
            className="h-8 w-8 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground"
            onClick={() => window.history.length > 1 ? router.back() : router.push("/")}
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
        )}

        <Separator orientation="vertical" className="h-5 bg-border/80 hidden sm:block" />

        {/* Breadcrumb & Title Area */}
        <div className="min-w-0">
          <Breadcrumb className="hidden sm:block">
            <BreadcrumbList className="text-[11px] text-muted-foreground">
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link href="/" className="flex items-center gap-1 hover:text-foreground">
                    <Home className="h-3 w-3" />
                    <span>Home</span>
                  </Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              {parentSectionTitle && (
                <>
                  <BreadcrumbSeparator />
                  <BreadcrumbItem>
                    <span className="text-muted-foreground">{parentSectionTitle}</span>
                  </BreadcrumbItem>
                </>
              )}
              {pathname !== "/" && (
                <>
                  <BreadcrumbSeparator />
                  <BreadcrumbItem>
                    <BreadcrumbPage className="font-semibold text-foreground truncate max-w-44">
                      {pageTitle}
                    </BreadcrumbPage>
                  </BreadcrumbItem>
                </>
              )}
            </BreadcrumbList>
          </Breadcrumb>
          <div className="flex items-center gap-2">
            <h1 className="truncate text-sm sm:text-base font-bold tracking-tight text-foreground">
              {pageTitle}
            </h1>
            <span className="hidden lg:inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
              · {organizationName || "KLB JewelPro"}
            </span>
          </div>
        </div>
      </div>

      {/* Center Search Bar on Desktop */}
      <div className="hidden min-w-0 flex-1 justify-center max-w-md md:flex mx-2">
        <GlobalSearch />
      </div>

      {/* Right Controls */}
      <div className="flex items-center gap-1 sm:gap-2">
        {/* Mobile Search Button */}
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 md:hidden text-muted-foreground"
          onClick={() => setShowMobileSearch(!showMobileSearch)}
          title="Search"
        >
          <Search className="h-4 w-4" />
        </Button>

        {/* Company Switcher */}
        {companies.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="h-8 sm:h-9 px-2 sm:px-2.5 max-w-28 sm:max-w-52 text-xs rounded-xl border-border/80 hover:border-[#D4AF37]/50 transition-colors shadow-2xs"
              >
                <Building2 className="h-3.5 w-3.5 text-[#D4AF37] shrink-0" />
                <span className="truncate font-medium">{organizationName ?? "Company"}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72 rounded-xl p-1 shadow-lg">
              <div className="px-3 py-2 border-b border-border/60">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#D4AF37]">
                  Select Active Company
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  KLB JewelPro multi-firm management
                </p>
              </div>
              <div className="py-1">
                {companies.map((company) => (
                  <DropdownMenuItem
                    key={company.organizationId}
                    disabled={company.organizationId === activeOrganizationId}
                    onSelect={() => void selectCompany({ organizationId: company.organizationId as never })}
                    className="flex items-start gap-2.5 py-2 px-2.5 rounded-lg cursor-pointer"
                  >
                    <Building2 className="mt-0.5 h-4 w-4 text-[#D4AF37] shrink-0" />
                    <div className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-xs text-foreground">
                        {company.name}
                      </span>
                      <span className="block text-[10px] text-muted-foreground">
                        {companyTypeLabel(company.companyType)}
                      </span>
                    </div>
                    {company.organizationId === activeOrganizationId && (
                      <Badge variant="outline" className="text-[10px] font-semibold border-[#D4AF37]/40 text-[#D4AF37] py-0 px-1.5 h-5">
                        Active
                      </Badge>
                    )}
                  </DropdownMenuItem>
                ))}
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => router.push("/settings/companies")}
                className="py-2 px-2.5 text-xs font-semibold text-foreground hover:text-[#D4AF37] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 text-[#D4AF37]" />
                <span>Add / Manage Companies</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        {/* Role Badge */}
        {role && (
          <Badge
            variant="outline"
            className="hidden xl:inline-flex capitalize text-[11px] font-medium border-[#D4AF37]/30 bg-[#D4AF37]/5 text-foreground py-0.5 px-2.5"
          >
            {role.replace("_", " ")}
          </Badge>
        )}

        {/* View adjustments */}
        <div className="hidden md:flex items-center gap-1">
          <TextSizeToggle />
          <ColorThemePicker />
        </div>

        <ThemeToggle />
        <DueRemindersBell />

        {/* User Account Menu */}
        <DropdownMenu>
          <DropdownMenuTrigger className="outline-none ml-1 group">
            <Avatar className="h-8 w-8 sm:h-9 sm:w-9 border border-[#D4AF37]/35 group-hover:border-[#D4AF37] transition-colors shadow-2xs">
              <AvatarFallback className="bg-gradient-to-br from-[#171717] to-[#2A2A2A] text-[#F2D58A] text-xs font-bold">
                {initials(userName)}
              </AvatarFallback>
            </Avatar>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56 rounded-xl p-1.5 shadow-xl">
            <div className="px-2.5 py-2 border-b border-border/60">
              <p className="text-xs font-bold text-foreground truncate">
                {userName ?? "Logged In"}
              </p>
              <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider capitalize mt-0.5">
                {role ? role.replace("_", " ") : "Operator"}
              </p>
            </div>
            <div className="py-1">
              <DropdownMenuItem onSelect={appLock.lock} className="cursor-pointer text-xs py-2">
                <LockKeyhole className="h-3.5 w-3.5 text-muted-foreground" />
                <span>Lock Application</span>
              </DropdownMenuItem>
              {role === "owner" && (
                <DropdownMenuItem
                  onSelect={() => {
                    setNewPassword("");
                    setConfirmPassword("");
                    setPasswordError(null);
                    setPasswordSaved(false);
                    setPasswordDialogOpen(true);
                  }}
                  className="cursor-pointer text-xs py-2"
                >
                  <KeyRound className="h-3.5 w-3.5 text-[#D4AF37]" />
                  <span>Change Password</span>
                </DropdownMenuItem>
              )}
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                appLock.clear();
                void signOut();
              }}
              className="text-destructive cursor-pointer text-xs py-2 font-medium"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Mobile Search Overlay */}
      {showMobileSearch && (
        <div className="absolute top-14 left-0 right-0 bg-card border-b border-border p-3 md:hidden z-40 shadow-md">
          <GlobalSearch />
        </div>
      )}

      {/* Password Dialog */}
      <Dialog open={passwordDialogOpen} onOpenChange={setPasswordDialogOpen}>
        <DialogContent className="rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-[#D4AF37]" />
              <span>Change Owner Password</span>
            </DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <p className="text-xs text-muted-foreground">
              Choose a strong password with at least 8 characters to secure your KLB JewelPro account.
            </p>
            <div className="grid gap-2">
              <Label htmlFor="owner-new-password">New password</Label>
              <Input
                id="owner-new-password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                className="rounded-xl"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="owner-confirm-password">Confirm new password</Label>
              <Input
                id="owner-confirm-password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                className="rounded-xl"
              />
            </div>
            {passwordError && (
              <p role="alert" className="text-xs text-destructive font-medium">
                {passwordError}
              </p>
            )}
            {passwordSaved && (
              <p role="status" className="text-xs text-success font-medium">
                Password updated successfully.
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPasswordDialogOpen(false)} className="rounded-xl">
              Close
            </Button>
            <Button
              disabled={savingPassword || passwordSaved}
              onClick={async () => {
                setPasswordError(null);
                if (newPassword.length < 8) {
                  setPasswordError("Password must be at least 8 characters.");
                  return;
                }
                if (newPassword !== confirmPassword) {
                  setPasswordError("The passwords do not match.");
                  return;
                }
                setSavingPassword(true);
                try {
                  await changeOwnerPassword({ newPassword });
                  setPasswordSaved(true);
                  setNewPassword("");
                  setConfirmPassword("");
                } catch (error) {
                  setPasswordError(
                    getUserErrorMessage(error, "Could not update the password. Please try again."),
                  );
                } finally {
                  setSavingPassword(false);
                }
              }}
              className="rounded-xl bg-[#171717] text-white hover:bg-black dark:bg-[#D4AF37] dark:text-black dark:hover:bg-[#E5BE4A]"
            >
              {savingPassword ? "Updating…" : passwordSaved ? "Updated" : "Update Password"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </header>
  );
}
