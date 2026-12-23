import { FeedbackTab } from "@/components/FeedbackTab";
import { useEffect, useRef, useState } from "react";
import { footingContext, footingTitle, trackLibraryActivity } from "@/api/libraryActivity";
import { Link, useLocation } from "react-router-dom";
import { Download, FileText } from "lucide-react";
import { SectionTabs } from "@/components/SectionTabs";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { QuantityCalculator } from "@/components/QuantityCalculator";
import { ExecutionPhotos, FootingPhotoGallery } from "@/components/FootingPhotos";
import general from "@/data/concrete-footings/general.txt?raw";
import procurement from "@/data/concrete-footings/procurement.txt?raw";
import method from "@/data/concrete-footings/method.txt?raw";
import inspection from "@/data/concrete-footings/inspection.txt?raw";
import start from "@/data/concrete-footings/start.txt?raw";
import executionSource from "@/data/concrete-footings/execution.txt?raw";
import cover from "@/data/concrete-footings/footing-cover.jpg";
import { footingPdfLocation, type FootingPdf } from "@/data/concrete-footings/documents";
import { footingPdfScope } from "@/api/subdivisionPdfs";
import { useSubdivisionPdfs } from "@/hooks/use-subdivision-pdfs";
import sitePhotosDocx from "@/data/concrete-footings/references/Site-Photos.docx?url";

import { GuidePreview } from "@/components/GuidePreview";
const tabs: {
  label: string;
  documents?: { filename: FootingPdf; label: string; page?: number }[];
}[] = [
  {
    label: "Overview",
    documents: [
      { filename: "Construction-Guide.pdf", label: "Construction Guide", page: 3 },
      { filename: "Egyptian-Concrete-Code-2025.pdf", label: "Egyptian Concrete Code 2025" },
    ],
  },
  {
    label: "Before You Start",
    documents: [
      { filename: "Specifications.pdf", label: "Technical Specifications" },
      { filename: "ACI-301-99.pdf", label: "ACI 301-99 · Concrete Specifications" },
      { filename: "ACI-211.1-22.pdf", label: "ACI 211.1-22 · Concrete Mix Proportions" },
    ],
  },
  {
    label: "Execution Guide",
    documents: [
      { filename: "Construction-Guide.pdf", label: "Execution Procedure", page: 8 },
      { filename: "Site-Photos.pdf", label: "Site Photos" },
    ],
  },
  {
    label: "Quality & Inspection",
    documents: [
      { filename: "ITP.pdf", label: "Inspection & Test Plan (ITP)" },
      { filename: "ACI-214-77.pdf", label: "ACI 214-77 · Strength Test Results" },
      { filename: "ASTM-C94-C94M-26.pdf", label: "ASTM C94/C94M-26 · Ready-Mixed Concrete" },
    ],
  },
  {
    label: "Method Statement",
    documents: [{ filename: "Method-Statement.pdf", label: "Method Statement" }],
  },
  {
    label: "QS & Measurement",
    documents: [{ filename: "Construction-Guide.pdf", label: "Material Quantities", page: 5 }],
  },
  { label: "Reference Library" },
  {
    label: "Lessons Learned",
    documents: [{ filename: "Construction-Guide.pdf", label: "Lessons Learned", page: 14 }],
  },
];
// Join line wraps from the source while keeping headings, numbered items, and bullets.
const execution = executionSource.replace(
  /(?<=[^\r\n])\r?\n(?![^\S\r\n]*(?:[\r\n]|\d+[.)]|[•*-]\s|\(Execution Procedure))(?=[^\r\n])/g,
  " ",
);
const matches = [...execution.matchAll(/^([6-8]\.\d+|(?:9|10|11|12|13)\.0) [^\r\n]+/gm)];
const steps = matches.map((heading, index) => ({
  id: heading[1],
  title: heading[0],
  text: execution.slice(heading.index, matches[index + 1]?.index),
}));
const checks = [
  ...general.split(/\r?\n/).filter((line) => /^1\.[1-3] /.test(line)),
  ...start.split(/\r?\n/).filter((line) => /^5\.[1-6] /.test(line)),
];
const lessonsLearned = steps.find(({ id }) => id === "13.0");
const photoSections = ["6.1", "6.2", "6.3", "8.3"];

function SourceText({ children }: { children: string }) {
  return (
    <div
      dir="auto"
      className="w-full whitespace-pre-wrap text-start leading-8 [overflow-wrap:anywhere] [unicode-bidi:plaintext]"
    >
      {children}
    </div>
  );
}

