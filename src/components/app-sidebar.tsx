"use client";
import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, PanelLeftClose, PanelLeftOpen, Plus, Search, ShieldCheck } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { NAV_SECTIONS } from "@/lib/nav-data";
import { useAccessInfo } from "@/components/access-context";
import { canOpenPath } from "@/lib/page-access";
import { setAmountDecimals } from "@/lib/money";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { BrandLogo } from "@/components/brand-logo";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";

// Menu entries the Owner can switch off in Settings → General → Transaction.
const OPTIONAL_DOCUMENT_PATHS = {
  quotations: ["/sales/quotations"],
  proforma: ["/sales/proforma"],
  orders: ["/sales/orders", "/purchases/orders"],
  challans: ["/sales/challans"],
  otherIncome: ["/cash-bank/accounts?tab=income"],
} as const;

const GROUPS = [
  {
    label: "Main",
    paths: ["/"],
  },
  {
    label: "Transactions",
    paths: ["/customers", "/inventory/products", "/sales", "/purchases", "/girvi", "/notes"],
  },
  { label: "Stock & Metal", paths: ["/inventory", "/boxes", "/cash-bank", "/metal-rates"] },
  { label: "GST & Compliance", paths: ["/gst", "/reports"] },
  { label: "Configuration", paths: ["/settings", "/backup", "/manage-data"] },
];

