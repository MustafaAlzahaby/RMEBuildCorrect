const express = require("express");
const { randomUUID } = require("crypto");
const { verifyToken } = require("../middleware/auth");
const { requireRole } = require("../middleware/requireRole");
const { handleUploadError } = require("../middleware/upload");
const SubdivisionPdf = require("../models/SubdivisionPdf");
const {
  sendPdfDownload, sendPdfPreview,
} = require("../services/s3Service");
const { AppError } = require("../utils/AppError");
const { asyncHandler } = require("../utils/asyncHandler");

const {
  verifyScope, preparePdfUpload, receivePdf, pdfFields, storePdf, cleanup, publishedPdfFilter,
} = require("../services/subdivisionUploads");

const router = express.Router();
const footingScope = "concrete-footings";
const bundledIds = new Set([
  "Construction-Guide.pdf", "Specifications.pdf", "Method-Statement.pdf", "ITP.pdf", "Site-Photos.pdf",
  "Egyptian-Concrete-Code-2025.pdf", "ACI-301-99.pdf", "ACI-211.1-22.pdf", "ACI-214-77.pdf",
  "ASTM-C94-C94M-26.pdf",
]);

router.use(verifyToken);
router.param("scope", verifyScope);

function isBundled(scope, id) {
  return scope === footingScope && bundledIds.has(id);
}

const bundles=require('../services/guideBundle');
function serialize(row) {
  return {
    id: row.documentId,
    title: row.title,
    filename: row.filename,
    tabs: row.tabs,
    deleted: row.deleted,
    content: row.content,
    bundle: row.deleted ? undefined : bundles.visible(row.bundle),
    submissionId: row.bundle ? String(row._id) : undefined,
    previewPath: row.storageKey && !row.deleted
      ? `/subdivision-pdfs/${row.scope}/${row.documentId}/preview?v=${row.updatedAt?.getTime() ?? 0}` : undefined,
  };
}

router.get("/:scope", asyncHandler(async (req, res) => {
  const rows = await SubdivisionPdf.find({ scope: req.params.scope, ...publishedPdfFilter }).sort({ createdAt: 1 });
  res.set("Cache-Control", "no-store");
  res.json({ documents: rows.map(serialize) });
}));

router.get("/:scope/:id/download", asyncHandler(async (req, res) => {
  const document = await SubdivisionPdf.findOne({
    scope: req.params.scope, documentId: req.params.id, deleted: false, ...publishedPdfFilter,
  });
  if (!document?.storageKey) throw new AppError("PDF not found", 404);
  res.set("Cache-Control", "no-store");
  return sendPdfDownload(res, document.storageKey, document.filename);
}));

router.get("/:scope/:id/preview", asyncHandler(async (req, res) => {
  const document = await SubdivisionPdf.findOne({
    scope: req.params.scope, documentId: req.params.id, deleted: false, ...publishedPdfFilter,
  });
  if (!document?.storageKey) throw new AppError("PDF not found", 404);
  res.set("Cache-Control", "no-store");
  return sendPdfPreview(res, document.storageKey);
}));

router.use(requireRole("admin"));

router.post("/:scope/upload-url", preparePdfUpload);

const save = asyncHandler(async (req, res) => {
  const { scope, id } = req.params;
  const documentId = id || randomUUID();
  const filter = { scope, documentId };
  const bundled = isBundled(scope, documentId);
  const existing = id ? await SubdivisionPdf.findOne({ ...filter, ...publishedPdfFilter }) : null;
  if(existing?.bundle) throw new AppError('Review whole guides through submissions',409);
  if (id && (existing?.deleted || (!existing && !bundled))) {
    throw new AppError("PDF not found", 404);
  }
  const { title, tabs, filename, content } = pdfFields(req);
  const stored = await storePdf(req);
  const storageKey = stored?.key;
  if (!storageKey && !existing?.storageKey && !bundled && !(content ?? existing?.content)) {
    throw new AppError("Attach a PDF or enter tab content", 400);
  }
  const previousStorageKey = existing?.storageKey;
  const fields = { title, deleted: false, tabs };
  if (content !== undefined) fields.content = content;
  if (storageKey) Object.assign(fields, { filename, storageKey, fileSize: stored.size });
  let saved;
  try {
    saved = existing
      ? await SubdivisionPdf.findOneAndUpdate(
          { _id: existing._id, __v: existing.__v },
          { $set: fields, $inc: { __v: 1 } },
          { new: true },
        )
      : await SubdivisionPdf.create({ ...filter, ...fields });
    if (!saved) throw new AppError("This PDF changed. Refresh and try again.", 409);
  } catch (error) {
    await cleanup(storageKey);
    if (error.code === 11000) throw new AppError("This PDF changed. Refresh and try again.", 409);
    throw error;
  }
  if (storageKey) await cleanup(previousStorageKey);
  res.status(id ? 200 : 201).json({ document: serialize(saved) });
});

router.post("/:scope", receivePdf, handleUploadError, save);
router.put("/:scope/:id", receivePdf, handleUploadError, save);

router.delete("/:scope/:id", asyncHandler(async (req, res) => {
  const { scope, id: documentId } = req.params;
  const filter = { scope, documentId };
  if (isBundled(scope, documentId)) {
    const previous = await SubdivisionPdf.findOneAndUpdate(
      filter,
      { $set: { deleted: true }, $unset: { storageKey: 1 }, $inc: { __v: 1 } },
      { upsert: true },
    );
    await cleanup(previous?.storageKey);
  } else {
    const previous = await SubdivisionPdf.findOneAndUpdate(
      { ...filter, deleted: false, submissionStatus: "approved" },
      { $set: { deleted: true }, $unset: { storageKey: 1 }, $inc: { __v: 1 } },
    ) ?? await SubdivisionPdf.findOneAndDelete({ ...filter, submissionStatus: { $exists: false } });
    if (!previous) throw new AppError("PDF not found", 404);
    await cleanup(previous.storageKey);
    await bundles.clean(previous.bundle);
  }
  res.status(204).end();
}));

module.exports = router;
