"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { RotateCcw, Trash2 } from "lucide-react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { useAccessInfo } from "@/components/access-context";
import { getUserErrorMessage } from "@/lib/user-error";

/** Red "Deleted" tag for a soft-deleted bill in a list; hover shows when and why it was deleted. */
export function DeletedBadge({ deletedAt, reason }: { deletedAt?: number; reason?: string }) {
  const when = deletedAt ? new Date(deletedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "";
  const title = ["Soft deleted", when && `on ${when}`, reason && `· Reason: ${reason}`].filter(Boolean).join(" ");
  return (
    <span
      title={title}
      className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2 py-0.5 text-[11px] font-semibold text-white shadow-xs dark:bg-red-700"
    >
      <Trash2 className="h-3 w-3" />
      Deleted
    </span>
  );
}

/** One line under a deleted bill's details: when and why. */
export function DeletedNote({ deletedAt, reason }: { deletedAt?: number; reason?: string }) {
  return (
    <p className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
      This bill was soft deleted{deletedAt ? ` on ${new Date(deletedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}` : ""}. Its stock and balance effects were reversed.
      {reason ? ` Reason: ${reason}` : ""}
    </p>
  );
}

/** Red toggle in a bill list's filter bar: show only the deleted bills (or go back to the live ones). */
export function DeletedToggle({ active, count, onChange }: { active: boolean; count: number; onChange: (active: boolean) => void }) {
  return (
    <Button
      type="button"
      size="sm"
      variant={active ? "destructive" : "outline"}
      className={active ? "h-8.5" : "h-8.5 border-red-300 text-red-600 hover:bg-red-50 hover:text-red-700 dark:border-red-900 dark:hover:bg-red-950/40"}
      aria-pressed={active}
      onClick={() => onChange(!active)}
    >
      <Trash2 className="h-3.5 w-3.5" />
      {active ? "Showing deleted · Back to bills" : `Deleted (${count})`}
    </Button>
  );
}

/**
 * Restore a soft-deleted bill: it is booked again, so stock, balance and payments
 * come back. Needs the same Delete permission as deleting it.
 */
export function RestoreBillButton({
  table,
  id,
  name,
  compact = false,
  onRestored,
}: {
  table: "sales" | "purchases";
  id: string;
  name: string;
  compact?: boolean;
  onRestored?: () => void;
}) {
  const { can } = useAccessInfo();
  const restoreSale = useMutation(api.sales.restore);
  const restorePurchase = useMutation(api.purchases.restore);
  const [busy, setBusy] = useState(false);
  if (!can(table === "sales" ? "sale" : "purchase", "delete")) return null;
  return (
    <Button
      type="button"
      variant="outline"
      size={compact ? "sm" : "sm"}
      className={`border-emerald-300 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 dark:border-emerald-900 dark:text-emerald-400 dark:hover:bg-emerald-950/40 ${compact ? "h-7 px-2 text-xs" : ""}`}
      disabled={busy}
      title={`Restore ${name}`}
      onClick={async (e) => {
        e.stopPropagation();
        if (!window.confirm(`Restore bill ${name}? It is booked again: stock, ${table === "sales" ? "customer" : "supplier"} balance and payments come back.`)) return;
        setBusy(true);
        try {
          const result = table === "sales" ? await restoreSale({ saleId: id as Id<"sales"> }) : await restorePurchase({ purchaseId: id as Id<"purchases"> });
          if (result.renumbered) window.alert(`Restored. Its old number ${name} is now used by another bill, so it was given number ${result.invoiceNumber}.`);
          onRestored?.();
        } catch (err) {
          window.alert(getUserErrorMessage(err, "Could not restore this bill."));
        } finally {
          setBusy(false);
        }
      }}
    >
      <RotateCcw className="h-3.5 w-3.5" />
      Restore
    </Button>
  );
}
