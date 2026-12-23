import { apiRequest } from "./client";

export type SubdivisionPdf = {
  bundle?: import('./guideBundle').Bundle;
  submissionId?: string;
  id: string;
  title?: string;
  filename?: string;
  tabs?: string[];
  url?: string;
  previewPath?: string;
  content?: string;
  deleted: boolean;
};

export type VisiblePdf = {
  bundle?: import('./guideBundle').Bundle;
  submissionId?: string;
  id: string;
  title: string;
  filename: string;
  url?: string;
  content?: string;
  tabs: string[];
  replaced?: boolean;
  titleEdited?: boolean;
};

export const footingPdfScope = "concrete-footings";
export const subdivisionPdfTabs = [
  "Overview",
  "Before You Start",
  "Execution Guide",
  "Quality & Inspection",
  "Method Statement",
  "QS & Measurement",
  "Reference Library",
  "Lessons Learned",
];

export async function listSubdivisionPdfs(scope: string) {
  const { documents } = await apiRequest<{ documents: SubdivisionPdf[] }>(
    `/subdivision-pdfs/${scope}`,
    { cache: "no-store" },
  );
  return documents;
}

export async function saveSubdivisionPdf(
  scope: string,
  id: string | undefined,
  title: string,
  tabs: string[],
  file: File | undefined,
  content?: string,
) {
  const path = `/subdivision-pdfs/${scope}`;
  const method = id ? "PUT" : "POST";
  const destination = id ? `${path}/${encodeURIComponent(id)}` : path;
  return sendSubdivisionContent(
    destination,
    `${path}/upload-url`,
    method,
    { title, tabs, content },
    file,
  );
}

export async function sendSubdivisionContent<T>(
  destination: string,
  uploadUrl: string,
  method: "POST" | "PUT" | "PATCH",
  metadata: {
    proposedGuide?: string;
    title?: string;
    tabs?: string[];
    content?: string;
    version?: number;
    removePdf?: boolean;
    decision?: string;
    note?: string;
  },
  file?: File,
) {
  if (!file) return apiRequest<T>(destination, { method, body: JSON.stringify(metadata) });
  if (file.size > 25 * 1024 * 1024) throw new Error("Choose a PDF up to 25 MB.");
  if ((await file.slice(0, 5).text()) !== "%PDF-") throw new Error("Choose a valid PDF file.");

  const transfer = await apiRequest<
    { direct: false; partSize?: number; token?: string } | { direct: true; url: string; token: string }
  >(uploadUrl, {
    method: "POST",
    body: JSON.stringify({ size: file.size, proposedGuide: metadata.proposedGuide }),
  });
  if (transfer.direct) {
    let response: Response;
    try {
      response = await fetch(transfer.url, {
        method: "PUT",
        body: file,
        headers: { "Content-Type": "application/pdf" },
      });
    } catch {
      throw new Error("Could not reach file storage. Check the connection and storage settings.");
    }
    if (!response.ok)
      throw new Error("File storage rejected the upload. Try choosing the PDF again.");
    return apiRequest<T>(destination, {
      method,
      body: JSON.stringify({ ...metadata, filename: file.name, uploadToken: transfer.token }),
    });
  }

  if (transfer.partSize && transfer.token) {
    const { partSize, token } = transfer;
    for (let offset = 0; offset < file.size; offset += partSize) {
      await apiRequest("/submissions/pdf-parts/" + offset / partSize, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream", "X-Pdf-Upload": token },
        body: file.slice(offset, offset + partSize),
      });
    }
    return apiRequest<T>(destination, {
      method,
      body: JSON.stringify({ ...metadata, filename: file.name, gridToken: token }),
    });
  }
  const form = new FormData();
  if (metadata.proposedGuide !== undefined) form.append("proposedGuide", metadata.proposedGuide);
  if (metadata.title !== undefined) form.append("title", metadata.title);
  if (metadata.tabs !== undefined) form.append("tabs", JSON.stringify(metadata.tabs));
  if (metadata.content !== undefined) form.append("content", metadata.content);
  if (metadata.version !== undefined) form.append("version", String(metadata.version));
  if (metadata.removePdf !== undefined) form.append("removePdf", String(metadata.removePdf));
  if (metadata.decision !== undefined) form.append("decision", metadata.decision);
  if (metadata.note !== undefined) form.append("note", metadata.note);
  form.append("pdf", file);
  return apiRequest<T>(destination, { method, body: form });
}

export function deleteSubdivisionPdf(scope: string, id: string) {
  return apiRequest<void>(`/subdivision-pdfs/${scope}/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
