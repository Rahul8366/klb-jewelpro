"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Doc } from "../../../../convex/_generated/dataModel";
import { Pencil, Pin, PinOff, Plus, Search, StickyNote, Trash2, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAccessInfo } from "@/components/access-context";
import { toast } from "@/components/toaster";
import { formatPaise, rupeesToPaise } from "@/lib/money";
import { getUserErrorMessage } from "@/lib/user-error";

type Note = Doc<"notes">;
type Kind = Note["kind"];

/** Ready-made categories; any other category can be typed. */
const CATEGORIES = [
  "Salary",
  "Employee Advance",
  "Salary Pending",
  "Employee Deduction",
  "Customer Payment Reminder",
  "Supplier Payment",
  "Business Reminder",
  "Personal",
  "General",
];

/** Calendar day (India time) ↔ timestamp. */
function dayToTime(day: string) {
  return new Date(`${day}T00:00:00+05:30`).getTime();
}
function timeToDay(time: number) {
  return new Date(time + 19_800_000).toISOString().slice(0, 10);
}
function todayDay() {
  return timeToDay(Date.now());
}
function showDate(time: number) {
  return new Date(time).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
}

/** Paid / Partially Paid / Unpaid from the amounts. */
function salaryStatus(note: Pick<Note, "salaryPaise" | "paidPaise">) {
  const salary = note.salaryPaise ?? 0;
  const paid = note.paidPaise ?? 0;
  if (salary > 0 && paid >= salary) return { label: "Paid", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" };
  if (paid > 0) return { label: "Partially Paid", cls: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" };
  return { label: "Unpaid", cls: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" };
}

export default function NotesPage() {
  const { can } = useAccessInfo();
  const allowed = can("notes", "view");
  const notes = useQuery(api.notes.list, allowed ? {} : "skip");
  const setPinned = useMutation(api.notes.setPinned);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [editing, setEditing] = useState<Note | "new" | null>(null);
  const [deleting, setDeleting] = useState<Note | null>(null);

  const categories = useMemo(() => [...new Set([...CATEGORIES, ...(notes ?? []).map((n) => n.category)])].sort(), [notes]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const fromTime = from ? dayToTime(from) : -Infinity;
    const toTime = to ? dayToTime(to) + 86_400_000 - 1 : Infinity;
    return (notes ?? []).filter(
      (n) =>
        (!category || n.category === category) &&
        n.noteDate >= fromTime &&
        n.noteDate <= toTime &&
        (!q || [n.title, n.content, n.employeeName ?? "", n.category, ...n.tags].some((text) => text.toLowerCase().includes(q))),
    );
  }, [notes, search, category, from, to]);
  // Salary still to pay, over the salary notes shown.
  const pending = useMemo(() => {
    const salaryNotes = shown.filter((n) => n.kind === "salary");
    const pendingPaise = salaryNotes.reduce((sum, n) => sum + Math.max(0, (n.salaryPaise ?? 0) - (n.paidPaise ?? 0)), 0);
    const employees = new Set(salaryNotes.filter((n) => (n.salaryPaise ?? 0) > (n.paidPaise ?? 0)).map((n) => n.employeeName?.toLowerCase())).size;
    return { pendingPaise, employees, count: salaryNotes.length };
  }, [shown]);

  if (!allowed) {
    return (
      <Card className="mx-auto mt-8 max-w-md">
        <CardContent className="p-6 text-center text-sm text-muted-foreground">Your login has no access to Notes. Ask the Owner.</CardContent>
      </Card>
    );
  }

  async function togglePin(note: Note) {
    try {
      await setPinned({ id: note._id, pinned: !note.pinned });
    } catch (e) {
      toast.error(getUserErrorMessage(e, "Could not change the pin."));
    }
  }

  const filtered = !!(search || category || from || to);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold"><StickyNote className="h-5 w-5 text-primary" />Notes</h1>
          <p className="text-sm text-muted-foreground">Employee salary records, advances, reminders and other business notes.</p>
        </div>
        <Button onClick={() => setEditing("new")}><Plus className="h-4 w-4" />New note</Button>
      </div>

      {/* Search and filters */}
      <Card>
        <CardContent className="grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_auto_auto_auto] lg:items-end">
          <div className="grid gap-1">
            <Label htmlFor="notes-search" className="text-xs text-muted-foreground">Search</Label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input id="notes-search" placeholder="Title, employee name or text" value={search} onChange={(e) => setSearch(e.target.value)} className="h-9 pl-8" />
            </div>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="notes-category" className="text-xs text-muted-foreground">Category</Label>
            <select id="notes-category" value={category} onChange={(e) => setCategory(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm">
              <option value="">All categories</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="notes-from" className="text-xs text-muted-foreground">From</Label>
            <Input id="notes-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9" />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="notes-to" className="text-xs text-muted-foreground">To</Label>
            <Input id="notes-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9" />
          </div>
          <Button variant="outline" className="h-9" disabled={!filtered} onClick={() => { setSearch(""); setCategory(""); setFrom(""); setTo(""); }}>Clear</Button>
        </CardContent>
      </Card>

      {pending.count > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border bg-muted/40 px-3 py-2 text-sm">
          <span className="flex items-center gap-1.5 font-medium"><Wallet className="h-4 w-4 text-primary" />Salary pending</span>
          <span className="font-mono font-semibold tabular-nums text-destructive">{formatPaise(pending.pendingPaise)}</span>
          <span className="text-muted-foreground">{pending.employees} employee{pending.employees === 1 ? "" : "s"} · {pending.count} salary note{pending.count === 1 ? "" : "s"}{filtered ? " (filtered)" : ""}</span>
        </div>
      )}

      {notes === undefined ? (
        <p className="text-sm text-muted-foreground">Loading notes…</p>
      ) : shown.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 p-10 text-center text-sm text-muted-foreground">
            <StickyNote className="h-8 w-8" />
            {notes.length === 0 ? "No notes yet. Add salary details, advances or reminders with New note." : "No notes match the search or filters."}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((note) => (
            <NoteCard key={note._id} note={note} onEdit={() => setEditing(note)} onPin={() => togglePin(note)} onDelete={() => setDeleting(note)} />
          ))}
        </div>
      )}

      {editing && <NoteDialog note={editing === "new" ? null : editing} categories={categories} onClose={() => setEditing(null)} />}
      {deleting && <DeleteDialog note={deleting} onClose={() => setDeleting(null)} />}
    </div>
  );
}

