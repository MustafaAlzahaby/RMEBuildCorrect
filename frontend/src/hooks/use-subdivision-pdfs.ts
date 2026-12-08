import { useCallback, useEffect, useState } from "react";
import { footingPdfScope, listSubdivisionPdfs, type VisiblePdf } from "@/api/subdivisionPdfs";
import { mergePdfs } from "@/data/concrete-footings/documents";
import { watchCatalog } from "@/lib/catalog-refresh";

export function useSubdivisionPdfs(scope: string) {
  const [result, setResult] = useState<{
    scope: string;
    documents: VisiblePdf[];
    error: string;
  }>();
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => {
    setResult(undefined);
    setRevision((value) => value + 1);
  }, []);

  useEffect(() => {
    if (!scope) return;
    let active = true;
    const stop = watchCatalog(() =>
      listSubdivisionPdfs(scope)
        .then((rows) => {
          if (active)
            setResult({ scope, documents: mergePdfs(rows, scope === footingPdfScope), error: "" });
        })
        .catch((error: unknown) => {
          if (active) {
            setResult((current) =>
              current?.scope === scope && !current.error
                ? current
                : {
                    scope,
                    documents: [],
                    error: error instanceof Error ? error.message : "Could not load PDFs.",
                  },
            );
          }
        }),
    );
    return () => {
      active = false;
      stop();
    };
  }, [scope, revision]);

  const current = result?.scope === scope ? result : undefined;
  return {
    documents: current?.documents ?? [],
    error: current?.error ?? "",
    loading: Boolean(scope && !current),
    refresh,
  };
}
