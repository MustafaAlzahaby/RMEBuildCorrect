import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { listCategories } from "@/api/categories";
import { listLessons } from "@/api/lessons";
import { trackLibraryActivity } from "@/api/libraryActivity";
import { LessonCard } from "@/components/LessonCard";
import { SubdivisionContentTabs } from "@/components/SubdivisionContentTabs";
import { useSubdivisionPdfs } from "@/hooks/use-subdivision-pdfs";
import { categoryPath } from "@/lib/categories";
import { watchCatalog } from "@/lib/catalog-refresh";
import type { Category, Lesson } from "@/types";

export function SubdivisionGuidePage() {
  const { categoryId } = useParams();
  return categoryId ? <SubdivisionGuide key={categoryId} id={categoryId} /> : null;
}

function SubdivisionGuide({ id }: { id: string }) {
  const [categories, setCategories] = useState<Category[]>();
  const [guides, setGuides] = useState<Lesson[]>([]);
  const [categoryError, setCategoryError] = useState("");
  const [guidesError, setGuidesError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const recorded = useRef(false);
  const category = categories?.find((item) => item.id === id);
  const path = categories ? categoryPath(categories, category) : [];
  const parent = path.at(-2);
  const { documents, loading, error, refresh } = useSubdivisionPdfs(parent ? id : "");

  useEffect(() => {
    let active = true;
    let loadedCategories = false;
    const stop = watchCatalog(async () => {
      await Promise.all([
        listCategories()
          .then((result) => {
            if (active) {
              setCategories(result);
              setCategoryError("");
              loadedCategories = true;
            }
          })
          .catch((cause) => {
            if (active && !loadedCategories)
              setCategoryError(
                cause instanceof Error ? cause.message : "Could not load the guide.",
              );
          }),
        listLessons({ categoryId: id })
          .then((result) => {
            if (active) {
              setGuides(result);
              setGuidesError("");
            }
          })
          .catch(() => {
            if (active) setGuidesError("Related guides couldn’t load.");
          }),
      ]);
    });
    return () => {
      active = false;
      stop();
    };
  }, [id]);

  useEffect(() => {
    if (!category || recorded.current) return;
    recorded.current = true;
    heading.current?.focus();
    trackLibraryActivity("subcategory", category.name, parent?.name);
  }, [category, parent]);

  return (
    <div className="page-shell space-y-6 py-8 sm:py-12">
      <Link
        to={{
          pathname: "/library",
          search: parent ? new URLSearchParams({ category: parent.id }).toString() : "",
        }}
        className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {parent ? `Back to ${parent.name}` : "Back to the library"}
      </Link>
      {categoryError ? (
        <p role="alert">{categoryError}</p>
      ) : !categories ? (
        <p role="status">Loading guide…</p>
      ) : !category || !parent ? (
        <h1 className="text-3xl font-semibold">Subdivision guide unavailable</h1>
      ) : (
        <>
          <header className="rounded-xl border bg-card p-5 sm:p-7">
            <p className="text-sm text-muted-foreground">
              {path
                .slice(0, -1)
                .map(({ name }) => name)
                .join(" / ")}
            </p>
            <h1
              ref={heading}
              tabIndex={-1}
              className="mt-2 scroll-mt-24 text-3xl font-semibold focus:outline-none sm:text-4xl"
            >
              {category.name}
            </h1>
            {category.description && (
              <p className="mt-3 text-muted-foreground">{category.description}</p>
            )}
          </header>
          {loading ? (
            <p role="status">Loading guide tabs…</p>
          ) : error ? (
            <div role="alert">
              <p>{error}</p>
              <button type="button" onClick={refresh} className="min-h-11 text-primary underline">
                Try again
              </button>
            </div>
          ) : (
            <SubdivisionContentTabs
              categoryId={category.id}
              name={category.name}
              documents={documents}
              showAll
            />
          )}
          {guidesError && (
            <p role="status" className="text-muted-foreground">
              {guidesError}
            </p>
          )}
          {guides.length > 0 && (
            <section aria-label="Related guides">
              <h2 className="mb-3 text-2xl font-semibold">Related guides</h2>
              <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
                {guides.map((guide) => (
                  <LessonCard key={guide.id} lesson={guide} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
