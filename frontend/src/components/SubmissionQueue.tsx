import { useEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { apiUrl } from "@/api/client";
import { footingTitle } from "@/api/libraryActivity";
import { footingPdfScope } from "@/api/subdivisionPdfs";
import {
  getSubmissionReviewState,
  reviewSubmission,
  withdrawSubmission,
  type ReviewDecision,
  type Submission,
  type SubmissionStatus,
} from "@/api/submissions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { showSubmissionFeedback } from "@/components/ui/submission-feedback";
import { useSubmissions } from "@/hooks/use-submissions";
import { useSubmissionActivity } from "@/hooks/use-submission-activity";
import type { Category } from "@/types";

import { GuidePreview, GuidePath } from "./GuidePreview";
const statusLabels: Record<SubmissionStatus, string> = {
  pending: "Pending review",
  approved: "Verified · Published",
  revision_requested: "Revision requested",
  rejected: "Rejected",
};

const statusStyles: Record<SubmissionStatus, string> = {
  pending: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  approved: "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  revision_requested: "border-sky-500/30 bg-sky-500/10 text-sky-800 dark:text-sky-300",
  rejected: "border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-300",
};

function formatDate(value: string) {
  return new Date(value).toLocaleString();
}

export function SubmissionQueue({
  reviewer = false,
  categories,
  onEdit,
  onWithdraw,
}: {
  reviewer?: boolean;
  categories: Category[];
  onEdit?: (submission: Submission) => void;
  onWithdraw?: (id: string) => void;
}) {
  const [status, setStatus] = useState<SubmissionStatus | "">(reviewer ? "pending" : "");
  const [page, setPage] = useState(1);

  return (
    <section className="space-y-4" aria-label={reviewer ? "Submission review" : "My submissions"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold">
          {reviewer ? "Submission review" : "My submissions"}
        </h2>
        {reviewer && (
          <select
            aria-label="Filter submissions by status"
            className="min-h-11 rounded-lg border bg-card px-3"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as SubmissionStatus | "");
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {Object.entries(statusLabels).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        )}
      </div>
      <SubmissionRows
        key={`${status}/${page}`}
        reviewer={reviewer}
        categories={categories}
        onEdit={onEdit}
        onWithdraw={onWithdraw}
        status={status || undefined}
        page={page}
        setPage={setPage}
      />
    </section>
  );
}

function SubmissionRows({
  reviewer,
  categories,
  onEdit,
  onWithdraw,
  status,
  page,
  setPage,
}: {
  reviewer: boolean;
  categories: Category[];
  onEdit?: (submission: Submission) => void;
  onWithdraw?: (id: string) => void;
  status?: SubmissionStatus;
  page: number;
  setPage: (page: number) => void;
}) {
  const { result, error, refresh } = useSubmissions(page, status);
  const { latest, acknowledge } = useSubmissionActivity();
  const updatesList = useRef<HTMLUListElement>(null);
  const [review, setReview] = useState<{
    submission: Submission;
    decision: ReviewDecision;
  }>();
  const [note, setNote] = useState("");
  const [editedContent, setEditedContent] = useState("");
  const [replacementPdf, setReplacementPdf] = useState<File>();
  const [removePdf, setRemovePdf] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const [reviewState, setReviewState] = useState<
    "checking" | "ready" | "withdrawn" | "changed" | "unavailable"
  >("checking");
  const [withdrawing, setWithdrawing] = useState("");

  useEffect(() => {
    if (reviewer || !latest) return;
    let previousY = window.scrollY;
    function acknowledgeVisibleDecision() {
      const currentY = window.scrollY;
      const scrolledDown = currentY > previousY;
      previousY = currentY;
      if (!scrolledDown) return;
      const decisions = updatesList.current?.querySelectorAll<HTMLElement>("[data-reviewed-at]");
      const badge = Array.from(decisions ?? []).find((item) => item.dataset.reviewedAt === latest);
      const bounds = badge?.getBoundingClientRect();
      const headerBottom =
        document.querySelector("header.sticky")?.getBoundingClientRect().bottom ?? 0;
      if (bounds && bounds.top >= headerBottom && bounds.bottom <= window.innerHeight) {
        void acknowledge();
      }
    }
    window.addEventListener("scroll", acknowledgeVisibleDecision, { passive: true });
    return () => window.removeEventListener("scroll", acknowledgeVisibleDecision);
  }, [reviewer, latest, acknowledge]);

  useEffect(() => {
    if (!review) return;
    const listed = result?.submissions.find(({ id }) => id === review.submission.id);
    if (listed) {
      setReviewState(
        listed.status === "pending" && listed.version === review.submission.version
          ? "ready"
          : "changed",
      );
      return;
    }
    let active = true;
    setReviewState((state) => (state === "withdrawn" || state === "changed" ? state : "checking"));
    getSubmissionReviewState(review.submission.id)
      .then(({ status, version }) => {
        if (!active) return;
        setReviewState(
          status === "withdrawn"
            ? "withdrawn"
            : status === "pending" && version === review.submission.version
              ? "ready"
              : "changed",
        );
      })
      .catch(() => {
        if (active) setReviewState("unavailable");
      });
    return () => {
      active = false;
    };
  }, [review, result]);

  const reviewNotice = {
    checking: "Checking the latest submission…",
    ready: "",
    withdrawn: "The contributor withdrew this submission. It was not published.",
    changed:
      "This submission changed or was already reviewed. Close this window to review the latest version.",
    unavailable: "The current status could not be verified.",
  }[reviewState];
  const reviewClosed = reviewState === "withdrawn" || reviewState === "changed";

  function openReview(submission: Submission, decision: ReviewDecision) {
    setNote("");
    setEditedContent(submission.content ?? "");
    setReplacementPdf(undefined);
    setRemovePdf(false);
    setReviewError("");
    setReviewState("checking");
    setReview({ submission, decision });
  }

  async function confirmReview() {
    if (!review || saving || reviewState !== "ready") return;
    setSaving(true);
    setReviewError("");
    try {
      await reviewSubmission(
        review.submission,
        review.decision,
        note,
        review.decision === "approved"
          ? { content: editedContent, removePdf, file: replacementPdf }
          : undefined,
      );
      const tabs = review.submission.bundle ? review.submission.title : review.submission.tabs.join(" · ");
      showSubmissionFeedback(
        review.decision === "approved"
          ? { title: "Approved and published", description: `${tabs} is now live in the guide.` }
          : {
              title: review.decision === "rejected" ? "Rejection sent" : "Revision request sent",
              description: `The contributor can see your decision and note for ${tabs}.`,
              tone: "review",
            },
      );
      setReview(undefined);
      refresh();
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : "Could not save the review.");
      refresh();
    } finally {
      setSaving(false);
    }
  }

  async function withdraw(submission: Submission) {
    if (withdrawing || !window.confirm(`Withdraw the ${submission.tabs.join(", ")} submission?`))
      return;
    setWithdrawing(submission.id);
    try {
      await withdrawSubmission(submission.id, submission.version);
      toast.success("Submission withdrawn");
      onWithdraw?.(submission.id);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not withdraw the submission.");
    } finally {
      refresh();
      setWithdrawing("");
    }
  }

  return (
    <>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}{" "}
          <button type="button" onClick={refresh} className="underline">
            Try again
          </button>
        </p>
      )}
      {!result && !error && (
        <p role="status" className="text-muted-foreground">
          Loading submissions…
        </p>
      )}
      {result?.submissions.length === 0 && (
        <p className="rounded-xl border bg-card p-5 text-muted-foreground">
          {status === "pending"
            ? "No submissions are waiting for review."
            : "No submissions to show."}
        </p>
      )}
      {result && result.submissions.length > 0 && (
        <ul ref={updatesList} aria-live="polite" aria-label="Submissions" className="space-y-3">
          {result.submissions.map((submission) => {
            const scopeName =
              submission.scope === footingPdfScope
                ? footingTitle
                : (categories.find(({ id }) => id === submission.scope)?.name ?? submission.scope);
            return (
              <li key={submission.id} className="rounded-xl border bg-card p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="break-words text-lg font-semibold">
                      {submission.bundle ? submission.title : submission.tabs.join(" · ")}
                    </h3>
                    {submission.bundle ? (
                      <GuidePath bundle={submission.bundle} />
                    ) : (
                      <p className="mt-1 text-sm text-muted-foreground">{scopeName}</p>
                    )}
                    {submission.proposedGuide && (
                      <p className="mt-1 break-words text-sm font-semibold text-primary">
                        New nested guide · <bdi>{submission.proposedGuide}</bdi>
                      </p>
                    )}
                  </div>
                  <Badge
                    variant="outline"
                    data-reviewed-at={submission.reviewedAt}
                    className={`gap-2 px-3 py-1 ${
                      submission.removed
                        ? "bg-muted text-muted-foreground"
                        : statusStyles[submission.status]
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="size-1.5 shrink-0 rounded-full bg-current"
                    />
                    {submission.removed ? "Removed from guide" : statusLabels[submission.status]}
                  </Badge>
                </div>
                <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                  {reviewer && (
                    <div>
                      <dt className="text-muted-foreground">Submitted by</dt>
                      <dd className="break-words">
                        {submission.submitter?.name ?? "Former user"}
                        {submission.submitter?.email && ` · ${submission.submitter.email}`}
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt className="text-muted-foreground">Submitted</dt>
                    <dd>{formatDate(submission.submittedAt)}</dd>
                  </div>
                  {submission.filename && (
                    <div>
                      <dt className="text-muted-foreground">File</dt>
                      <dd className="break-words">
                        {submission.filename}
                        {submission.fileSize
                          ? ` · ${Math.ceil(submission.fileSize / 1024)} KB`
                          : ""}
                      </dd>
                    </div>
                  )}
                  {submission.reviewedAt && (
                    <div>
                      <dt className="text-muted-foreground">Reviewed</dt>
                      <dd>
                        {formatDate(submission.reviewedAt)}
                        {submission.reviewer?.name && ` · ${submission.reviewer.name}`}
                      </dd>
                    </div>
                  )}
                </dl>
                {submission.bundle && !submission.removed && (
                  <details className="my-3 rounded-lg border p-4">
                    <summary className="cursor-pointer font-medium">
                      Preview guide · {submission.bundle.pages.length} tabs ·{" "}
                      {submission.bundle.pages.reduce((n, p) => n + p.files.length, 0)} files
                    </summary>
                    <GuidePreview bundle={submission.bundle} id={submission.id} />
                  </details>
                )}
                {submission.content && (
                  <details className="mt-4 rounded-lg border p-3">
                    <summary className="cursor-pointer font-medium">Submitted tab content</summary>
                    <p
                      dir="auto"
                      className="mt-3 whitespace-pre-wrap break-words text-start leading-7"
                    >
                      {submission.content}
                    </p>
                  </details>
                )}
                {submission.reviewNote && (
                  <p
                    dir="auto"
                    className="mt-4 whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-sm"
                  >
                    {submission.reviewNote}
                  </p>
                )}
                <div className="mt-4 flex flex-wrap gap-2">
                  {submission.hasPdf && (
                    <Button asChild variant="outline">
                      <a
                        href={apiUrl(`/submissions/${submission.id}/preview`)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <ExternalLink className="size-4" /> Review PDF
                      </a>
                    </Button>
                  )}
                  {reviewer && submission.status === "pending" && (
                    <>
                      <Button onClick={() => openReview(submission, "approved")}>
                        Approve and publish
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => openReview(submission, "revision_requested")}
                      >
                        Request revision
                      </Button>
                      <Button
                        variant="ghost"
                        className="text-destructive"
                        onClick={() => openReview(submission, "rejected")}
                      >
                        Reject
                      </Button>
                    </>
                  )}
                  {!reviewer &&
                    onEdit &&
                    (submission.status === "pending" ||
                      submission.status === "revision_requested" ||
                      submission.status === "rejected") && (
                      <>
                        <Button
                          variant="outline"
                          disabled={Boolean(withdrawing)}
                          onClick={() => onEdit(submission)}
                        >
                          {submission.status !== "pending"
                            ? "Revise and resubmit"
                            : "Edit submission"}
                        </Button>
                        <Button
                          variant="outline"
                          disabled={Boolean(withdrawing)}
                          onClick={() => void withdraw(submission)}
                        >
                          {withdrawing === submission.id ? "Withdrawing…" : "Withdraw"}
                        </Button>
                      </>
                    )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {(page > 1 || result?.hasNext) && (
        <div className="flex items-center gap-3">
          <Button variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span className="text-sm text-muted-foreground">Page {page}</span>
          <Button variant="outline" disabled={!result?.hasNext} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </div>
      )}
      <Dialog
        open={Boolean(review)}
        onOpenChange={(open) => !open && !saving && setReview(undefined)}
      >
        <DialogContent className="max-h-[90dvh] overflow-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {reviewState === "withdrawn"
                ? "Submission withdrawn"
                : reviewState === "changed"
                  ? "Review closed"
                  : review?.decision === "approved"
                    ? "Approve and publish"
                    : review?.decision === "rejected"
                      ? "Reject submission"
                      : "Request revision"}
            </DialogTitle>
            <DialogDescription>
              {review?.submission.tabs.join(" · ")}
              {review?.submission.proposedGuide && (
                <span className="mt-2 block break-words">
                  {review.decision === "approved" ? "Approval creates" : "Proposed guide"} “
                  <bdi>{review.submission.proposedGuide}</bdi>” under{" "}
                  {categories.find((item) => item.id === review.submission.scope)?.name ??
                    review.submission.scope}
                  .
                </span>
              )}
            </DialogDescription>
          </DialogHeader>
          {!reviewClosed && review?.submission.bundle && (
            <div className="max-h-[45vh] space-y-4 overflow-y-auto p-1">
              <GuidePath bundle={review.submission.bundle} />
              <GuidePreview bundle={review.submission.bundle} id={review.submission.id} />
            </div>
          )}
          {!reviewClosed && review?.decision === "approved" && !review.submission.bundle && (
            <fieldset disabled={saving || reviewState !== "ready"} className="space-y-4">
              <label className="block space-y-2 text-sm font-medium">
                Content to publish
                <Textarea
                  dir="auto"
                  rows={7}
                  maxLength={40000}
                  value={editedContent}
                  onChange={(event) => setEditedContent(event.target.value)}
                />
              </label>
              {review.submission.hasPdf && (
                <div className="space-y-2 text-sm">
                  <a
                    className="break-all text-primary underline"
                    href={apiUrl(`/submissions/${review.submission.id}/preview`)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {review.submission.filename ?? "Review the submitted PDF"}
                  </a>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={removePdf}
                      disabled={Boolean(replacementPdf)}
                      onChange={(event) => setRemovePdf(event.target.checked)}
                    />
                    Remove submitted PDF
                  </label>
                </div>
              )}
              <label className="block space-y-2 text-sm font-medium">
                {review.submission.hasPdf ? "Replace PDF (optional)" : "Attach PDF (optional)"}
                <Input
                  type="file"
                  accept=".pdf,application/pdf"
                  onChange={(event) => {
                    setReplacementPdf(event.target.files?.[0]);
                    if (event.target.files?.length) setRemovePdf(false);
                  }}
                />
              </label>
              {!review.submission.bundle &&
                !editedContent.trim() &&
                !replacementPdf &&
                (!review.submission.hasPdf || removePdf) && (
                  <p className="text-sm text-muted-foreground">
                    Keep a PDF or add text to publish this submission.
                  </p>
                )}
            </fieldset>
          )}
          {!reviewClosed && (
            <label className="block space-y-2 text-sm font-medium">
              {review?.decision === "approved"
                ? "Note to contributor (optional)"
                : review?.decision === "rejected"
                  ? "Reason for rejection"
                  : "What should the contributor revise?"}
              <Textarea
                value={note}
                maxLength={2000}
                disabled={saving || reviewState !== "ready"}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
          )}
          {(reviewError || reviewNotice) && (
            <p role="status" className="text-sm text-muted-foreground">
              {reviewError || reviewNotice}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setReview(undefined)} disabled={saving}>
              {reviewClosed ? "Close" : "Cancel"}
            </Button>
            {!reviewClosed && (
              <Button
                onClick={() => void confirmReview()}
                disabled={
                  saving ||
                  reviewState !== "ready" ||
                  (review?.decision !== "approved" && !note.trim()) ||
                  (review?.decision === "approved" &&
                    !review.submission.bundle &&
                    !editedContent.trim() &&
                    !replacementPdf &&
                    (!review.submission.hasPdf || removePdf))
                }
              >
                {saving
                  ? "Saving…"
                  : review?.decision === "approved"
                    ? "Publish"
                    : review?.decision === "rejected"
                      ? "Reject submission"
                      : "Send revision request"}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
