import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";

type Item = { label: string; value?: string; badge?: ReactNode };

export function SectionTabs({ items, ariaLabel }: { items: Item[]; ariaLabel: string }) {
  const strip = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  useEffect(() => {
    const list = strip.current;
    if (!list) return;
    function measure() {
      if (!list) return;
      const overflow = list.scrollWidth > (list.parentElement?.clientWidth ?? list.clientWidth) + 1;
      const left = overflow && list.scrollLeft > 1;
      const right = overflow && list.scrollWidth - list.clientWidth - list.scrollLeft > 1;
      setEdges((old) => (old.left === left && old.right === right ? old : { left, right }));
    }
    function reveal() {
      if (!list) return;
      const tab = list.querySelector('[aria-selected="true"]');
      if (tab) {
        const bounds = list.getBoundingClientRect();
        const rect = tab.getBoundingClientRect();
        if (rect.left < bounds.left) list.scrollLeft += rect.left - bounds.left;
        else if (rect.right > bounds.right) list.scrollLeft += rect.right - bounds.right;
      }
      measure();
    }
    const resize = new ResizeObserver(reveal);
    resize.observe(list);
    const changes = new MutationObserver(reveal);
    changes.observe(list, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-selected"],
    });
    list.addEventListener("scroll", measure);
    reveal();
    return () => {
      resize.disconnect();
      changes.disconnect();
      list.removeEventListener("scroll", measure);
    };
  }, []);

  return (
    <div className="flex min-w-0 items-stretch border-x border-b border-border bg-[#edeef0] dark:bg-muted">
      {(edges.left || edges.right) && (
        <div className="flex items-center border-r border-border px-1">
          {(["left", "right"] as const).map((direction) => {
            const Arrow = direction === "left" ? ChevronLeft : ChevronRight;
            return (
              <button
                key={direction}
                type="button"
                aria-label={"Scroll tabs " + direction}
                disabled={!edges[direction]}
                className="grid h-10 w-7 cursor-pointer place-items-center text-foreground hover:bg-card disabled:cursor-default disabled:opacity-30"
                onClick={() => {
                  const list = strip.current;
                  if (list)
                    list.scrollBy({
                      left: (direction === "left" ? -1 : 1) * list.clientWidth * 0.8,
                    });
                }}
              >
                <Arrow className="size-4" aria-hidden />
              </button>
            );
          })}
        </div>
      )}
      <TabsList
        ref={strip}
        aria-label={ariaLabel}
        className="h-auto min-w-0 flex-1 items-stretch justify-start overflow-x-auto rounded-none bg-transparent p-0 pt-1.5 pb-1 shadow-[inset_0_1px_var(--border)] [scrollbar-width:none] motion-safe:scroll-smooth [&::-webkit-scrollbar]:hidden"
      >
        {items.map(({ label, value = label, badge }) => (
          <TabsTrigger
            key={value}
            value={value}
            className="sheet-tab relative min-h-11 min-w-[6.5rem] flex-1 whitespace-normal gap-2 rounded-none border border-transparent px-1 [overflow-wrap:anywhere] py-2 font-sans text-[15px] font-semibold leading-snug text-foreground/75 transition-colors hover:bg-black/5 focus-visible:ring-inset focus-visible:ring-offset-0 data-[state=active]:rounded-md data-[state=active]:bg-white data-[state=active]:font-bold data-[state=active]:text-[#b41736] data-[state=active]:shadow-md sm:text-base dark:data-[state=inactive]:hover:bg-white/5"
          >
            {label}
            {badge}
          </TabsTrigger>
        ))}
      </TabsList>
    </div>
  );
}
