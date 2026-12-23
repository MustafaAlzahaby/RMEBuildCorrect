const mongoose = require("mongoose");

const reactionSchema = new mongoose.Schema({
  // One record per guide and account, even when two requests arrive together.
  _id: String,
  scope: { type: String, required: true, index: true },
  vote: { type: Number, enum: [-1, 0, 1], default: 0 },
  starred: { type: Boolean, default: false },
});

const commentSchema = new mongoose.Schema(
  {
    scope: { type: String, required: true },
    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    rootId: { type: mongoose.Schema.Types.ObjectId, default: null },
    parentId: { type: mongoose.Schema.Types.ObjectId, default: null },
    deleted: { type: Boolean, default: false },
    editedAt: Date,
    editedByAdmin: Boolean,
    text: { type: String, required: true, trim: true, maxlength: 2000 },
  },
  { timestamps: true },
);
commentSchema.index({ scope: 1, rootId: 1, _id: -1 });

// Shared across API workers, including MongoDB deployments without change streams.
const revisionSchema = new mongoose.Schema({
  _id: String,
  revision: Number,
  update: mongoose.Schema.Types.Mixed,
});

module.exports = {
  Revision: mongoose.model("GuideFeedbackRevision", revisionSchema),
  Reaction: mongoose.model("GuideReaction", reactionSchema),
  Comment: mongoose.model("GuideComment", commentSchema),
};
