const { createSlug } = require("../src/utils/slug");

// Section tuples keep their original slugs. Descendants use a parent-qualified
// slug unless an existing stable slug is supplied explicitly.
function categoryRows(taxonomy) {
  const rows = [];
  const seen = new Set();
  function visit(node, parentSlug, slug) {
    if (!node.name?.trim() || !slug || seen.has(slug)) {
      throw new Error("Missing name or invalid/duplicate category slug: " + slug);
    }
    seen.add(slug);
    const { name, code = "", description = code ? code + " - " + name : "" } = node;
    rows.push({ name, code, description, slug, parentSlug });
    for (const child of node.children ?? []) {
      visit(child, slug, createSlug(child.slug || [slug, child.code, child.name].filter(Boolean).join(" ")));
    }
  }
  for (const { code, name, sections } of taxonomy) {
    const divisionSlug = createSlug("division " + code + " " + name);
    visit({ name, code, description: "DIVISION " + code + " - " + name }, null, divisionSlug);
    for (const [sectionCode, sectionName, children] of sections) {
      visit({ code: sectionCode, name: sectionName, children }, divisionSlug,
        createSlug(sectionCode + " " + sectionName));
    }
  }
  return rows;
}

module.exports = { categoryRows };
