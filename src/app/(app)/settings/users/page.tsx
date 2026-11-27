"use client";
import { getUserErrorMessage } from "@/lib/user-error";

import { useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { Hash, KeyRound, Lock, LockOpen, Plus, ShieldAlert, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/toaster";
import { PasscodeBoxes } from "@/components/app-lock-gate";
import type { Doc, Id } from "../../../../../convex/_generated/dataModel";
import {
  ACTIONS,
  AREAS,
  AREA_KEYS,
  PRESETS,
  accessFromPermissions,
  presetForRole,
  type Action,
  type Area,
  type Permissions,
} from "../../../../../convex/lib/permissions";
import { companyTypeLabel } from "../../../../../convex/lib/companyType";

type Role = Doc<"memberships">["role"];

/** Roles offered now: Admin (everything) or Staff (ticked menus). */
const ROLE_CHOICES: { value: Role; label: string }[] = [
  { value: "staff", label: "Staff (choose access)" },
  { value: "admin", label: "Administrator (full access)" },
];
const ACTION_HEAD: Record<Action, string> = { view: "View", add: "Add", edit: "Edit", delete: "Delete" };
const viewOnlyArea = (area: Area) => area === "home" || area === "reports";

/** Ticks one box, keeping the rules: Add / Edit / Delete need View; no View means nothing. */
function toggle(permissions: Permissions, area: Area, action: Action, on: boolean): Permissions {
  const rights = { ...permissions[area], [action]: on };
  if (action === "view" && !on) Object.assign(rights, { add: false, edit: false, delete: false });
  if (action !== "view" && on) rights.view = true;
  return { ...permissions, [area]: rights };
}

/** The View / Add / Edit / Delete grid, one row per sidebar menu. */
function AccessGrid({ value, onChange }: { value: Permissions; onChange: (next: Permissions) => void }) {
  const allOn = (action: Action) => AREA_KEYS.filter((a) => action === "view" || !viewOnlyArea(a)).every((a) => value[a][action]);
  const setColumn = (action: Action, on: boolean) => {
    let next = value;
    for (const area of AREA_KEYS) if (action === "view" || !viewOnlyArea(area)) next = toggle(next, area, action, on);
    onChange(next);
  };
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-muted-foreground">Quick fill:</span>
        {PRESETS.map((preset) => (
          <Button key={preset.key} type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => onChange(preset.permissions())}>
            {preset.label}
          </Button>
        ))}
      </div>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full min-w-[460px] text-sm">
          <thead className="bg-muted/50 text-xs">
            <tr>
              <th className="px-3 py-2 text-left font-semibold">Menu</th>
              {ACTIONS.map((action) => (
                <th key={action} className="w-16 px-1 py-2 text-center font-semibold">
                  <label className="flex cursor-pointer flex-col items-center gap-1">
                    {ACTION_HEAD[action]}
                    <Checkbox checked={allOn(action)} onCheckedChange={(c) => setColumn(action, c === true)} aria-label={`${ACTION_HEAD[action]} in every menu`} />
                  </label>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {AREAS.map(({ key, label }) => (
              <tr key={key} className="border-t">
                <td className="px-3 py-1.5">{label}</td>
                {ACTIONS.map((action) => (
                  <td key={action} className="px-1 py-1.5 text-center">
                    {action !== "view" && viewOnlyArea(key) ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <Checkbox
                        checked={value[key][action]}
                        onCheckedChange={(c) => onChange(toggle(value, key, action, c === true))}
                        aria-label={`${ACTION_HEAD[action]} ${label}`}
                      />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        Settings opens every settings screen, Booking Years and Audit Trail included; Settings Edit also allows Backup download. Restore, Manage Data, Users and Roles, and Companies stay with the Owner and Admin.
      </p>
    </div>
  );
}

function CreateStaffDialog() {
  const createStaffAccount = useAction(api.memberships.createStaffAccount);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("staff");
  const [permissions, setPermissions] = useState<Permissions>(() => presetForRole("staff"));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setName("");
    setEmail("");
    setPassword("");
    setRole("staff");
    setPermissions(presetForRole("staff"));
    setError(null);
  }

  async function handleCreate() {
    setError(null);
    setSubmitting(true);
    try {
      await createStaffAccount({ email, password, name, role, access: role === "staff" ? accessFromPermissions(permissions) : undefined });
      toast.success(`Login created for ${name.trim()}.`);
      reset();
      setOpen(false);
    } catch (e) {
      setError(getUserErrorMessage(e, "Could not create the login."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus className="h-4 w-4" />
          Create Staff Login
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Create a staff login</DialogTitle>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void handleCreate(); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="staff-name">Name</Label>
              <Input id="staff-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Staff name" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="staff-email">Email (used to sign in)</Label>
              <Input id="staff-email" value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="staff@example.com" autoComplete="off" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="staff-password">Password</Label>
              <Input id="staff-password" value={password} onChange={(e) => setPassword(e.target.value)} type="password" minLength={8} placeholder="At least 8 characters" autoComplete="new-password" />
            </div>
            <div className="grid gap-1.5">
              <Label>Role</Label>
              <Select value={role} onValueChange={(v) => setRole(v as Role)}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ROLE_CHOICES.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          {role === "staff" ? (
            <div className="grid gap-1.5">
              <Label>Access</Label>
              <AccessGrid value={permissions} onChange={setPermissions} />
            </div>
          ) : (
            <p className="rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">An Administrator can open every menu and add, edit and delete everything.</p>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" disabled={submitting}>{submitting ? "Creating…" : "Create login"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type CompanyAccessRow = { organizationId: Id<"organizations">; name: string; companyType?: string; current: boolean; full: boolean; enabled: boolean; permissions: Permissions };

/** Access for one staff login: which companies it can open, and its ticks in each. */
function AccessDialog({ member, onClose }: { member: { _id: Id<"memberships">; name: string; permissions: Permissions }; onClose: () => void }) {
  const companies = useQuery(api.memberships.companyAccess, { membershipId: member._id });
  if (companies === undefined) return null;
  return <CompanyAccessEditor member={member} companies={companies} onClose={onClose} />;
}

function CompanyAccessEditor({ member, companies, onClose }: { member: { _id: Id<"memberships">; name: string }; companies: CompanyAccessRow[]; onClose: () => void }) {
  const setCompanyAccess = useMutation(api.memberships.setCompanyAccess);
  const [rows, setRows] = useState<CompanyAccessRow[]>(companies);
  const [selected, setSelected] = useState<Id<"organizations">>((companies.find((c) => c.current) ?? companies[0])?.organizationId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const row = rows.find((r) => r.organizationId === selected);
  const update = (organizationId: Id<"organizations">, patch: Partial<CompanyAccessRow>) =>
    setRows((prev) => prev.map((r) => (r.organizationId === organizationId ? { ...r, ...patch } : r)));

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await setCompanyAccess({
        membershipId: member._id,
        companies: rows.filter((r) => !r.full).map((r) => ({ organizationId: r.organizationId, enabled: r.enabled, access: accessFromPermissions(r.permissions) })),
      });
      toast.success(`Access saved for ${member.name}.`);
      onClose();
    } catch (e) {
      setError(getUserErrorMessage(e, "Could not save the access."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Access for {member.name}</DialogTitle></DialogHeader>
        <div className="grid gap-1.5">
          <Label>Companies {member.name} can open</Label>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {rows.map((r) => (
              <div
                key={r.organizationId}
                className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm ${r.organizationId === selected ? "border-primary bg-primary/5" : ""}`}
              >
                <Checkbox
                  checked={r.full || r.enabled}
                  disabled={r.full}
                  aria-label={`${member.name} can open ${r.name}`}
                  onCheckedChange={(c) => { update(r.organizationId, { enabled: c === true }); setSelected(r.organizationId); }}
                />
                <button type="button" className="flex-1 text-left" onClick={() => setSelected(r.organizationId)}>
                  <span className="font-medium">{r.name}</span>
                  <span className="block text-xs text-muted-foreground">{companyTypeLabel(r.companyType)}{r.full ? " · full access" : ""}</span>
                </button>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Tick a company to let this login open it, then click its name to set the ticks below for that company.
            While Retail Billing is hidden it is hidden from every login, staff included.
          </p>
        </div>
        {row && !row.full && row.enabled && (
          <div className="grid gap-1.5">
            <Label>What {member.name} can do in {row.name}</Label>
            <AccessGrid value={row.permissions} onChange={(permissions) => update(row.organizationId, { permissions })} />
          </div>
        )}
        {row && !row.full && !row.enabled && (
          <p className="rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">{member.name} cannot open {row.name}. Tick it above to give access.</p>
        )}
        {row?.full && (
          <p className="rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">{member.name} is Owner or Administrator in {row.name}: full access there.</p>
        )}
        <p className="text-xs text-muted-foreground">Changes apply straight away, even if {member.name} is signed in now.</p>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={busy}>{busy ? "Saving…" : "Save access"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ResetPasswordDialog({ membershipId, name }: { membershipId: Id<"memberships">; name: string }) {
  const resetMemberPassword = useAction(api.memberships.resetMemberPassword);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function handleReset() {
    setError(null);
    setSubmitting(true);
    try {
      await resetMemberPassword({ membershipId, newPassword: password });
      setDone(true);
      setPassword("");
    } catch (e) {
      setError(getUserErrorMessage(e, "Could not reset password."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setError(null);
          setDone(false);
          setPassword("");
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" title="Reset password" aria-label={`Reset password for ${name}`}>
          <KeyRound className="h-4 w-4" />
          Reset Password
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reset password for {name}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">Type a new password (at least 8 characters) and tell it to {name}. Their old password stops working at once.</p>
        <div className="grid gap-2">
          <Label>New password</Label>
          <Input value={password} onChange={(e) => setPassword(e.target.value)} type="password" minLength={8} autoComplete="new-password" />
          {error && <p className="text-sm text-destructive">{error}</p>}
          {done && !error && <p className="text-sm text-success">Password updated. {name} can now sign in with the new password.</p>}
        </div>
        <DialogFooter>
          <Button onClick={handleReset} disabled={submitting}>
            {submitting ? "Saving…" : "Reset password"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Owner / Admin sets a new app passcode (the number asked when the app opens) for a staff login. */
function ChangeStaffPasscodeDialog({ membershipId, name }: { membershipId: Id<"memberships">; name: string }) {
  const setMemberAppPin = useAction(api.appSecurity.setMemberAppPin);
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setPin("");
    setConfirmPin("");
    setError(null);
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!/^\d{4,6}$/.test(pin)) return setError("Choose a 4 to 6 digit passcode.");
    if (pin !== confirmPin) return setError("The two passcodes don't match.");
    setError(null);
    setBusy(true);
    try {
      await setMemberAppPin({ membershipId, newPin: pin });
      toast.success(`${name}'s passcode is changed. Tell them the new number.`);
      setOpen(false);
      reset();
    } catch (e) {
      setError(getUserErrorMessage(e, "Could not change the passcode."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) reset(); }}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" aria-label={`Change passcode for ${name}`}>
          <Hash className="h-4 w-4" />
          Change Passcode
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Change passcode for {name}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            The passcode is the 4–6 digit number {name} types when the app opens. Set a new one and tell it to them; the old one stops working at once.
          </p>
          <div className="flex flex-col items-center gap-2">
            <Label htmlFor="staff-pin">New passcode</Label>
            <PasscodeBoxes id="staff-pin" label="New passcode" value={pin} onChange={setPin} autoFocus />
          </div>
          <div className="flex flex-col items-center gap-2">
            <Label htmlFor="staff-pin-confirm">Type it again</Label>
            <PasscodeBoxes id="staff-pin-confirm" label="Confirm new passcode" value={confirmPin} onChange={setConfirmPin} />
          </div>
          {error && <p role="alert" className="text-center text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" disabled={busy || pin.length < 4}>{busy ? "Saving…" : "Save passcode"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Lock (with an optional reason shown to the staff member) or unlock a login.
 * The Owner / Admin types their own app passcode (the number asked when the app opens) to confirm.
 */
function LockButton({ membershipId, name, locked }: { membershipId: Id<"memberships">; name: string; locked: boolean }) {
  const lockMemberWithPin = useAction(api.appSecurity.lockMemberWithPin);
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setPin("");
    setReason("");
    setError(null);
  }

  async function confirm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!/^\d{4,6}$/.test(pin)) {
      setError("Enter your 4 to 6 digit passcode.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const result = await lockMemberWithPin({ membershipId, pin, lock: !locked, reason: locked ? undefined : reason.trim() || undefined });
      if (result.done) {
        toast.success(locked ? `${name} is unlocked and can sign in again.` : `${name} is locked.`);
        setOpen(false);
        reset();
      } else if (result.noPasscode) {
        setError("You have no app passcode yet. Set one first (it is asked when the app opens), then lock or unlock.");
      } else if (result.lockedUntil && result.lockedUntil > Date.now()) {
        setError(`Too many wrong passcodes. Try again at ${new Date(result.lockedUntil).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}.`);
        setPin("");
      } else {
        setError("Wrong passcode. Try again.");
        setPin("");
      }
    } catch (e) {
      setError(getUserErrorMessage(e, locked ? "Could not unlock." : "Could not lock."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) reset(); }}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className={locked ? "text-emerald-700" : "text-destructive"} aria-label={`${locked ? "Unlock" : "Lock"} ${name}`}>
          {locked ? <LockOpen className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
          {locked ? "Unlock" : "Lock"}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={confirm} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{locked ? `Unlock ${name}` : `Lock ${name}`}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {locked
              ? `${name} will be able to sign in and work again with the access you gave them.`
              : `${name} will be signed out of the app at once and cannot open any company. They will see "Account locked – please contact the owner" until you unlock them. Nothing they entered is deleted.`}
          </p>
          {!locked && (
            <div className="grid gap-2">
              <Label htmlFor="lock-reason">Reason (optional, shown to {name})</Label>
              <Input id="lock-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. On leave" maxLength={120} />
            </div>
          )}
          <div className="flex flex-col items-center gap-2">
            <Label htmlFor="lock-pin">Enter your passcode to {locked ? "unlock" : "lock"}</Label>
            <PasscodeBoxes id="lock-pin" label="Your passcode" value={pin} onChange={setPin} autoFocus />
          </div>
          {error && <p role="alert" className="text-center text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" variant={locked ? "default" : "destructive"} disabled={busy || pin.length < 4}>
              {busy ? "Checking…" : locked ? "Unlock" : "Lock account"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function UsersAndRolesPage() {
  const members = useQuery(api.memberships.listMembers);
  const updateMemberRole = useMutation(api.memberships.updateMemberRole);
  const removeMember = useMutation(api.memberships.removeMember);
  const [editing, setEditing] = useState<{ _id: Id<"memberships">; name: string; permissions: Permissions } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>, fallback: string) {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(getUserErrorMessage(e, fallback));
    }
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Users and Roles</h1>
          <p className="text-sm text-muted-foreground">
            Choose what each staff login can view, add, edit and delete in every menu. The server checks it on every save.
          </p>
        </div>
        <CreateStaffDialog />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Organization members</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {members === undefined ? (
            <p className="p-6 text-sm text-muted-foreground">Loading…</p>
          ) : members.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-12 text-center">
              <Users className="h-8 w-8 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">No members yet.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {members.map((m) => {
                    const full = m.role === "owner" || m.role === "admin";
                    return (
                      <TableRow key={m._id}>
                        <TableCell>
                          <p className="font-medium">{m.name}</p>
                          {m.email && <p className="text-xs text-muted-foreground">{m.email}</p>}
                        </TableCell>
                        <TableCell>
                          {m.role === "owner" ? (
                            <Badge>Owner</Badge>
                          ) : (
                            <Select
                              value={m.role === "admin" ? "admin" : "staff"}
                              onValueChange={(role) => void run(() => updateMemberRole({ membershipId: m._id, role: role as Role }), "Could not change the role.")}
                            >
                              <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                {ROLE_CHOICES.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
                              </SelectContent>
                            </Select>
                          )}
                        </TableCell>
                        <TableCell>
                          {m.role === "owner" ? (
                            <Badge variant="secondary" className="font-normal">Always active</Badge>
                          ) : m.locked ? (
                            <Badge variant="destructive" className="gap-1"><Lock className="h-3 w-3" />Locked</Badge>
                          ) : (
                            <Badge variant="secondary" className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">Active</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          {m.role !== "owner" && (
                            <div className="flex flex-wrap justify-end gap-1">
                              {!full && (
                                <Button variant="outline" size="sm" onClick={() => setEditing({ _id: m._id, name: m.name, permissions: m.permissions })}>
                                  Access
                                </Button>
                              )}
                              <ResetPasswordDialog membershipId={m._id} name={m.name} />
                              <ChangeStaffPasscodeDialog membershipId={m._id} name={m.name} />
                              <LockButton membershipId={m._id} name={m.name} locked={m.locked} />
                              <Button variant="ghost" size="icon" aria-label={`Remove ${m.name}`} title="Remove" onClick={() => void run(() => removeMember({ membershipId: m._id }), "Could not remove member.")}>
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {editing && <AccessDialog key={editing._id} member={editing} onClose={() => setEditing(null)} />}

      {error && (
        <p className="flex items-center gap-2 text-sm text-destructive">
          <ShieldAlert className="h-4 w-4" />
          {error}
        </p>
      )}
    </div>
  );
}
