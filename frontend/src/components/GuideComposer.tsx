import { useState, useEffect, useRef } from "react";
import { get, set, del } from "idb-keyval";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import { Check, Paperclip, Send, Eye, PenLine, Trash2 } from "lucide-react";
import { GuidePreview, AssetView } from "./GuidePreview";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { categoryLabel, childrenOf, isDivision } from "@/lib/categories";
import { subdivisionPdfTabs, footingPdfScope } from "@/api/subdivisionPdfs";
import { footingTitle } from "@/api/libraryActivity";
import { type Draft, type Page, type Asset, populated, sendGuide } from "@/api/guideBundle";
import type { Submission } from "@/api/submissions";
import type { Category } from "@/types";
import { showSubmissionFeedback } from "./ui/submission-feedback";

function RichEditor({ page, update }: { page: Page; update: (html: string) => void }) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3] }, link: false, codeBlock: false }),
      TableKit.configure({ table: { allowTableNodeSelection: false } }),
    ],
    content: page.html,
    editorProps: {
      attributes: { class: "guide-copy", "aria-label": page.tab + " content", role: "textbox" },
    },
    onUpdate: ({ editor }) => update(editor.getHTML()),
    shouldRerenderOnTransaction: true,
  });
  if (!editor) return null;
  const chain = () => editor.chain().focus();
  const tools: [string, () => unknown, boolean?][] = [
    ["Heading", () => chain().toggleHeading({ level: 2 }).run(), editor.isActive("heading")],
    ["Bold", () => chain().toggleBold().run(), editor.isActive("bold")],
    ["Italic", () => chain().toggleItalic().run(), editor.isActive("italic")],
    ["Bullets", () => chain().toggleBulletList().run(), editor.isActive("bulletList")],
    ["Steps", () => chain().toggleOrderedList().run(), editor.isActive("orderedList")],
    ...(editor.isActive("table")
      ? ([
          ["+ Row", () => chain().addRowAfter().run()],
          ["+ Column", () => chain().addColumnAfter().run()],
          ["Delete row", () => chain().deleteRow().run()],
          ["Delete column", () => chain().deleteColumn().run()],
          ["Delete table", () => chain().deleteTable().run()],
        ] as [string, () => unknown][])
      : ([
          ["Table", () => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()],
        ] as [string, () => unknown][])),
    ["Undo", () => chain().undo().run()],
    ["Redo", () => chain().redo().run()],
  ];
  return (
    <div className="overflow-hidden rounded-xl border">
      <div className="flex flex-wrap gap-1 border-b bg-muted/40 p-2">
        {tools.map(([name, run, active]) => (
          <button
            key={name}
            type="button"
            aria-pressed={active}
            onMouseDown={(e) => e.preventDefault()}
            onClick={run}
            className="cursor-pointer rounded-md px-2.5 py-1.5 text-sm font-medium hover:bg-background aria-pressed:bg-primary aria-pressed:text-primary-foreground"
          >
            {name}
          </button>
        ))}
      </div>
      <EditorContent editor={editor} className="overflow-x-auto" />
    </div>
  );
}
const blank = (): Draft => ({
  path: [
    { id: "", name: "" },
    { id: "", name: "" },
    { id: "", name: "" },
  ],
  pages: subdivisionPdfTabs.map((tab) => ({ tab, html: "", files: [] })),
});
const select = "h-11 w-full min-w-0 rounded-lg border bg-background px-3 text-sm";
export function GuideComposer({
  categories,
  userId,
  editing,
  onDone,
  onCancel,
}: {
  categories: Category[];
  userId: string;
  editing?: Submission;
  onDone: () => void;
  onCancel: () => void;
}) {
  const key = "rowad-draft:" + userId + ":" + (editing?.id || "new");
  const [draft, change] = useState<Draft>(blank);
  const [tab, choose] = useState(subdivisionPdfTabs[0]);
  const [ready, readySet] = useState(false);
  const [saved, status] = useState("");
  const [error, fail] = useState("");
  const [busy, progress] = useState("");
  const [preview, view] = useState(false);
  const [generation, reset] = useState(0);
  const current = useRef(0);
  const saving = useRef(Promise.resolve());
  useEffect(() => {
    let active = true;
    const start = blank();
    if (editing?.bundle) {
      start.path = editing.bundle.path.map((x) => ({ ...x, id: x.id || "new" }));
      start.id = editing.id;
      start.version = editing.version;
      start.pages = start.pages.map((p) => editing.bundle?.pages.find((a) => a.tab === p.tab) || p);
    }
    get<Draft>(key)
      .then((local) => {
        if (!active) return;
        const restore = local && local.version === start.version ? local : start;
        change(restore);
        choose(restore.pages.find(populated)?.tab || subdivisionPdfTabs[0]);
        readySet(true);
      })
      .catch(() => {
        if (active) {
          change(start);
          readySet(true);
          status("Browser storage unavailable");
        }
      });
    return () => {
      active = false;
    };
  }, [key, editing]);
  useEffect(() => {
    if (!ready) return;
    const seq = ++current.current;
    status("Saving draft…");
    saving.current = saving.current
      .then(() => (current.current === seq ? set(key, draft) : undefined))
      .then(() => {
        if (current.current === seq) status("Draft saved on this device");
      })
      .catch(() => status("Draft not saved. Check browser storage."));
  }, [draft, key, ready]);
  if (!ready) return <p>Loading draft…</p>;
  const { path, pages } = draft;
  const page = pages.find((p) => p.tab === tab)!;
  const included = pages.filter(populated);
  function update(fields: Partial<Page>) {
    change((d) => ({ ...d, pages: d.pages.map((p) => (p.tab === tab ? { ...p, ...fields } : p)) }));
  }
  function modify(a: Asset, fields: Partial<Asset>) {
    update({ files: page.files.map((f) => (f.id === a.id ? { ...f, ...fields } : f)) });
  }
  function add(files: File[]) {
    fail("");
    if (page.files.length + files.length > 20) return fail("Choose up to 20 files per tab.");
    for (const f of files) {
      if (
        !["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(f.type) ||
        !f.size ||
        f.size > (f.type === "application/pdf" ? 25 : 10) * 1048576
      )
        return fail(f.name + " is unsupported, empty or too large.");
    }
    update({
      files: [
        ...page.files,
        ...files.map((file) => ({
          id: crypto.randomUUID(),
          mime: file.type,
          name: file.name,
          file,
        })),
      ],
    });
  }
  async function submit() {
    fail("");
    if (!path.every((x) => x.name.trim())) return fail("Complete all three destination fields.");
    if (!included.length) return fail("Add text or files to at least one tab.");
    if (included.some((p) => p.html.length > 40000))
      return fail("Shorten the text in " + included.find((p) => p.html.length > 40000)?.tab + ".");
    try {
      progress("Preparing guide…");
      await saving.current;
      await sendGuide(
        { ...draft, path: path.map((x) => (x.id === "new" ? { name: x.name } : x)) },
        progress,
      );
      await del(key).catch(() => {});
      showSubmissionFeedback({
        title: "Guide submitted",
        description: included.length + " tabs sent together for admin review.",
      });
      change(blank());
      choose(subdivisionPdfTabs[0]);
      reset((n) => n + 1);
      view(false);
      onDone();
    } catch (e) {
      fail(e instanceof Error ? e.message : "Could not submit guide.");
    } finally {
      progress("");
    }
  }
  return (
    <section className="rounded-2xl border bg-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b p-5">
        <h2 className="text-xl font-semibold">{editing ? "Revise guide" : "Build a guide"}</h2>
        <span role="status" className="text-xs text-muted-foreground">
          {saved}
        </span>
      </div>
      <fieldset inert={!!busy} disabled={!!busy} className="min-w-0 space-y-6 p-5">
        <div className="grid items-start gap-4 md:grid-cols-3">
          {["Division", "Subdivision", "Nested guide"].map((label, i) => {
            const options = (
              i === 0 ? categories.filter(isDivision) : childrenOf(categories, path[i - 1].id || "")
            ).map((c) => ({ ...c, label: categoryLabel(c) }));
            if (i === 2 && path[0].code === "03" && path[1].code === "03 30 00")
              options.unshift({
                ...options[0],
                name: footingTitle,
                label: footingTitle,
                id: footingPdfScope,
              });
            const parentNew = i > 0 && path[i - 1].id === "new";
            const value = path[i].id ?? "new";
            const selectDest = (id: string) => {
              const c = options.find((o) => o.id === id);
              change({
                ...draft,
                path: path.map((x, j) =>
                  j < i
                    ? x
                    : j === i && c
                      ? { id: c.id, name: c.name, code: c.code }
                      : { id: id === "new" ? "new" : "", name: "" },
                ),
              });
            };
            return (
              <div key={label} className="min-w-0 space-y-2">
                <label className="block text-sm font-medium" htmlFor={"dest" + i}>
                  {label}
                </label>
                <select
                  id={"dest" + i}
                  className={select}
                  value={value}
                  disabled={i > 0 && (!path[i - 1].name.trim() || parentNew)}
                  onChange={(e) => selectDest(e.target.value)}
                >
                  <option value="" disabled>
                    Choose {label.toLowerCase()}
                  </option>
                  {options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                  <option value="new">+ Propose new {label.toLowerCase()}</option>
                </select>
                {value === "new" && (
                  <Input
                    maxLength={120}
                    aria-label={"New " + label}
                    placeholder={label + " name"}
                    value={path[i].name}
                    onChange={(e) =>
                      change({
                        ...draft,
                        path: path.map((x, j) =>
                          j === i ? { id: "new", name: e.target.value } : x,
                        ),
                      })
                    }
                  />
                )}
              </div>
            );
          })}
        </div>
        <div className="grid min-w-0 gap-5 lg:grid-cols-[13rem_minmax(0,1fr)]">
          <div>
            <p className="mb-3 text-sm font-medium">{included.length} of 8 tabs ready</p>
            <div className="mb-4 h-1 overflow-hidden rounded bg-muted">
              <div
                className="h-full bg-primary transition-all"
                style={{ width: included.length * 12.5 + "%" }}
              />
            </div>
            <nav aria-label="Guide editor tabs" className="flex gap-1 overflow-x-auto lg:flex-col">
              {pages.map((p) => (
                <button
                  type="button"
                  key={p.tab}
                  aria-pressed={tab === p.tab}
                  className="flex shrink-0 cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-3 text-left text-sm hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:font-semibold aria-pressed:text-primary"
                  onClick={() => choose(p.tab)}
                >
                  {p.tab}
                  {populated(p) && <Check className="size-4 text-emerald-600" />}
                </button>
              ))}
            </nav>
          </div>
          <div className="min-w-0 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">{tab}</h3>
              <Button variant="outline" size="sm" onClick={() => view(!preview)}>
                {preview ? (
                  <>
                    <PenLine />
                    Edit
                  </>
                ) : (
                  <>
                    <Eye />
                    Preview
                  </>
                )}
              </Button>
            </div>
            {preview ? (
              <div className="min-h-48 rounded-xl border p-5">
                {populated(page) ? (
                  <GuidePreview bundle={draft} id={draft.id} tab={tab} />
                ) : (
                  <p>This empty tab will be skipped.</p>
                )}
              </div>
            ) : (
              <>
                <RichEditor
                  key={generation + tab}
                  page={page}
                  update={(html) => update({ html })}
                />
                <label className="flex cursor-pointer flex-wrap items-center gap-3 rounded-xl border border-dashed p-4 text-sm hover:bg-muted/50 focus-within:ring-2">
                  <Paperclip className="size-5 text-primary" />
                  <b>Add photos or PDFs</b>
                  <span className="text-xs text-muted-foreground">
                    JPEG, PNG, WebP up to 10 MB · PDF up to 25 MB · 20 files per tab
                  </span>
                  <input
                    className="sr-only"
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={(e) => {
                      add(Array.from(e.target.files || []));
                      e.target.value = "";
                    }}
                  />
                </label>
                {page.files.map((a, i) => (
                  <div key={a.id} className="space-y-3 rounded-xl border p-3">
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{a.name}</span>
                      {[-1, 1].map((delta) => (
                        <Button
                          key={delta}
                          size="sm"
                          variant="ghost"
                          disabled={!page.files[i + delta]}
                          onClick={() => {
                            const files = [...page.files];
                            files.splice(i, 1);
                            files.splice(i + delta, 0, a);
                            update({ files });
                          }}
                        >
                          {delta < 0 ? "Up" : "Down"}
                        </Button>
                      ))}
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={"Remove " + a.name}
                        onClick={() => update({ files: page.files.filter((f) => f !== a) })}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      {a.mime !== "application/pdf" && (
                        <>
                          <div className="w-24 [&_figcaption]:hidden">
                            <AssetView a={a} id={draft.id} />
                          </div>
                          <Input
                            className="min-w-40 flex-1"
                            placeholder="Photo caption"
                            aria-label="Photo caption"
                            maxLength={240}
                            value={a.caption || ""}
                            onChange={(e) => modify(a, { caption: e.target.value })}
                          />
                          <select
                            aria-label="Photo alignment"
                            className={select + " max-w-36"}
                            value={a.position || "center"}
                            onChange={(e) => modify(a, { position: e.target.value })}
                          >
                            {["left", "center", "right", "wide"].map((v) => (
                              <option key={v} value={v}>
                                {v === "wide" ? "Full width" : v}
                              </option>
                            ))}
                          </select>
                        </>
                      )}
                      <select
                        className={select + " max-w-40"}
                        aria-label="Placement"
                        value={a.before ? "before" : "after"}
                        onChange={(e) => modify(a, { before: e.target.value === "before" })}
                      >
                        <option value="after">After text</option>
                        <option value="before">Before text</option>
                      </select>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5">
          <p className="text-sm text-muted-foreground">
            Only populated tabs will be sent. New categories require admin approval.
          </p>
          <div className="flex flex-wrap gap-2">
            {editing ? (
              <Button variant="outline" onClick={onCancel}>
                Close revision
              </Button>
            ) : (
              <Button
                variant="ghost"
                onClick={() => {
                  if (confirm("Clear this local draft and its files?")) {
                    change(blank());
                    reset((n) => n + 1);
                    fail("");
                  }
                }}
              >
                Clear draft
              </Button>
            )}
            <Button onClick={() => void submit()}>
              <Send />
              {busy || "Submit guide for review"}
            </Button>
          </div>
        </div>
      </fieldset>
    </section>
  );
}
