import { FileText } from "lucide-react";
import { fileOpenHandlers, trackLibraryActivity } from "@/api/libraryActivity";
import { subdivisionPdfTabs, type VisiblePdf } from "@/api/subdivisionPdfs";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export function SubdivisionContentTabs({
  name,
  documents,
  showAll = false,
}: {
  name: string;
  documents: VisiblePdf[];
  showAll?: boolean;
}) {
  const populated = subdivisionPdfTabs.filter((tab) =>
    documents.some((document) => document.tabs.includes(tab)),
  );
  const tabs = showAll ? subdivisionPdfTabs : populated;
  const defaultTab = populated[0] ?? tabs[0];
  if (!defaultTab) return null;

  return (
    <Tabs defaultValue={defaultTab} onValueChange={(tab) => trackLibraryActivity("tab", tab, name)}>
      <TabsList
        aria-label="Subdivision guide tabs"
        className="h-auto w-full flex-wrap justify-start gap-2 rounded-xl border bg-card p-2"
      >
        {tabs.map((tab) => (
          <TabsTrigger
            key={tab}
            value={tab}
            className="min-h-11 whitespace-normal border border-border bg-primary/5 px-4 text-start text-foreground hover:border-primary/50 data-[state=active]:border-primary data-[state=active]:bg-primary/15 data-[state=active]:font-semibold"
          >
            {tab}
          </TabsTrigger>
        ))}
      </TabsList>
      {tabs.map((tab) => {
        const entries = documents.filter((document) => document.tabs.includes(tab));
        return (
          <TabsContent key={tab} value={tab} className="rounded-xl border bg-card p-4 sm:p-6">
            <h2 className="mb-4 text-xl font-semibold">{tab}</h2>
            {entries.length ? (
              <ul className="space-y-4">
                {entries.map((document) => (
                  <li key={document.id}>
                    {document.url ? (
                      <a
                        href={document.url}
                        target="_blank"
                        rel="noreferrer"
                        {...fileOpenHandlers(document.title, `${name} / ${tab}`)}
                        className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium text-primary hover:border-primary"
                      >
                        <FileText className="size-4 shrink-0" aria-hidden="true" />
                        <span className="min-w-0 break-words">{document.title}</span>
                      </a>
                    ) : document.title !== tab ? (
                      <h3 className="font-semibold">{document.title}</h3>
                    ) : null}
                    {document.content && (
                      <p
                        dir="auto"
                        className="mt-2 whitespace-pre-wrap break-words text-start leading-7"
                      >
                        {document.content}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">Nothing has been published in this tab yet.</p>
            )}
          </TabsContent>
        );
      })}
    </Tabs>
  );
}
