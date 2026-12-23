import { useLocation } from "react-router-dom";
import { useMemo, useEffect, useRef, useState } from "react";
import { MessageSquare } from "lucide-react";
import { apiRequest, apiUrl } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { TabsContent } from "@/components/ui/tabs";
import { useAuth } from "@/context/AuthContext";
import { cn } from "@/lib/utils";

import { GuideReactions, type Reactions } from "./GuideReactions";
type Comment = {
  reactions?: Reactions;
  parentId: string | null;
  rootId: string | null;
  canEdit: boolean;
  canDelete: boolean;
  edited: boolean;
  editedByAdmin?: boolean;
  pending?: boolean;
  deleted: boolean;
  id: string;
  author: string;
  createdAt: string;
  text: string;
};
type Feedback = { reactions: Reactions; comments: Comment[]; total: number; next: string | null };

type LiveChange =
  | { kind: "counts"; id: string | null; counts: Pick<Reactions, "likes" | "dislikes" | "stars"> }
  | { kind: "create" | "edit"; comment: Omit<Comment, "canEdit" | "canDelete" | "deleted"> }
  | { kind: "delete"; id: string };

function applyChange(current: Feedback | undefined, change: LiveChange, admin: boolean) {
  if (!current) return current;
  const { comments, total } = current;
  if (change.kind === "counts") {
    if (!change.id) return { ...current, reactions: { ...current.reactions, ...change.counts } };
    return {
      ...current,
      comments: comments.map((row) =>
        row.id === change.id
          ? { ...row, reactions: { vote: 0, starred: false, ...row.reactions, ...change.counts } }
          : row,
      ),
    };
  }
  if (change.kind === "delete") {
    if (!comments.some((c) => c.id === change.id && !c.deleted)) return current;
    return {
      ...current,
      total: Math.max(0, total - 1),
      comments: comments.map((row) =>
        row.id === change.id
          ? { ...row, text: "", author: "", deleted: true, canEdit: false, canDelete: false }
          : row,
      ),
    };
  }
  const item = change.comment;
  if (change.kind === "edit")
    return {
      ...current,
      comments: comments.map((row) =>
        row.id === item.id && !row.deleted ? { ...row, ...item } : row,
      ),
    };
  if (comments.some((c) => c.id === item.id)) return current;
  const added = { ...item, canEdit: admin, canDelete: admin, deleted: false };
  return {
    ...current,
    total: total + 1,
    comments: item.rootId ? [...comments, added] : [added, ...comments],
  };
}

function mergeComments(current: Comment[], more: Comment[]) {
  return Array.from(new Map([...current, ...more].map((row) => [row.id, row])).values());
}

// One cache per mounted guide and account. The live stream runs only while the tab is open.
function feedbackResource(url: string) {
  let snapshot: Feedback | undefined;
  let inflight: Promise<Feedback> | undefined;
  let savedAt = 0;
  return {
    peek: () => snapshot,
    save(data: Feedback) {
      snapshot = data;
      savedAt = Date.now();
    },
    load(allowCached = false) {
      if (allowCached && snapshot && Date.now() - savedAt < 3000) return Promise.resolve(snapshot);
      if (!inflight) {
        inflight = apiRequest<Feedback>(url)
          .then((result) => {
            snapshot = result;
            savedAt = Date.now();
            return result;
          })
          .finally(() => {
            inflight = undefined;
          });
      }
      return inflight;
    },
  };
}

export function FeedbackTab({ scope }: { scope: string }) {
  const { user } = useAuth();
  const focus = new URLSearchParams(useLocation().search).get("comment");
  const url = "/feedback/" + encodeURIComponent(scope);
  const account = user?.id;
  const resource = useMemo(
    () =>
      account
        ? feedbackResource(focus ? url + "?focus=" + encodeURIComponent(focus) : url)
        : undefined,
    [url, focus, account],
  );
  useEffect(() => {
    if (!resource) return;
    void resource.load(true).catch(() => {});
  }, [resource]);
  if (!resource) return null;
  return (
    <TabsContent
      value="Feedback"
      className="mt-0 rounded-b-xl border border-t-0 bg-card p-4 sm:p-7"
    >
      <GuideFeedback key={account + ":" + scope + ":" + focus} url={url} resource={resource} />
    </TabsContent>
  );
}

