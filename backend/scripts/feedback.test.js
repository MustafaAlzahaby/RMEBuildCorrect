const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");

test("guide feedback validates comments and enforces reply ownership and like-dependent stars", async (t) => {
  const auth = require("../src/middleware/auth");
  t.mock.method(auth, "verifyToken", (req, res, next) => {
    if (!req.headers.user) return res.sendStatus(401);
    req.user = {
      _id: req.headers.user,
      name: "Reader",
      role: req.headers.user === "admin" ? "admin" : "user",
    };
    next();
  });
  const { Reaction, Comment, Revision } = require("../src/models/GuideFeedback");
  const revisions = new Map();
  t.mock.method(Revision, "findById", (id) => ({
    lean: () => revisions.get(id),
  }));
  t.mock.method(Revision, "updateOne", ({ _id }, { $inc, $set }) => {
    revisions.set(_id, { revision: (revisions.get(_id)?.revision ?? 0) + $inc.revision, ...$set });
  });
  const votes = new Map();
  const comments = [];
  const projected = (rows) => ({
    select() {
      return this;
    },
    lean() {
      return rows;
    },
  });
  t.mock.method(Reaction, "find", (filter) =>
    projected(
      [...votes]
        .filter(([, row]) =>
          Object.entries(filter).every(([key, value]) => row[key] === value),
        )
        .map(([_id]) => ({ _id })),
    ),
  );
  t.mock.method(require("../src/models/User"), "find", (filter) =>
    projected(filter._id.$in.map((_id) => ({ _id, name: "Reader " + _id }))),
  );
  t.mock.method(Comment, "exists", (filter) => !!find(filter));
  t.mock.method(Reaction, "updateOne", async ({ _id, vote }, update) => {
    if (vote !== undefined && votes.get(_id)?.vote !== vote)
      return { matchedCount: 0 };
    votes.set(_id, {
      ...(votes.get(_id) || update.$setOnInsert),
      ...update.$set,
    });
    return { matchedCount: 1 };
  });
  t.mock.method(Reaction, "findById", (id) => ({ lean: () => votes.get(id) }));
  t.mock.method(Reaction, "aggregate", ([{ $match }, group]) => {
    if ($match.scope.$in) {
      const suffix = group.$group.vote.$sum.$cond[0].$eq[1].$concat[1];
      return $match.scope.$in.map((scope) => {
        const rows = [...votes.values()].filter((row) => row.scope === scope);
        return {
          _id: scope,
          likes: rows.filter((r) => r.vote === 1).length,
          dislikes: rows.filter((r) => r.vote === -1).length,
          vote: votes.get(scope + suffix)?.vote ?? 0,
        };
      });
    }
    const rows = [...votes.values()].filter(
      (row) => row.scope === $match.scope,
    );
    return [
      {
        likes: rows.filter((row) => row.vote === 1).length,
        dislikes: rows.filter((row) => row.vote === -1).length,
        stars: rows.filter((row) => row.starred).length,
      },
    ];
  });
  const doc = (row) =>
    row && {
      ...row,
      async populate() {
        this.author = { _id: row.author, name: "Reader" };
      },
      toObject() {
        return { ...row, author: this.author };
      },
    };
  t.mock.method(Comment, "populate", async (rows) => rows);
  t.mock.method(Comment, "create", async (fields) => {
    const row = {
      ...fields,
      _id: String(comments.length + 1).padStart(24, "0"),
    };
    comments.push(row);
    return doc(row);
  });
  const find = (filter) =>
    comments.find(
      (c) =>
        c._id === filter._id &&
        c.scope === filter.scope &&
        !c.deleted &&
        (!filter.author || filter.author === c.author),
    );
  t.mock.method(Comment, "findOne", (filter) => ({
    populate() {
      return this;
    },
    lean: () => find(filter),
  }));
  t.mock.method(Comment, "findOneAndUpdate", async (filter, change) => {
    const row = find(filter);
    if (row) Object.assign(row, change.$set);
    return doc(row);
  });
  t.mock.method(Comment, "updateOne", async (filter, change) => {
    const row = find(filter);
    if (row) Object.assign(row, change.$set);
    return { matchedCount: row ? 1 : 0 };
  });
  t.mock.method(
    Comment,
    "countDocuments",
    ({ scope }) =>
      comments.filter((c) => c.scope === scope && !c.deleted).length,
  );
  t.mock.method(Comment, "find", (query) => ({
    sort() {
      return this;
    },
    limit() {
      return this;
    },
    populate() {
      return this;
    },
    lean() {
      return comments
        .filter(
          (c) =>
            c.scope === query.scope &&
            (query.rootId ? query.rootId.$in.includes(c.rootId) : !c.rootId),
        )
        .map((c) => ({ ...c, author: { _id: c.author, name: "Reader" } }));
    },
  }));
  t.mock.method(require("../src/models/Lesson"), "exists", async () => true);
  const Notification = require("../src/models/FeedbackNotification");
  let notices = [];
  let seq = 0;
  const matches = (row, query) =>
    Object.entries(query).every(([key, value]) => row[key] === value);
  t.mock.method(Notification, "updateOne", async (filter, change) => {
    if (notices.some((row) => matches(row, filter)))
      return { upsertedCount: 0 };
    notices.unshift({
      ...change.$setOnInsert,
      _id: String(++seq).padStart(24, "0"),
      createdAt: new Date(),
    });
    return { upsertedCount: 1 };
  });
  function remove(filter) {
    const before = notices.length;
    notices = notices.filter((row) => !matches(row, filter));
    return { deletedCount: before - notices.length };
  }
  t.mock.method(Notification, "deleteOne", remove);
  t.mock.method(Notification, "deleteMany", remove);
  t.mock.method(Notification, "distinct", (key, query) =>
    notices.filter((row) => matches(row, query)).map((row) => row[key]),
  );
  t.mock.method(
    Notification,
    "countDocuments",
    (query) => notices.filter((row) => matches(row, query)).length,
  );
  t.mock.method(Notification, "updateMany", (query, change) => {
    const rows = notices.filter((row) => matches(row, query));
    rows.forEach((row) => Object.assign(row, change.$set));
    return { modifiedCount: rows.length };
  });
  t.mock.method(Notification, "find", (query) => ({
    sort() {
      return this;
    },
    limit() {
      return this;
    },
    populate() {
      return this;
    },
    lean() {
      return notices
        .filter((row) => matches(row, query))
        .map((row) => ({
          ...row,
          actor: { name: row.actor },
          target: comments.find((c) => c._id === row.target),
        }));
    },
  }));
  const app = express();
  app.use("/notifications", require("../src/routes/notificationRoutes"));
  app.use(express.json(), require("../src/routes/feedbackRoutes"));
  app.use((err, req, res, next) =>
    res.status(err.statusCode || 500).json({ error: err.message }),
  );
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await require("node:events").once(server, "listening");

  let expectedRevision = 0;
  async function call(
    path,
    body,
    user = "A",
    status = 200,
    scope = "concrete-footings",
    method,
  ) {
    const res = await fetch(
      "http://127.0.0.1:" + server.address().port + "/" + scope + path,
      {
        method:
          method ?? (body ? (path === "/comments" ? "POST" : "PUT") : "GET"),
        headers: { "content-type": "application/json", user },
        body: JSON.stringify(body),
      },
    );
    assert.equal(res.status, status);
    if (status < 300 && (body || method === "DELETE")) {
      expectedRevision++;
      for (const viewer of ["B", "admin"]) {
        const marker = await call("/revision", undefined, viewer);
        assert.equal(marker.revision, expectedRevision);
      }
      const [reader, admin] = await Promise.all([readerEvent(), adminEvent()]);
      const catchup = await call("/revision?since=" + (expectedRevision - 1), undefined, "B");
      const { type, ...payload } = reader;
      assert.deepEqual(catchup.update, payload);
      assert.deepEqual(admin, reader);
      assert.equal(
        reader.kind,
        path.endsWith("/reaction")
          ? "counts"
          : method === "DELETE"
            ? "delete"
            : method === "PATCH"
              ? "edit"
              : "create",
      );
      if (reader.kind === "counts") {
        assert.deepEqual(Object.keys(reader.counts).sort(), [
          "dislikes",
          "likes",
          "stars",
        ]);
        assert.equal(
          reader.id,
          path.startsWith("/comments/") ? path.split("/")[2] : null,
        );
      }
      if (reader.comment) {
        assert.equal(reader.comment.text, body.text.trim());
        assert.equal("canEdit" in reader.comment, false);
      }
    }
    if (status < 300 && status !== 204) return res.json();
  }

  async function listen(user, channel = "concrete-footings") {
    const controller = new AbortController();
    t.after(() => controller.abort());
    const response = await fetch(
      "http://127.0.0.1:" + server.address().port + "/" + channel + "/events",
      { headers: { user }, signal: controller.signal },
    );
    assert.match(response.headers.get("content-type"), /text\/event-stream/);
    const reader = response.body.getReader();
    async function expectEvent(pattern) {
      const timeout = setTimeout(() => controller.abort(), 2000);
      try {
        const value = new TextDecoder().decode((await reader.read()).value);
        assert.match(value, pattern);
        if (value.startsWith("data: {")) return JSON.parse(value.slice(6));
      } finally {
        clearTimeout(timeout);
      }
    }
    await expectEvent(/data: ready/);
    return () => expectEvent(/data: (changed|\{"type":"changed")/);
  }
  const readerEvent = await listen("B");
  const adminEvent = await listen("admin");
  const vote = (value, user) => call("/reaction", { vote: value }, user);
  await call("", undefined, "", 401);
  await call("/reaction", { starred: true }, "A", 409);
  await vote(1);
  await call("/reactors?kind=like", undefined, "B", 403);
  const names = async (path) => (await call(path, undefined, "admin")).names;
  assert.deepEqual(await names("/reactors?kind=like"), ["Reader A"]);
  assert.deepEqual(await names("/reactors?kind=dislike"), []);
  assert.equal((await vote(1)).likes, 1);
  await call("/reaction", { starred: true });
  assert.deepEqual(await names("/reactors?kind=star"), ["Reader A"]);
  assert.equal((await vote(0)).stars, 0);
  await vote(1);
  await call("/reaction", { starred: true });
  assert.deepEqual(await vote(-1), {
    likes: 0,
    dislikes: 1,
    stars: 0,
    vote: -1,
    starred: false,
  });
  await call("/reaction", { starred: true }, "A", 409);
  await call("/reaction", { vote: -1, starred: true }, "A", 400);
  assert.deepEqual(await names("/reactors?kind=star"), []);
  assert.deepEqual(await names("/reactors?kind=dislike"), ["Reader A"]);
  assert.equal((await vote(1, "B")).dislikes, 1);
  assert.equal((await vote(0)).dislikes, 0);
  assert.equal((await call("/reaction", { starred: false })).stars, 0);
  await call("/reaction", { vote: 2 }, "A", 400);
  await call("/comments", { text: " " }, "A", 400);
  await call("/comments", { text: "x".repeat(2001) }, "A", 400);
  assert.equal(
    (await call("/comments", { text: "  Test  " }, "A", 201)).text,
    "Test",
  );
  assert.equal((await call("", undefined, "B")).total, 1);
  const root = (await call("")).comments[0];
  const inboxEvent = await listen("A", "notifications");
  const inbox = (user) => call("", undefined, user, 200, "notifications");
  const mark = (user, id) =>
    call("/" + id + "/read", undefined, user, 204, "notifications", "PUT");
  const reply = await call(
    "/comments",
    { text: "Reply", parentId: root.id },
    "B",
    201,
  );
  assert.equal(reply.rootId, root.id);
  await inboxEvent();
  const first = await inbox("A");
  assert.equal(first.unread, 1);
  assert.equal(first.items[0].comment, reply.id);
  assert.equal(first.items[0].kind, "reply");
  assert.equal((await inbox("B")).unread, 0);
  await mark("B", first.items[0].id);
  assert.equal((await inbox("A")).unread, 1);
  await mark("A", first.items[0].id);
  await inboxEvent();
  assert.equal((await inbox("A")).unread, 0);
  const commentVote = (id, vote, user, status = 200, scope) =>
    call("/comments/" + id + "/reaction", { vote }, user, status, scope);
  assert.equal((await commentVote(root.id, 1, "B")).likes, 1);
  assert.equal((await commentVote(root.id, 1, "B")).likes, 1);
  await inboxEvent();
  const liked = await inbox("A");
  assert.equal(liked.unread, 1);
  assert.equal(liked.items[0].comment, root.id);
  assert.equal(liked.items[0].kind, "like");
  await mark("A", "all");
  assert.equal((await inbox("A")).unread, 0);
  await commentVote(root.id, 1, "A");
  assert.equal((await inbox("A")).items.length, 2);
  await commentVote(root.id, 0, "A");
  assert.equal((await commentVote(reply.id, -1, "A")).dislikes, 1);
  const rootNames = "/comments/" + root.id + "/reactors?kind=like";
  assert.deepEqual(await names(rootNames), ["Reader B"]);
  assert.deepEqual(
    await names("/comments/" + reply.id + "/reactors?kind=dislike"),
    ["Reader A"],
  );
  await call(rootNames, undefined, "A", 403);
  await call(
    "/comments/" + root.id + "/reactors?kind=star",
    undefined,
    "admin",
    400,
  );
  await commentVote(reply.id, 2, "A", 400);
  await commentVote(reply.id, 1, "A", 404, "lesson-" + "a".repeat(24));
  const feed = await call("", undefined, "B");
  assert.equal(feed.comments[0].reactions.vote, 1);
  assert.equal(feed.comments[1].reactions.vote, 0);
  assert.equal(feed.comments[1].reactions.dislikes, 1);
  assert.equal((await commentVote(root.id, -1, "B")).likes, 0);
  assert.equal((await commentVote(root.id, 0, "B")).dislikes, 0);
  assert.equal((await inbox("A")).items.length, 1);
  const nested = await call(
    "/comments",
    { text: "Reply again", parentId: reply.id },
    "A",
    201,
  );
  assert.equal(nested.rootId, root.id);
  assert.equal(nested.parentId, reply.id);
  const newer = Array.from({ length: 21 }, (_, index) => ({
    _id: String(100 + index).padStart(24, "0"),
    scope: "concrete-footings",
    author: "A",
    text: "Newer thread",
  }));
  comments.unshift(...newer);
  assert.ok(!(await call("")).comments.some((c) => c.id === nested.id));
  const focused = await call("?focus=" + nested.id);
  assert.ok(focused.comments.some((c) => c.id === nested.id));
  assert.ok(focused.comments.some((c) => c.id === root.id));
  assert.equal(focused.next, newer[19]._id);
  comments.splice(0, newer.length);
  assert.equal((await inbox("B")).items[0].comment, nested.id);
  await call(
    "/comments",
    { text: "Wrong scope", parentId: root.id },
    "B",
    404,
    "lesson-" + "a".repeat(24),
  );
  const change = (id, user, status, method) =>
    call(
      "/comments/" + id,
      method === "PATCH" ? { text: "Updated" } : undefined,
      user,
      status,
      undefined,
      method,
    );
  await change(root.id, "B", 403, "PATCH");
  const moderated = await change(root.id, "admin", 200, "PATCH");
  assert.equal(moderated.editedByAdmin, true);
  assert.equal(moderated.author, "Reader");
  const beforeAdmin = await call("");
  await call("/reaction", { vote: 0 }, "admin", 403);
  await call("/reaction", { vote: 1 }, "admin", 403);
  await commentVote(reply.id, 0, "admin", 403);
  await commentVote(reply.id, -1, "admin", 403);
  const afterAdmin = await call("");
  assert.deepEqual(afterAdmin.reactions, beforeAdmin.reactions);
  assert.deepEqual(
    afterAdmin.comments[1].reactions,
    beforeAdmin.comments[1].reactions,
  );
  await change(root.id, "B", 403, "DELETE");
  assert.equal((await change(root.id, "A", 200, "PATCH")).text, "Updated");
  await change(root.id, "A", 204, "DELETE");
  await commentVote(root.id, 1, "B", 404);
  await call(rootNames, undefined, "admin", 404);
  let result = await call("", undefined, "admin");
  assert.equal(result.total, 2);
  assert.equal(result.comments[0].text, "");
  assert.equal(result.comments[1].canDelete, true);
  assert.equal(result.comments[1].canEdit, true);
  await change(reply.id, "admin", 204, "DELETE");
  assert.equal((await inbox("A")).items.length, 0);
  await call("/comments", { text: "Missing", parentId: reply.id }, "A", 404);
  assert.equal((await call("")).total, 1);
  const other = await call("", undefined, "A", 200, "lesson-" + "a".repeat(24));
  assert.equal(other.total, 0);
  assert.equal(other.reactions.likes, 0);
});
