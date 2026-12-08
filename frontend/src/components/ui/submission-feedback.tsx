import { Check, X } from "lucide-react";
import { toast } from "sonner";

export const submissionFeedbackToasterId = "submission-feedback";

export function showSubmissionFeedback({
  title,
  description,
  tone = "success",
}: {
  title: string;
  description: string;
  tone?: "success" | "review";
}) {
  toast.custom(
    (id) => (
      <div className="relative flex w-full -translate-y-1/2 flex-col items-center gap-4 rounded-2xl border border-border bg-card px-7 py-7 text-center font-sans text-card-foreground shadow-2xl">
        <button
          type="button"
          aria-label="Dismiss confirmation"
          onClick={() => toast.dismiss(id)}
          className="absolute end-2 top-2 grid size-9 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
        <span
          aria-hidden="true"
          className={`submission-feedback-mark grid size-16 place-items-center rounded-full ring-1 ${
            tone === "success"
              ? "bg-emerald-500/12 text-emerald-700 ring-emerald-500/25 dark:text-emerald-300"
              : "bg-amber-500/12 text-amber-800 ring-amber-500/25 dark:text-amber-300"
          }`}
        >
          <Check className="size-8" strokeWidth={2.5} />
        </span>
        <div className="space-y-1.5">
          <p className="text-lg font-semibold tracking-tight">{title}</p>
          <p className="text-sm leading-6 text-muted-foreground">{description}</p>
        </div>
      </div>
    ),
    {
      toasterId: submissionFeedbackToasterId,
      id: "current-submission-confirmation",
      duration: 3600,
      unstyled: true,
      style: { width: "100%" },
    },
  );
}
