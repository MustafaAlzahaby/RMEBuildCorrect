import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { ArrowRight, Search, X } from "lucide-react";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { LessonCard } from "@/components/LessonCard";
import { Input } from "@/components/ui/input";
import { listCategories } from "@/api/categories";
import { listLessons } from "@/api/lessons";
import { getViewHistory } from "@/api/progress";
import { useAuth } from "@/context/AuthContext";
import {
  dashboardGuidePath,
  categoryPath,
  isDivision,
  lessonBelongsToCategory,
} from "@/lib/categories";
import { watchCatalog } from "@/lib/catalog-refresh";
import { matchesGuideQuery } from "@/lib/guide-search";
import type { Category, Lesson, ViewHistoryEntry } from "@/types";
import { DashboardSidebar } from "@/components/DashboardSidebar";
import { SubdivisionContentTabs } from "@/components/SubdivisionContentTabs";
import { useSubdivisionPdfs } from "@/hooks/use-subdivision-pdfs";
import { LessonGuide } from "./lessons.$id";
import { ConcreteFootingWorkspace } from "./concrete-footing-workspace";

export function DashboardPage() {
  return (
    <ProtectedRoute>
      <DashboardContent />
    </ProtectedRoute>
  );
}

function DashboardContent() {
  const { user } = useAuth();
  const [categories, setCategories] = useState<Category[]>([]);
  const [guides, setGuides] = useState<Lesson[]>([]);
  const [history, setHistory] = useState<ViewHistoryEntry[]>([]);
  const [params, setParams] = useSearchParams();
  const guideId = params.get("guide");
  const selectedGuide = guides.find((g) => g.id === guideId);
  const footing = categories.find(
    (c) =>
      c.code === "03 30 00" &&
      categories.some((parent) => parent.id === c.parentId && parent.code === "03"),
  );
  const selectedCategory =
    selectedGuide?.categoryId ??
    params.get("category") ??
    (params.get("workspace") === "footings" ? footing?.id : undefined);
  const allGuides = params.get("view") === "all";
  function setSelectedCategory(id?: string | null, workspace = false, all = false) {
    setQuery("");
    setParams(
      id
        ? { category: id, ...(workspace ? { workspace: "footings" } : {}) }
        : all
          ? { view: "all" }
          : {},
    );
  }
  const { key } = useLocation();
  const [search, setSearch] = useState({ key, text: "" });
  const query = search.key === key ? search.text : "";
  function setQuery(text: string) {
    setSearch({ key, text });
  }
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [key]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;

    let cancelled = false;
    let loaded = false;
    setError(null);

    const stop = watchCatalog(() =>
      Promise.all([listCategories(), listLessons()])
        .then(([nextCategories, nextGuides]) => {
          if (!cancelled) {
            setCategories(nextCategories);
            setGuides(nextGuides);
            setError(null);
            loaded = true;
            setLoading(false);
          }
        })
        .catch((err) => {
          if (!cancelled && !loaded) {
            setError(err instanceof Error ? err.message : "Unable to load your guide");
            setLoading(false);
          }
        }),
    );
    void getViewHistory()
      .then((nextHistory) => {
        if (!cancelled) setHistory(nextHistory);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      stop();
    };
  }, [user]);

  const filteredGuides = useMemo(() => {
    const search = query.trim().toLowerCase();

    return guides.filter((guide) => {
      const inCategory = lessonBelongsToCategory(
        guide.categoryId,
        selectedCategory ?? undefined,
        categories,
      );
      const matchesSearch = matchesGuideQuery(guide, search, categories);

      return inCategory && matchesSearch;
    });
  }, [guides, query, selectedCategory, categories]);

  const recentlyViewed = useMemo(() => {
    const guideById = new Map(guides.map((guide) => [guide.id, guide]));
    return history
      .map((entry) => ({ guide: guideById.get(entry.guideId), viewedAt: entry.viewedAt }))
      .filter((entry): entry is { guide: Lesson; viewedAt: string } => Boolean(entry.guide));
  }, [guides, history]);

  const activeCategory = categories.find(({ id }) => id === selectedCategory);
  const showingGuide = !!guideId && !query.trim();
  const standaloneFootings = !footing && params.get("workspace") === "footings" && !query.trim();
  const gettingStarted =
    !standaloneFootings && !showingGuide && !activeCategory && !allGuides && !query.trim();
  const path = categoryPath(categories, activeCategory);
  const pilot =
    params.get("workspace") === "footings" &&
    activeCategory?.code === "03 30 00" &&
    path[0]?.code === "03";
  const subdivision =
    !showingGuide && activeCategory && !isDivision(activeCategory) && !query.trim()
      ? activeCategory
      : undefined;
  const {
    documents,
    loading: loadingTabs,
    error: tabError,
    refresh,
  } = useSubdivisionPdfs(!pilot && subdivision ? subdivision.id : "");
  const count = query.trim()
    ? filteredGuides.length
    : (activeCategory?.lessonCount ??
      categories.filter(isDivision).reduce((total, item) => total + item.lessonCount, 0));

  if (error) {
    return (
      <div className="page-shell py-20 text-center">
        <p className="text-destructive">{error}</p>
        <p className="mt-2 text-sm text-muted-foreground">Please refresh the page and try again.</p>
      </div>
    );
  }

  if (!user || loading) {
    return (
      <div className="page-shell py-20 text-center text-muted-foreground">
        Loading your field guide…
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col items-start gap-5 px-4 py-6 sm:px-6 lg:flex-row lg:gap-0 lg:p-0">
      <DashboardSidebar
        categories={categories}
        current={activeCategory}
        guides={guides}
        guideId={guideId}
        navigationKey={key}
        pilot={pilot}
        allGuides={allGuides}
        onSelect={setSelectedCategory}
      />
      <div className="@container w-full min-w-0 lg:flex-1 lg:px-[clamp(1.5rem,2vw,3rem)] lg:py-8">
        {!standaloneFootings && !showingGuide && !activeCategory && !allGuides && (
          <header className="mb-7">
            <p className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-primary">
              Rowad Field Guide
            </p>
            <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Getting started</h1>
            <p className="mt-4 text-lg leading-8 text-muted-foreground">
              Find a construction activity, review the work sequence and open the reference
              documents for your task.
            </p>
          </header>
        )}
        <div className="mb-7 flex flex-col gap-3 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search field guides"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search construction activities, methods, inspections, or CSI codes..."
              className="h-14 border-border bg-card pl-12 pr-14 text-lg"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery("")}
                className="absolute right-0 top-0 flex h-14 w-14 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
        {gettingStarted && (
          <article className="mb-10">
            <h2 className="mb-5 border-t pt-7 text-2xl font-semibold">How to use the guide</h2>
            <ol className="grid gap-6 @min-[64rem]:grid-cols-3 @min-[88rem]:gap-10">
              {[
                [
                  "Find your activity",
                  "Open Categories and select a division to see its subdivisions. Follow the arrows to browse deeper, or search above by activity or CSI code.",
                ],
                [
                  "Open a guide",
                  "Choose an activity or guide to open its tabs here. The sidebar highlights your selection so you can see where it belongs.",
                ],
                [
                  "Check the requirements",
                  "Review the prerequisites in Before You Start. Use Execution Guide for the work sequence and Quality & Inspection for checks. Check the Reference Library for supporting files and verify them against your approved project documents.",
                ],
              ].map(([title, body], i) => (
                <li className="flex min-w-0 gap-4" key={title}>
                  <span
                    aria-hidden
                    className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold text-primary"
                  >
                    {i + 1}
                  </span>
                  <div>
                    <h3 className="text-lg font-semibold">{title}</h3>
                    <p className="mt-1 max-w-[80ch] leading-7 text-muted-foreground">{body}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="mt-8 flex flex-wrap items-center gap-5 border-t pt-6">
              <Link
                to={
                  footing
                    ? "/dashboard?" +
                      new URLSearchParams({ category: footing.id, workspace: "footings" })
                    : "/dashboard?workspace=footings"
                }
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
              >
                Explore concrete footings <ArrowRight className="size-4" />
              </Link>
              <Link
                to="/dashboard?view=all"
                className="text-sm font-semibold text-primary hover:underline"
              >
                Browse all guides
              </Link>
            </div>
          </article>
        )}
        {standaloneFootings && <ConcreteFootingWorkspace embedded />}
        {showingGuide && <LessonGuide key={guideId} id={guideId!} embedded />}
        {subdivision &&
          (pilot ? (
            <ConcreteFootingWorkspace embedded />
          ) : (
            <section className="mb-8 space-y-5">
              <header>
                <p className="mb-2 text-sm text-muted-foreground">
                  {path
                    .slice(0, -1)
                    .map((c) => c.name)
                    .join(" / ")}
                </p>
                <h1 className="text-3xl font-semibold">{subdivision.name}</h1>
                {subdivision.description && (
                  <p className="mt-2 text-muted-foreground">{subdivision.description}</p>
                )}
              </header>
              {loadingTabs ? (
                <p role="status">Loading guide tabs…</p>
              ) : tabError ? (
                <p role="alert">
                  {tabError}{" "}
                  <button onClick={refresh} className="underline">
                    Try again
                  </button>
                </p>
              ) : (
                <SubdivisionContentTabs
                  categoryId={subdivision.id}
                  key={subdivision.id}
                  name={subdivision.name}
                  documents={documents}
                  showAll
                />
              )}
            </section>
          ))}
        {recentlyViewed.length > 0 && !guideId && !query && !selectedCategory && (
          <section className="mb-7">
            <h2 className="mb-2 text-sm font-medium text-muted-foreground">Recently opened</h2>
            <div className="flex flex-wrap gap-2">
              {recentlyViewed.slice(0, 3).map(({ guide }) => (
                <Link
                  key={guide.id}
                  to={dashboardGuidePath(guide.id)}
                  className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 py-2 text-sm hover:bg-accent"
                >
                  {guide.title}
                </Link>
              ))}
            </div>
          </section>
        )}
        {query.trim() && selectedCategory && (
          <button
            type="button"
            onClick={() => setSelectedCategory(null)}
            className="mb-6 inline-flex min-h-12 items-center gap-3 rounded-lg border border-border px-4 text-base"
          >
            Searching in {categories.find((item) => item.id === selectedCategory)?.name}{" "}
            <X className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only">Clear discipline filter</span>
          </button>
        )}
        {!standaloneFootings &&
          !showingGuide &&
          !gettingStarted &&
          (!subdivision || (!pilot && filteredGuides.length > 0)) && (
            <section aria-label="Guides">
              <h2 className="mb-3 text-2xl font-semibold">
                {query.trim()
                  ? "Search results"
                  : subdivision
                    ? "Related guides"
                    : activeCategory
                      ? `${activeCategory.name} guides`
                      : "Explore the guides"}
              </h2>
              {!subdivision && (
                <p role="status" className="mb-5 text-base text-muted-foreground">
                  {count} guide{count === 1 ? "" : "s"}
                  {query.trim() ? " found" : ""}
                </p>
              )}
              <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-6">
                {filteredGuides.map((guide) => (
                  <LessonCard to={dashboardGuidePath(guide.id)} key={guide.id} lesson={guide} />
                ))}
              </div>
              {filteredGuides.length === 0 && (
                <div className="rounded-xl border border-border p-6">
                  <p>
                    {count > 0
                      ? "Choose a subdivision from Categories to see its published tabs."
                      : "No guides found. Try another word."}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("");
                      setSelectedCategory(null, false, true);
                    }}
                    className="mt-3 min-h-11 text-sm underline"
                  >
                    Show all guides
                  </button>
                </div>
              )}
            </section>
          )}
      </div>
    </div>
  );
}
