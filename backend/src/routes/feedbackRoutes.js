const {
  notify,
  removeTarget,
  deliver,
} = require("../services/feedbackNotifications");
const express = require("express");
const { verifyToken } = require("../middleware/auth");
const { AppError } = require("../utils/AppError");
const { asyncHandler } = require("../utils/asyncHandler");
const Lesson = require("../models/Lesson");
const User = require("../models/User");
const Category = require("../models/Category");
const { Reaction, Comment, Revision } = require("../models/GuideFeedback");

const { publish, subscribe } = require("../services/feedbackEvents");
const router = express.Router();
const pageSize = 20;
router.use(verifyToken);
router.use(
  "/:scope",
  asyncHandler(async (req, res, next) => {
    const scope = req.params.scope;
    if (scope !== "concrete-footings") {
      const match = /^(lesson|category)-([a-f0-9]{24})$/.exec(scope);
      if (!match) throw new AppError("Invalid guide", 400);
      const model = match[1] === "lesson" ? Lesson : Category;
      if (!(await model.exists({ _id: match[2] })))
        throw new AppError("Guide not found", 404);
    }
    next();
  }),
);

router.get("/:scope/events", subscribe);

router.get(
  "/:scope/revision",
  asyncHandler(async (req, res) => {
    const row = await Revision.findById(req.params.scope).lean();
    const revision = row?.revision ?? 0;
    res.set("Cache-Control", "private, no-store").json({
      revision,
      update: String(revision - 1) === req.query.since ? row?.update : undefined,
    });
  }),
);

async function broadcast(scope, update) {
  publish(scope, update);
  try {
    await Revision.updateOne(
      { _id: scope },
      { $inc: { revision: 1 }, $set: { update } },
      { upsert: true },
    );
  } catch (error) {
    // A failed fallback marker must not turn a committed comment into a retry.
    console.error("Feedback revision update failed", error);
  }
}

// Names are returned only to authenticated admins, never on the shared event stream.
router.get(
  ["/:scope/reactors", "/:scope/comments/:id/reactors"],
  asyncHandler(async (req, res) => {
    if (req.user.role !== "admin")
      throw new AppError("Administrator access required", 403);
    const { scope, id } = req.params;
    const { kind } = req.query;
    if (!["like", "dislike", "star"].includes(kind) || (id && kind === "star"))
      throw new AppError("Invalid reaction type", 400);
    if (
      id &&
      !(await Comment.exists({
        _id: commentId(id),
        scope,
        deleted: { $ne: true },
      }))
    )
      throw new AppError("Comment no longer available", 404);
    const target = id ? scope + ":" + id : scope;
    const filter = { scope: target, vote: kind === "dislike" ? -1 : 1 };
    if (kind === "star") filter.starred = true;
    const rows = await Reaction.find(filter).select("_id").lean();
    // Existing reaction keys are <target>:<account ID>.
    const ids = rows.map((row) => row._id.slice(target.length + 1));
    const users = await User.find({ _id: { $in: ids } })
      .select("name")
      .lean();
    const names = new Map(users.map((user) => [String(user._id), user.name]));
    res.set("Cache-Control", "private, no-store");
    res.json({
      names: ids
        .map((id) => names.get(id) || "Former user")
        .sort((a, b) => a.localeCompare(b)),
    });
  }),
);

function sendCounts(scope, id, result) {
  const { likes, dislikes, stars } = result;
  return broadcast(scope, { kind: "counts", id, counts: { likes, dislikes, stars } });
}
function sendComment(scope, kind, comment) {
  const {
    id,
    parentId,
    rootId,
    author,
    text,
    createdAt,
    edited,
    editedByAdmin,
  } = comment;
  return broadcast(scope, {
    kind,
    comment: {
      id,
      parentId,
      rootId,
      author,
      text,
      createdAt,
      edited,
      editedByAdmin,
    },
  });
}

function requireVoter(req, res, next) {
  if (req.user.role === "admin")
    return next(new AppError("Admin reactions are read-only", 403));
  next();
}

