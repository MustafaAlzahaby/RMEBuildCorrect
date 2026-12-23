export function Footer() {
  return (
    <footer className="mt-16 border-t border-border bg-sidebar">
      <div className="page-shell flex flex-col items-center justify-between gap-4 py-8 md:flex-row">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <img src="/rowad-icon.png" alt="" className="size-6 shrink-0" />
          <span>Rowad Field Guide — Practical guidance for work on site</span>
        </div>
        <p className="text-xs text-muted-foreground">
          © {new Date().getFullYear()} Rowad Modern Engineering. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
