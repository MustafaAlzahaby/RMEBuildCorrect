const { proposal } = require("../services/guideProposal");
const express = require("express");
const { randomUUID } = require("crypto");
const { verifyToken } = require("../middleware/auth");
const { requireRole } = require("../middleware/requireRole");
const { handleUploadError } = require("../middleware/upload");
const Category = require("../models/Category");
const User = require("../models/User");
const SubdivisionPdf = require("../models/SubdivisionPdf");
const { AppError } = require("../utils/AppError");
const { asyncHandler } = require("../utils/asyncHandler");
const { sendPdfPreview } = require("../services/s3Service");
const {
  verifyScope, preparePdfUpload, receivePdf, pdfFields, pdfAttachmentName, tabContent, storePdf, cleanup,
} = require("../services/subdivisionUploads");

const router = express.Router();
const contributor = requireRole("contributor");
const admin = requireRole("admin");
const decisions = ["approved", "revision_requested", "rejected"];

router.use(verifyToken);
const bundles = require("../services/guideBundle");
router.post("/bundle/upload",contributor,asyncHandler(bundles.prepare));
router.post("/bundle",contributor,asyncHandler(bundles.submit));
router.get("/bundle/:id/:file",asyncHandler(bundles.media));
router.param("scope", verifyScope);

function reviewAccess(req, _res, next) {
  if (req.user.role === "admin" || req.user.role === "contributor") return next();
  next(new AppError("Insufficient permissions", 403));
}

function submissionFilter(user) {
  return user.role === "admin"
    ? { submissionStatus: { $exists: true } }
    : { submittedBy: user._id };
}

function summarize(row) {
  return {
    id: row._id.toString(),
    documentId: row.documentId,
    scope: row.scope,
    bundle: bundles.visible(row.bundle),
    proposedGuide: row.proposedGuide,
    title: row.title,
    tabs: row.tabs,
    content: row.content,
    filename: row.filename,
    fileSize: row.fileSize,
    hasPdf: Boolean(row.storageKey),
    status: row.submissionStatus,
    version: row.__v,
    removed: row.deleted,
    submittedAt: row.createdAt,
    updatedAt: row.updatedAt,
    submitter: row.submittedBy,
    reviewer: row.reviewedBy,
    reviewedAt: row.reviewedAt,
    reviewNote: row.reviewNote,
  };
}

const grid = require("../services/guideGridFs");
router.put("/pdf-parts/:part", reviewAccess,
  express.raw({ type: "application/octet-stream", limit: grid.partSize }), asyncHandler(grid.acceptPart));

router.get("/", reviewAccess, asyncHandler(async (req, res) => {
  const filter = submissionFilter(req.user);
  filter.submissionStatus = { $exists: true, $ne: "withdrawn" };
  const page = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) {
    throw new AppError("Invalid submission page", 400);
  }
  if (req.user.role === "admin" && ["pending", ...decisions].includes(req.query.status)) {
    filter.submissionStatus = req.query.status;
  }
  const rows = await SubdivisionPdf.find(filter).sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * 25).limit(26)
    .populate("submittedBy", "name email").populate("reviewedBy", "name").lean();
  res.set("Cache-Control", "no-store");
  res.json({ submissions: rows.slice(0, 25).map(summarize), hasNext: rows.length > 25 });
}));

router.get("/notifications", reviewAccess, asyncHandler(async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (req.user.role === "admin") {
    const count = await SubdivisionPdf.countDocuments({ submissionStatus: "pending", deleted: false });
    return res.json({ count });
  }
  const user = await User.findById(req.user._id).select("+submissionUpdatesSeenAt").lean();
  const filter = {
    submittedBy: req.user._id,
    submissionStatus: { $in: decisions },
    reviewedAt: { $gt: user?.submissionUpdatesSeenAt ?? new Date(0) },
  };
  const latest = await SubdivisionPdf.findOne(filter).sort({ reviewedAt: -1 }).select("reviewedAt").lean();
  const count = latest ? await SubdivisionPdf.countDocuments({ ...filter, reviewedAt: { ...filter.reviewedAt, $lte: latest.reviewedAt } }) : 0;
  return res.json({ count, latest: latest?.reviewedAt });
}));

router.post("/notifications/read", contributor, asyncHandler(async (req, res) => {
  const latest = new Date(req.body?.latest);
  if (!Number.isFinite(latest.getTime()) || latest > new Date()) throw new AppError("Invalid review timestamp", 400);
  await User.updateOne({ _id: req.user._id }, { $max: { submissionUpdatesSeenAt: latest } });
  res.status(204).end();
}));

