
const express=require("express"), t={mock:{method:(obj,name,fn)=>{obj[name]=fn}}};
  const auth = require("../src/middleware/auth");
  t.mock.method(auth, "verifyToken", (req, res, next) => {
    if (!req.headers.user) return res.sendStatus(401);
    req.user = {
      _id: req.headers.user,
      name: "Test reader",
      role: req.headers.user === "admin" ? "admin" : "user",
    };
    next();
  });
  const { Reaction, Comment, Revision } = require("../src/models/GuideFeedback");
  const revisions = new Map();
  t.mock.method(Revision, "findById", (id) => ({
    lean: () => ({ revision: revisions.get(id) ?? 0 }),
  }));
  t.mock.method(Revision, "updateOne", ({ _id }, { $inc }) => {
    revisions.set(_id, (revisions.get(_id) ?? 0) + $inc.revision);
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
        this.author = { _id: row.author, name: "Test reader" };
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
        .map((c) => ({ ...c, author: { _id: c.author, name: "Test reader" } }));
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

const app=express();
const actors={43861:"admin",43862:"A",43863:"B"};
app.use((req,res,next)=>{
  req.headers.user=actors[req.socket.localPort];
  if(req.url.includes("feedback") || req.url.startsWith("/library")) console.log(Date.now(),req.headers.user,req.method,req.url);
  next();
});
app.use(express.json());
app.get("/api/feedback/:scope/events",(req,res,next)=>{
 if(req.headers.user!=="B")return next();
 res.type("text/event-stream").write("data: ready\n\n");
});
app.get("/api/auth/me",(req,res)=>{const id=req.headers.user;res.json({user:{id,name:id==="admin"?"Admin QA":"Reader"+id+" QA",role:id==="admin"?"admin":"user",email:id+"@example.test",verified:true,active:true}})});
app.use("/api/notifications", require("../src/routes/notificationRoutes"));
app.use("/api/feedback",require("../src/routes/feedbackRoutes"));
app.use("/api",(req,res)=>res.json({documents:[],history:[],categories:[],lessons:[],submissions:[],count:0}));
app.use(express.static(".feedback-preview"));
app.get("*",(req,res)=>res.sendFile(require("path").resolve(".feedback-preview/index.html")));
Object.keys(actors).forEach(port=>app.listen(Number(port),"127.0.0.1",()=>console.log("Test guide: http://127.0.0.1:"+port+"/library/concrete-footings")));
setTimeout(()=>process.exit(),1800000);