export function AppSidebar({ role }: { role: string }) {
  const pathname = usePathname();
  const { setOpenMobile, state, setOpen } = useSidebar();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();
  const { permissions, isFull } = useAccessInfo();
  
  // Menus and screens follow the ticks in Settings → Users and Roles.
  const open = (href: string) => canOpenPath(href, permissions, isFull);
  const canNewSale = open("/sales/new");
  const preferences = useQuery(api.appPreferences.get);
  const access = useQuery(api.organizations.getMyAccess);
  const uploadedLogoUrl = useQuery(api.organizations.getInvoiceLogoUrl);

  // Sidebar renders before page content, so every amount on screen picks this up.
  if (preferences) setAmountDecimals(preferences.amountDecimals);

  const disabledPaths = new Set<string>(
    (Object.keys(OPTIONAL_DOCUMENT_PATHS) as (keyof typeof OPTIONAL_DOCUMENT_PATHS)[])
      .filter((key) => preferences && !(key === "otherIncome" ? preferences.otherIncome : preferences.documents[key]))
      .flatMap((key) => OPTIONAL_DOCUMENT_PATHS[key]),
  );

  function navigate() {
    setOpenMobile(false);
  }

  const isCollapsed = state === "collapsed";
  const userName = access?.user?.name || access?.user?.email || "Account";
  const userInitials = userName
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <Sidebar collapsible="icon" className="premium-sidebar print:hidden">
      <SidebarHeader className="gap-3 border-b border-[#262626] px-4 py-4 group-data-[collapsible=icon]:px-2">
        <Link
          href="/"
          onClick={navigate}
          className="flex items-center gap-3 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
        >
          <BrandLogo customLogoUrl={uploadedLogoUrl} collapsed={isCollapsed} size="md" />
        </Link>

        {canNewSale && (
          <Link
            href="/sales/new"
            onClick={navigate}
            className="group flex h-10 items-center justify-center gap-2 rounded-xl border border-[#D4AF37]/35 bg-gradient-to-r from-[#D4AF37]/15 to-[#D4AF37]/5 px-3 text-sm font-semibold text-[#F2D58A] transition-all hover:border-[#D4AF37]/70 hover:from-[#D4AF37]/25 hover:to-[#D4AF37]/10 focus-visible:outline-2 focus-visible:outline-[#D4AF37] group-data-[collapsible=icon]:hidden shadow-sm shadow-black/20"
          >
            <Plus className="h-4 w-4 text-[#D4AF37]" />
            <span>New Sale</span>
            <span className="ml-auto rounded border border-[#D4AF37]/30 bg-black/30 px-1.5 py-0.5 text-[11px] font-mono text-[#D4AF37]">
              F2
            </span>
          </Link>
        )}

        {/* Collapsed: New Sale action as an icon */}
        {canNewSale && (
          <SidebarMenu className="hidden group-data-[collapsible=icon]:flex">
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                tooltip="New Sale (F2)"
                className="justify-center border border-[#D4AF37]/30 bg-[#D4AF37]/10 text-[#D4AF37] hover:bg-[#D4AF37]/20 hover:text-white"
              >
                <Link href="/sales/new" onClick={navigate} aria-label="New Sale">
                  <Plus className="size-[19px]!" />
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        )}

        <label className="relative block group-data-[collapsible=icon]:hidden">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-sidebar-foreground/50" />
          <input
            aria-label="Search navigation"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search menu..."
            className="h-9 w-full rounded-lg border border-white/10 bg-white/[0.04] pl-9 pr-3 text-xs text-white outline-none placeholder:text-white/40 focus:border-[#D4AF37]/60 focus:bg-white/[0.07] transition-colors"
          />
        </label>
      </SidebarHeader>

      <SidebarContent className="gap-1 px-2 py-3">
        {GROUPS.map((group) => {
          const sections = group.paths
            .flatMap((path) =>
              NAV_SECTIONS.filter((section) => section.href === path),
            )
            .filter((section) => open(section.href) || Boolean(section.items?.some((item) => open(item.href))))
            .filter(
              (section) =>
                !term ||
                section.title.toLowerCase().includes(term) ||
                section.items?.some((item) =>
                  item.title.toLowerCase().includes(term),
                ),
            );
          if (!sections.length) return null;
          return (
            <SidebarGroup key={group.label} className="px-1 py-1.5">
              <SidebarGroupLabel className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-sidebar-foreground/50">
                {group.label}
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu className="gap-1">
                  {sections.map((section) => {
                    const active =
                      pathname === section.href ||
                      (section.href !== "/" &&
                        pathname.startsWith(section.href + "/")) ||
                      Boolean(section.items?.some(
                        (item) => pathname === item.href || pathname.startsWith(item.href + "/"),
                      ));
                    const isExpanded =
                      Boolean(term) || (expanded[section.href] ?? active);
                    const children = section.items?.filter(
                      (item) => open(item.href) && !disabledPaths.has(item.href),
                    ).filter(
                      (item) =>
                        !term ||
                        section.title.toLowerCase().includes(term) ||
                        item.title.toLowerCase().includes(term),
                    );
                    const subId = `navigation-${section.href.replaceAll("/", "-") || "home"}`;
                    return (
                      <SidebarMenuItem key={section.href}>
                        <SidebarMenuButton
                          asChild
                          isActive={active}
                          tooltip={section.title}
                          className="h-10 rounded-xl px-3 text-[14px] font-medium transition-all data-active:font-semibold hover:bg-white/5"
                        >
                          <Link
                            href={section.href}
                            onClick={navigate}
                            aria-current={
                              pathname === section.href ? "page" : undefined
                            }
                          >
                            <section.icon className="size-[18px]! shrink-0 opacity-80 group-data-[active=true]:opacity-100 group-data-[active=true]:text-[#D4AF37]" />
                            <span className="truncate">{section.title === "Manage / Delete Data" ? "Data & recycle bin" : section.title}</span>
                          </Link>
                        </SidebarMenuButton>
                        {children && (
                          <SidebarMenuAction
                            aria-label={`${isExpanded ? "Collapse" : "Expand"} ${section.title}`}
                            aria-expanded={isExpanded}
                            aria-controls={subId}
                            className="top-2 right-2 size-7 rounded-md text-sidebar-foreground/60 hover:text-white hover:bg-white/10"
                            onClick={() => {
                              if (state === "collapsed") setOpen(true);
                              setExpanded((prev) => ({
                                ...prev,
                                [section.href]: !isExpanded,
                              }));
                            }}
                          >
                            <ChevronDown
                              className={`h-4 w-4 transition-transform duration-200 ${isExpanded ? "rotate-180" : ""}`}
                            />
                          </SidebarMenuAction>
                        )}
                        {children && isExpanded && (
                          <SidebarMenuSub
                            id={subId}
                            className="ml-5 mr-1 mt-1 gap-1 border-l border-[#2E2E2E] pl-2.5"
                          >
                            {children.map((item) => (
                              <SidebarMenuSubItem key={item.href}>
                                <SidebarMenuSubButton
                                  asChild
                                  isActive={pathname === item.href}
                                  className="h-9 rounded-lg px-2.5 text-[13px]! text-sidebar-foreground/70 transition-all hover:text-white hover:bg-white/5 data-active:text-[#F2D58A] data-active:bg-[#D4AF37]/15 data-active:font-medium"
                                >
                                  <Link
                                    href={item.href}
                                    onClick={navigate}
                                    aria-current={
                                      pathname === item.href
                                        ? "page"
                                        : undefined
                                    }
                                  >
                                    <span className="truncate">{item.title}</span>
                                  </Link>
                                </SidebarMenuSubButton>
                              </SidebarMenuSubItem>
                            ))}
                          </SidebarMenuSub>
                        )}
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          );
        })}
        {term &&
          !NAV_SECTIONS.some(
            (section) =>
              section.title.toLowerCase().includes(term) ||
              section.items?.some((item) =>
                item.title.toLowerCase().includes(term),
              ),
          ) && (
            <p className="px-4 py-6 text-xs text-sidebar-foreground/50 text-center">
              No menu items match “{search}”.
            </p>
          )}
      </SidebarContent>

      <SidebarFooter className="border-t border-[#262626] p-2.5">
        {/* User profile preview at bottom */}
        <div className="flex items-center gap-2.5 px-2 py-2 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
          <Avatar className="h-8 w-8 shrink-0 border border-[#D4AF37]/30 bg-black/40">
            <AvatarFallback className="bg-[#D4AF37]/15 text-[#D4AF37] text-[11px] font-bold">
              {userInitials}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
            <p className="truncate text-xs font-semibold text-white">
              {userName}
            </p>
            <div className="flex items-center gap-1.5 mt-0.5">
              <ShieldCheck className="h-3 w-3 text-[#D4AF37]" />
              <span className="text-[10px] uppercase tracking-wider text-sidebar-foreground/60 capitalize">
                {role ? role.replace("_", " ") : "Operator"}
              </span>
            </div>
          </div>
        </div>

        {/* Collapse / Expand toggle button */}
        <SidebarMenu className="hidden md:flex">
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip={state === "collapsed" ? "Expand menu" : "Collapse menu"}
              onClick={() => setOpen(state === "collapsed")}
              aria-label={state === "collapsed" ? "Expand menu" : "Collapse menu"}
              className="h-9 rounded-xl px-2.5 text-xs text-sidebar-foreground/70 hover:text-white hover:bg-white/5 transition-colors"
            >
              {state === "collapsed" ? (
                <PanelLeftOpen className="size-[18px]! text-[#D4AF37]" />
              ) : (
                <PanelLeftClose className="size-[18px]!" />
              )}
              <span className="text-xs">Collapse sidebar</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
