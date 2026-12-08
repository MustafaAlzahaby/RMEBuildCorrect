import { useCallback, useEffect, useState } from "react";
import { useSubmissionActivity } from "@/hooks/use-submission-activity";
import { listSubmissions, type SubmissionStatus } from "@/api/submissions";

export function useSubmissions(page: number, status?: SubmissionStatus) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof listSubmissions>>>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  const activity = useSubmissionActivity();
  useEffect(() => {
    let active = true;
    void listSubmissions(page, status)
      .then((next) => {
        if (active) {
          setResult(next);
          setError("");
        }
      })
      .catch((cause) => {
        if (active)
          setError(cause instanceof Error ? cause.message : "Could not load submissions.");
      });
    return () => {
      active = false;
    };
  }, [page, status, revision, activity.revision]);

  return { result, error, refresh };
}
