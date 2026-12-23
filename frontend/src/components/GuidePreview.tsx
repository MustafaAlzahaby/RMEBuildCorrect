import { useEffect, useState } from "react";
import DOMPurify from "dompurify";
import { FileText } from "lucide-react";
import { apiUrl } from "@/api/client";
import type { Asset, Bundle } from "@/api/guideBundle";
import "./guide-editor.css";
export function AssetView({ a, id }: { a: Asset; id?: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!a.file) return;
    const src = URL.createObjectURL(a.file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [a.file]);
  const src = a.file ? url : apiUrl("/submissions/bundle/" + id + "/" + a.id);
  if (!src) return null;
  return a.mime === "application/pdf" ? (
    <a
      className="my-2 flex w-fit max-w-full items-center gap-2 rounded-lg border px-4 py-3 text-sm font-medium text-primary hover:bg-muted"
      href={src}
      target="_blank"
      rel="noreferrer"
    >
      <FileText className="size-4 shrink-0" />
      <span className="break-all">{a.name}</span>
    </a>
  ) : (
    <figure
      className={
        "my-4 " +
        (a.position === "wide"
          ? "w-full"
          : "max-w-xl " +
            (a.position === "left" ? "mr-auto" : a.position === "right" ? "ml-auto" : "mx-auto"))
      }
    >
      <a href={src} target="_blank" rel="noreferrer">
        <img
          className="max-h-[70vh] w-full rounded-xl bg-muted object-contain"
          loading="lazy"
          src={src}
          alt={a.caption || a.name}
        />
      </a>
      {a.caption && (
        <figcaption className="mt-2 text-center text-sm text-muted-foreground" dir="auto">
          {a.caption}
        </figcaption>
      )}
    </figure>
  );
}
export function GuidePreview({ bundle, id, tab }: { bundle: Bundle; id?: string; tab?: string }) {
  return (
    <div className="min-w-0 space-y-5">
      {bundle.pages
        .filter((p) => !tab || tab === p.tab)
        .map((p) => {
          const media = (before: boolean) =>
            p.files
              .filter((a) => !!a.before === before)
              .map((a) => <AssetView key={a.id} a={a} id={id} />);
          return (
            <section key={p.tab} className="min-w-0 overflow-x-auto">
              {!tab && <h3 className="mb-3 border-b pb-2 font-semibold">{p.tab}</h3>}
              {media(true)}
              <div
                className="guide-copy"
                dangerouslySetInnerHTML={{
                  __html: DOMPurify.sanitize(p.html, {
                    ALLOWED_TAGS: [
                      "p",
                      "h2",
                      "h3",
                      "strong",
                      "em",
                      "s",
                      "u",
                      "br",
                      "ul",
                      "ol",
                      "li",
                      "blockquote",
                      "table",
                      "tbody",
                      "thead",
                      "tr",
                      "th",
                      "td",
                      "code",
                      "pre",
                      "hr",
                    ],
                    ALLOWED_ATTR: [],
                  }),
                }}
              />
              {media(false)}
            </section>
          );
        })}
    </div>
  );
}
export function GuidePath({ bundle }: { bundle: Bundle }) {
  return (
    <span className="flex flex-wrap items-center gap-2 text-sm">
      {bundle.path.map((part, i) => (
        <span key={i}>
          {i > 0 && " / "}
          {part.name}{" "}
          {!part.id && (
            <b className="rounded bg-primary/10 px-1.5 py-0.5 text-xs text-primary">New</b>
          )}
        </span>
      ))}
    </span>
  );
}
