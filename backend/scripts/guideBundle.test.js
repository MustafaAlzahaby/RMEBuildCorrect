const { test } = require("node:test");
const assert = require("node:assert/strict");
const bundle = require("../src/services/guideBundle");
const grid = require("../src/services/guideGridFs");
const Category = require("../src/models/Category");
const Submission = require("../src/models/SubdivisionPdf");
test("formatted text retains tables and lists, strips active content and external media", () => {
  const html =
    "<h2>Inspection</h2><ol><li>Check</li></ol><table><tr><td>10</td></tr></table>";
  assert.equal(
    bundle.format(html + '<script>alert(1)</script><img src="remote">'),
    html,
  );
  assert.throws(() => bundle.format("x".repeat(40001)), { statusCode: 400 });
});
test("only matching image and PDF signatures are accepted", () => {
  for (const [hex, mime] of [
    ["ffd8ff", "image/jpeg"],
    ["89504e470d0a1a0a", "image/png"],
    ["524946460000000057454250", "image/webp"],
  ]) {
    const bytes = Buffer.from(hex, "hex");
    assert.ok(grid.validHeader(bytes, mime));
    assert.ok(!grid.validHeader(bytes, "application/pdf"));
    assert.ok(!grid.validHeader(Buffer.from("%PDF-"), mime));
  }
});
test("private guide attachments are unavailable to other readers", async (t) => {
  const row = {
    submittedBy: "owner",
    submissionStatus: "pending",
    bundle: { pages: [{ files: [{ id: "file", key: "private" }] }] },
  };
  t.mock.method(Submission, "findOne", async () => row);
  t.mock.method(grid, "send", async (_res, key) => key);
  const req = {
    params: { id: "a".repeat(24), file: "file" },
    user: { role: "user", _id: "reader" },
  };
  await assert.rejects(bundle.media(req, {}), { statusCode: 404 });
  assert.equal(bundle.visible(row.bundle).pages[0].files[0].key, undefined);
  row.submissionStatus = "approved";
  assert.equal(await bundle.media(req, {}), "private");
});
test("one decision creates the whole path inside the review transaction", async (t) => {
  const session = {},
    nodes = [];
  t.mock.method(Category.db, "transaction", async (run) => run(session));
  t.mock.method(Category, "find", () => ({
    select() {
      return this;
    },
    session() {
      return Object.assign(Promise.resolve([]), { lean: async () => [] });
    },
  }));
  t.mock.method(Category, "findById", () => ({
    session: () => ({ lean: async () => nodes[1] }),
  }));
  t.mock.method(Category, "findOne", () => ({
    session: () => ({ lean: async () => nodes[0] }),
  }));
  t.mock.method(Category, "create", async ([node], opts) => {
    assert.equal(opts.session, session);
    const id = String(nodes.length + 1);
    nodes.push({ ...node, _id: id, id });
    return [nodes.at(-1)];
  });
  t.mock.method(Submission, "findOneAndUpdate", async (_, update, opts) => {
    assert.equal(opts.session, session);
    assert.equal(update.$set.scope, "3");
    return true;
  });
  const path = ["New division", "New section", "New guide"].map((name) => ({
    name,
  }));
  await bundle.review(
    { bundle: { path } },
    {},
    { submissionStatus: "approved" },
    { json() {} },
  );
  assert.deepEqual(
    nodes.map((n) => n.parentId),
    [null, "1", "2"],
  );
});
