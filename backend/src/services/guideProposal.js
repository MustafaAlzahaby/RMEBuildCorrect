const { createHash } = require("node:crypto");
const Category = require("../models/Category");
const { AppError } = require("../utils/AppError");

function guideName(value) {
  const name = typeof value === "string" ? value.normalize("NFKC").trim().replace(/\s+/gu, " ") : "";
  if (!/[\p{L}\p{N}]/u.test(name) || name.length > 120 || /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(name)) {
    throw new AppError("Enter a guide name with a letter or number and up to 120 characters.", 400);
  }
  return name;
}

function key(name) {
  return name.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

async function proposal(parentId, value, session = null) {
  const name = guideName(value);
  const section = await Category.findById(parentId).session(session).lean();
  const division = section?.parentId && await Category.findOne({ _id: section.parentId, parentId: null }).session(session).lean();
  if (!division) throw new AppError("Choose a subdivision for the new guide.", 400);
  const siblings = await Category.find({ parentId }).select("name code").session(session).lean();
  if (division.code === "03" && section.code === "03 30 00") siblings.push({ name: "Plain Concrete (PC) Footings & Raft" });
  const normalized = key(name);
  if (siblings.some(row => key(row.name) === normalized || (row.code && key(row.code + " - " + row.name) === normalized))) {
    throw new AppError("This guide already exists. Select the existing guide instead.", 409);
  }
  const slug = "guide-" + createHash("sha256").update(String(section._id) + "/" + normalized).digest("hex");
  return { name, parentId: section._id, slug };
}

module.exports = { proposal, guideName };
