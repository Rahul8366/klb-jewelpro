"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { toast } from "@/components/toaster";
import { Camera, CheckCircle2, Eye, FileText, PackageCheck } from "lucide-react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { useAccessInfo } from "@/components/access-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getUserErrorMessage } from "@/lib/user-error";

export type HandoverRow = {
  _id: Id<"sales">;
  invoiceNumber: string;
  customerName: string;
  status: string;
  handedOverAt?: number;
  handoverSeenAt?: number;
  handoverVerifiedAt?: number;
  billedInvoiceNumber: string | null;
};

const when = (ms: number) =>
  new Date(ms).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * Sale Orders → Handover column. The flow:
 * 1. Staff: "Handover" → photo (customer with the bill / piece) + note.
 * 2. Owner / Admin: "View" the photo → "Mark Success".
 * 3. "Make Bill" opens New Sale filled from the order; the bill is linked to it.
 */
export function OrderHandoverCell({ row }: { row: HandoverRow }) {
  const access = useAccessInfo();
  const canRecord = access.can("sale", "add") || access.can("sale", "edit");
  const [recordOpen, setRecordOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);

  if (!row.handedOverAt) {
    if (row.status !== "finalized") return <span className="text-xs text-muted-foreground">Cancelled</span>;
    return (
      <>
        {canRecord ? (
          <Button size="sm" variant="outline" onClick={() => setRecordOpen(true)}>
            <PackageCheck className="h-4 w-4" />
            Handover
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">Not delivered</span>
        )}
        {recordOpen && <RecordHandoverDialog row={row} onClose={() => setRecordOpen(false)} />}
      </>
    );
  }

  const isNew = access.isFull && !row.handoverSeenAt;
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {row.billedInvoiceNumber ? (
        <Badge variant="secondary">Billed {row.billedInvoiceNumber}</Badge>
      ) : row.handoverVerifiedAt ? (
        <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
          <CheckCircle2 className="mr-1 h-3 w-3" /> Success
        </Badge>
      ) : (
        <Badge variant="outline">Delivered · awaiting owner</Badge>
      )}
      {isNew && <Badge className="bg-amber-500 text-white hover:bg-amber-500">New</Badge>}
      <Button size="sm" variant={isNew ? "default" : "ghost"} onClick={() => setViewOpen(true)}>
        <Eye className="h-4 w-4" />
        View
      </Button>
      {row.handoverVerifiedAt && !row.billedInvoiceNumber && access.can("sale", "add") && (
        <Button size="sm" asChild>
          <Link href={`/sales/new?fromOrder=${row._id}`}>
            <FileText className="h-4 w-4" />
            Make Bill
          </Link>
        </Button>
      )}
      {viewOpen && <ViewHandoverDialog saleId={row._id} onClose={() => setViewOpen(false)} />}
    </div>
  );
}

