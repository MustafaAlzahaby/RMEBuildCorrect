const mongoose = require("mongoose");
const { env } = require("../src/config/env");
const { csiTaxonomy } = require("../src/data/csiTaxonomy");
const Category = require("../src/models/Category");
const Lesson = require("../src/models/Lesson");
const { categoryRows } = require("./categoryRows");
const SubdivisionPdf = require("../src/models/SubdivisionPdf");

const LEGACY_SLUGS = [
  "site-safety-hse",
  "surveying-setting-out",
  "earthworks-excavation",
  "concrete-formwork",
  "reinforcement-works",
  "masonry-plastering",
  "structural-steel",
  "mep-services",
  "finishes-fit-out",
  "qa-qc-inspections",
  "lifting-heavy-equipment",
];

async function ensureUnitMasonryTestGuide() {
  const division = await Category.findOne({ code: "04", parentId: null }).select("_id");
  const section = division && await Category.findOne({
    code: "04 20 00", parentId: division._id,
  }).select("_id");
  if (!section) throw new Error("Unit Masonry is missing. Seed the CSI categories first.");

  const slug = "unit-masonry-installation";
  await Category.findOneAndUpdate(
    { slug, parentId: section._id },
    { $setOnInsert: { slug, parentId: section._id, name: "Unit Masonry Installation" } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  );
  return slug;
}

async function seedCategories() {
  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });

  if (process.argv.includes("--unit-masonry-test-only")) {
    await ensureUnitMasonryTestGuide();
    console.log("Unit Masonry → Unit Masonry Installation is ready.");
    await mongoose.disconnect();
    return;
  }

  const ids = new Map();
  for (const { parentSlug, ...fields } of categoryRows(csiTaxonomy)) {
    const parentId = parentSlug ? ids.get(parentSlug) : null;
    const category = await Category.findOneAndUpdate(
      { slug: fields.slug, parentId },
      { $set: { ...fields, parentId } },
      { upsert: true, new: true, runValidators: true },
    );
    ids.set(fields.slug, category._id);
  }

  // Preserve custom branches and uploaded documents on subsequent seed runs.
  const stale = await Category.find({ slug: { $in: LEGACY_SLUGS } });
  for (const category of stale) {
    if (ids.has(category.slug)) continue;

    const hasLessons = await Lesson.exists({ categoryId: category._id });
    const hasChildren = await Category.exists({ parentId: category._id });
    if (hasLessons || hasChildren || await SubdivisionPdf.exists({ scope: String(category._id) })) continue;

    await Category.deleteOne({ _id: category._id });
  }

  console.log(`CSI categories ready: ${ids.size}`);
  await mongoose.disconnect();
}

seedCategories().catch(async (error) => {
  console.error(error.message);
  await mongoose.disconnect();
  process.exit(1);
});
