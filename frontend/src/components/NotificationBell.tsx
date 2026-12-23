import { useNotificationAlert } from "@/hooks/use-notification-alert";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, MessageCircleReply, ThumbsUp } from "lucide-react";
import { apiRequest, apiUrl } from "@/api/client";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Notice = {
  id: string;
  actor: string;
  scope: string;
  kind: "reply" | "like";
  comment: string;
  excerpt: string;
  read: boolean;
  date: string;
};
type Inbox = { items: Notice[]; unread: number; next: string | null };

function destination(item: Notice) {
  const params = new URLSearchParams({ comment: item.comment });
  if (item.scope === "concrete-footings") params.set("workspace", "footings");
  else if (item.scope.startsWith("lesson-")) params.set("guide", item.scope.slice(7));
  else params.set("category", item.scope.slice(9));
  return "/dashboard?" + params;
}

export function NotificationBell({ onNavigate }: { onNavigate: () => void }) {
  const navigate = useNavigate();
  const { ring, check } = useNotificationAlert();
  const [open, setOpen] = useState(false);
  const [inbox, setInbox] = useState<Inbox>();
  const [error, setError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const refresh = useRef(() => {});
  const pages = useRef(1);
  const version = useRef(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number | undefined;
    let stream: EventSource | undefined;
    let last = 0;
    async function load() {
      const request = ++version.current;
      try {
        const data = await apiRequest<Inbox>("/notifications", { signal });
        for (let n = 1; n < pages.current && data.next; n++) {
          const page = await apiRequest<Inbox>("/notifications?before=" + data.next, { signal });
          data.items.push(...page.items);
          data.next = page.next;
        }
        if (request === version.current && !signal.aborted) {
          check(data.items);
          setInbox(data);
          last = Date.now();
          setError(false);
        }
      } catch {
        if (!signal.aborted && request === version.current) setError(true);
      } finally {
        if (request === version.current) setLoadingMore(false);
      }
    }
    function schedule() {
      if (timer !== undefined || signal.aborted) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        void load();
      }, 80);
    }
    refresh.current = schedule;
    if (typeof EventSource !== "undefined") {
      stream = new EventSource(apiUrl("/notifications/events"), { withCredentials: true });
      stream.onmessage = schedule;
    }
    schedule();
    const fallback = window.setInterval(() => {
      if (stream?.readyState !== 1 || Date.now() - last > 30000) schedule();
    }, 4000);
    window.addEventListener("focus", schedule);
    return () => {
      controller.abort();
      stream?.close();
      window.clearTimeout(timer);
      window.clearInterval(fallback);
      window.removeEventListener("focus", schedule);
    };
  }, [check]);

  function markRead(id: string) {
    version.current++;
    setInbox(
      (old) =>
        old && {
          ...old,
          unread: id === "all" ? 0 : Math.max(0, old.unread - 1),
          items: old.items.map((item) =>
            id === "all" || item.id === id ? { ...item, read: true } : item,
          ),
        },
    );
    void apiRequest("/notifications/" + id + "/read", { method: "PUT" })
      .catch(() => setError(true))
      .finally(() => refresh.current());
  }
  const unread = inbox?.unread ?? 0;
  return (
    <Popover
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        if (value) refresh.current();
        else pages.current = 1;
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative size-10 shrink-0"
          aria-label={"Notifications, " + unread + " unread"}
        >
          <Bell key={ring} className={cn("size-5", ring > 0 && "notification-ring")} aria-hidden />
          {unread > 0 && (
            <span
              aria-live="polite"
              className="absolute right-0 top-0 grid min-h-4 min-w-4 place-items-center rounded-full bg-[#b41736] px-1 text-[10px] font-bold text-white"
            >
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={10}
        collisionPadding={12}
        aria-label="Notifications"
        className="w-[min(24rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl p-0"
      >
        <header className="flex items-center justify-between border-b p-4">
          <h2 className="font-semibold">Notifications</h2>
          {unread > 0 && (
            <button
              className="cursor-pointer text-xs font-medium text-primary hover:underline"
              onClick={() => markRead("all")}
            >
              Mark all as read
            </button>
          )}
        </header>
        <div className="max-h-[min(65dvh,30rem)] divide-y overflow-y-auto overscroll-contain">
          {error && (
            <button
              className="w-full p-4 text-sm text-destructive"
              onClick={() => refresh.current()}
            >
              Couldn’t update notifications. Try again
            </button>
          )}
          {!error && !inbox?.items.length && (
            <p className="p-6 text-center text-sm text-muted-foreground">
              {inbox ? "No notifications yet" : "Loading notifications…"}
            </p>
          )}
          {inbox?.items.map((item) => (
            <button
              key={item.id}
              className={cn(
                "flex w-full cursor-pointer items-start gap-3 p-4 text-left text-sm hover:bg-muted",
                !item.read && "bg-primary/5",
              )}
              onClick={() => {
                if (!item.read) markRead(item.id);
                setOpen(false);
                pages.current = 1;
                onNavigate();
                navigate(destination(item));
              }}
            >
              {item.kind === "like" ? (
                <ThumbsUp className="mt-1 size-4 shrink-0 text-blue-600" />
              ) : (
                <MessageCircleReply className="mt-1 size-4 shrink-0 text-primary" />
              )}
              <span className="min-w-0 flex-1 break-words">
                <strong>{item.actor}</strong>{" "}
                {item.kind === "like" ? "liked your comment" : "replied to your comment"}
                <span dir="auto" className="my-1 line-clamp-2 text-muted-foreground">
                  {item.excerpt}
                </span>
                <time className="text-xs text-muted-foreground" dateTime={item.date}>
                  {new Date(item.date).toLocaleString()}
                </time>
              </span>
              {!item.read && (
                <span
                  className="mt-2 size-2 shrink-0 rounded-full bg-primary"
                  aria-label="Unread"
                />
              )}
            </button>
          ))}
          {inbox?.next && (
            <button
              className="w-full cursor-pointer p-3 text-sm text-primary"
              disabled={loadingMore}
              onClick={() => {
                pages.current++;
                setLoadingMore(true);
                refresh.current();
              }}
            >
              Load older notifications
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
