const jwt = require("jsonwebtoken");
const multer = require("multer");
const { randomUUID } = require("crypto");
const { env } = require("../config/env");
const Category = require("../models/Category");
const { uploadFile, deleteFile, createPdfUploadUrl, finalizePdfUpload } = require("./s3Service");
const { AppError } = require("../utils/AppError");
const { asyncHandler } = require("../utils/asyncHandler");

const maxBytes = 25 * 1024 * 1024;
const footingScope = "concrete-footings";
const subdivisionTabs = new Set([
  "Overview", "Before You Start", "Execution Guide", "Quality & Inspection",
  "Method Statement", "QS & Measurement", "Reference Library", "Lessons Learned",
]);

const verifyScope = asyncHandler(async (req, _res, next) => {
  const { scope } = req.params;
  if (scope !== footingScope &&
      (!/^[a-f\d]{24}$/i.test(scope) || !(await Category.exists({ _id: scope, parentId: { $ne: null } })))) {
    throw new AppError("Subdivision not found", 404);
  }
  next();
});

const preparePdfUpload = asyncHandler(async (req, res) => {
  const { size } = req.body;
  if (!Number.isSafeInteger(size) || size < 5 || size > maxBytes) {
    throw new AppError("Choose a PDF up to 25 MB", 400);
  }
  if (!env.IS_VERCEL_DEPLOYMENT) return res.json({ direct: false });
  const key = `subdivision-pdf-staging/${randomUUID()}.pdf`;
  const url = await createPdfUploadUrl(key, size);
  const token = jwt.sign(
    { purpose: "subdivision-pdf-upload", key, size, scope: req.params.scope },
    env.JWT_SECRET,
    { subject: req.user.id, expiresIn: "10m" },
  );
  res.json({ direct: true, url, token });
});

async function storePdf(req, folder = "subdivision-pdfs") {
  if (req.body.uploadToken) {
    let payload;
    try {
      payload = jwt.verify(req.body.uploadToken, env.JWT_SECRET);
    } catch {
      throw new AppError("Upload expired. Choose the PDF again.", 400);
    }
    if (payload.purpose !== "subdivision-pdf-upload" || payload.scope !== req.params.scope ||
        payload.sub !== req.user.id) {
      throw new AppError("Invalid PDF upload", 400);
    }
    try {
      return { key: await finalizePdfUpload(payload.key, payload.size, folder), size: payload.size };
    } catch (error) {
      if (error.$metadata?.httpStatusCode === 404 || error.$metadata?.httpStatusCode === 412) {
        throw new AppError("Upload is unavailable. Choose the PDF again.", 400);
      }
      throw error;
    } finally {
      await cleanup(payload.key);
    }
  }
  if (!req.file) return undefined;
  if (req.file.size > maxBytes || req.file.buffer.subarray(0, 5).toString() !== "%PDF-") {
    throw new AppError("Choose a valid PDF up to 25 MB", 400);
  }
  return {
    key: await uploadFile({ ...req.file, originalname: "document.pdf", mimetype: "application/pdf" }, folder),
    size: req.file.size,
  };
}

async function cleanup(key) {
  if (!key) return;
  try {
    await deleteFile(key);
  } catch (error) {
    console.error("Could not clean up subdivision PDF storage", error.name);
  }
}

const receivePdf = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: maxBytes, fields: 6, fieldSize: 160 * 1024 },
}).single("pdf");

function pdfFields(req, { requireTitle = true } = {}) {
  const title = typeof req.body.title === "string" ? req.body.title.trim() : "";
  if (requireTitle && (!title || title.length > 200)) throw new AppError("Enter a title up to 200 characters", 400);
  let tabs;
  try {
    tabs = typeof req.body.tabs === "string" ? JSON.parse(req.body.tabs) : req.body.tabs;
  } catch {
    throw new AppError("Invalid guide tabs", 400);
  }
  if (!Array.isArray(tabs) || tabs.length === 0 || tabs.some((tab) => !subdivisionTabs.has(tab))) {
    throw new AppError("Select at least one guide tab", 400);
  }
  return { title, tabs: [...new Set(tabs)], filename: pdfAttachmentName(req), content: tabContent(req.body) };
}

function pdfAttachmentName(req) {
  const filename = req.body.filename || req.file?.originalname;
  if ((req.file || req.body.uploadToken) &&
      (typeof filename !== "string" || !/^[^/\\\u0000-\u001f\u007f]{1,240}\.pdf$/i.test(filename))) {
    throw new AppError("Choose a PDF with a valid filename", 400);
  }
  return filename;
}

function tabContent(body) {
  const content = typeof body.content === "string" ? body.content.trim() : undefined;
  if (content && content.length > 40000) throw new AppError("Tab content must be 40,000 characters or fewer", 400);
  return content;
}

const publishedPdfFilter = { submissionStatus: { $nin: ["pending", "revision_requested", "rejected", "withdrawn"] } };

module.exports = {
  verifyScope, preparePdfUpload, receivePdf, pdfFields, pdfAttachmentName, tabContent, storePdf, cleanup, publishedPdfFilter,
};
