const Category = require("../models/Category");
const Lesson = require("../models/Lesson");
const SubdivisionPdf = require("../models/SubdivisionPdf");
const { AppError } = require("../utils/AppError");
const { asyncHandler } = require("../utils/asyncHandler");
const { createSlug } = require("../utils/slug");
const { signLessonAssets } = require("../services/s3Service");
const { publishedPdfFilter } = require("../services/subdivisionUploads");

const listCategories = asyncHandler(async (_req, res) => {
  const [categories, counts, publishedScopes] = await Promise.all([
    Category.find().sort({ code: 1, name: 1 }),
    Lesson.aggregate([
      { $group: { _id: "$categoryId", lessonCount: { $sum: 1 } } },
    ]),
    SubdivisionPdf.distinct("scope", { deleted: false, ...publishedPdfFilter }),
  ]);

  const countsByCategory = new Map(
    counts.map((item) => [item._id.toString(), item.lessonCount]),
  );

  const serialized = categories.map((category) => category.toJSON());
  const byId = new Map(serialized.map((category) => [category.id, category]));
  // A subdivision workspace counts once regardless of how many tabs or files it contains.
  for (const scope of publishedScopes) {
    const category = byId.get(scope);
    if (category?.parentId) countsByCategory.set(scope, (countsByCategory.get(scope) ?? 0) + 1);
  }
  const concrete = serialized.find(({ parentId, code }) => !parentId && code === "03");
  const footingParent = concrete && serialized.find(({ parentId, code }) =>
    parentId === concrete.id && code === "03 30 00",
  );
  if (footingParent) {
    countsByCategory.set(footingParent.id, (countsByCategory.get(footingParent.id) ?? 0) + 1);
  }

  const totals = new Map();
  for (const [id, count] of countsByCategory) {
    const seen = new Set();
    for (let category = byId.get(id); category && !seen.has(category.id); category = byId.get(category.parentId)) {
      seen.add(category.id);
      totals.set(category.id, (totals.get(category.id) ?? 0) + count);
    }
  }

  res.set("Cache-Control", "no-store");
  res.json({
    categories: serialized.map((category) => ({ ...category, lessonCount: totals.get(category.id) ?? 0 })),
  });
});

const getCategory = asyncHandler(async (req, res) => {
  const category = await Category.findOne({ slug: req.params.slug });

  if (!category) {
    throw new AppError("Category not found", 404);
  }

  const lessons = await Lesson.find({ categoryId: category._id }).sort({ createdAt: -1 });
  const signedLessons = await Promise.all(lessons.map((lesson) => signLessonAssets(lesson)));

  res.json({
    category: {
      ...category.toJSON(),
      lessonCount: lessons.length,
    },
    lessons: signedLessons,
  });
});

async function validateParent(parentId, categoryId) {
  const seen = new Set(categoryId ? [String(categoryId).toLowerCase()] : []);
  while (parentId) {
    const id = String(parentId).toLowerCase();
    if (seen.has(id)) throw new AppError("A category cannot be its own ancestor", 400);
    seen.add(id);
    const parent = await Category.findById(id).select("parentId").lean();
    if (!parent) throw new AppError("Parent category not found", 400);
    parentId = parent.parentId;
  }
}

const createCategory = asyncHandler(async (req, res) => {
  await validateParent(req.body.parentId);
  const slug = req.body.slug ? createSlug(req.body.slug) : createSlug(req.body.name);
  const category = await Category.create({
    name: req.body.name,
    slug,
    code: req.body.code,
    parentId: req.body.parentId || null,
    description: req.body.description,
    thumbnailUrl: req.body.thumbnailUrl,
  });

  res.status(201).json({ category });
});

const updateCategory = asyncHandler(async (req, res) => {
  const patch = { ...req.body };

  if (patch.slug) {
    patch.slug = createSlug(patch.slug);
  }

  if (patch.parentId === "" || patch.parentId === "none") {
    patch.parentId = null;
  }

  await validateParent(patch.parentId, req.params.id);
  const category = await Category.findByIdAndUpdate(req.params.id, patch, {
    new: true,
    runValidators: true,
  });

  if (!category) {
    throw new AppError("Category not found", 404);
  }

  res.json({ category });
});

const deleteCategory = asyncHandler(async (req, res) => {
  const hasLessons = await Lesson.exists({ categoryId: req.params.id });
  if (hasLessons) {
    throw new AppError("Cannot delete a category that still has guides", 409);
  }

  if (await SubdivisionPdf.exists({ scope: req.params.id, deleted: false, submissionStatus: { $nin: ["revision_requested", "rejected", "withdrawn"] } })) {
    throw new AppError("Cannot delete a subdivision that still has PDFs", 409);
  }

  const hasChildren = await Category.exists({ parentId: req.params.id });
  if (hasChildren) {
    throw new AppError("Cannot delete a division that still has sections", 409);
  }

  const category = await Category.findByIdAndDelete(req.params.id);
  if (!category) {
    throw new AppError("Category not found", 404);
  }

  res.status(204).send();
});

module.exports = {
  createCategory,
  deleteCategory,
  getCategory,
  listCategories,
  updateCategory,
};
