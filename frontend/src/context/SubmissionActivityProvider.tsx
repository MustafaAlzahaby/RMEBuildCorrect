import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { apiUrl } from "@/api/client";
import { getSubmissionNotifications, markSubmissionUpdatesRead } from "@/api/submissions";
import { useAuth } from "@/context/AuthContext";
import { SubmissionActivityContext } from "@/hooks/use-submission-activity";

export function SubmissionActivityProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id;
  const role = user?.role;
  const [notifications, setNotifications] = useState<{
    owner: string;
    count: number;
    latest?: string;
  }>();
  const [revision, setRevision] = useState(0);
  const reading = useRef(new Set<string>());
  const active = notifications?.owner === userId ? notifications : undefined;
  const latest = active?.latest;

  useEffect(() => {
    if (!userId || (role !== "admin" && role !== "contributor")) return;
    let mounted = true;
    let request = 0;
    let lastEvent = "";
    function refresh() {
      setRevision((value) => value + 1);
      const current = ++request;
      void getSubmissionNotifications()
        .then((next) => {
          if (mounted && request === current) setNotifications({ owner: userId!, ...next });
        })
        .catch(() => {});
    }
    refresh();
    const stream =
      typeof EventSource === "function"
        ? new EventSource(apiUrl("/submissions/events"), { withCredentials: true })
        : undefined;
    stream?.addEventListener("submissions", (event: MessageEvent<string>) => {
      if (event.data === lastEvent) return;
      lastEvent = event.data;
      refresh();
    });
    const fallback = window.setInterval(refresh, 3000);
    window.addEventListener("focus", refresh);
    return () => {
      mounted = false;
      stream?.close();
      window.clearInterval(fallback);
      window.removeEventListener("focus", refresh);
    };
  }, [userId, role]);

  const acknowledge = useCallback(async () => {
    if (role !== "contributor" || !userId || !latest) return;
    const decision = `${userId}/${latest}`;
    if (reading.current.has(decision)) return;
    reading.current.add(decision);
    try {
      await markSubmissionUpdatesRead(latest);
      const next = await getSubmissionNotifications();
      setNotifications((current) =>
        current?.owner === userId ? { owner: userId, ...next } : current,
      );
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not mark updates as read.");
    } finally {
      reading.current.delete(decision);
    }
  }, [role, userId, latest]);

  return (
    <SubmissionActivityContext.Provider
      value={{ count: active?.count ?? 0, revision, latest: active?.latest, acknowledge }}
    >
      {children}
    </SubmissionActivityContext.Provider>
  );
}
