import { useState, type FormEvent } from "react";
import { ExternalLink, FileText, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  deleteSubdivisionPdf,
  subdivisionPdfTabs,
  saveSubdivisionPdf,
  type VisiblePdf,
} from "@/api/subdivisionPdfs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useSubdivisionPdfs } from "@/hooks/use-subdivision-pdfs";

export function AdminSubdivisionPdfs({ scope, title }: { scope: string; title: string }) {
  const { documents, loading, error, refresh } = useSubdivisionPdfs(scope);
  const [editing, setEditing] = useState<VisiblePdf | null | undefined>();
  const [name, setName] = useState("");
  const [tabs, setTabs] = useState<string[]>([]);
  const [file, setFile] = useState<File>();
  const [content, setContent] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");

  function open(pdf: VisiblePdf | null) {
    setEditing(pdf);
    setName(pdf?.title ?? "");
    setTabs(pdf?.tabs ?? []);
    setFile(undefined);
    setContent(pdf?.content ?? "");
    setFormError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (tabs.length === 0) {
      setFormError("Choose at least one guide tab.");
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      await saveSubdivisionPdf(scope, editing?.id, name, tabs, file, content);
      setEditing(undefined);
      refresh();
      toast.success(editing ? "PDF updated" : "PDF uploaded");
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Could not save the PDF.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(pdf: VisiblePdf) {
    if (
      !window.confirm(
        pdf.bundle
          ? `Remove all ${pdf.tabs.length} submitted tabs and their files from this guide?`
          : `Delete “${pdf.title}” from this subdivision and its tabs?`,
      )
    )
      return;
    setBusy(true);
    try {
      await deleteSubdivisionPdf(scope, pdf.id);
      refresh();
      toast.success("PDF deleted");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not delete the PDF.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b p-4 sm:p-5">
        <div>
          <h3 className="text-lg font-semibold">{title}</h3>
          <p className="text-sm text-muted-foreground">PDF documents</p>
        </div>
        <Button onClick={() => open(null)} disabled={busy || loading || Boolean(error)}>
          <Plus className="size-4" /> Upload PDF to tabs
        </Button>
      </header>
      {loading ? (
        <p role="status" className="p-4">
          Loading PDFs…
        </p>
      ) : error ? (
        <p role="alert" className="p-4">
          {error}{" "}
          <button type="button" className="underline" onClick={refresh}>
            Try again
          </button>
        </p>
      ) : documents.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">
          No PDFs have been added to this subdivision.
        </p>
      ) : (
        <ul className="divide-y">
          {documents.map((pdf) => (
            <li
              key={pdf.id}
              className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5"
            >
              <div className="flex min-w-0 items-start gap-3">
                <FileText className="mt-1 size-5 shrink-0 text-primary" aria-hidden="true" />
                <div className="min-w-0 break-words">
                  <p className="font-medium">{pdf.title}</p>
                  <p className="text-sm text-muted-foreground">{pdf.tabs.join(" · ")}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {pdf.url && (
                  <Button asChild variant="outline" size="sm">
                    <a
                      href={pdf.url}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Review ${pdf.title}`}
                    >
                      <ExternalLink className="size-4" /> Review
                    </a>
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || !!pdf.bundle}
                  onClick={() => open(pdf)}
                  aria-label={`Edit ${pdf.title}`}
                >
                  <Pencil className="size-4" /> Edit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void remove(pdf)}
                  aria-label={`Delete ${pdf.title}`}
                >
                  <Trash2 className="size-4" /> Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={editing !== undefined}
        onOpenChange={(show) => !show && !busy && setEditing(undefined)}
      >
        <DialogContent className="max-h-[90dvh] overflow-auto">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit PDF" : "Upload PDF to tabs"}</DialogTitle>
            <DialogDescription>{title}</DialogDescription>
          </DialogHeader>
          <form onSubmit={(event) => void save(event)} className="space-y-4">
            <label className="block space-y-2 text-sm font-medium">
              Document title
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                maxLength={200}
                disabled={busy}
              />
            </label>
            <fieldset disabled={busy} className="rounded-lg border border-border bg-muted/30 p-3">
              <legend className="px-1 text-sm font-semibold">Choose where this PDF appears</legend>
              <p className="mb-2 text-sm text-muted-foreground">Select one or more guide tabs.</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {subdivisionPdfTabs.map((tab) => (
                  <label key={tab} className="flex min-h-9 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={tabs.includes(tab)}
                      onChange={(event) =>
                        setTabs(
                          event.target.checked
                            ? [...tabs, tab]
                            : tabs.filter((item) => item !== tab),
                        )
                      }
                    />
                    {tab}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="block space-y-2 text-sm font-medium">
              {editing?.url ? "Replace PDF (optional)" : "PDF file (optional)"}
              <Input
                type="file"
                accept=".pdf,application/pdf"
                disabled={busy}
                onChange={(event) => {
                  const selected = event.target.files?.[0];
                  setFile(selected);
                  if (selected && !name.trim()) setName(selected.name.replace(/\.pdf$/i, ""));
                }}
              />
              <span className="block text-xs text-muted-foreground">Maximum 25 MB</span>
            </label>
            <label className="block space-y-2 text-sm font-medium">
              Tab content (optional)
              <Textarea
                rows={5}
                value={content}
                onChange={(event) => setContent(event.target.value)}
                maxLength={40000}
                disabled={busy}
                dir="auto"
              />
            </label>
            {formError && (
              <p role="alert" className="text-sm text-destructive">
                {formError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setEditing(undefined)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Saving…" : editing ? "Save changes" : "Upload PDF"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
