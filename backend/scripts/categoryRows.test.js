const test = require("node:test");
const assert = require("node:assert/strict");
const { categoryRows } = require("./categoryRows");
const { csiTaxonomy } = require("../src/data/csiTaxonomy");

test("existing categories keep their slugs and follow their parents", () => {
  const rows = categoryRows(csiTaxonomy);
  const seen = new Set();
  for (const row of rows) {
    if (row.parentSlug) assert.ok(seen.has(row.parentSlug));
    seen.add(row.slug);
  }
  assert.equal(rows.find(row => row.slug === "unit-masonry-installation").parentSlug, "04-20-00-unit-masonry");
  assert.equal(rows.find(row => row.slug === "03-30-00-cast-in-place-concrete").parentSlug, "division-03-concrete");
});

test("sibling activities and deeper levels seed deterministically", () => {
  const tree = [{ code: "01", name: "Test", sections: [["01 10", "Section", [
    { name: "Alpha", children: [{ name: "Preparation" }, { name: "Inspection" }] },
    { name: "Beta", children: [{ name: "Inspection" }] },
  ]]] }];
  const rows = categoryRows(tree);
  assert.deepEqual(rows, categoryRows(tree));
  assert.equal(rows.length, 7);
  assert.deepEqual(rows.filter(r => r.name === "Inspection").map(r => r.parentSlug),
    ["01-10-section-alpha", "01-10-section-beta"]);
  assert.throws(() => categoryRows([...tree, ...tree]), /duplicate/);
});
