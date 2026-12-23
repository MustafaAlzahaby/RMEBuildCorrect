const pdfUrls = import.meta.glob<string>("./references/*.pdf", {
  eager: true,
  query: "?url&no-inline",
  import: "default",
});

const documentTitles = {
  "Construction-Guide.pdf": "Plain Concrete Footings & Raft Construction Guide",
  "Specifications.pdf": "Civil & Architectural Technical Specifications",
  "Method-Statement.pdf": "Method Statement",
  "ITP.pdf": "Inspection & Test Plan (ITP)",
  "Site-Photos.pdf": "Site Photos",
  "Egyptian-Concrete-Code-2025.pdf": "Egyptian Concrete Code 2025",
  "ACI-301-99.pdf": "ACI 301-99 · Structural Concrete Specifications",
  "ACI-211.1-22.pdf": "ACI 211.1-22 · Concrete Mix Proportions",
  "ACI-214-77.pdf": "ACI 214-77 · Concrete Strength Test Results",
  "ASTM-C94-C94M-26.pdf": "ASTM C94/C94M-26 · Ready-Mixed Concrete",
} as const;

export type FootingPdf = keyof typeof documentTitles;

export const footingPdfs = (Object.keys(documentTitles) as FootingPdf[]).map((filename) => ({
  filename,
  title: documentTitles[filename],
  url: pdfUrls[`./references/${filename}`],
}));

const defaultTabs: Record<FootingPdf, string[]> = {
  "Construction-Guide.pdf": ["Overview", "Execution Guide", "QS & Measurement", "Lessons Learned"],
  "Specifications.pdf": ["Before You Start"],
  "Method-Statement.pdf": ["Method Statement"],
  "ITP.pdf": ["Quality & Inspection"],
  "Site-Photos.pdf": ["Execution Guide"],
  "Egyptian-Concrete-Code-2025.pdf": ["Overview"],
  "ACI-301-99.pdf": ["Before You Start"],
  "ACI-211.1-22.pdf": ["Before You Start"],
  "ACI-214-77.pdf": ["Quality & Inspection"],
  "ASTM-C94-C94M-26.pdf": ["Quality & Inspection"],
};

export function mergePdfs(rows: SubdivisionPdf[], includeFootingDefaults: boolean): VisiblePdf[] {
  const pdfs = new Map<string, VisiblePdf>();
  if (includeFootingDefaults) {
    for (const pdf of footingPdfs) {
      pdfs.set(pdf.filename, {
        ...pdf,
        id: pdf.filename,
        tabs: [...defaultTabs[pdf.filename], "Reference Library"],
      });
    }
  }
  for (const row of rows) {
    if (row.deleted) {
      pdfs.delete(row.id);
      continue;
    }
    const previous = pdfs.get(row.id);
    const uploadedUrl = row.previewPath ? apiUrl(row.previewPath) : row.url;
    const url = uploadedUrl ?? previous?.url;
    if ((!url && !row.content && !row.bundle) || !row.title) continue;
    const tabs = row.tabs?.length ? row.tabs : (previous?.tabs ?? ["Reference Library"]);
    pdfs.set(row.id, {
      id: row.id,
      title: row.title,
      filename: row.filename ?? previous?.filename ?? "document.pdf",
      url,
      content: row.content,
      bundle: row.bundle,
      submissionId: row.submissionId,
      tabs,
      replaced: Boolean(uploadedUrl),
      titleEdited: Boolean(previous && previous.title !== row.title),
    });
  }
  return [...pdfs.values()];
}

export function footingPdfLocation(filename: string, page?: number) {
  const search = new URLSearchParams({ file: filename });
  if (page) search.set("page", String(page));
  return { pathname: "/library/concrete-footings/references", search: search.toString() };
}
import { apiUrl } from "@/api/client";
import type { SubdivisionPdf, VisiblePdf } from "@/api/subdivisionPdfs";
