import { useEffect, useRef } from "react";
import { fileOpenHandlers, footingContext, trackLibraryActivity } from "@/api/libraryActivity";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { footingPdfScope } from "@/api/subdivisionPdfs";
import { apiUrl } from "@/api/client";
import { useSubdivisionPdfs } from "@/hooks/use-subdivision-pdfs";

export function ConcreteFootingReferencesPage() {
  const [params, setParams] = useSearchParams();
  const { documents, loading, error, refresh } = useSubdivisionPdfs(footingPdfScope);
  const selectedFile = params.get("file");
  const pdfs = documents.filter((document) => document.url);
  const library = pdfs.filter((document) => document.tabs.includes("Reference Library"));
  const pdf = selectedFile ? pdfs.find(({ id }) => id === selectedFile) : library[0];
  const options = pdf && !library.includes(pdf) ? [pdf, ...library] : library;
  const requestedPage = params.get("page") ?? "";
  const previewUrl =
    pdf && pdf.id === selectedFile && !pdf.replaced && /^[1-9]\d*$/.test(requestedPage)
      ? `${pdf.url}#page=${requestedPage}`
      : pdf?.url;

  const lastPreview = useRef<string | undefined>(undefined);
  const context = `${footingContext} / Reference PDFs`;

  useEffect(() => {
    if (!pdf || lastPreview.current === pdf.id) return;
    lastPreview.current = pdf.id;
    trackLibraryActivity("file", pdf.filename, context);
  }, [pdf, context]);

  return (
    <section className="page-shell space-y-4 py-8">
      <h1 className="text-3xl font-semibold">Reference PDFs</h1>
      <p className="text-muted-foreground">Plain Concrete (PC) Footings &amp; Raft</p>
      {loading ? (
        <p role="status">Loading PDFs…</p>
      ) : error ? (
        <p role="alert">
          {error}{" "}
          <button type="button" className="underline" onClick={refresh}>
            Try again
          </button>
        </p>
      ) : pdf ? (
        <div className="space-y-4 rounded-xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-medium">
              Document
              <select
                value={pdf.id}
                onChange={(event) => setParams({ file: event.target.value })}
                className="min-h-10 rounded-md border border-input bg-background px-3"
              >
                {options.map(({ id, title }) => (
                  <option key={id} value={id}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
            <Button asChild variant="outline">
              <a
                href={previewUrl}
                {...fileOpenHandlers(pdf.filename, context)}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open PDF
              </a>
            </Button>
            <Button asChild>
              <a
                href={
                  pdf.replaced
                    ? apiUrl(
                        `/subdivision-pdfs/${footingPdfScope}/${encodeURIComponent(pdf.id)}/download`,
                      )
                    : pdf.url
                }
                onClick={() => trackLibraryActivity("download", pdf.filename, context)}
                download={pdf.filename}
              >
                Download
              </a>
            </Button>
          </div>
          <iframe
            key={previewUrl}
            src={previewUrl}
            title={pdf.title}
            className="h-[75vh] min-h-80 w-full rounded-md border border-border"
          />
        </div>
      ) : (
        <p className="rounded-xl border border-border bg-card p-5 text-muted-foreground">
          {selectedFile
            ? "This PDF is no longer available."
            : "No PDFs have been added to the Reference Library yet."}
        </p>
      )}
    </section>
  );
}
