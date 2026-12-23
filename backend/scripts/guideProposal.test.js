const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const Category = require("../src/models/Category");
const Pdf = require("../src/models/SubdivisionPdf");
const { guideName } = require("../src/services/guideProposal");

test("guide names support Arabic and normalize whitespace", () => {
  assert.equal(guideName("  صب   الخرسانة  "), "صب الخرسانة");
  for (const value of ["   ", "!!!", "x".repeat(121), null, ["Title"]]) {
    assert.throws(() => guideName(value), { statusCode: 400 });
  }
});

test("a new guide is private until admin approval publishes its first tab", async t => {
  const section = "a".repeat(24), id = "b".repeat(24), guide = "c".repeat(24);
  const auth = require("../src/middleware/auth");
  t.mock.method(auth, "verifyToken", (req, res, next) => {
    req.user = { _id: "reader", role: req.headers.role };
    next();
  });
  const query = value => ({
    session() { return this; }, select() { return this; }, lean: async () => value,
  });
  const siblings = [{ name: "Existing guide" }];
  t.mock.method(Category, "exists", async () => true);
  t.mock.method(Category, "findById", () => query({ _id: section, parentId: "division", code: "03 30 00" }));
  t.mock.method(Category, "findOne", () => query({ code: "03" }));
  t.mock.method(Category, "find", () => query([...siblings]));
  const session = {};
  t.mock.method(Category.db, "transaction", fn => fn(session));
  t.mock.method(Category, "create", async ([data], options) => {
    assert.equal(options.session, session);
    siblings.push(data);
    return [{ id: guide }];
  });
  let row;
  t.mock.method(Pdf, "init", async () => {});
  t.mock.method(Pdf, "create", async data => (row = { ...data, _id: id, __v: 0 }));
  t.mock.method(Pdf, "findOne", async () => row);
  t.mock.method(Pdf, "findOneAndUpdate", async (filter, changes, options) => {
    assert.equal(filter.__v, row.__v);
    if (changes.$set.submissionStatus === "approved") assert.equal(options.session, session);
    Object.assign(row, changes.$set);
    for (const field of Object.keys(changes.$unset)) delete row[field];
    row.__v++;
    return row;
  });
  const app = express();
  app.use(express.json(), require("../src/routes/submissionRoutes"));
  app.use((err, req, res, next) => res.status(err.statusCode || 500).json({ message: err.message }));
  const server = app.listen(0, "127.0.0.1");
  await require("node:events").once(server, "listening");
  t.after(() => server.close());
  async function send(role, method, path, body, expected) {
    const res = await fetch("http://127.0.0.1:" + server.address().port + path, {
      method, headers: { role, "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    assert.equal(res.status, expected, await res.text());
  }
  const path = "/scope/" + section;
  const data = { proposedGuide: "Pile caps", content: "Notes", tabs: ["Overview"] };
  await send("user", "POST", path, data, 403);
  await send("contributor", "POST", path, { ...data, proposedGuide: " Existing   GUIDE " }, 409);
  await send("contributor", "POST", path, { ...data, proposedGuide: "Plain Concrete (PC) Footings & Raft" }, 409);
  await send("contributor", "POST", path, data, 201);
  assert.equal(row.scope, section);
  assert.equal(row.proposedGuide, "Pile caps");
  const review = "/" + id + "/review";
  await send("contributor", "PATCH", review, { decision: "approved", version: 0 }, 403);
  await send("admin", "PATCH", review, { decision: "revision_requested", version: 0, note: "Rename" }, 200);
  await send("contributor", "PUT", path + "/" + id, { ...data, proposedGuide: "New guide", version: 1 }, 200);
  assert.equal(siblings.length, 1);
  await send("admin", "PATCH", review, { decision: "approved", version: 2 }, 200);
  assert.equal(siblings[1].name, "New guide");
  assert.equal(siblings[1].parentId, section);
  assert.equal(row.scope, guide);
  assert.equal(row.submissionStatus, "approved");
  assert.equal(row.proposedGuide, undefined);
});
