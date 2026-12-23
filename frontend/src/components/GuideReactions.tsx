import { ReactionReaders } from "./ReactionReaders";
import { useAuth } from "@/context/AuthContext";
import { useEffect, useRef, useState } from "react";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { apiRequest } from "@/api/client";
import { cn } from "@/lib/utils";

export type Reactions = {
  likes: number;
  dislikes: number;
  stars: number;
  vote: number;
  starred: boolean;
};
type Choice = Pick<Reactions, "vote">;

function preview(base: Reactions, choice: Choice): Reactions {
  return {
    ...base,
    ...choice,
    likes: base.likes + Number(choice.vote === 1) - Number(base.vote === 1),
    dislikes: base.dislikes + Number(choice.vote === -1) - Number(base.vote === -1),
  };
}

const emptyReactions: Reactions = {
  likes: 0,
  dislikes: 0,
  stars: 0,
  vote: 0,
  starred: false,
};
export function GuideReactions({
  initial = emptyReactions,
  url,
  compact = false,
  onSettled,
}: {
  initial?: Reactions;
  url: string;
  compact?: boolean;
  onSettled: () => void;
}) {
  const { isAdmin } = useAuth();
  const [selected, setSelected] = useState<number | null>(null);
  const [shown, setShown] = useState(initial);
  const confirmed = useRef(initial);
  const pending = useRef<Choice | null>(null);
  const saving = useRef(false);
  const [burst, setBurst] = useState({ id: 0, vote: 0 });
  useEffect(() => {
    if (saving.current) return;
    confirmed.current = initial;
    setShown(initial);
  }, [initial]);
  const [error, setError] = useState(false);

  // Keep clicks immediate while sending only the latest choice after each response.
  async function choose(choice: Choice) {
    setError(false);
    setShown(preview(confirmed.current, choice));
    pending.current = choice;
    if (saving.current) return;
    saving.current = true;
    while (pending.current) {
      const next = pending.current;
      pending.current = null;
      try {
        confirmed.current = await apiRequest<Reactions>(url + "/reaction", {
          method: "PUT",
          body: JSON.stringify(next),
        });
      } catch {
        if (!pending.current) setError(true);
      }
      setShown(pending.current ? preview(confirmed.current, pending.current) : confirmed.current);
    }
    saving.current = false;
    onSettled();
  }

  const buttons = [
    {
      label: "Like",
      Icon: ThumbsUp,
      count: shown.likes,
      active: shown.vote === 1,
      color: "text-blue-600 dark:text-blue-400",
      tint: "bg-blue-500/10 border-blue-500/40",
      vote: 1,
    },
    {
      label: "Dislike",
      Icon: ThumbsDown,
      count: shown.dislikes,
      active: shown.vote === -1,
      color: "text-red-600 dark:text-red-400",
      tint: "bg-red-500/10 border-red-500/40",
      vote: -1,
    },
  ];
  return (
    <div>
      <div className="flex gap-2">
        {buttons.map(({ label, Icon, count, active, color, tint, vote }, index) => {
          const animate = active && burst.id > 0 && burst.vote === vote;
          const title = isAdmin
            ? "View " + label.toLowerCase() + "s"
            : active
              ? "Remove " + label.toLowerCase()
              : label;
          return (
            <span key={label} title={title}>
              <button
                type="button"
                aria-pressed={isAdmin ? undefined : active}
                aria-haspopup={isAdmin ? "dialog" : undefined}
                aria-label={title + ", " + count}
                className={cn(
                  "flex min-h-11 min-w-16 cursor-pointer items-center justify-center gap-2 rounded-full border px-3 text-sm font-semibold tabular-nums transition-colors enabled:hover:bg-muted disabled:cursor-not-allowed",
                  compact && "min-h-8 min-w-12 gap-1.5 border-transparent px-2 text-xs",
                  active && tint,
                )}
                onClick={() => {
                  if (isAdmin) {
                    setSelected(index);
                    return;
                  }
                  if (!active) setBurst((old) => ({ id: old.id + 1, vote }));
                  void choose({ vote: active ? 0 : vote });
                }}
              >
                <span className={cn("relative", color)} aria-hidden>
                  <Icon
                    key={animate ? burst.id : 0}
                    className={cn(
                      compact ? "size-4" : "size-5",
                      active && "fill-current",
                      animate && (vote === 1 ? "feedback-like-pop" : "feedback-dislike-drop"),
                    )}
                  />
                  {animate && (
                    <span
                      key={"pop" + burst.id}
                      aria-hidden
                      className={cn(
                        "feedback-sparks pointer-events-none absolute inset-0",
                        vote === -1 && "feedback-sparks-down",
                      )}
                    >
                      {Array.from({ length: 8 }, (_, i) => (
                        <span
                          key={i}
                          className="absolute inset-0"
                          style={{
                            transform: "rotate(" + (vote === 1 ? i * 45 : 120 + i * 17) + "deg)",
                          }}
                        >
                          <i
                            className="absolute left-1/2 top-1/2 rounded-full bg-current"
                            style={{ animationDelay: i % 2 ? "45ms" : "0ms" }}
                          />
                        </span>
                      ))}
                    </span>
                  )}
                </span>
                {count}
              </button>
            </span>
          );
        })}
      </div>
      {isAdmin && selected !== null && (
        <ReactionReaders
          url={url}
          compact={compact}
          counts={initial}
          selected={selected}
          close={() => setSelected(null)}
        />
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          Reaction couldn’t be saved. Please try again.
        </p>
      )}
    </div>
  );
}
