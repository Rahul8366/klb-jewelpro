"use client";
import { useAccessInfo } from "@/components/access-context";
import { TABLE_AREA } from "../../convex/lib/permissions";
import { getUserErrorMessage } from "@/lib/user-error";
import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Trash2 } from "lucide-react";
export function DeleteRecordButton({
  table,
  id,
  name,
  confirmMessage,
}: {
  table: string;
  id: string;
  name: string;
  /** Replaces the default "Move ... to the recycle bin?" question. */
  confirmMessage?: string;
}) {
  const { can } = useAccessInfo();
  const canDelete = TABLE_AREA[table] ? can(TABLE_AREA[table], "delete") : can("home", "delete");
  const remove = useMutation(api.dataManagement.remove);
  const [busy, setBusy] = useState(false);
  if (!canDelete) return null;
  return (
    <Button
      variant="ghost"
      size="sm"
      className="text-destructive hover:text-destructive"
      disabled={busy}
      aria-label={`Delete ${name}`}
      onClick={async (e) => {
        e.stopPropagation();
        if (
          !window.confirm(
            confirmMessage ??
            `Move ${name} to the recycle bin? Records used by transactions are protected.`,
          )
        )
          return;
        setBusy(true);
        try {
          await remove({ table, id });
        } catch (e) {
          window.alert(getUserErrorMessage(e, "Unable to delete"));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Trash2 className="h-4 w-4" />
      Delete
    </Button>
  );
}
