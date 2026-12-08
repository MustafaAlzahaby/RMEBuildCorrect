import { useId, useState } from "react";
import { ChevronRight, FileText, Folder, FolderOpen, Layers, Pencil, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { footingTitle } from "@/api/libraryActivity";
import { footingPdfScope } from "@/api/subdivisionPdfs";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { Category } from "@/types";

type CategoryActions = {
  onEdit: (category: Category) => void;
  onDelete: (category: Category) => void;
};

function pdfManagerLocation(sectionId: string, scope = sectionId) {
  return {
    search: new URLSearchParams({ tab: "lessons", section: sectionId, pdf: scope }).toString(),
  };
}

function ManagePdfsLink({
  sectionId,
  name,
  scope,
}: {
  sectionId: string;
  name: string;
  scope?: string;
}) {
  return (
    <Button asChild size="sm" variant="outline" className="min-h-9 whitespace-nowrap">
      <Link to={pdfManagerLocation(sectionId, scope)} aria-label={`Manage PDFs for ${name}`}>
        <FileText className="size-4" /> Manage PDFs
      </Link>
    </Button>
  );
}

function SubsectionPdfChoices({
  parentId,
  childrenByParent,
  footingParent,
}: {
  parentId: string;
  childrenByParent: Map<string | null, Category[]>;
  footingParent?: string;
}) {
  const children = childrenByParent.get(parentId) ?? [];
  if (!children.length && parentId !== footingParent) return null;
  return (
    <ul className="space-y-2">
      {parentId === footingParent && (
        <li>
          <Button
            asChild
            variant="outline"
            className="h-auto min-h-11 w-full justify-start whitespace-normal text-start"
          >
            <Link to={pdfManagerLocation(parentId, footingPdfScope)}>
              <Layers className="size-4 shrink-0 text-primary" /> {footingTitle}
            </Link>
          </Button>
        </li>
      )}
      {children.map((child) => (
        <li key={child.id}>
          <Button
            asChild
            variant="outline"
            className="h-auto min-h-11 w-full justify-start whitespace-normal text-start"
          >
            <Link to={pdfManagerLocation(child.id)}>
              <Folder className="size-4 shrink-0 text-primary" />
              <span>
                {child.code && `${child.code} · `}
                {child.name}
              </span>
            </Link>
          </Button>
          <div className="mt-1 border-s border-border ps-3 empty:hidden">
            <SubsectionPdfChoices
              parentId={child.id}
              childrenByParent={childrenByParent}
              footingParent={footingParent}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

function CategoryBranch({
  category,
  childrenByParent,
  footingParent,
  onEdit,
  onDelete,
}: CategoryActions & {
  category: Category;
  childrenByParent: Map<string | null, Category[]>;
  footingParent?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const branchId = useId();
  const children = childrenByParent.get(category.id) ?? [];
  const hasFootingGuide = category.id === footingParent;
  const childCount = children.length + Number(hasFootingGuide);
  const isDivision = !category.parentId;
  const Icon = expanded ? FolderOpen : Folder;
  const heading = (
    <>
      <span
        className={`grid shrink-0 place-items-center rounded-xl bg-primary/10 text-primary ${isDivision ? "size-12 sm:size-14" : "size-11 sm:size-12"}`}
      >
        <Icon className={isDivision ? "size-6 sm:size-7" : "size-5 sm:size-6"} aria-hidden="true" />
      </span>
      <span className="min-w-0">
        <span
          className={`block break-words font-semibold leading-tight ${isDivision ? "text-lg sm:text-xl" : "text-base sm:text-lg"}`}
        >
          {category.name}
        </span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          {category.code && (
            <span className="font-mono font-medium text-primary">{category.code}</span>
          )}
          {childCount > 0 && (
            <span>
              {childCount} subsection{childCount === 1 ? "" : "s"}
            </span>
          )}
          <span>
            {category.lessonCount} guide{category.lessonCount === 1 ? "" : "s"}
          </span>
        </span>
      </span>
    </>
  );

  return (
    <li
      className={
        isDivision
          ? "rounded-2xl border border-border bg-surface-elevated shadow-sm"
          : "rounded-xl border border-border bg-card"
      }
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3 sm:px-4 sm:py-3.5">
        {childCount > 0 ? (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={branchId}
            onClick={() => setExpanded((value) => !value)}
            className="group flex min-h-14 min-w-0 flex-[1_1_13rem] cursor-pointer items-center gap-2.5 rounded-xl px-1 py-1 text-start hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-3"
          >
            <ChevronRight
              className="size-5 shrink-0 text-muted-foreground motion-safe:transition-transform group-aria-expanded:rotate-90"
              aria-hidden="true"
            />
            {heading}
          </button>
        ) : (
          <div className="flex min-h-14 min-w-0 flex-[1_1_13rem] items-center gap-3 ps-8">
            {heading}
          </div>
        )}
        <div className="ms-auto flex flex-wrap items-center gap-1">
          {!isDivision &&
            (childCount > 0 ? (
              <Dialog>
                <DialogTrigger asChild>
                  <Button
                    size="sm"
                    variant="outline"
                    className="min-h-9 whitespace-nowrap"
                    aria-label={`Manage PDFs for ${category.name}`}
                  >
                    <FileText className="size-4" /> Manage PDFs
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-h-[90dvh] overflow-auto">
                  <DialogHeader>
                    <DialogTitle>Choose a subsection</DialogTitle>
                    <DialogDescription>
                      Select a subsection under {category.name} to open its PDF manager.
                    </DialogDescription>
                  </DialogHeader>
                  <SubsectionPdfChoices
                    parentId={category.id}
                    childrenByParent={childrenByParent}
                    footingParent={footingParent}
                  />
                  <Link
                    to={pdfManagerLocation(category.id)}
                    className="border-t pt-3 text-sm font-medium text-primary underline underline-offset-4"
                  >
                    Manage PDFs for {category.name} itself
                  </Link>
                </DialogContent>
              </Dialog>
            ) : (
              <ManagePdfsLink sectionId={category.id} name={category.name} />
            ))}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onEdit(category)}
            aria-label={`Edit ${category.name}`}
          >
            <Pencil className="size-4" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onDelete(category)}
            aria-label={`Delete ${category.name}`}
            className="text-destructive"
          >
            <Trash2 className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
      {childCount > 0 && (
        <div
          id={branchId}
          hidden={!expanded}
          className="mx-3 mb-3 border-s-2 border-border ps-3 sm:mx-5 sm:ps-4"
        >
          {expanded && (
            <ul aria-label={`Subsections of ${category.name}`} className="space-y-3">
              {hasFootingGuide && (
                <li className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 sm:p-4">
                  <span className="flex min-w-0 flex-[1_1_13rem] items-center gap-3 break-words text-base font-semibold">
                    <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                      <Layers className="size-5" aria-hidden="true" />
                    </span>
                    {footingTitle}
                  </span>
                  <ManagePdfsLink
                    sectionId={category.id}
                    name={footingTitle}
                    scope={footingPdfScope}
                  />
                </li>
              )}
              {children.map((child) => (
                <CategoryBranch
                  key={child.id}
                  category={child}
                  childrenByParent={childrenByParent}
                  footingParent={footingParent}
                  onEdit={onEdit}
                  onDelete={onDelete}
                />
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

export function AdminCategoryTree({
  categories,
  onEdit,
  onDelete,
}: CategoryActions & {
  categories: Category[];
}) {
  const ids = new Set(categories.map(({ id }) => id));
  const childrenByParent = new Map<string | null, Category[]>();
  for (const category of categories) {
    const parent = category.parentId && ids.has(category.parentId) ? category.parentId : null;
    const children = childrenByParent.get(parent) ?? [];
    children.push(category);
    childrenByParent.set(parent, children);
  }
  const roots = childrenByParent.get(null) ?? [];
  const concreteDivision = roots.find(({ code }) => code === "03");
  const footingParent = concreteDivision
    ? childrenByParent.get(concreteDivision.id)?.find(({ code }) => code === "03 30 00")?.id
    : undefined;

  return (
    <ul aria-label="Category hierarchy" className="space-y-4">
      {roots.map((category) => (
        <CategoryBranch
          key={category.id}
          category={category}
          childrenByParent={childrenByParent}
          footingParent={footingParent}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      ))}
    </ul>
  );
}
