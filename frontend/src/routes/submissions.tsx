import { useEffect, useRef, useState, type FormEvent } from "react";
import { lazy, Suspense } from "react";
const GuideComposer = lazy(() =>
  import("@/components/GuideComposer").then((m) => ({ default: m.GuideComposer })),
);
import { Link, Navigate } from "react-router-dom";
import { Upload } from "lucide-react";
import { listCategories } from "@/api/categories";
import {
  getPendingSubmissions,
  sendSubmission,
  withdrawSubmission,
  type Submission,
} from "@/api/submissions";
import { footingPdfScope, subdivisionPdfTabs } from "@/api/subdivisionPdfs";
import { footingTitle } from "@/api/libraryActivity";
import { categoryLabel, categoryPath, childrenOf, isDivision } from "@/lib/categories";
import { SubmissionQueue } from "@/components/SubmissionQueue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { showSubmissionFeedback } from "@/components/ui/submission-feedback";
import { useAuth } from "@/context/AuthContext";
import { useSubmissionActivity } from "@/hooks/use-submission-activity";
import { watchCatalog } from "@/lib/catalog-refresh";
import type { Category } from "@/types";

function useSubmissionCategories() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    let loaded = false;
    const stop = watchCatalog(() =>
      listCategories()
        .then((items) => {
          if (active) {
            setCategories(items);
            setError("");
            loaded = true;
          }
        })
        .catch((cause: unknown) => {
          if (active && !loaded)
            setError(cause instanceof Error ? cause.message : "Could not load subdivisions.");
        })
        .finally(() => {
          if (active) setLoading(false);
        }),
    );
    return () => {
      active = false;
      stop();
    };
  }, []);
  return { categories, loading, error };
}

export function AdminSubmissionReview() {
  const { categories } = useSubmissionCategories();
  return <SubmissionQueue reviewer categories={categories} />;
}

export function SubmissionsPage() {
  const { user } = useAuth();
  return user?.role === "contributor" ? (
    <ContributorWorkspace />
  ) : (
    <Navigate to="/dashboard" replace />
  );
}

function nestedGuideOptions(
  categories: Category[],
  parentId: string,
  path: string[] = [],
): {
  id: string;
  label: string;
}[] {
  return childrenOf(categories, parentId).flatMap((category) => {
    const segments = [...path, categoryLabel(category)];
    return [
      { id: category.id, label: segments.join(" / ") },
      ...nestedGuideOptions(categories, category.id, segments),
    ];
  });
}

const selectClass =
  "h-12 w-full min-w-0 rounded-lg border border-border bg-background px-3 disabled:opacity-50";

