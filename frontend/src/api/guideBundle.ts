import { apiRequest } from "./client";
export type Destination = { id?: string; name: string; code?: string };
export type Asset = {
  id: string;
  name: string;
  mime: string;
  file?: File;
  caption?: string;
  position?: string;
  before?: boolean;
};
export type Page = { tab: string; html: string; files: Asset[] };
export type Bundle = { path: Destination[]; pages: Page[] };
export type Draft = Bundle & { id?: string; version?: number };
export function populated(p: Page) {
  return p.files.length > 0 || !!p.html.replace(/<[^>]*>|&nbsp;/g, "").trim();
}
export async function sendGuide(d: Draft, progress: (message: string) => void) {
  const pages = [];
  for (const page of d.pages.filter(populated)) {
    const files = [];
    for (const { file, ...asset } of page.files) {
      if (!file) {
        files.push(asset);
        continue;
      }
      progress("Uploading " + file.name);
      const { token, partSize } = await apiRequest<{ token: string; partSize: number }>(
        "/submissions/bundle/upload",
        { method: "POST", body: JSON.stringify({ size: file.size, mime: asset.mime }) },
      );
      for (let offset = 0; offset < file.size; offset += partSize) {
        await apiRequest("/submissions/pdf-parts/" + offset / partSize, {
          method: "PUT",
          headers: { "Content-Type": "application/octet-stream", "X-Pdf-Upload": token },
          body: file.slice(offset, offset + partSize),
        });
      }
      files.push({ ...asset, token });
    }
    pages.push({ ...page, files });
  }
  progress("Sending for review…");
  return apiRequest("/submissions/bundle", {
    method: "POST",
    body: JSON.stringify({ ...d, pages }),
  });
}