router.get("/pending/:scope", contributor, asyncHandler(async (req, res) => {
  const rows = await SubdivisionPdf.find({
    scope: req.params.scope, submittedBy: req.user._id, submissionStatus: "pending", deleted: false,
  }).sort({ updatedAt: -1 }).lean();
  res.set("Cache-Control", "no-store");
  res.json({ submissions: rows.map(summarize) });
}));

router.get("/events", reviewAccess, (req, res) => {
  const filter = submissionFilter(req.user);
  let previous;
  let timer;
  let closed = false;
  let changes;
  const stop = () => {
    closed = true;
    clearTimeout(timer);
    if (!res.writableEnded) res.end();
  };
  const expiry = setTimeout(stop, 20000);
  res.on("close", () => {
    closed = true;
    clearTimeout(timer);
    clearTimeout(expiry);
    if (changes) void changes.close().catch(() => {});
  });
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-store, no-transform",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  res.write("retry: 1500\n\n");

  function emitChange(row) {
    const revision = row ? `${row._id}:${row.__v}:${row.updatedAt.getTime()}` : "empty";
    if (!closed && revision !== previous) {
      previous = revision;
      res.write(`event: submissions\ndata: ${revision}\n\n`);
    }
  }

  try {
    changes = SubdivisionPdf.watch([
      {
        $match: {
          operationType: { $in: ["insert", "update", "replace"] },
          "fullDocument.submissionStatus": { $exists: true },
          ...(req.user.role === "admin" ? {} : { "fullDocument.submittedBy": req.user._id }),
        },
      },
    ], { fullDocument: "updateLookup" });
    changes.on("change", (event) => {
      if (event.fullDocument) emitChange(event.fullDocument);
    });
    changes.on("error", () => {
      // The reconciliation query below also supports deployments without change streams.
    });
  } catch {
    // Keep the connection usable on standalone MongoDB deployments.
  }

  async function check() {
    try {
      const latest = await SubdivisionPdf.findOne(filter).sort({ updatedAt: -1, _id: -1 })
        .select("_id __v updatedAt").lean();
      if (closed) return;
      const before = previous;
      emitChange(latest);
      if (previous === before) res.write(": connected\n\n");
      timer = setTimeout(check, 1000);
    } catch {
      stop();
    }
  }
  void check();
});

router.get("/:id/review-state", admin, asyncHandler(async (req, res) => {
  const row = await SubdivisionPdf.findOne({
    _id: submissionId(req.params.id), submissionStatus: { $exists: true },
  }).select("submissionStatus __v").lean();
  if (!row) throw new AppError("Submission not found", 404);
  res.set("Cache-Control", "no-store");
  res.json({ status: row.submissionStatus, version: row.__v });
}));