function ContributorWorkspace() {
  const { categories, loading, error: categoryError } = useSubmissionCategories();
  const activity = useSubmissionActivity();
  const { user } = useAuth();
  const [full, setFull] = useState(true);
  const [bundleEdit, setBundleEdit] = useState<Submission>();
  const [divisionId, setDivisionId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [creating, setCreating] = useState(false);
  const [guideName, setGuideName] = useState("");
  const [scope, setScope] = useState("");
  const [tab, setTab] = useState("");
  const [content, setContent] = useState("");
  const [file, setFile] = useState<File>();
  const [editing, setEditing] = useState<Submission>();
  const [removePdf, setRemovePdf] = useState(false);
  const [fileInput, resetFileInput] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState<{ scope: string; rows: Submission[] }>();
  const [pendingError, setPendingError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const pendingNoticeRef = useRef<HTMLElement>(null);
  const divisions = categories.filter(isDivision);
  const sections = childrenOf(categories, divisionId);
  const section = sections.find(({ id }) => id === sectionId);
  const guides = section ? nestedGuideOptions(categories, section.id) : [];
  if (
    section?.code === "03 30 00" &&
    divisions.some(({ id, code }) => id === divisionId && code === "03")
  ) {
    guides.unshift({ id: footingPdfScope, label: footingTitle });
  }
  const proposing = Boolean(section && creating);
  const name = guideName.normalize("NFKC").trim().replace(/\s+/gu, " ");
  const duplicate =
    proposing &&
    name &&
    guides.find((guide) =>
      [
        guide.label,
        categories.find((item) => item.id === guide.id && item.parentId === sectionId)?.name,
      ].some(
        (label) =>
          label?.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase() ===
          name.toLowerCase(),
      ),
    );
  const nameError = duplicate
    ? "This guide already exists."
    : name && (!/[\p{L}\p{N}]/u.test(name) || name.length > 120)
      ? "Use a name with a letter or number, up to 120 characters."
      : "";
  const chosenGuide = proposing ? section : guides.find(({ id }) => id === scope);
  const ready = Boolean(chosenGuide && (!proposing || (name && !nameError)));
  const pendingInScope =
    pending?.scope === chosenGuide?.id
      ? pending?.rows.filter(
          (row) => !proposing || row.proposedGuide?.toLowerCase() === name.toLowerCase(),
        )
      : undefined;
  const blocked = pendingInScope?.find(
    (submission) => submission.id !== editing?.id && (proposing || submission.tabs.includes(tab)),
  );
  const hasExistingPdf = Boolean(editing?.hasPdf && !removePdf);
  const destinationReady = Boolean(ready && tab);
  const canSubmit =
    destinationReady &&
    Boolean(pendingInScope) &&
    !blocked &&
    Boolean(file || content.trim() || hasExistingPdf);

  useEffect(() => {
    if (blocked?.id) pendingNoticeRef.current?.focus({ preventScroll: true });
  }, [blocked?.id]);

  useEffect(() => {
    const guideId = chosenGuide?.id;
    if (!guideId) return;
    let active = true;
    void getPendingSubmissions(guideId)
      .then((rows) => {
        if (active) {
          setPending({ scope: guideId, rows });
          setPendingError("");
        }
      })
      .catch((cause) => {
        if (active)
          setPendingError(
            cause instanceof Error ? cause.message : "Could not check pending submissions.",
          );
      });
    return () => {
      active = false;
    };
  }, [chosenGuide?.id, revision, activity.revision]);

  function resetEditor() {
    setEditing(undefined);
    setCreating(false);
    setGuideName("");
    setTab("");
    setContent("");
    setFile(undefined);
    setRemovePdf(false);
    setError("");
    resetFileInput((value) => value + 1);
  }

  function edit(submission: Submission) {
    if (busy) return;
    setFull(!!submission.bundle);
    if (submission.bundle) {
      setBundleEdit(submission);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    const category = categories.find(({ id }) => id === submission.scope);
    let parent = category;
    if (submission.scope === footingPdfScope) {
      const concrete = divisions.find(({ code }) => code === "03");
      parent =
        concrete && childrenOf(categories, concrete.id).find(({ code }) => code === "03 30 00");
    }
    const [division, subsection] = categoryPath(categories, parent);
    setDivisionId(division?.id ?? "");
    setSectionId(subsection?.id ?? "");
    setCreating(Boolean(submission.proposedGuide));
    setGuideName(submission.proposedGuide ?? "");
    setScope(submission.proposedGuide ? "" : submission.scope);
    setTab(submission.tabs.length === 1 ? submission.tabs[0] : "");
    setContent(submission.content ?? "");
    setEditing(submission);
    setRemovePdf(false);
    setFile(undefined);
    resetFileInput((value) => value + 1);
    setNotice("");
    setError("");
    formRef.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !canSubmit) return;
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const change = editing ? { id: editing.id, version: editing.version, removePdf } : undefined;
      await sendSubmission(
        proposing ? sectionId : scope,
        tab,
        content,
        file,
        change,
        proposing ? name : undefined,
      );
      showSubmissionFeedback({
        title: editing ? "Resubmitted for review" : "Submitted for review",
        description: `${tab} is in the review queue. Track it in My submissions.`,
      });
      resetEditor();
      setRevision((value) => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send the submission.");
      setRevision((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  async function withdrawPending(submission: Submission) {
    const pendingTab = submission.tabs.join(" · ");
    if (busy || !window.confirm(`Withdraw the ${pendingTab} submission?`)) return;
    setBusy(true);
    setError("");
    try {
      await withdrawSubmission(submission.id, submission.version);
      setPending(
        (current) =>
          current && { ...current, rows: current.rows.filter(({ id }) => id !== submission.id) },
      );
      setNotice(`${pendingTab} was withdrawn.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not withdraw the submission.");
    } finally {
      setRevision((value) => value + 1);
      setBusy(false);
    }
  }

  return (
    <div className="page-shell space-y-8 py-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">My submissions</h1>
          <p className="mt-2 text-muted-foreground">
            Send new guide material for an admin to review before it goes live.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {activity.count > 0 && (
            <Button variant="outline" onClick={() => void activity.acknowledge()}>
              Mark updates as read
            </Button>
          )}
          <Button asChild variant="outline">
            <Link to="/library">View published guides</Link>
          </Button>
        </div>
      </header>
      <div className="inline-flex gap-1 rounded-xl bg-muted p-1">
        <Button variant={full ? "default" : "ghost"} onClick={() => setFull(true)}>
          Full guide
        </Button>
        <Button variant={!full ? "default" : "ghost"} onClick={() => setFull(false)}>
          Single tab
        </Button>
      </div>
      {full &&
        (categoryError ? (
          <p role="alert">{categoryError}</p>
        ) : loading ? (
          <p>Loading categories…</p>
        ) : (
          <Suspense fallback={<p>Loading editor…</p>}>
            <GuideComposer
              key={bundleEdit?.id || "new"}
              userId={user!.id}
              categories={categories}
              editing={bundleEdit}
              onCancel={() => setBundleEdit(undefined)}
              onDone={() => {
                setBundleEdit(undefined);
                setRevision((v) => v + 1);
              }}
            />
          </Suspense>
        ))}
      <form
        hidden={full}
        ref={formRef}
        tabIndex={-1}
        onSubmit={(event) => void submit(event)}
        className="scroll-mt-24 space-y-5 rounded-xl border bg-card p-5 sm:p-6"
      >
        <h2 className="text-xl font-semibold">{editing ? "Edit submission" : "New submission"}</h2>
        <fieldset
          disabled={busy || loading || Boolean(categoryError)}
          className="grid items-start gap-4 md:grid-cols-3"
        >
          <label className="flex min-w-0 flex-col gap-2 text-sm font-medium">
            <span>Division</span>
            <select
              className={selectClass}
              value={divisionId}
              onChange={(event) => {
                setDivisionId(event.target.value);
                setSectionId("");
                setCreating(false);
                setGuideName("");
                setScope("");
                setTab("");
              }}
            >
              <option value="">Choose a division</option>
              {divisions.map((division) => (
                <option key={division.id} value={division.id}>
                  {categoryLabel(division)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-2 text-sm font-medium">
            <span>Subdivision</span>
            <select
              className={selectClass}
              value={sectionId}
              disabled={!divisionId}
              onChange={(event) => {
                setSectionId(event.target.value);
                setCreating(false);
                setGuideName("");
                setScope("");
                setTab("");
              }}
            >
              <option value="">Choose a subdivision</option>
              {sections.map((item) => (
                <option key={item.id} value={item.id}>
                  {categoryLabel(item)}
                </option>
              ))}
            </select>
          </label>
          <div className="flex min-w-0 flex-col gap-2 text-sm">
            <label className="block font-medium" htmlFor="nested-guide">
              Nested guide
            </label>
            <select
              id="nested-guide"
              className={selectClass + " font-medium"}
              value={proposing ? "new" : (chosenGuide?.id ?? "")}
              disabled={!section}
              onChange={(event) => {
                const value = event.target.value;
                setCreating(value === "new");
                setScope(value === "new" ? "" : value);
                setTab("");
                setError("");
              }}
            >
              <option value="" disabled hidden>
                Choose a nested guide
              </option>
              {guides.map((guide) => (
                <option key={guide.id} value={guide.id}>
                  {guide.label}
                </option>
              ))}
              <option value="new" className="font-semibold text-primary">
                + Add new guide
              </option>
            </select>
            {proposing && (
              <>
                <label className="block pt-2 font-medium" htmlFor="new-guide-name">
                  New guide name
                </label>
                <Input
                  id="new-guide-name"
                  dir="auto"
                  className="h-12 rounded-lg"
                  required
                  maxLength={120}
                  value={guideName}
                  placeholder="Enter a nested guide name"
                  aria-invalid={Boolean(nameError)}
                  aria-describedby="guide-hint"
                  onChange={(event) => setGuideName(event.target.value)}
                />
                <p
                  id="guide-hint"
                  className={nameError ? "text-destructive" : "text-muted-foreground"}
                  aria-live="polite"
                >
                  {nameError ||
                    "The guide and its first tab will appear together after admin approval."}
                  {duplicate && (
                    <button
                      type="button"
                      className="ml-1 cursor-pointer font-medium underline"
                      onClick={() => {
                        setScope(duplicate.id);
                        setCreating(false);
                        setTab("");
                      }}
                    >
                      Use existing guide
                    </button>
                  )}
                </p>
              </>
            )}
          </div>
        </fieldset>
        {blocked ? (
          <section
            ref={pendingNoticeRef}
            tabIndex={-1}
            aria-label="Pending submission for this tab"
            className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-8 text-center"
          >
            <h3 className="text-lg font-semibold">
              A submission is already pending for {proposing ? name : tab}
            </h3>
            <p className="mt-2 text-sm text-muted-foreground">
              {proposing
                ? "You can edit the proposal now or add more tabs once the guide is approved."
                : "Edit or withdraw it before submitting again to this tab."}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button type="button" disabled={busy} onClick={() => edit(blocked)}>
                Edit submission
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void withdrawPending(blocked)}
              >
                Withdraw
              </Button>
              {!proposing && (
                <Button type="button" variant="ghost" disabled={busy} onClick={() => setTab("")}>
                  Choose another tab
                </Button>
              )}
            </div>
          </section>
        ) : (
          <>
            <fieldset
              disabled={busy || !ready}
              className="rounded-lg border p-3 disabled:opacity-60"
            >
              <legend className="px-1 text-sm font-semibold">Choose one guide tab</legend>
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                {subdivisionPdfTabs.map((entry) => (
                  <label key={entry} className="flex min-h-10 items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name="submission-tab"
                      value={entry}
                      checked={tab === entry}
                      onChange={() => setTab(entry)}
                    />
                    {entry}
                  </label>
                ))}
              </div>
            </fieldset>
            {!destinationReady && (
              <p className="text-sm text-muted-foreground">
                Choose or name a nested guide and select a tab to add text or attach a PDF.
              </p>
            )}
            <fieldset disabled={busy || !destinationReady} className="space-y-4">
              <label className="block space-y-2 text-sm font-medium">
                Tab content
                <Textarea
                  dir="auto"
                  rows={5}
                  maxLength={40000}
                  value={content}
                  onChange={(event) => setContent(event.target.value)}
                  placeholder="Write content for this tab or attach a PDF below."
                />
              </label>
              {editing?.hasPdf && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                  <span className="break-all text-muted-foreground">
                    Current PDF: {editing.filename}
                  </span>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={removePdf}
                      onChange={(event) => setRemovePdf(event.target.checked)}
                    />
                    Remove current PDF
                  </label>
                </div>
              )}
              <label className="block space-y-2 text-sm font-medium">
                {hasExistingPdf ? "Replace PDF (up to 25 MB)" : "PDF attachment (up to 25 MB)"}
                <Input
                  key={fileInput}
                  type="file"
                  accept=".pdf,application/pdf"
                  onChange={(event) => {
                    const selected = event.target.files?.[0];
                    if (
                      selected &&
                      (!/\.pdf$/i.test(selected.name) ||
                        selected.size > 25 * 1024 * 1024 ||
                        selected.size < 5)
                    ) {
                      event.target.value = "";
                      setFile(undefined);
                      setError("Choose a valid PDF up to 25 MB.");
                      return;
                    }
                    setError("");
                    setFile(selected);
                  }}
                />
              </label>
            </fieldset>
          </>
        )}
        {(error || categoryError || (chosenGuide && pendingError)) && (
          <p role="alert" className="text-sm text-destructive">
            {error || categoryError || pendingError}
          </p>
        )}
        {notice && (
          <p role="status" className="text-sm font-medium">
            {notice}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {!blocked && (
            <Button
              type="submit"
              disabled={!canSubmit || busy || loading || Boolean(categoryError)}
            >
              <Upload className="size-4" />{" "}
              {busy ? "Submitting…" : editing ? "Resubmit for review" : "Submit for review"}
            </Button>
          )}
          {editing && (
            <Button type="button" variant="outline" disabled={busy} onClick={resetEditor}>
              Cancel edit
            </Button>
          )}
        </div>
      </form>
      <SubmissionQueue
        key={revision}
        categories={categories}
        onEdit={busy ? undefined : edit}
        onWithdraw={(id) => {
          if (id === bundleEdit?.id) setBundleEdit(undefined);
          if (id === editing?.id) resetEditor();
          setPending(
            (current) =>
              current && { ...current, rows: current.rows.filter((row) => row.id !== id) },
          );
        }}
      />
    </div>
  );
}
