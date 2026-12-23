const router = require("express").Router();
const { verifyToken } = require("../middleware/auth");
const { asyncHandler } = require("../utils/asyncHandler");
const { AppError } = require("../utils/AppError");
const { subscribe, publish } = require("../services/feedbackEvents");
const Notification = require("../models/FeedbackNotification");

router.use(verifyToken);
router.get("/events", (req, res) =>
  subscribe(req, res, "inbox:" + req.user._id),
);
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const recipient = req.user._id;
    const query = { recipient };
    if (req.query.before !== undefined) {
      if (
        typeof req.query.before !== "string" ||
        !/^[a-f0-9]{24}$/.test(req.query.before)
      )
        throw new AppError("Invalid cursor", 400);
      query._id = { $lt: req.query.before };
    }
    const [rows, unread] = await Promise.all([
      Notification.find(query)
        .sort({ _id: -1 })
        .limit(21)
        .populate("actor", "name")
        .populate("target", "text scope deleted")
        .lean(),
      Notification.countDocuments({ recipient, read: false }),
    ]);
    res.set("Cache-Control", "private, no-store");
    res.json({
      unread,
      next: rows.length > 20 ? String(rows[19]._id) : null,
      items: rows
        .slice(0, 20)
        .filter((row) => row.target && !row.target.deleted)
        .map((row) => ({
          id: String(row._id),
          actor: row.actor?.name || "Former user",
          kind: row.kind,
          read: row.read,
          comment: String(row.target._id),
          scope: row.target.scope,
          excerpt: row.target.text.slice(0, 140),
          date: row.createdAt || row._id.getTimestamp(),
        })),
    });
  }),
);
router.put(
  "/:id/read",
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (id !== "all" && !/^[a-f0-9]{24}$/.test(id))
      throw new AppError("Invalid notification", 400);
    const filter = { recipient: req.user._id, read: false };
    if (id !== "all") filter._id = id;
    const result = await Notification.updateMany(filter, {
      $set: { read: true },
    });
    if (result.modifiedCount) publish("inbox:" + req.user._id);
    res.sendStatus(204);
  }),
);
module.exports = router;
