import { apiRequest } from "./client";
import { sendSubdivisionContent } from "./subdivisionPdfs";

export type ReviewDecision = "approved" | "revision_requested" | "rejected";
export type SubmissionStatus = "pending" | ReviewDecision;
export type Submission = {
  bundle?: import('./guideBundle').Bundle;
  id: string;
  documentId: string;
  scope: string;
  proposedGuide?: string;
  title: string;
  tabs: string[];
  content?: string;
  filename?: string;
  fileSize?: number;
  hasPdf: boolean;
  status: SubmissionStatus;
  version: number;
  removed?: boolean;
  submittedAt: string;
  updatedAt?: string;
  submitter?: { name: string; email: string };
  reviewer?: { name: string };
  reviewedAt?: string;
  reviewNote?: string;
};

export function sendSubmission(
  scope: string,
  tab: string,
  content: string,
  file?: File,
  revision?: { id: string; version: number; removePdf: boolean },
  proposedGuide?: string,
) {
  const path = `/submissions/scope/${scope}`;
  return sendSubdivisionContent<{ id: string; status: SubmissionStatus }>(
    revision ? `${path}/${revision.id}` : path,
    `/submissions/upload-url/${scope}`,
    revision ? "PUT" : "POST",
    {
      tabs: [tab],
      content,
      proposedGuide,
      version: revision?.version,
      removePdf: revision?.removePdf,
    },
    file,
  );
}

export function listSubmissions(page: number, status?: SubmissionStatus) {
  const params = new URLSearchParams({ page: String(page) });
  if (status) params.set("status", status);
  return apiRequest<{ submissions: Submission[]; hasNext: boolean }>(`/submissions?${params}`, {
    cache: "no-store",
  });
}

export function getSubmissionReviewState(id: string) {
  return apiRequest<{ status: SubmissionStatus | "withdrawn"; version: number }>(
    `/submissions/${id}/review-state`,
    { cache: "no-store" },
  );
}

export function reviewSubmission(
  submission: Submission,
  decision: ReviewDecision,
  note: string,
  changes?: { content: string; removePdf: boolean; file?: File },
) {
  return sendSubdivisionContent(
    `/submissions/${submission.id}/review`,
    `/submissions/upload-url/${submission.scope}`,
    "PATCH",
    {
      decision,
      note,
      version: submission.version,
      content: changes?.content,
      removePdf: changes?.removePdf,
    },
    changes?.file,
  );
}

export function withdrawSubmission(id: string, version: number) {
  return apiRequest<void>(`/submissions/${id}`, {
    method: "DELETE",
    body: JSON.stringify({ version }),
  });
}

export async function getPendingSubmissions(scope: string) {
  const data = await apiRequest<{ submissions: Submission[] }>(`/submissions/pending/${scope}`, {
    cache: "no-store",
  });
  return data.submissions;
}

export function getSubmissionNotifications() {
  return apiRequest<{ count: number; latest?: string }>("/submissions/notifications", {
    cache: "no-store",
  });
}

export function markSubmissionUpdatesRead(latest: string) {
  return apiRequest<void>("/submissions/notifications/read", {
    method: "POST",
    body: JSON.stringify({ latest }),
  });
}
