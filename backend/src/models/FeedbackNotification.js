const mongoose = require("mongoose");
const { ObjectId } = mongoose.Schema.Types;

const schema = new mongoose.Schema(
  {
    recipient: { type: ObjectId, ref: "User", required: true },
    actor: { type: ObjectId, ref: "User", required: true },
    target: { type: ObjectId, ref: "GuideComment", required: true },
    kind: { type: String, enum: ["reply", "like"], required: true },
    read: { type: Boolean, default: false },
  },
  { timestamps: true },
);
schema.index({ recipient: 1, _id: -1 });
schema.index({ recipient: 1, read: 1 });
schema.index({ target: 1, kind: 1, actor: 1 }, { unique: true });
module.exports = mongoose.model("FeedbackNotification", schema);
