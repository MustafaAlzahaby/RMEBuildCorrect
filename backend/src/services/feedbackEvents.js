const Notification = require("../models/FeedbackNotification");
const { Comment, Revision } = require("../models/GuideFeedback");

// Each process shares one database listener across all open guide feeds.
// Local writes are also delivered directly, including on standalone MongoDB.
const feeds = new Map();
let watcher;
let retry;
function publish(scope, update) {
  const message = update
    ? JSON.stringify({ type: "changed", ...update })
    : "changed";
  for (const res of feeds.get(scope) || []) {
    if (!res.destroyed) res.write("data: " + message + "\n\n");
  }
}

function watchDatabase() {
  const db = Comment.db.db;
  if (!db || watcher || retry || !feeds.size) return;
  const collections = [
    Revision.collection.name,
    Notification.collection.name,
  ];
  const stream = db.watch(
    [
      {
        $match: {
          "ns.coll": { $in: collections },
          operationType: { $in: ["insert", "update", "replace"] },
        },
      },
      { $project: { "fullDocument._id": 1, "fullDocument.update": 1, "fullDocument.recipient": 1 } },
    ],
    { fullDocument: "updateLookup" },
  );
  watcher = stream;
  stream.on("change", (event) => {
    if (event.fullDocument?.recipient)
      publish("inbox:" + event.fullDocument.recipient);
    // Forward the same public payload to listeners on other serverless instances.
    const row = event.fullDocument;
    if (row?.update) publish(row._id, row.update);
  });
  function reconnect() {
    if (watcher !== stream) return;
    watcher = undefined;
    stream.close().catch(() => {});
    retry = setTimeout(() => {
      retry = undefined;
      watchDatabase();
    }, 30000);
    retry.unref();
  }
  stream.on("error", reconnect);
  stream.on("close", reconnect);
}

function subscribe(req, res, channel) {
  const scope = typeof channel === "string" ? channel : req.params.scope;
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "private, no-cache, no-transform",
    "X-Accel-Buffering": "no",
  });
  const listeners = feeds.get(scope) || new Set();
  listeners.add(res);
  feeds.set(scope, listeners);
  const heartbeat = setInterval(() => res.write(": keepalive\n\n"), 15000);
  res.once("close", () => {
    clearInterval(heartbeat);
    listeners.delete(res);
    if (!listeners.size) feeds.delete(scope);
    if (!feeds.size && watcher) {
      const stream = watcher;
      watcher = undefined;
      stream.close().catch(() => {});
    }
  });
  res.write("retry: 2000\n\ndata: ready\n\n");
  watchDatabase();
}

module.exports = { publish, subscribe };
