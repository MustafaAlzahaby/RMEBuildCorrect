import { GuidePreview } from "./GuidePreview";
import { useLocation } from "react-router-dom";
import { FeedbackTab } from "@/components/FeedbackTab";
import { FileText } from "lucide-react";
import { fileOpenHandlers, trackLibraryActivity } from "@/api/libraryActivity";
import { subdivisionPdfTabs, type VisiblePdf } from "@/api/subdivisionPdfs";
import { SectionTabs } from "@/components/SectionTabs";
import { Tabs, TabsContent } from "@/components/ui/tabs";

export function SubdivisionContentTabs({
  categoryId,
  name,
  documents,
  showAll = false,
}: {
  categoryId: string;
  name: string;
  documents: VisiblePdf[];
  showAll?: boolean;
}) {
  const location = useLocation();
  const populated = subdivisionPdfTabs.filter((tab) =>
    documents.some((document) => document.tabs.includes(tab)),
  );
  const tabs = showAll ? subdivisionPdfTabs : populated;
  const defaultTab = populated[0] ?? tabs[0];
  if (!defaultTab) return null;

  return (
    <Tabs
      key={location.key}
      defaultValue={new URLSearchParams(location.search).has("comment") ? "Feedback" : defaultTab}
      onValueChange={(tab) => trackLibraryActivity("tab", tab, name)}
    >
      <SectionTabs
        items={[...tabs, "Feedback"].map((label) => ({ label }))}
        ariaLabel="Subdivision guide tabs"
      />
      {tabs.map((tab) => {
        const entries = documents.filter((document) => document.tabs.includes(tab));
        return (
          <TabsContent
            key={tab}
            value={tab}
            className="mt-0 rounded-b-xl border border-t-0 bg-card p-4 sm:p-6"
          >
            <h2 className="mb-4 text-xl font-semibold">{tab}</h2>
            {entries.length ? (
              <ul className="space-y-4">
                {entries.map((document) => (
                  <li key={document.id}>
                    {document.bundle ? (
                      <GuidePreview bundle={document.bundle} tab={tab} id={document.submissionId} />
                    ) : document.url ? (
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
      <FeedbackTab scope={"category-" + categoryId} />
    </Tabs>
  );
}
