const mongoose = require("mongoose");

const subdivisionPdfSchema = new mongoose.Schema(
  {
    scope: { type: String, required: true },
    documentId: { type: String, required: true },
    title: String,
    filename: String,
    storageKey: String,
    tabs: { type: [String], default: undefined },
    deleted: { type: Boolean, default: false },
    content: String,
    bundle: mongoose.Schema.Types.Mixed,
    fileSize: Number,
    submissionStatus: { type: String, enum: ["pending", "approved", "revision_requested", "rejected", "withdrawn"] },
    pendingSlot: String,
    proposedGuide: String,
    submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewedAt: Date,
    reviewNote: String,
  },
  { timestamps: true },
);

subdivisionPdfSchema.index({ scope: 1, documentId: 1 }, { unique: true });
subdivisionPdfSchema.index({ submittedBy: 1, updatedAt: -1 });
subdivisionPdfSchema.index({ submissionStatus: 1, updatedAt: -1 });
subdivisionPdfSchema.index({ submittedBy: 1, reviewedAt: -1 });
subdivisionPdfSchema.index({ pendingSlot: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model("SubdivisionPdf", subdivisionPdfSchema);
