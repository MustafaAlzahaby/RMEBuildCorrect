import { useState } from "react";
import { fileOpenHandlers, footingContext, trackLibraryActivity } from "@/api/libraryActivity";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

function isolateEnglishParentheses(text: string) {
  return text.replace(/\([A-Za-z0-9][A-Za-z0-9\s/&,+.-]*\)/g, "\u2066$&\u2069");
}

const executionPhotos = import.meta.glob<string>("@/data/concrete-footings/photos/*.jpeg", {
  eager: true,
  query: "?url",
  import: "default",
});

const executionGalleries: Record<string, { images: number[]; caption: string }[]> = {
  "6.1": [{ images: [1, 2], caption: "الفحص البصري للتربة والتأكد من جودة الدمك" }],
  "6.2": [
    { images: [5, 6], caption: "تجهيز وتركيب الشدة وتقويتها وتسليمها ثم بدء الصب" },
    { images: [7], caption: "نموذج لتقوية نجارة القواعد" },
  ],
  "6.3": [{ images: [3, 4], caption: "تثبيت مشمع البولي ايثيلين" }],
  "8.3": [
    {
      images: [8, 9, 10],
      caption:
        "الاختبارات الخاصة بالخرسانة الموردة للموقع (slump test & Temperature) وأخذ المكعبات المطلوبة للعنصر",
    },
  ],
};

export function ExecutionPhotos({ section }: { section: string }) {
  return executionGalleries[section].map(({ images, caption }) => (
    <figure key={caption} dir="rtl" lang="ar" className="rounded-lg border border-border p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {images.map((image) => {
          const src = executionPhotos[`/src/data/concrete-footings/photos/image${image}.jpeg`];
          return (
            <a
              key={image}
              href={src}
              {...fileOpenHandlers(`Photo ${image}`, `${footingContext} / Execution / ${section}`)}
              target="_blank"
              rel="noopener noreferrer"
              className="block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:odd:last:col-span-2 sm:odd:last:w-[calc(50%-0.375rem)] sm:odd:last:justify-self-center"
            >
              <img
                src={src}
                alt={caption}
                loading="lazy"
                decoding="async"
                className="aspect-[4/3] w-full rounded-md bg-muted object-contain"
              />
            </a>
          );
        })}
      </div>
      <figcaption className="mt-2 text-sm text-muted-foreground">
        {isolateEnglishParentheses(caption)}
      </figcaption>
    </figure>
  ));
}

const galleryPhotos = Object.values(executionGalleries)
  .flatMap((groups) =>
    groups.flatMap(({ images, caption }) =>
      images.map((number) => ({
        number,
        caption,
        src: executionPhotos[`/src/data/concrete-footings/photos/image${number}.jpeg`],
      })),
    ),
  )
  .sort((a, b) => a.number - b.number);

export function FootingPhotoGallery() {
  const [selected, setSelected] = useState(0);
  const photo = galleryPhotos[selected];
  function showPhoto(index: number) {
    setSelected(index);
    trackLibraryActivity(
      "file",
      `Photo ${galleryPhotos[index].number}`,
      `${footingContext} / Photo gallery`,
    );
  }

  const move = (offset: number) =>
    showPhoto((selected + offset + galleryPhotos.length) % galleryPhotos.length);

  return (
    <Dialog>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {galleryPhotos.map(({ number, caption, src }, index) => (
          <DialogTrigger key={number} asChild>
            <button
              type="button"
              onClick={() => showPhoto(index)}
              className="overflow-hidden rounded-lg border text-start hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <img
                src={src}
                alt={caption}
                loading="lazy"
                className="aspect-[4/3] w-full bg-muted object-contain"
              />
              <span className="block p-2 text-sm">Photo {number}</span>
            </button>
          </DialogTrigger>
        ))}
      </div>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[95dvh] w-[95vw] max-w-4xl overflow-auto"
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            move(event.key === "ArrowLeft" ? -1 : 1);
          }
        }}
      >
        <DialogTitle>
          Photo {photo.number} of {galleryPhotos.length}
        </DialogTitle>
        <img
          src={photo.src}
          alt={photo.caption}
          className="max-h-[60dvh] w-full rounded-md bg-muted object-contain"
        />
        <p dir="rtl" lang="ar">
          {photo.caption}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => move(-1)}>
            Previous
          </Button>
          <Button variant="outline" onClick={() => move(1)}>
            Next
          </Button>
          <Button variant="outline" asChild>
            <a
              href={photo.src}
              {...fileOpenHandlers(`Photo ${photo.number}`, footingContext)}
              target="_blank"
              rel="noreferrer"
            >
              Open full size
            </a>
          </Button>
          <Button variant="outline" asChild>
            <a
              href={photo.src}
              onClick={() =>
                trackLibraryActivity("download", `Photo ${photo.number}`, footingContext)
              }
              download
            >
              Download
            </a>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