function RecordHandoverDialog({ row, onClose }: { row: HandoverRow; onClose: () => void }) {
  const generateUploadUrl = useMutation(api.orderHandover.generateUploadUrl);
  const markHandedOver = useMutation(api.orderHandover.markHandedOver);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  function pick(next: File | undefined) {
    setError(null);
    if (!next) return;
    if (!next.type.startsWith("image/")) return setError("Choose a photo (JPG or PNG).");
    if (next.size > 10 * 1024 * 1024) return setError("The photo is over 10 MB. Take it again at a lower size.");
    setFile(next);
    setPreview(URL.createObjectURL(next));
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return setError("Take or choose a photo of the handover first.");
    setBusy(true);
    setError(null);
    try {
      const url = await generateUploadUrl();
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type }, body: file });
      if (!res.ok) throw new Error("Upload failed — check the internet and try again.");
      const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
      await markHandedOver({ saleId: row._id, photoStorageId: storageId, note: note.trim() || undefined });
      toast.success(`${row.invoiceNumber} marked as handed over. The owner can now check it.`);
      onClose();
    } catch (e) {
      setError(getUserErrorMessage(e, "Could not save the handover."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Handover {row.invoiceNumber} to {row.customerName}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Take a photo of the customer with the bill or the piece. The owner checks it and marks it a success before the bill is made.
          </p>
          <div className="flex flex-col gap-2">
            <Label htmlFor="handover-photo">Photo</Label>
            <label
              htmlFor="handover-photo"
              className="flex min-h-40 cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-md border border-dashed bg-muted/30 text-sm text-muted-foreground hover:bg-muted/50"
            >
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element -- local preview of the chosen photo
                <img src={preview} alt="Handover photo" className="max-h-72 w-full object-contain" />
              ) : (
                <>
                  <Camera className="h-8 w-8" />
                  Tap to take or choose a photo
                </>
              )}
            </label>
            <input id="handover-photo" type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="handover-note">Note (optional)</Label>
            <Input id="handover-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Given to customer's son at home" maxLength={200} />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy || !file}>{busy ? "Uploading…" : "Save handover"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ViewHandoverDialog({ saleId, onClose }: { saleId: Id<"sales">; onClose: () => void }) {
  const access = useAccessInfo();
  const data = useQuery(api.orderHandover.get, { saleId });
  const markSeen = useMutation(api.orderHandover.markSeen);
  const verify = useMutation(api.orderHandover.verify);
  const undo = useMutation(api.orderHandover.undo);
  const [busy, setBusy] = useState(false);
  const [confirmUndo, setConfirmUndo] = useState(false);

  useEffect(() => {
    if (access.isFull && data && !data.seenAt) void markSeen({ saleId });
  }, [access.isFull, data, markSeen, saleId]);

  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(done);
      onClose();
    } catch (e) {
      toast.error(getUserErrorMessage(e, "Could not save."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Handover {data ? `${data.invoiceNumber} · ${data.customerName}` : ""}</DialogTitle>
        </DialogHeader>
        {data === undefined ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : data === null ? (
          <p className="text-sm text-muted-foreground">This order has no handover recorded.</p>
        ) : (
          <div className="flex flex-col gap-3">
            {data.photoUrl ? (
              <a href={data.photoUrl} target="_blank" rel="noreferrer" title="Open the full photo">
                {/* eslint-disable-next-line @next/next/no-img-element -- photo served from Convex storage */}
                <img src={data.photoUrl} alt={`Handover of ${data.invoiceNumber}`} className="max-h-[60vh] w-full rounded-md border object-contain" />
              </a>
            ) : (
              <p className="text-sm text-muted-foreground">Photo not available.</p>
            )}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Handed over by</dt>
              <dd>{data.handedOverBy}</dd>
              <dt className="text-muted-foreground">On</dt>
              <dd>{when(data.handedOverAt)}</dd>
              {data.note && (
                <>
                  <dt className="text-muted-foreground">Note</dt>
                  <dd>{data.note}</dd>
                </>
              )}
              {data.verifiedAt && (
                <>
                  <dt className="text-muted-foreground">Marked success</dt>
                  <dd>{data.verifiedBy} · {when(data.verifiedAt)}</dd>
                </>
              )}
              {data.billedInvoiceNumber && (
                <>
                  <dt className="text-muted-foreground">Bill</dt>
                  <dd>{data.billedInvoiceNumber}</dd>
                </>
              )}
            </dl>
          </div>
        )}
        {data && access.isFull && (
          <DialogFooter className="gap-2 sm:justify-between">
            {!data.billedInvoiceNumber ? (
              confirmUndo ? (
                <Button variant="destructive" disabled={busy} onClick={() => run(() => undo({ saleId }), "Handover removed. Staff can record it again.")}>
                  Yes, remove handover
                </Button>
              ) : (
                <Button variant="ghost" className="text-destructive" disabled={busy} onClick={() => setConfirmUndo(true)}>
                  Not correct — remove
                </Button>
              )
            ) : (
              <span />
            )}
            {!data.verifiedAt && (
              <Button disabled={busy} onClick={() => run(() => verify({ saleId }), "Marked success. You can now make the bill.")}>
                <CheckCircle2 className="h-4 w-4" />
                Mark Success
              </Button>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