router.get("/:id/preview", reviewAccess, asyncHandler(async (req, res) => {
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) throw new AppError("Submission not found", 404);
  const row = await SubdivisionPdf.findOne({
    ...submissionFilter(req.user), _id: req.params.id, deleted: false,
    submissionStatus: { $exists: true, $ne: "withdrawn" },
  });
  if (!row?.storageKey) throw new AppError("Submission PDF not found", 404);
  res.set({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  return sendPdfPreview(res, row.storageKey);
}));

const nestedGuideOnly = asyncHandler(async (req, _res, next) => {
  const { scope } = req.params;
  if (req.body?.proposedGuide !== undefined) {
    if (scope === "concrete-footings") throw new AppError("Choose a subdivision.", 400);
    req.guideProposal = await proposal(scope, req.body.proposedGuide);
    return next();
  }
  if (scope !== "concrete-footings") {
    const category = await Category.findById(scope).select("parentId").lean();
    const parent = category?.parentId && await Category.findById(category.parentId).select("parentId").lean();
    if (!parent?.parentId || !(await Category.exists({ _id: parent.parentId }))) {
      throw new AppError("Choose a guide inside a subdivision", 400);
    }
  }
  next();
});

function submissionId(id) {
  if (!/^[a-f\d]{24}$/i.test(id)) throw new AppError("Submission not found", 404);
  return id;
}

function requestVersion(value) {
  const version = Number(value);
  if ((typeof value !== "number" && typeof value !== "string") || String(value).trim() === "" ||
      !Number.isSafeInteger(version) || version < 0) {
    throw new AppError("Refresh the submission before continuing", 400);
  }
  return version;
}

function contributorFields(req) {
  const fields = pdfFields(req, { requireTitle: false });
  if (fields.tabs.length !== 1) throw new AppError("Choose exactly one guide tab per submission", 400);
  return fields;
}

function submissionTitle(tab, filename) {
  return filename ? filename.replace(/\.pdf$/i, "").trim().slice(0, 200) || tab : tab;
}

function editableSubmission(req) {
  return {
    _id: submissionId(req.params.id),
    submittedBy: req.user._id,
    submissionStatus: { $in: ["pending", "revision_requested", "rejected"] },
    deleted: false,
    __v: requestVersion(req.body?.version),
  };
}

function pendingConflict() {
  return new AppError("You already have a pending submission for this tab. Edit or withdraw it first.", 409);
}

async function reservePendingSlot(req, tab, id) {
  await SubdivisionPdf.init();
  const { scope } = req.params;
  const submittedBy = req.user._id;
  if (req.guideProposal) return submittedBy + "/" + req.guideProposal.slug;
  const existing = await SubdivisionPdf.exists({
    scope, submittedBy, tabs: tab, submissionStatus: "pending", deleted: false,
    ...(id ? { _id: { $ne: id } } : {}),
  });
  if (existing) throw pendingConflict();
  return `${submittedBy}/${scope}/${tab}`;
}

router.post("/upload-url/:scope", reviewAccess, (req, res, next) => {
  if (req.user.role === "admin") return next();
  return nestedGuideOnly(req, res, next);
}, preparePdfUpload);
router.post("/scope/:scope", contributor, receivePdf, handleUploadError, nestedGuideOnly, asyncHandler(async (req, res) => {
  const { tabs, filename, content } = contributorFields(req);
  const pendingSlot = await reservePendingSlot(req, tabs[0]);
  const stored = await storePdf(req, "submission-pdfs");
  if (!stored && !content) throw new AppError("Attach a PDF or enter tab content", 400);
  let row;
  try {
    row = await SubdivisionPdf.create({
      scope: req.params.scope,
      proposedGuide: req.guideProposal?.name,
      documentId: randomUUID(),
      submissionStatus: "pending",
      pendingSlot,
      submittedBy: req.user._id,
      title: submissionTitle(tabs[0], stored ? filename : undefined),
      tabs, filename: stored ? filename : undefined, content,
      storageKey: stored?.key, fileSize: stored?.size,
    });
  } catch (error) {
    await cleanup(stored?.key);
    if (error.code === 11000 && error.keyPattern?.pendingSlot) throw pendingConflict();
    throw error;
  }
  res.status(201).json({ id: row._id.toString(), status: row.submissionStatus });
}));

router.put("/scope/:scope/:id", contributor, receivePdf, handleUploadError, nestedGuideOnly, asyncHandler(async (req, res) => {
  const filter = {...editableSubmission(req),bundle:{$exists:false}};
  const previous = await SubdivisionPdf.findOne(filter);
  if (!previous) throw new AppError("This submission changed or can no longer be edited. Refresh and try again.", 409);
  const { tabs, filename, content } = contributorFields(req);
  const pendingSlot = await reservePendingSlot(req, tabs[0], previous._id);
  const removePdf = req.body.removePdf === true || req.body.removePdf === "true";
  const stored = await storePdf(req, "submission-pdfs");
  const storageKey = stored?.key ?? (removePdf ? undefined : previous.storageKey);
  if (!storageKey && !content) throw new AppError("Attach a PDF or enter tab content", 400);
  const nextFilename = stored ? filename : storageKey ? previous.filename : undefined;
  const fields = {
    scope: req.params.scope,
    title: submissionTitle(tabs[0], nextFilename),
    tabs,
    content: content ?? "",
    submissionStatus: "pending",
    pendingSlot,
  };
  const unset = { reviewedBy: 1, reviewedAt: 1, reviewNote: 1 };
  if (req.guideProposal) fields.proposedGuide = req.guideProposal.name;
  else unset.proposedGuide = 1;
  if (stored) Object.assign(fields, { storageKey, filename, fileSize: stored.size });
  if (!storageKey) Object.assign(unset, { storageKey: 1, filename: 1, fileSize: 1 });
  let revised;
  try {
    revised = await SubdivisionPdf.findOneAndUpdate(
      filter, { $set: fields, $unset: unset, $inc: { __v: 1 } }, { new: true },
    );
    if (!revised) throw new AppError("This submission changed. Refresh and try again.", 409);
  } catch (error) {
    await cleanup(stored?.key);
    if (error.code === 11000 && error.keyPattern?.pendingSlot) throw pendingConflict();
    throw error;
  }
  if (previous.storageKey !== storageKey) await cleanup(previous.storageKey);
  res.json({ id: revised._id.toString(), status: revised.submissionStatus });
}));

router.delete("/:id", contributor, asyncHandler(async (req, res) => {
  const withdrawn = await SubdivisionPdf.findOneAndUpdate(
    editableSubmission(req),
    { $set: { submissionStatus: "withdrawn", deleted: true }, $unset: { storageKey: 1, content: 1, pendingSlot: 1, bundle: 1 }, $inc: { __v: 1 } },
  );
  if (!withdrawn) throw new AppError("This submission changed or can no longer be withdrawn. Refresh and try again.", 409);
  await cleanup(withdrawn.storageKey);
  await bundles.clean(withdrawn.bundle);
  res.status(204).end();
}));

async function reviewConflict(id) {
  const current = await SubdivisionPdf.findById(id).select("submissionStatus").lean();
  if (current?.submissionStatus === "withdrawn") {
    return new AppError("The contributor withdrew this submission. It was not published.", 409);
  }
  return new AppError("This submission changed. Refresh and review the latest version before deciding.", 409);
}

router.patch("/:id/review", admin, receivePdf, handleUploadError, asyncHandler(async (req, res) => {
  const { decision, version, note: rawNote } = req.body ?? {};
  const note = typeof rawNote === "string" ? rawNote.trim() : "";
  if (!decisions.includes(decision) || note.length > 2000) {
    throw new AppError("Choose a valid decision and enter a note under 2,000 characters", 400);
  }
  if (decision !== "approved" && !note) throw new AppError("Enter a reason for this decision", 400);
  const id = submissionId(req.params.id);
  const filter = { _id: id, submissionStatus: "pending", deleted: false, __v: requestVersion(version) };
  const original = await SubdivisionPdf.findOne(filter);
  if (!original) throw await reviewConflict(id);
  const fields = {
    submissionStatus: decision,
    reviewedBy: req.user._id,
    reviewedAt: new Date(),
    reviewNote: note,
  };
  if(original.bundle) return bundles.review(original,filter,fields,res);
  const unset = { pendingSlot: 1 };
  let stored;
  let nextKey = original.storageKey;
  if (decision === "approved") {
    const content = tabContent(req.body) ?? original.content;
    const filename = pdfAttachmentName(req);
    const removePdf = req.body.removePdf === true || req.body.removePdf === "true";
    req.params.scope = original.scope;
    stored = await storePdf(req, "submission-pdfs");
    nextKey = stored?.key ?? (removePdf ? undefined : original.storageKey);
    if (!nextKey && !content) throw new AppError("Keep a PDF or enter tab content before publishing", 400);
    if (content !== undefined) fields.content = content;
    if (stored) Object.assign(fields, { storageKey: stored.key, filename, fileSize: stored.size });
    if (!nextKey) Object.assign(unset, { storageKey: 1, filename: 1, fileSize: 1 });
    if (stored || !nextKey) fields.title = submissionTitle(original.tabs[0], stored ? filename : undefined);
  }
  let reviewed;
  try {
    async function saveReview(session = null) {
      if (session) {
        const guide = await proposal(original.scope, original.proposedGuide, session);
        const [created] = await Category.create([guide], { session });
        fields.scope = created.id;
        unset.proposedGuide = 1;
      }
      const result = await SubdivisionPdf.findOneAndUpdate(
        filter, { $set: fields, $unset: unset, $inc: { __v: 1 } }, { new: true, session },
      );
      if (!result) throw await reviewConflict(id);
      return result;
    }
    // A stale approval must never leave an empty public guide behind.
    reviewed = decision === "approved" && original.proposedGuide
      ? await Category.db.transaction(saveReview)
      : await saveReview();
  } catch (error) {
    await cleanup(stored?.key);
    if (error.code === 11000 && error.keyPattern?.slug) throw new AppError("This guide was already created. Request a revision to select it.", 409);
    throw error;
  }
  if (nextKey !== original.storageKey) await cleanup(original.storageKey);
  res.json({ id: reviewed._id.toString(), status: reviewed.submissionStatus });
}));

module.exports = router;