async function commentVotes(scope, comments, userId) {
  const scopes = comments
    .filter((c) => !c.deleted)
    .map((c) => scope + ":" + c._id);
  if (!scopes.length) return new Map();
  const rows = await Reaction.aggregate([
    { $match: { scope: { $in: scopes } } },
    {
      $group: {
        _id: "$scope",
        likes: { $sum: { $cond: [{ $eq: ["$vote", 1] }, 1, 0] } },
        dislikes: { $sum: { $cond: [{ $eq: ["$vote", -1] }, 1, 0] } },
        vote: {
          $sum: {
            $cond: [
              { $eq: ["$_id", { $concat: ["$scope", ":" + userId] }] },
              "$vote",
              0,
            ],
          },
        },
      },
    },
  ]);
  return new Map(
    rows.map(({ _id, ...counts }) => [
      _id,
      { ...counts, stars: 0, starred: false },
    ]),
  );
}

async function summary(scope, userId) {
  const [counts, mine] = await Promise.all([
    Reaction.aggregate([
      { $match: { scope } },
      {
        $group: {
          _id: null,
          likes: { $sum: { $cond: [{ $eq: ["$vote", 1] }, 1, 0] } },
          dislikes: { $sum: { $cond: [{ $eq: ["$vote", -1] }, 1, 0] } },
          stars: {
            $sum: {
              $cond: [{ $and: ["$starred", { $eq: ["$vote", 1] }] }, 1, 0],
            },
          },
        },
      },
    ]),
    Reaction.findById(scope + ":" + userId).lean(),
  ]);
  const { likes = 0, dislikes = 0, stars = 0 } = counts[0] || {};
  return {
    likes,
    dislikes,
    stars,
    vote: mine?.vote ?? 0,
    starred: mine?.vote === 1 && !!mine.starred,
  };
}

function displayComment(comment, user) {
  const own =
    String(comment.author?._id ?? comment.author) === String(user._id);
  return {
    id: String(comment._id),
    parentId: comment.parentId ? String(comment.parentId) : null,
    rootId: comment.rootId ? String(comment.rootId) : null,
    author: comment.deleted ? "" : comment.author?.name || "Former user",
    text: comment.deleted ? "" : comment.text,
    createdAt: comment.createdAt,
    edited: !!comment.editedAt,
    deleted: !!comment.deleted,
    editedByAdmin: !!comment.editedByAdmin,
    canEdit: !comment.deleted && (own || user.role === "admin"),
    canDelete: !comment.deleted && (own || user.role === "admin"),
  };
}

function commentId(id) {
  if (typeof id !== "string" || !/^[a-f0-9]{24}$/.test(id)) {
    throw new AppError("Invalid comment ID", 400);
  }
  return id;
}

function commentText(body) {
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text || text.length > 2000)
    throw new AppError("Enter a comment of 1–2,000 characters", 400);
  return text;
}

router.get(
  "/:scope",
  asyncHandler(async (req, res) => {
    const { scope } = req.params;
    const { before } = req.query;
    const filter = { scope, rootId: null };
    if (before !== undefined) filter._id = { $lt: commentId(before) };
    const [reactions, total, rows] = await Promise.all([
      summary(scope, req.user._id),
      Comment.countDocuments({ scope, deleted: { $ne: true } }),
      Comment.find(filter)
        .sort({ _id: -1 })
        .limit(pageSize + 1)
        .lean(),
    ]);
    const roots = rows.slice(0, pageSize);
    if (req.query.focus && !before) {
      const focus = await Comment.findOne({
        _id: commentId(req.query.focus),
        scope,
        deleted: { $ne: true },
      }).lean();
      const rootId = focus && (focus.rootId || focus._id);
      if (rootId && !roots.some((row) => String(row._id) === String(rootId))) {
        const root = await Comment.findOne({ _id: rootId, scope }).lean();
        if (root) roots.unshift(root);
      }
    }
    const replies = roots.length
      ? await Comment.find({
          scope,
          rootId: { $in: roots.map((row) => row._id) },
        })
          .sort({ _id: 1 })
          .lean()
      : [];
    const all = [...roots, ...replies];
    // Resolve all authors in one query alongside votes instead of serially populating each level.
    const [votes] = await Promise.all([
      commentVotes(scope, all, req.user._id),
      Comment.populate(all, {
        path: "author",
        select: "name",
        options: { lean: true },
      }),
    ]);
    res.set("Cache-Control", "private, no-store");
    res.json({
      reactions,
      total,
      next: rows.length > pageSize ? String(roots.at(-1)._id) : null,
      comments: all.map((row) => ({
        ...displayComment(row, req.user),
        reactions: votes.get(scope + ":" + row._id),
      })),
    });
  }),
);