function PreparationChecklist({
  reviewed,
  onReview,
}: {
  reviewed: string[];
  onReview: (line: string, checked: boolean) => void;
}) {
  return (
    <section className="my-6 space-y-3 rounded-lg border p-4 sm:p-6">
      <h2 className="text-xl font-semibold">Optional preparation checklist</h2>
      <p className="text-sm text-muted-foreground">
        Review marks are temporary and record your review only. Follow the applicable inspection and
        authorization procedures.
      </p>
      <p role="status">
        {reviewed.length} of {checks.length} preparation checks completed
      </p>
      {checks.map((line) => (
        <label key={line} className="flex cursor-pointer items-start gap-3 rounded-lg border p-3">
          <input
            type="checkbox"
            className="mt-1 size-5 shrink-0 accent-primary"
            checked={reviewed.includes(line)}
            onChange={(event) => onReview(line, event.target.checked)}
          />
          <span>{line}</span>
        </label>
      ))}
    </section>
  );
}

export function ConcreteFootingWorkspace({ embedded = false }: { embedded?: boolean }) {
  const {
    documents: pdfs,
    error: pdfError,
    refresh: refreshPdfs,
  } = useSubdivisionPdfs(footingPdfScope);
  const [active, setActive] = useState(tabs[0].label);
  const [reviewed, setReviewed] = useState<string[]>([]);
  const recorded = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const { state, key, search } = useLocation();
  useEffect(() => {
    if (new URLSearchParams(search).has("comment")) setActive("Feedback");
  }, [key, search]);
  const libraryLocation = {
    pathname: "/library",
    search: state?.categoryId ? new URLSearchParams({ category: state.categoryId }).toString() : "",
  };

  useEffect(() => {
    if (recorded.current) return;
    recorded.current = true;
    heading.current?.focus();
    trackLibraryActivity("workspace", footingTitle, "Concrete / 03 30 00");
  }, []);

  function selectTab(tab: string) {
    setActive(tab);
    trackLibraryActivity("tab", tab, footingContext);
  }

  return (
    <div className={embedded ? "space-y-5" : "page-shell space-y-5 py-8"}>
      <nav aria-label="Breadcrumb" className="flex flex-wrap gap-2 text-sm text-muted-foreground">
        <Link to="/dashboard" className="hover:underline">
          Engineering Workspace
        </Link>
        <span aria-hidden="true">/</span>
        <Link to={libraryLocation} className="hover:underline">
          Library
        </Link>
        <span aria-hidden="true">/</span>
        <span>Concrete · 03 30 00</span>
      </nav>
      <header className="grid overflow-hidden rounded-xl border bg-card md:grid-cols-[2fr_1fr]">
        <div className="space-y-3 p-6 sm:p-8">
          <h1
            ref={heading}
            tabIndex={-1}
            className="text-3xl font-semibold focus:outline-none sm:text-4xl"
          >
            {footingTitle}
          </h1>
          <p className="max-w-2xl text-muted-foreground">
            Technical guidance must be verified against the applicable approved project documents
            and specifications before site execution.
          </p>
        </div>
        <img
          src={cover}
          alt="Engineers and workers surveying concrete footings with a tripod-mounted instrument"
          className="h-48 w-full object-cover md:h-64"
        />
      </header>
      <Tabs value={active} onValueChange={selectTab}>
        <h2 id="footing-guide-sections" className="mb-2 font-guide text-base font-semibold">
          Guide sections
        </h2>
        <SectionTabs items={[...tabs, { label: "Feedback" }]} ariaLabel="Guide sections" />
        {tabs.map(({ label, documents }, index) => {
          const tabPdfs = pdfs.filter((pdf) => pdf.tabs.includes(label));
          const linkedPdfs = tabPdfs.filter((pdf) => pdf.url);
          return (
            <TabsContent
              key={label}
              value={label}
              className="mt-0 rounded-b-xl border border-t-0 bg-card p-4 sm:p-7"
            >
              {pdfError && (
                <p role="status" className="mb-4 text-sm text-muted-foreground">
                  PDF references couldn’t load.{" "}
                  <button type="button" className="underline" onClick={refreshPdfs}>
                    Try again
                  </button>
                </p>
              )}
              {label !== "Reference Library" && linkedPdfs.length > 0 && (
                <div
                  aria-label={`${label} reference PDFs`}
                  role="group"
                  className="mb-5 flex flex-wrap gap-2"
                >
                  {linkedPdfs.map((pdf) => {
                    const reference = documents?.find(({ filename }) => filename === pdf.id);
                    return (
                      <Link
                        key={pdf.id}
                        to={footingPdfLocation(pdf.id, pdf.replaced ? undefined : reference?.page)}
                        className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium text-primary hover:border-primary hover:bg-primary/5"
                      >
                        <FileText className="size-4 shrink-0" aria-hidden="true" />
                        {pdf.titleEdited ? pdf.title : (reference?.label ?? pdf.title)}
                        <span className="text-xs text-muted-foreground">PDF</span>
                      </Link>
                    );
                  })}
                </div>
              )}
              {index === 0 && (
                <>
                  <button
                    className="mb-5 min-h-11 rounded-md bg-primary px-4 font-medium text-primary-foreground"
                    onClick={() => selectTab(tabs[2].label)}
                  >
                    Start Execution Guide
                  </button>
                  <h2 className="mb-3 text-xl font-semibold">GENERAL REQUIREMENTS</h2>
                  <SourceText>{general}</SourceText>
                </>
              )}
              {index === 1 && (
                <>
                  <h2 className="mb-3 text-xl font-semibold">START NEW ACTIVITY REQUIREMENTS</h2>
                  <SourceText>{start}</SourceText>
                  <PreparationChecklist
                    reviewed={reviewed}
                    onReview={(line, checked) =>
                      setReviewed((items) =>
                        checked ? [...items, line] : items.filter((item) => item !== line),
                      )
                    }
                  />
                  <h2 className="mb-3 text-xl font-semibold">
                    MATERIAL PROCUREMENT &amp; DELIVERY (MIRs)
                  </h2>
                  <SourceText>{procurement}</SourceText>
                </>
              )}
              {index === 2 && (
                <>
                  <SourceText>
                    {execution.slice(0, matches[0]?.index ?? execution.length)}
                  </SourceText>
                  <div className="space-y-2">
                    {steps.map(({ id, title, text }) => (
                      <details key={id} className="rounded-lg border">
                        <summary
                          dir="auto"
                          className="cursor-pointer px-4 py-3 font-medium hover:bg-muted"
                        >
                          {title}
                        </summary>
                        <div className="space-y-3 border-t p-4">
                          <SourceText>{text}</SourceText>
                          {photoSections.includes(id) && <ExecutionPhotos section={id} />}
                        </div>
                      </details>
                    ))}
                  </div>
                </>
              )}
              {index === 3 && <SourceText>{inspection}</SourceText>}
              {index === 4 && (
                <>
                  <h2 className="mb-3 text-xl font-semibold">METHOD STATEMENT REQUIREMENTS</h2>
                  <SourceText>{method}</SourceText>
                </>
              )}
              {index === 5 && <QuantityCalculator />}
              {index === 6 && (
                <>
                  <div className="mb-4 flex flex-wrap gap-x-5 gap-y-2">
                    <Link
                      className="inline-flex min-h-11 items-center gap-2 font-medium text-primary underline"
                      to="/library/concrete-footings/references"
                    >
                      <FileText className="size-4" aria-hidden="true" />
                      Browse all reference PDFs
                    </Link>
                    <a
                      href={sitePhotosDocx}
                      download="Site-Photos.docx"
                      onClick={() =>
                        trackLibraryActivity(
                          "download",
                          "Site-Photos.docx",
                          `${footingContext} / Reference Library`,
                        )
                      }
                      className="inline-flex min-h-11 items-center gap-2 font-medium text-primary underline"
                    >
                      <Download className="size-4" aria-hidden="true" />
                      Site Photos (Word)
                    </a>
                  </div>
                  <FootingPhotoGallery />
                </>
              )}
              {index === 7 &&
                (lessonsLearned ? (
                  <SourceText>{lessonsLearned.text}</SourceText>
                ) : (
                  <p>Content under development</p>
                ))}
              {tabPdfs
                .filter((pdf) => pdf.content || pdf.bundle)
                .map((pdf) => (
                  <section key={pdf.id} className="mt-6 border-t border-border pt-4">
                    <h2 className="mb-3 text-xl font-semibold">{pdf.title}</h2>
                    {pdf.bundle ? (
                      <GuidePreview bundle={pdf.bundle} tab={label} id={pdf.submissionId} />
                    ) : (
                      <SourceText>{pdf.content ?? ""}</SourceText>
                    )}
                  </section>
                ))}
            </TabsContent>
          );
        })}
        <FeedbackTab scope="concrete-footings" />
      </Tabs>
    </div>
  );
}