function NoteCard({ note, onEdit, onPin, onDelete }: { note: Note; onEdit: () => void; onPin: () => void; onDelete: () => void }) {
  const status = note.kind === "salary" ? salaryStatus(note) : null;
  const pendingPaise = Math.max(0, (note.salaryPaise ?? 0) - (note.paidPaise ?? 0));
  return (
    <Card className={`flex flex-col ${note.pinned ? "border-primary/60 ring-1 ring-primary/30" : ""}`}>
      <CardContent className="flex flex-1 flex-col gap-2 p-3">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 truncate font-semibold" title={note.title}>
              {note.pinned && <Pin className="h-3.5 w-3.5 shrink-0 fill-primary text-primary" aria-label="Pinned" />}
              <span className="truncate">{note.title}</span>
            </p>
            <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">{note.category}</span>
              <span>{showDate(note.noteDate)}</span>
            </p>
          </div>
          <div className="flex shrink-0 gap-0.5">
            <Button variant="ghost" size="icon" className="h-8 w-8" title={note.pinned ? "Unpin" : "Pin"} aria-label={note.pinned ? `Unpin ${note.title}` : `Pin ${note.title}`} onClick={onPin}>
              {note.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
            </Button>
            <Button variant="ghost" size="icon" className="h-8 w-8" title="Edit" aria-label={`Edit ${note.title}`} onClick={onEdit}><Pencil className="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:bg-destructive/10" title="Delete" aria-label={`Delete ${note.title}`} onClick={onDelete}><Trash2 className="h-4 w-4" /></Button>
          </div>
        </div>

        {note.kind === "salary" && status && (
          <div className="rounded-md border bg-muted/30 p-2 text-sm">
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="font-medium">{note.employeeName}</span>
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${status.cls}`}>{status.label}</span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div><p className="text-muted-foreground">Salary</p><p className="font-mono font-semibold tabular-nums">{formatPaise(note.salaryPaise ?? 0)}</p></div>
              <div><p className="text-muted-foreground">Paid</p><p className="font-mono font-semibold tabular-nums text-emerald-600">{formatPaise(note.paidPaise ?? 0)}</p></div>
              <div><p className="text-muted-foreground">Pending</p><p className={`font-mono font-semibold tabular-nums ${pendingPaise > 0 ? "text-destructive" : ""}`}>{formatPaise(pendingPaise)}</p></div>
            </div>
            {note.paymentDate && <p className="mt-1 text-xs text-muted-foreground">Payment date: {showDate(note.paymentDate)}</p>}
          </div>
        )}

        {note.content && <p className="line-clamp-3 whitespace-pre-line text-sm text-muted-foreground">{note.content}</p>}
        {note.tags.length > 0 && (
          <div className="mt-auto flex flex-wrap gap-1 pt-1">
            {note.tags.map((tag) => <span key={tag} className="rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground">#{tag}</span>)}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function NoteDialog({ note, categories, onClose }: { note: Note | null; categories: string[]; onClose: () => void }) {
  const create = useMutation(api.notes.create);
  const update = useMutation(api.notes.update);
  const [kind, setKind] = useState<Kind>(note?.kind ?? "general");
  const [title, setTitle] = useState(note?.title ?? "");
  const [category, setCategory] = useState(note?.category ?? "");
  const [noteDate, setNoteDate] = useState(note ? timeToDay(note.noteDate) : todayDay());
  const [content, setContent] = useState(note?.content ?? "");
  const [tags, setTags] = useState(note?.tags.join(", ") ?? "");
  const [pinned, setPinnedState] = useState(note?.pinned ?? false);
  const [employeeName, setEmployeeName] = useState(note?.employeeName ?? "");
  const [salary, setSalary] = useState(note?.salaryPaise !== undefined ? String(note.salaryPaise / 100) : "");
  const [paid, setPaid] = useState(note?.paidPaise !== undefined ? String(note.paidPaise / 100) : "");
  const [paymentDate, setPaymentDate] = useState(note?.paymentDate ? timeToDay(note.paymentDate) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const salaryPaise = rupeesToPaise(salary || "0");
  const paidPaise = rupeesToPaise(paid || "0");
  const pendingPaise = salaryPaise !== null && paidPaise !== null ? salaryPaise - paidPaise : null;
  const status = salaryPaise !== null && paidPaise !== null ? salaryStatus({ salaryPaise, paidPaise }) : null;

  async function save() {
    setError("");
    if (kind === "salary" && (salaryPaise === null || paidPaise === null)) return setError("Enter the amounts as numbers.");
    setBusy(true);
    try {
      const fields = {
        kind,
        title,
        content,
        category: category || (kind === "salary" ? "Salary" : "General"),
        tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
        pinned,
        noteDate: noteDate ? dayToTime(noteDate) : Date.now(),
        ...(kind === "salary"
          ? { employeeName, salaryPaise: salaryPaise ?? 0, paidPaise: paidPaise ?? 0, paymentDate: paymentDate ? dayToTime(paymentDate) : undefined }
          : {}),
      };
      if (note) await update({ id: note._id, ...fields });
      else await create(fields);
      toast.success(note ? "Note updated." : "Note saved.");
      onClose();
    } catch (e) {
      setError(getUserErrorMessage(e, "Could not save the note."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>{note ? "Edit note" : "New note"}</DialogTitle></DialogHeader>
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="grid grid-cols-2 gap-1 rounded-lg border p-1" role="radiogroup" aria-label="Note type">
            {([["general", "Business note"], ["salary", "Employee salary"]] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={kind === value}
                onClick={() => { setKind(value); if (value === "salary" && !category) setCategory("Salary"); }}
                className={`h-9 rounded-md text-sm font-medium transition-colors ${kind === value ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid gap-1">
            <Label htmlFor="note-title">Title</Label>
            <Input id="note-title" required maxLength={120} placeholder={kind === "salary" ? "November Salary Details" : "e.g. Call supplier about gold bar"} value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1">
              <Label htmlFor="note-category">Category</Label>
              <Input id="note-category" list="note-categories" maxLength={40} placeholder="Pick or type" value={category} onChange={(e) => setCategory(e.target.value)} />
              <datalist id="note-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="note-date">Date</Label>
              <Input id="note-date" type="date" value={noteDate} onChange={(e) => setNoteDate(e.target.value)} />
            </div>
          </div>

          {kind === "salary" && (
            <div className="grid gap-3 rounded-lg border bg-muted/30 p-3">
              <div className="grid gap-1">
                <Label htmlFor="note-employee">Employee name</Label>
                <Input id="note-employee" required maxLength={80} placeholder="Ramesh" value={employeeName} onChange={(e) => setEmployeeName(e.target.value)} />
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="grid gap-1">
                  <Label htmlFor="note-salary">Salary amount (₹)</Label>
                  <Input id="note-salary" required inputMode="decimal" placeholder="18000" value={salary} onChange={(e) => setSalary(e.target.value)} className="text-right font-mono" />
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="note-paid">Paid amount (₹)</Label>
                  <Input id="note-paid" inputMode="decimal" placeholder="10000" value={paid} onChange={(e) => setPaid(e.target.value)} className="text-right font-mono" />
                </div>
                <div className="grid gap-1">
                  <Label>Pending (₹)</Label>
                  <p className={`flex h-11 items-center justify-end rounded-lg border bg-background px-3 font-mono text-sm tabular-nums md:h-9 ${pendingPaise !== null && pendingPaise > 0 ? "text-destructive" : ""}`}>
                    {pendingPaise === null ? "—" : formatPaise(Math.max(0, pendingPaise))}
                  </p>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
                <div className="grid gap-1">
                  <Label htmlFor="note-payment-date">Payment date</Label>
                  <Input id="note-payment-date" type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} />
                </div>
                <p className="text-sm">Status: {status && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${status.cls}`}>{status.label}</span>}</p>
              </div>
            </div>
          )}

          <div className="grid gap-1">
            <Label htmlFor="note-content">{kind === "salary" ? "Additional note" : "Note"}</Label>
            <Textarea id="note-content" rows={4} maxLength={5000} placeholder={kind === "salary" ? "Remaining salary will be paid next week." : "Write the details…"} value={content} onChange={(e) => setContent(e.target.value)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <div className="grid gap-1">
              <Label htmlFor="note-tags">Tags (comma separated)</Label>
              <Input id="note-tags" placeholder="november, staff" value={tags} onChange={(e) => setTags(e.target.value)} />
            </div>
            <label className="flex h-9 items-center gap-2 text-sm">
              <Switch checked={pinned} onCheckedChange={setPinnedState} aria-label="Pin this note" />Pin
            </label>
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? "Saving…" : note ? "Save changes" : "Save note"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({ note, onClose }: { note: Note; onClose: () => void }) {
  const remove = useMutation(api.notes.remove);
  const [busy, setBusy] = useState(false);
  async function confirm() {
    setBusy(true);
    try {
      await remove({ id: note._id });
      toast.success("Note deleted.");
      onClose();
    } catch (e) {
      toast.error(getUserErrorMessage(e, "Could not delete the note."));
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle>Delete this note?</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">&ldquo;{note.title}&rdquo; will be removed from Notes.</p>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" disabled={busy} onClick={confirm}>{busy ? "Deleting…" : "Delete"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
