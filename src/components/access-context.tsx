"use client";

import { createContext, useContext, type ReactNode } from "react";
import { fullPermissions, hasAnyWrite, isFullRole, presetForRole, type Action, type Area, type Permissions } from "../../convex/lib/permissions";

export type AccessInfo = {
  role: string;
  /** Full control, including shop-wide customisation (custom fields, dropdown lists). */
  isOwner: boolean;
  /** Owner or Admin: every menu and action. */
  isFull: boolean;
  /** No Add / Edit / Delete anywhere: can open screens but every save is blocked on the server. */
  isViewOnly: boolean;
  /** View / Add / Edit / Delete per sidebar menu, as ticked by the Owner. */
  permissions: Permissions;
  /** May change shop settings (preferences, custom fields): Owner / Admin, or staff with Settings Edit ticked. */
  canEditSettings: boolean;
  can: (area: Area, action: Action) => boolean;
};

function accessInfo(role: string, permissions: Permissions | undefined): AccessInfo {
  const isFull = isFullRole(role);
  // The server's rights (all ticked for Owner / Admin, except menus it has closed).
  const perms = permissions ?? (isFull ? fullPermissions() : presetForRole(role));
  return {
    role,
    isOwner: role === "owner",
    isFull,
    isViewOnly: !isFull && !hasAnyWrite(perms),
    permissions: perms,
    canEditSettings: perms.settings.edit,
    can: (area, action) => perms[area][action],
  };
}

const AccessContext = createContext<AccessInfo>(accessInfo("", presetForRole("staff")));

export function AccessProvider({ role, permissions, children }: { role: string; permissions: Permissions; children: ReactNode }) {
  return <AccessContext.Provider value={accessInfo(role, permissions)}>{children}</AccessContext.Provider>;
}

export function useAccessInfo() {
  return useContext(AccessContext);
}