router.put(
  "/:scope/reaction",
  requireVoter,
  asyncHandler(async (req, res) => {
    const { scope } = req.params;
    const { vote, starred } = req.body || {};
    if (
      (vote !== undefined && ![-1, 0, 1].includes(vote)) ||
      (starred !== undefined && typeof starred !== "boolean") ||
      (vote === undefined && starred === undefined)
    ) {
      throw new AppError("Invalid reaction", 400);
    }
    const _id = scope + ":" + req.user._id;
    if (starred === true && vote !== 1) {
      if (vote !== undefined)
        throw new AppError("Like the guide before starring it", 400);
      const result = await Reaction.updateOne(
        { _id, vote: 1 },
        { $set: { starred: true } },
      );
      if (!result.matchedCount)
        throw new AppError("Like the guide before starring it", 409);
    } else {
      const changes = {};
      if (vote !== undefined) changes.vote = vote;
      if (starred !== undefined) changes.starred = starred;
      if (vote !== undefined && vote !== 1) changes.starred = false;
      await Reaction.updateOne(
        { _id },
        { $set: changes, $setOnInsert: { scope } },
        { upsert: true, runValidators: true },
      );
    }
    const result = await summary(scope, req.user._id);
    await sendCounts(scope, null, result);
    res.json(result);
  }),
);

router.post(
  "/:scope/comments",
  asyncHandler(async (req, res) => {
    const { scope } = req.params;
    const fields = { scope, author: req.user._id, text: commentText(req.body) };
    let recipient;
    if (req.body.parentId != null) {
      const parent = await Comment.findOne({
        _id: commentId(req.body.parentId),
        scope,
        deleted: { $ne: true },
      }).lean();
      if (!parent) throw new AppError("Comment no longer available", 404);
      recipient = parent.author;
      fields.parentId = parent._id;
      fields.rootId = parent.rootId || parent._id;
    }
    const comment = await Comment.create(fields);
    const result = displayComment(
      { ...comment.toObject(), author: req.user },
      req.user,
    );
    await sendComment(scope, "create", result);
    if (recipient)
      await deliver(notify(recipient, req.user._id, comment._id, "reply"));
    res.status(201).json(result);
  }),
);

router.patch(
  "/:scope/comments/:id",
  asyncHandler(async (req, res) => {
    const comment = await Comment.findOneAndUpdate(
      {
        _id: commentId(req.params.id),
        scope: req.params.scope,
        ...(req.user.role === "admin" ? {} : { author: req.user._id }),
        deleted: { $ne: true },
      },
      {
        $set: {
          text: commentText(req.body),
          editedAt: new Date(),
          editedByAdmin: req.user.role === "admin",
        },
      },
      { new: true, runValidators: true },
    );
    if (!comment)
      throw new AppError("You can only edit your own comments", 403);
    await comment.populate("author", "name");
    const result = displayComment(comment.toObject(), req.user);
    await sendComment(req.params.scope, "edit", result);
    res.json(result);
  }),
);

router.delete(
  "/:scope/comments/:id",
  asyncHandler(async (req, res) => {
    const filter = {
      _id: commentId(req.params.id),
      scope: req.params.scope,
      deleted: { $ne: true },
    };
    if (req.user.role !== "admin") filter.author = req.user._id;
    const removed = await Comment.updateOne(filter, {
      $set: { deleted: true, text: "" },
    });
    if (!removed.matchedCount)
      throw new AppError("You cannot delete this comment", 403);
    await broadcast(req.params.scope, { kind: "delete", id: filter._id });
    await deliver(removeTarget(filter._id));
    res.sendStatus(204);
  }),
);

router.put(
  "/:scope/comments/:id/reaction",
  requireVoter,
  asyncHandler(async (req, res) => {
    const { scope } = req.params;
    const id = commentId(req.params.id);
    const { vote, starred } = req.body || {};
    if (![-1, 0, 1].includes(vote) || starred !== undefined)
      throw new AppError("Invalid comment vote", 400);
    const comment = await Comment.findOne({
      _id: id,
      scope,
      deleted: { $ne: true },
    }).lean();
    if (!comment) throw new AppError("Comment no longer available", 404);
    const target = scope + ":" + id;
    await Reaction.updateOne(
      { _id: target + ":" + req.user._id },
      { $set: { vote }, $setOnInsert: { scope: target } },
      { upsert: true, runValidators: true },
    );
    const result = await summary(target, req.user._id);
    await sendCounts(scope, id, result);
    await deliver(
      notify(comment.author, req.user._id, comment._id, "like", vote === 1),
    );
    res.json(result);
  }),
);

module.exports = router;