function GuideFeedback({
  url,
  resource,
}: {
  url: string;
  resource: ReturnType<typeof feedbackResource>;
}) {
  const { user, isAdmin } = useAuth();
  const location = useLocation();
  const focus = new URLSearchParams(location.search).get("comment");
  const jumped = useRef("");
  const [data, setData] = useState<Feedback | undefined>(resource.peek);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<{ id: string; mode: "edit" | "reply" | "delete" }>();
  const [draft, setDraft] = useState("");
  const [text, setText] = useState("");

  useEffect(() => {
    if (!focus || !data || jumped.current === location.key) return;
    const element = document.getElementById("comment-" + focus);
    if (!element) return;
    const frame = requestAnimationFrame(() => {
      jumped.current = location.key;
      element.focus({ preventScroll: true });
      element.scrollIntoView({
        block: "center",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [focus, data, location.key]);

  const requestRefresh = useRef<() => void>(() => {});
  const writing = useRef(false);
  const version = useRef(0);
  const oldestLoaded = useRef<string | undefined>(undefined);
  const [reconnecting, setReconnecting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let running = false;
    let queued = false;
    let timer: number | undefined;
    let stream: EventSource | undefined;
    let lastSuccess = 0;
    let first = true;
    let connected = false;
    let duringLoad: LiveChange[] = [];
    async function refresh() {
      if (signal.aborted) return;
      if (writing.current || running) {
        queued = true;
        return;
      }
      running = true;
      queued = false;
      duringLoad = [];
      const started = version.current;
      try {
        const snapshot = { ...(await resource.load(first && !retry)) };
        first = false;
        if (signal.aborted) return;
        // Keep previously opened discussion pages, including replies to older posts.
        while (
          snapshot.next &&
          oldestLoaded.current &&
          snapshot.next > oldestLoaded.current &&
          started === version.current
        ) {
          const page = await apiRequest<Feedback>(url + "?before=" + snapshot.next, { signal });
          snapshot.comments = mergeComments(snapshot.comments, page.comments);
          snapshot.next = page.next;
        }
        if (!signal.aborted && started === version.current && !writing.current) {
          oldestLoaded.current ??= snapshot.comments.filter((c) => !c.rootId).at(-1)?.id;
          setError((old) => (old === "Feedback couldn’t load." ? "" : old));
          // Replay events received while this snapshot was in flight. A busy
          // discussion must not keep invalidating the initial page load.
          let latest = snapshot;
          for (const change of duringLoad) latest = applyChange(latest, change, isAdmin) ?? latest;
          resource.save(latest);
          setData(latest);
          lastSuccess = Date.now();
          setReconnecting(false);
        }
      } catch {
        if (!signal.aborted) {
          if (!lastSuccess) setError("Feedback couldn’t load.");
          setReconnecting(true);
          lastSuccess = 0;
        }
      } finally {
        running = false;
        if (queued && !signal.aborted) schedule();
      }
    }
    function schedule() {
      if (signal.aborted || timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        void refresh();
      }, 70);
    }
    requestRefresh.current = schedule;
    function receive(change: LiveChange) {
      if (writing.current || signal.aborted) return;
      if (running) duringLoad.push(change);
      setData((current) => applyChange(current, change, isAdmin));
    }
    if (typeof EventSource !== "undefined") {
      stream = new EventSource(apiUrl(url + "/events"), { withCredentials: true });
      stream.onmessage = (event) => {
        if (event.data.startsWith("{")) receive(JSON.parse(event.data));
        if (event.data !== "ready" || connected || !running || resource.peek()) schedule();
        connected = true;
      };
      stream.onerror = () => {
        setReconnecting(true);
        schedule();
      };
    }
    void refresh();
    // An open EventSource can be buffered or connected to another API worker.
    // Check a small shared counter without downloading the discussion on every tick.
    let checking = false;
    let revision: number | undefined;
    async function checkRevision() {
      if (checking || signal.aborted || document.hidden) return;
      checking = true;
      try {
        const path = url + "/revision" + (revision === undefined ? "" : "?since=" + revision);
        const result = await apiRequest<{ revision: number; update?: LiveChange }>(path, {
          signal,
          cache: "no-store",
        });
        if (result.update) receive(result.update);
        if (result.revision !== revision || Date.now() - lastSuccess > 30000) schedule();
        revision = result.revision;
      } catch {
        if (!signal.aborted && Date.now() - lastSuccess > 2000) schedule();
      } finally {
        checking = false;
      }
    }
    const fallback = window.setInterval(checkRevision, 1000);
    document.addEventListener("visibilitychange", checkRevision);
    window.addEventListener("focus", schedule);
    return () => {
      controller.abort();
      stream?.close();
      window.clearTimeout(timer);
      window.clearInterval(fallback);
      document.removeEventListener("visibilitychange", checkRevision);
      window.removeEventListener("focus", schedule);
    };
  }, [url, retry, focus, resource, isAdmin]);

  if (!data)
    return error ? (
      <p role="alert">
        {error}{" "}
        <button
          className="cursor-pointer underline"
          onClick={() => {
            setError("");
            setRetry((n) => n + 1);
          }}
        >
          Try again
        </button>
      </p>
    ) : (
      <p role="status">Loading feedback…</p>
    );

  async function run(action: () => Promise<void>) {
    if (writing.current) return;
    writing.current = true;
    version.current++;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch {
      setError("Couldn’t update feedback. Please try again.");
    } finally {
      writing.current = false;
      setBusy(false);
      requestRefresh.current();
    }
  }
  const { reactions, comments, total, next } = data;
  async function submitComment(parent?: Comment) {
    if (!data) return;
    const body = parent ? draft : text;
    if (!body.trim()) return;
    const pending: Comment = {
      id: "pending",
      pending: true,
      text: body.trim(),
      author: user?.name ?? "You",
      createdAt: new Date().toISOString(),
      rootId: parent ? (parent.rootId ?? parent.id) : null,
      parentId: parent?.id ?? null,
      deleted: false,
      edited: false,
      canDelete: false,
      canEdit: false,
    };
    const insert = (row: Comment) => ({
      ...data,
      total: total + 1,
      comments: parent ? [...comments, row] : [row, ...comments],
    });
    setData(insert(pending));
    if (parent) setAction(undefined);
    else setText("");
    try {
      const saved = await apiRequest<Comment>(url + "/comments", {
        method: "POST",
        body: JSON.stringify({ text: body, parentId: parent?.id }),
      });
      const updated = insert(saved);
      setData(updated);
      resource.save(updated);
      if (parent) setDraft("");
    } catch (err) {
      setData(data);
      if (parent) setAction({ id: parent.id, mode: "reply" });
      else setText(body);
      throw err;
    }
  }
  const byId = new Map(comments.map((c) => [c.id, c]));
  const threads = new Map<string, Comment[]>();
  for (const c of comments) {
    if (!c.rootId || c.deleted) continue;
    const thread = threads.get(c.rootId) ?? [];
    thread.push(c);
    threads.set(c.rootId, thread);
  }
  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-5">
        <h2 className="text-xl font-semibold">
          {isAdmin ? "Guide reactions" : "Was this guide helpful?"}
        </h2>
        <GuideReactions initial={reactions} url={url} onSettled={requestRefresh.current} />
      </div>
      {reconnecting && (
        <p role="status" className="text-xs text-muted-foreground">
          Reconnecting to live feedback…
        </p>
      )}
      <h3 className="flex items-center gap-2 font-semibold">
        <MessageSquare className="size-5" aria-hidden />
        Comments ({total})
      </h3>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!text.trim()) return;
          void run(() => submitComment());
        }}
      >
        <Textarea
          aria-label="Add a comment"
          placeholder="Share a tip, ask a question or suggest a correction…"
          dir="auto"
          maxLength={2000}
          value={text}
          readOnly={busy}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">
            Your name and comment will be visible to other guide readers.
          </span>
          <Button type="submit" disabled={busy || !text.trim()}>
            Post comment
          </Button>
        </div>
      </form>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {!total && <p className="text-sm text-muted-foreground">No comments yet.</p>}
      {focus && !comments.some((c) => c.id === focus && !c.deleted) && (
        <p role="status">This comment is no longer available.</p>
      )}
      <ol className="divide-y">
        {comments
          .filter((c) => !c.rootId && (!c.deleted || threads.has(c.id)))
          .map((root) => (
            <li key={root.id} className="py-4">
              {[root, ...(threads.get(root.id) ?? [])].map((c) => {
                const parent = c.parentId ? byId.get(c.parentId) : null;
                const mode = action?.id === c.id ? action.mode : null;
                function start(mode: "edit" | "reply" | "delete") {
                  setError("");
                  setAction({ id: c.id, mode });
                  setDraft(mode === "edit" ? c.text : "");
                }
                if (c.deleted)
                  return (
                    <p key={c.id} className="italic text-muted-foreground">
                      Comment deleted
                    </p>
                  );
                return (
                  <article
                    id={"comment-" + c.id}
                    tabIndex={-1}
                    key={c.id}
                    className={cn(
                      "space-y-2 outline-none",
                      focus === c.id && "rounded-lg bg-primary/5 p-3 ring-1 ring-primary/30",
                      c.rootId && "ml-3 mt-4 border-l-2 pl-4 sm:ml-8",
                    )}
                  >
                    <header className="flex flex-wrap items-baseline gap-2">
                      <strong>{c.author}</strong>
                      {parent && !parent.deleted && (
                        <span className="text-xs text-muted-foreground">
                          replied to {parent.author}
                        </span>
                      )}
                      <time className="text-xs text-muted-foreground" dateTime={c.createdAt}>
                        {new Date(c.createdAt).toLocaleString()}
                      </time>
                      {c.pending && (
                        <span role="status" className="text-xs text-muted-foreground">
                          Sending…
                        </span>
                      )}
                      {c.edited && (
                        <span className="text-xs text-muted-foreground">
                          {c.editedByAdmin ? "Edited by admin" : "Edited"}
                        </span>
                      )}
                    </header>
                    {mode !== "edit" && (
                      <p dir="auto" className="whitespace-pre-wrap break-words leading-7">
                        {c.text}
                      </p>
                    )}
                    {!mode && !c.pending && (
                      <div className="flex flex-wrap items-center gap-3 text-sm font-medium text-muted-foreground [&>button]:min-h-8 [&>button]:cursor-pointer [&>button]:hover:underline">
                        <GuideReactions
                          compact
                          initial={c.reactions}
                          url={url + "/comments/" + c.id}
                          onSettled={requestRefresh.current}
                        />
                        <button type="button" disabled={busy} onClick={() => start("reply")}>
                          Reply
                        </button>
                        {c.canEdit && (
                          <button type="button" disabled={busy} onClick={() => start("edit")}>
                            Edit
                          </button>
                        )}
                        {c.canDelete && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => start("delete")}
                            className="text-destructive"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    )}
                    {mode && (
                      <form
                        className="space-y-2"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void run(async () => {
                            const path = url + "/comments/" + c.id;
                            if (mode === "delete") {
                              await apiRequest(path, { method: "DELETE" });
                              setData({
                                ...data,
                                total: data.total - 1,
                                comments: comments.map((row) =>
                                  row.id === c.id
                                    ? { ...row, deleted: true, text: "", author: "" }
                                    : row,
                                ),
                              });
                            } else if (mode === "edit") {
                              const updated = await apiRequest<Comment>(path, {
                                method: "PATCH",
                                body: JSON.stringify({ text: draft }),
                              });
                              setData({
                                ...data,
                                comments: comments.map((row) =>
                                  row.id === c.id ? { ...updated, reactions: row.reactions } : row,
                                ),
                              });
                            } else {
                              await submitComment(c);
                            }
                            setAction(undefined);
                          });
                        }}
                      >
                        {mode === "delete" ? (
                          <p className="text-sm font-medium">
                            Delete this comment? Other readers’ replies will stay visible.
                          </p>
                        ) : (
                          <Textarea
                            autoFocus
                            dir="auto"
                            aria-label={mode === "edit" ? "Edit comment" : "Reply to " + c.author}
                            placeholder={"Reply to " + c.author + "…"}
                            maxLength={2000}
                            value={draft}
                            readOnly={busy}
                            onChange={(e) => setDraft(e.target.value)}
                          />
                        )}
                        <div className="flex gap-2">
                          <Button
                            type="submit"
                            size="sm"
                            variant={mode === "delete" ? "destructive" : "default"}
                            disabled={busy || (mode !== "delete" && !draft.trim())}
                          >
                            {mode === "edit"
                              ? "Save changes"
                              : mode === "delete"
                                ? "Delete comment"
                                : "Post reply"}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => setAction(undefined)}
                          >
                            Cancel
                          </Button>
                        </div>
                      </form>
                    )}
                  </article>
                );
              })}
            </li>
          ))}
      </ol>
      {next && (
        <Button
          variant="outline"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const page = await apiRequest<Feedback>(url + "?before=" + next);
              oldestLoaded.current = page.comments.filter((c) => !c.rootId).at(-1)?.id ?? next;
              setData({ ...page, comments: mergeComments(comments, page.comments) });
            })
          }
        >
          Load older comments
        </Button>
      )}
    </section>
  );
}
