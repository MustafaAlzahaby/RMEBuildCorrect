import { useEffect, useState } from "react";
import { Star, ThumbsDown, ThumbsUp } from "lucide-react";
import { apiRequest } from "@/api/client";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { initials } from "@/utils";
import { cn } from "@/lib/utils";
import type { Reactions } from "./GuideReactions";

const types = [
  {
    label: "Likes",
    kind: "like",
    field: "likes",
    Icon: ThumbsUp,
    color: "text-blue-600 dark:text-blue-400",
  },
  {
    label: "Dislikes",
    kind: "dislike",
    field: "dislikes",
    Icon: ThumbsDown,
    color: "text-red-600 dark:text-red-400",
  },
  { label: "Stars", kind: "star", field: "stars", Icon: Star, color: "text-amber-500" },
] as const;

export function ReactionReaders({
  url,
  compact,
  counts,
  selected,
  close,
}: {
  url: string;
  compact: boolean;
  counts: Reactions;
  selected: number;
  close: () => void;
}) {
  const [index, setIndex] = useState(selected);
  const [result, setResult] = useState<{ kind: string; names: string[] }>();
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  const { kind, label, Icon, color } = types[index];
  useEffect(() => {
    const controller = new AbortController();
    apiRequest<{ names: string[] }>(url + "/reactors?kind=" + kind, { signal: controller.signal })
      .then(({ names }) => {
        if (!controller.signal.aborted) {
          setResult({ kind, names });
          setFailed(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [url, kind, counts, retry]);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="max-w-md gap-3">
        <DialogTitle>{compact ? "Comment reactions" : "Guide reactions"}</DialogTitle>
        <DialogDescription className="sr-only">Only admins can see who reacted.</DialogDescription>
        <div className="flex border-b">
          {types.slice(0, compact ? 2 : 3).map((type, i) => (
            <button
              type="button"
              key={type.kind}
              onClick={() => {
                setFailed(false);
                setIndex(i);
              }}
              aria-pressed={index === i}
              className={cn(
                "flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 border-b-2 text-sm font-medium",
                index === i
                  ? "border-primary"
                  : "border-transparent text-muted-foreground hover:bg-muted",
              )}
            >
              <type.Icon className={cn("size-4", type.color)} aria-hidden />
              <span className="hidden sm:inline">{type.label}</span>
              <span className="sr-only sm:hidden">{type.label}</span>
              {counts[type.field]}
            </button>
          ))}
        </div>
        {failed ? (
          <button
            type="button"
            onClick={() => setRetry((n) => n + 1)}
            className="py-5 text-sm text-primary"
          >
            Couldn’t load names. Try again
          </button>
        ) : result?.kind !== kind ? (
          <p role="status" className="py-5 text-sm text-muted-foreground">
            Loading names…
          </p>
        ) : !result.names.length ? (
          <p className="py-5 text-center text-muted-foreground">No {label.toLowerCase()} yet.</p>
        ) : (
          <ul
            aria-label={label}
            className="max-h-[50dvh] divide-y overflow-y-auto overscroll-contain"
          >
            {result.names.map((name, i) => (
              <li key={name + i} className="flex items-center gap-3 py-3">
                <span
                  aria-hidden
                  className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold"
                >
                  {initials(name)}
                </span>
                <span className="min-w-0 flex-1 break-words text-sm font-medium">{name}</span>
                <Icon aria-hidden className={cn("size-4 shrink-0 fill-current", color)} />
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
