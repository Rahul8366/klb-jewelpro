"use client";

import { useState } from "react";
import { useAction } from "convex/react";
import { Check } from "lucide-react";
import { api } from "../../convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/toaster";

/**
 * The current company's "Current" label. For the Owner it is also the private
 * switch: a click opens a plain number box, and the right code hides or shows
 * Daily Sales everywhere (convex/hiddenMode.ts). It looks and feels like plain
 * text on purpose: no pointer, no hover, nothing to tab to.
 */
export function CurrentBadge({ owner }: { owner: boolean }) {
  const toggle = useAction(api.hiddenMode.toggle);
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!code || busy) return;
    setBusy(true);
    try {
      const result = await toggle({ code });
      if (result.ok) {
        toast.success("Done");
        setOpen(false);
      } else if (result.needsGstCompany) {
        toast.error("Add a GST Billing company first, then try again.");
        setOpen(false);
      } else {
        toast.error("Wrong code");
      }
    } catch {
      toast.error("Wrong code");
    } finally {
      setCode("");
      setBusy(false);
    }
  }

  return (
    <>
      <Badge variant="secondary" className="gap-1 select-none" onClick={owner ? () => setOpen(true) : undefined}>
        <Check className="h-3 w-3" />Current
      </Badge>
      {owner && (
        <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) setCode(""); }}>
          <DialogContent className="max-w-[16rem] p-4 sm:max-w-[16rem]" aria-describedby={undefined}>
            <DialogTitle className="sr-only">Code</DialogTitle>
            <form className="flex gap-2 pt-4" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
              <Input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={6}
                autoFocus
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
                className="text-center text-lg tracking-[0.5em]"
                aria-label="Code"
              />
              <Button type="submit" disabled={busy || !code}>OK</Button>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
