const { randomUUID, createHash } = require("node:crypto");
function sanitize(html, options) { return require("sanitize-html")(html, options); }
const Category = require("../models/Category");
const Submission = require("../models/SubdivisionPdf");
const { guideName, proposal } = require("./guideProposal");
const { subdivisionTabs, cleanup } = require("./subdivisionUploads");
const grid = require("./guideGridFs");
const { AppError } = require("../utils/AppError");
const types = ["application/pdf", "image/png", "image/jpeg", "image/webp"];
function check(ok, message = "Invalid guide submission", status = 400) {
  if (!ok) throw new AppError(message, status);
}
const attachments = (b) => b?.pages.flatMap((p) => p.files) ?? [];
const clean = async (b, keep) => {
  const retained = new Set(attachments(keep).map((f) => f.key));
  await Promise.all(
    attachments(b)
      .filter((f) => !retained.has(f.key))
      .map((f) => cleanup(f.key)),
  );
};
function visible(b) {
  if (!b) return;
  return {
    ...b,
    pages: b.pages.map((p) => ({
      ...p,
      files: p.files.map(({ key, ...f }) => f),
    })),
  };
}
async function destination(path, session = null) {
  check(
    Array.isArray(path) && path.length === 3,
    "Choose a division, subdivision and guide",
  );
  const result = [];
  let parentId = null,
    creating = false;
  for (const [i, item] of path.entries()) {
    check(item && typeof item === "object");
    if (item.id) {
      check(!creating, "Choose a new name under a proposed parent");
      if (i === 2 && item.id === "concrete-footings") {
        check(result[0].code === "03" && result[1].code === "03 30 00");
        result.push({
          id: item.id,
          name: "Plain Concrete (PC) Footings & Raft",
        });
        continue;
      }
      check(typeof item.id === "string" && /^[a-f0-9]{24}$/.test(item.id));
      const node = await Category.findOne({ _id: item.id, parentId }).session(
        session,
      );
      check(
        node,
        "The selected category changed. Check your destination.",
        409,
      );
      result.push({ id: node.id, name: node.name, code: node.code });
      parentId = node._id;
    } else {
      const name = guideName(item.name);
      let slug;
      if (i === 2 && (!creating || session))
        slug = (await proposal(parentId, name, session)).slug;
      else {
        if (!creating || session) {
          const siblings = await Category.find({ parentId })
            .select("name")
            .session(session);
          check(
            !siblings.some(
              (c) =>
                c.name.normalize("NFKC").trim().toLowerCase() ===
                name.toLowerCase(),
            ),
            "This category already exists. Select it from the list.",
            409,
          );
        }
        slug =
          "category-" +
          createHash("sha256")
            .update(String(parentId) + "/" + name.toLowerCase())
            .digest("hex");
      }
      creating = true;
      if (session) {
        const [node] = await Category.create([{ name, parentId, slug }], {
          session,
        });
        parentId = node._id;
        result.push({ id: node.id, name });
      } else result.push({ name });
    }
  }
  return result;
}
function format(html) {
  check(
    typeof html === "string" && html.length <= 40000,
    "Each tab can contain up to 40,000 formatted characters.",
  );
  return sanitize(html, {
    allowedTags: [
      "p",
      "h2",
      "h3",
      "strong",
      "em",
      "s",
      "u",
      "br",
      "ul",
      "ol",
      "li",
      "blockquote",
      "table",
      "tbody",
      "thead",
      "tr",
      "th",
      "td",
      "code",
      "pre",
      "hr",
    ],
    allowedAttributes: {},
  }).trim();
}
async function prepare(req, res) {
  const { mime, size } = req.body;
  check(
    types.includes(mime) &&
      Number.isSafeInteger(size) &&
      size >= 5 &&
      size <= (mime === "application/pdf" ? 25 : 10) * 1024 * 1024,
    "Use PDF up to 25 MB or JPEG, PNG or WebP up to 10 MB.",
  );
  res.json(
    await grid.prepare(
      { user: req.user, params: { scope: "bundle" } },
      size,
      mime,
    ),
  );
}
async function submit(req, res) {
  const { id, version, pages } = req.body;
  const path = await destination(req.body.path);
  const filter = {
    submittedBy: req.user._id,
    deleted: false,
    submissionStatus: { $in: ["pending", "revision_requested", "rejected"] },
    bundle: { $exists: true },
  };
  let old;
  if (id) {
    check(
      typeof id === "string" &&
        /^[a-f0-9]{24}$/.test(id) &&
        Number.isSafeInteger(version),
    );
    Object.assign(filter, { _id: id, __v: version });
    old = await Submission.findOne(filter);
    check(old, "Submission changed. Refresh before editing.", 409);
  }
  check(
    Array.isArray(pages) && pages.length > 0 && pages.length <= 8,
    "Add content to at least one tab.",
  );
  const tabs = [],
    bundle = { path, pages: [] },
    fresh = [],
    used = new Set();
  const scope =
    path[2].id ||
    "proposal-" +
      createHash("sha256")
        .update(JSON.stringify(path).toLowerCase())
        .digest("hex");
  const pendingSlot = req.user._id + "/bundle/" + scope;
  check(
    !(await Submission.exists({
      $or: [
        { pendingSlot },
        {
          scope,
          submittedBy: req.user._id,
          submissionStatus: "pending",
          deleted: false,
          tabs: {
            $in: pages.map((p) => (typeof p?.tab === "string" ? p.tab : "")),
          },
        },
      ],
      ...(old ? { _id: { $ne: old._id } } : {}),
    })),
    "Edit your pending guide instead of submitting it twice.",
    409,
  );
  try {
    for (const p of pages) {
      check(
        p &&
          subdivisionTabs.has(p.tab) &&
          !tabs.includes(p.tab) &&
          Array.isArray(p.files) &&
          p.files.length <= 20,
        "Choose distinct tabs with up to 20 files each.",
      );
      const html = format(p.html),
        files = [];
      check(
        p.files.length ||
          sanitize(html, { allowedTags: [] })
            .replace(/&nbsp;/g, " ")
            .trim(),
        "Each included tab needs text or an attachment.",
      );
      tabs.push(p.tab);
      for (const a of p.files) {
        check(a && types.includes(a.mime));
        let file;
        if (a.token) {
          check(
            typeof a.name === "string" &&
              a.name.length <= 255 &&
              !/[\x00-\x1f/\\]/.test(a.name),
          );
          const stored = await grid.finalize(
            {
              user: req.user,
              params: { scope: "bundle" },
              body: { gridToken: a.token },
            },
            a.mime,
          );
          fresh.push(stored.key);
          file = {
            id: randomUUID(),
            name: a.name,
            key: stored.key,
            mime: a.mime,
            size: stored.size,
          };
        } else file = attachments(old?.bundle).find((f) => f.id === a.id);
        check(
          file && !used.has(file.id),
          "Attachment changed. Reattach the file.",
        );
        used.add(file.id);
        files.push({
          ...file,
          caption: String(a.caption || "").slice(0, 240),
          position: ["left", "center", "right", "wide"].includes(a.position)
            ? a.position
            : "center",
          before: a.before === true,
        });
      }
      bundle.pages.push({ tab: p.tab, html, files });
    }
    const fields = {
      scope,
      tabs,
      bundle,
      pendingSlot,
      title: path[2].name,
      submissionStatus: "pending",
    };
    const saved = old
      ? await Submission.findOneAndUpdate(
          filter,
          {
            $set: fields,
            $inc: { __v: 1 },
            $unset: { reviewedBy: 1, reviewedAt: 1, reviewNote: 1 },
          },
          { new: true },
        )
      : await Submission.create({
          ...fields,
          documentId: randomUUID(),
          submittedBy: req.user._id,
        });
    check(saved, "Submission changed. Refresh before editing.", 409);
    fresh.length = 0;
    await clean(old?.bundle, bundle);
    res.json({ id: saved.id, status: saved.submissionStatus });
  } catch (e) {
    await Promise.all(fresh.map(cleanup));
    if (e.code === 11000)
      throw new AppError("This guide is already pending review.", 409);
    throw e;
  }
}
async function review(original, filter, fields, res) {
  try {
    await Category.db.transaction(async (session) => {
      if (fields.submissionStatus === "approved") {
        const path = await destination(original.bundle.path, session);
        fields.scope = path[2].id;
        fields.bundle = { ...original.bundle, path };
      }
      const saved = await Submission.findOneAndUpdate(
        filter,
        { $set: fields, $inc: { __v: 1 }, $unset: { pendingSlot: 1 } },
        { session },
      );
      check(saved, "Submission changed. Refresh the queue.", 409);
    });
  } catch (e) {
    if (e.code === 11000)
      throw new AppError("Category already exists. Request a revision.", 409);
    throw e;
  }
  res.json({ id: original.id, status: fields.submissionStatus });
}
async function media(req, res) {
  check(/^[a-f0-9]{24}$/.test(req.params.id));
  const row = await Submission.findOne({ _id: req.params.id, deleted: false });
  check(
    row &&
      (row.submissionStatus === "approved" ||
        req.user.role === "admin" ||
        String(row.submittedBy) === String(req.user._id)),
    "Attachment not found",
    404,
  );
  const file = attachments(row.bundle).find((f) => f.id === req.params.file);
  check(file, "Attachment not found", 404);
  return grid.send(res, file.key);
}
module.exports = { submit, prepare, review, media, visible, clean, format };
