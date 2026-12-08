import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import * as Accordion from "@radix-ui/react-accordion";
import { ArrowRight, BookOpen, ChevronDown, Layers } from "lucide-react";
import { footingTitle, recordDivisionOpen, trackLibraryActivity } from "@/api/libraryActivity";
import type { Category } from "@/types";
import {
  categoryLabel,
  categoryPath,
  childrenOf,
  isDivision,
  subdivisionGuidePath,
} from "@/lib/categories";

const panelMotion =
  "overflow-hidden motion-safe:data-[state=open]:animate-[guide-sections-down_220ms_ease-out] motion-safe:data-[state=closed]:animate-[guide-sections-up_180ms_ease-in]";

function NestedGuideLinks({
  categories,
  parentId,
  activeId,
}: {
  categories: Category[];
  parentId: string;
  activeId: string;
}) {
  const children = childrenOf(categories, parentId);
  if (!children.length) return null;
  return (
    <ul className="space-y-2">
      {children.map((child) => (
        <li key={child.id}>
          <Link
            to={subdivisionGuidePath(child.id)}
            aria-current={activeId === child.id ? "page" : undefined}
            className="flex min-h-12 items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-2 font-medium hover:border-primary aria-[current=page]:border-primary"
          >
            <span>{categoryLabel(child)}</span>
            <span className="ms-auto shrink-0 text-sm text-muted-foreground">
              {child.lessonCount} guide{child.lessonCount === 1 ? "" : "s"}
            </span>
            <ArrowRight className="size-4 shrink-0 text-primary" aria-hidden="true" />
          </Link>
          {childrenOf(categories, child.id).length > 0 && (
            <div className="mt-2 border-s border-border ps-3">
              <NestedGuideLinks categories={categories} parentId={child.id} activeId={activeId} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

export function GuideCategoryBrowser({
  categories,
  value,
  onChange,
  onDivisionOpen,
}: {
  categories: Category[];
  value: string;
  onChange: (value: string) => void;
  onDivisionOpen?: (division: Category) => void;
}) {
  const active = categories.find((category) => category.id === value);
  const [expandedDivision, expandedSection] = categoryPath(categories, active);
  const divisions = categories.filter(isDivision);

  return (
    <section aria-label="Browse disciplines" className="mb-10">
      <h2 className="mb-5 text-2xl font-semibold text-foreground">Browse by discipline</h2>
      <Accordion.Root
        type="single"
        collapsible
        value={expandedDivision?.id ?? ""}
        onValueChange={(divisionId) => {
          const division = divisions.find(({ id }) => id === divisionId);
          if (division) {
            recordDivisionOpen(division);
            onDivisionOpen?.(division);
          }
          onChange(divisionId);
        }}
        className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 xl:grid-cols-3"
      >
        {divisions.map((division, index) => {
          const sections = childrenOf(categories, division.id);
          const count = division.lessonCount;
          return (
            <Accordion.Item
              key={division.id}
              value={division.id}
              className="contents"
              style={
                {
                  "--card-order": index * 2,
                  "--panel-order": index * 2 + 1,
                  "--panel-order-sm": Math.floor(index / 2) * 4 + 3,
                  "--panel-order-xl": Math.floor(index / 3) * 6 + 5,
                } as CSSProperties
              }
            >
              <Accordion.Header className="order-[var(--card-order)] flex h-full">
                <Accordion.Trigger className="group relative flex min-h-48 w-full flex-col overflow-hidden rounded-xl border border-border bg-card p-6 text-left transition-colors hover:border-primary/70 hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary data-[state=open]:border-primary data-[state=open]:bg-primary/10">
                  <span className="mb-5 flex w-full items-center justify-between gap-3">
                    <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/15 text-primary">
                      <Layers className="h-6 w-6" aria-hidden="true" />
                    </span>
                    {division.code && (
                      <span className="text-base font-medium text-muted-foreground">
                        Division {division.code}
                      </span>
                    )}
                  </span>
                  <span className="text-2xl font-semibold leading-snug text-foreground">
                    {division.name}
                  </span>
                  {division.description && (
                    <span className="mt-2 text-sm text-muted-foreground">
                      {division.description}
                    </span>
                  )}
                  <span className="mt-4 flex w-full items-center justify-between gap-3 text-base text-muted-foreground">
                    <span>
                      {count} guide{count === 1 ? "" : "s"}
                    </span>
                    <ChevronDown
                      className="h-5 w-5 transition-transform duration-200 group-data-[state=open]:rotate-180"
                      aria-hidden="true"
                    />
                  </span>
                </Accordion.Trigger>
              </Accordion.Header>
              <Accordion.Content className="col-span-full order-[var(--panel-order)] overflow-hidden sm:order-[var(--panel-order-sm)] xl:order-[var(--panel-order-xl)] motion-safe:data-[state=open]:animate-[guide-sections-down_220ms_ease-out] motion-safe:data-[state=closed]:animate-[guide-sections-up_180ms_ease-in]">
                <div className="rounded-xl border border-primary/30 bg-surface/60 p-5 sm:p-6">
                  <h3 className="mb-4 text-xl font-semibold text-foreground">
                    {division.name} sections
                  </h3>
                  {sections.length > 0 ? (
                    <Accordion.Root
                      type="single"
                      collapsible
                      value={expandedSection?.id ?? ""}
                      onValueChange={(sectionId) => onChange(sectionId || division.id)}
                      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
                    >
                      {sections.map((section, index) => {
                        const selected = section.id === expandedSection?.id;
                        const count = section.lessonCount;
                        const hasFootings = division.code === "03" && section.code === "03 30 00";
                        const hasSubsections =
                          hasFootings || childrenOf(categories, section.id).length > 0;
                        const cardOrder = { order: index * 2 };
                        const cardClass = `w-full rounded-xl border p-5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${selected ? "border-primary bg-primary/10" : "border-border bg-card hover:border-primary/70"}`;
                        const card = (
                          <>
                            <span className="mb-3 flex items-center gap-3 text-base text-muted-foreground">
                              <BookOpen className="h-5 w-5 text-primary" aria-hidden="true" />
                              {section.code || "Section"}
                              {hasSubsections && (
                                <ChevronDown
                                  className="ml-auto h-4 w-4 text-primary motion-safe:transition-transform group-data-[state=open]:rotate-180"
                                  aria-hidden="true"
                                />
                              )}
                            </span>
                            <span className="block text-xl font-semibold leading-snug text-foreground">
                              {section.name}
                            </span>
                            <span className="mt-3 block text-base text-muted-foreground">
                              {count} guide{count === 1 ? "" : "s"}
                            </span>
                          </>
                        );

                        return hasSubsections ? (
                          <Accordion.Item key={section.id} value={section.id} className="contents">
                            <Accordion.Header className="flex" style={cardOrder}>
                              <Accordion.Trigger className={`group ${cardClass}`}>
                                {card}
                              </Accordion.Trigger>
                            </Accordion.Header>
                            <Accordion.Content
                              className={`col-span-full order-[var(--section-panel-order)] sm:order-[var(--section-panel-order-sm)] xl:order-[var(--section-panel-order-xl)] ${panelMotion}`}
                              style={
                                {
                                  "--section-panel-order": index * 2 + 1,
                                  "--section-panel-order-sm": Math.floor(index / 2) * 4 + 3,
                                  "--section-panel-order-xl": Math.floor(index / 3) * 6 + 5,
                                } as CSSProperties
                              }
                            >
                              <div className="space-y-2 rounded-xl border border-primary/25 bg-surface-elevated p-4">
                                {hasFootings && (
                                  <Link
                                    to="/library/concrete-footings"
                                    state={{ categoryId: section.id }}
                                    onClick={() =>
                                      trackLibraryActivity(
                                        "subcategory",
                                        footingTitle,
                                        "Concrete / 03 30 00",
                                      )
                                    }
                                    className="flex min-h-14 items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 font-semibold transition-colors hover:border-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                  >
                                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                                      <Layers className="size-5" aria-hidden="true" />
                                    </span>
                                    <span>{footingTitle}</span>
                                    <ArrowRight
                                      className="ms-auto size-5 shrink-0 text-primary"
                                      aria-hidden="true"
                                    />
                                  </Link>
                                )}
                                <NestedGuideLinks
                                  categories={categories}
                                  parentId={section.id}
                                  activeId={value}
                                />
                              </div>
                            </Accordion.Content>
                          </Accordion.Item>
                        ) : (
                          <button
                            key={section.id}
                            type="button"
                            style={cardOrder}
                            aria-pressed={selected}
                            onClick={() => onChange(selected ? division.id : section.id)}
                            className={cardClass}
                          >
                            {card}
                          </button>
                        );
                      })}
                    </Accordion.Root>
                  ) : (
                    <p className="text-base text-muted-foreground">
                      No subsections in this discipline. Its guides are shown below.
                    </p>
                  )}
                </div>
              </Accordion.Content>
            </Accordion.Item>
          );
        })}
      </Accordion.Root>
    </section>
  );
}
