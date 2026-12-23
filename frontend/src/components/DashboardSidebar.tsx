import { Link } from "react-router-dom";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BookOpen, ChevronRight, Library, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { dashboardGuidePath, categoryPath, isDivision } from "@/lib/categories";
import { footingTitle, recordDivisionOpen, trackLibraryActivity } from "@/api/libraryActivity";
import { cn } from "@/lib/utils";
import type { Category, Lesson } from "@/types";

type Props = {
  categories: Category[];
  current?: Category;
  guides: Lesson[];
  guideId: string | null;
  navigationKey: string;
  pilot: boolean;
  allGuides: boolean;
  onSelect: (id?: string, pilot?: boolean, all?: boolean) => void;
};

function row(active: boolean) {
  return cn(
    "flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm leading-5 transition-colors",
    active
      ? "bg-primary/10 font-semibold text-primary dark:text-foreground shadow-[inset_3px_0_var(--primary)]"
      : "text-foreground/80 hover:bg-muted hover:text-foreground",
  );
}

export function DashboardSidebar({
  categories,
  current,
  pilot,
  allGuides,
  onSelect,
  guides,
  guideId,
  navigationKey,
}: Props) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [mobile, setMobile] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const path = categoryPath(categories, current);

  const desktop = useRef<HTMLElement>(null);
  const drawer = useRef<HTMLDivElement>(null);
  const childrenByParent = useMemo(() => {
    const byParent = new Map<string, Category[]>();
    for (const category of categories) {
      if (!category.parentId) continue;
      const siblings = byParent.get(category.parentId) ?? [];
      siblings.push(category);
      byParent.set(category.parentId, siblings);
    }
    for (const siblings of byParent.values()) {
      siblings.sort((a, b) => a.code.localeCompare(b.code) || a.name.localeCompare(b.name));
    }
    return byParent;
  }, [categories]);
  const lessonsByCategory = useMemo(() => {
    const byCategory = new Map<string, Lesson[]>();
    for (const guide of guides) {
      const entries = byCategory.get(guide.categoryId) ?? [];
      entries.push(guide);
      byCategory.set(guide.categoryId, entries);
    }
    return byCategory;
  }, [guides]);
  const pathKey = JSON.stringify(path.map((c) => c.id));
  useEffect(() => {
    const ids: string[] = JSON.parse(pathKey);
    setExpanded((prev) => ({ ...prev, ...Object.fromEntries(ids.map((id) => [id, true])) }));
    if (guideId || pilot) setCollapsed(false);
  }, [navigationKey, pathKey, guideId, pilot]);

  useEffect(() => {
    if (collapsed && !mobile) return;
    const timer = window.setTimeout(() => {
      const nav = (mobile ? drawer : desktop).current?.querySelector("nav");
      const target = nav?.querySelector('[aria-current="page"]');
      if (!nav || !target) return;
      const bounds = nav.getBoundingClientRect(),
        rect = target.getBoundingClientRect();
      if (rect.top < bounds.top || rect.bottom > bounds.bottom)
        nav.scrollTop += rect.top - bounds.top - bounds.height / 2 + rect.height / 2;
    }, 320);
    return () => window.clearTimeout(timer);
  }, [navigationKey, collapsed, pathKey, mobile]);

  function select(item?: Category, workspace = false, all = false, keepOpen = false) {
    if (!keepOpen) setMobile(false);
    if (item && !workspace) {
      if (isDivision(item)) recordDivisionOpen(item);
      else
        trackLibraryActivity(
          "subcategory",
          item.name,
          categories.find((c) => c.id === item.parentId)?.name,
        );
    }
    onSelect(item?.id, workspace, all);
  }

  function branch(item: Category): ReactNode {
    const children = childrenByParent.get(item.id) ?? [];
    const footing =
      item.code === "03 30 00" && categories.some((c) => c.id === item.parentId && c.code === "03");
    const lessons = lessonsByCategory.get(item.id) ?? [];
    const active = current?.id === item.id && !pilot && !guideId;
    const inPath = path.some((c) => c.id === item.id);
    const open = expanded[item.id] ?? inPath;
    const root = isDivision(item);
    const label = (
      <>
        {root && item.code && (
          <span className="rounded-md border border-border bg-background px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
            {item.code}
          </span>
        )}
        <span className="min-w-0 break-words">{item.name}</span>
      </>
    );
    if (!children.length && !footing && !lessons.length)
      return (
        <li key={item.id}>
          <button
            type="button"
            className={row(active)}
            aria-current={active ? "page" : undefined}
            onClick={() => select(item)}
          >
            {label}
          </button>
        </li>
      );
    return (
      <li key={item.id}>
        <Collapsible
          open={open}
          onOpenChange={(next) => {
            if (next && root) recordDivisionOpen(item);
            if (next && !root && !footing && !active) select(item, false, false, true);
            setExpanded((prev) => ({ ...prev, [item.id]: next }));
          }}
        >
          <CollapsibleTrigger
            aria-current={active ? "page" : undefined}
            className={cn(
              row(active || (!open && inPath)),
              "group",
              (root || inPath) && "font-semibold",
            )}
          >
            {label}
            <ChevronRight
              aria-hidden
              className="ml-auto size-4 shrink-0 text-muted-foreground motion-safe:transition-transform motion-safe:duration-300 group-data-[state=open]:rotate-90"
            />
          </CollapsibleTrigger>
          <CollapsibleContent className="overflow-hidden [--radix-accordion-content-height:var(--radix-collapsible-content-height)] motion-safe:data-[state=open]:animate-[guide-sections-down_280ms_ease-out] motion-safe:data-[state=closed]:animate-[guide-sections-up_230ms_ease-in-out]">
            <ul className="ml-5 space-y-1 border-l border-border py-1 pl-2">
              {footing && (
                <li>
                  <button
                    type="button"
                    className={row(pilot && inPath)}
                    aria-current={pilot && inPath ? "page" : undefined}
                    onClick={() => select(item, true)}
                  >
                    {footingTitle}
                  </button>
                </li>
              )}
              {children.map(branch)}
              {lessons.map((guide) => (
                <li key={guide.id}>
                  <Link
                    className={row(guide.id === guideId)}
                    aria-current={guide.id === guideId ? "page" : undefined}
                    to={dashboardGuidePath(guide.id)}
                    onClick={() => setMobile(false)}
                  >
                    {guide.title}
                  </Link>
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      </li>
    );
  }

  const tree = (
    <nav
      aria-label="Guide categories"
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-8 [scrollbar-width:thin]"
    >
      <button
        type="button"
        className={row(!current && !allGuides)}
        aria-current={!current && !allGuides ? "page" : undefined}
        onClick={() => select()}
      >
        <BookOpen className="size-4" />
        Getting started
      </button>
      <button
        type="button"
        className={row(!current && allGuides)}
        aria-current={!current && allGuides ? "page" : undefined}
        onClick={() => select(undefined, false, true)}
      >
        <Library className="size-4" />
        All guides
      </button>
      <h3 className="mb-2 mt-4 border-t px-3 pt-5 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
        Categories
      </h3>
      <ul className="space-y-1">{categories.filter(isDivision).map(branch)}</ul>
    </nav>
  );
  return (
    <>
      <div
        className={cn(
          "hidden shrink-0 motion-safe:transition-[width] motion-safe:duration-300 lg:block",
          collapsed ? "w-14" : "w-80",
        )}
      >
        <aside
          ref={desktop}
          data-guide-sidebar={collapsed ? "compact" : "full"}
          className={cn(
            "fixed bottom-0 left-0 top-[65px] z-30 flex flex-col overflow-hidden border-r bg-sidebar text-sidebar-foreground motion-safe:transition-[width] motion-safe:duration-300",
            collapsed ? "w-14" : "w-80",
          )}
        >
          <div className="flex h-16 shrink-0 items-center justify-between px-2">
            {!collapsed && (
              <h2 className="whitespace-nowrap pl-4 text-base font-semibold">Field Guide</h2>
            )}
            <button
              type="button"
              aria-label={collapsed ? "Expand categories" : "Collapse categories"}
              aria-expanded={!collapsed}
              onClick={() => setCollapsed(!collapsed)}
              className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              {collapsed ? (
                <PanelLeftOpen className="size-5" />
              ) : (
                <PanelLeftClose className="size-5" />
              )}
            </button>
          </div>
          <div
            inert={collapsed}
            className={cn("flex min-h-0 w-80 flex-1 flex-col", collapsed && "invisible")}
          >
            {tree}
          </div>
        </aside>
      </div>
      <Sheet open={mobile} onOpenChange={setMobile}>
        <SheetTrigger className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl border bg-sidebar px-4 text-sm font-semibold lg:hidden">
          <PanelLeftOpen className="size-5" />
          Categories
        </SheetTrigger>
        <SheetContent
          ref={drawer}
          side="left"
          aria-describedby={undefined}
          className="flex w-[90vw] max-w-80 flex-col bg-sidebar px-0 text-sidebar-foreground [&_button]:cursor-pointer"
        >
          <SheetTitle className="pl-6">Field Guide</SheetTitle>
          {tree}
        </SheetContent>
      </Sheet>
    </>
  );
}
