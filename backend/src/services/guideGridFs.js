const mongoose = require("mongoose");
const { pipeline } = require("node:stream/promises");
const { Readable } = require("node:stream");
const { randomUUID, createHmac } = require("node:crypto");
const jwt = require("jsonwebtoken");
const { env } = require("../config/env");
const { AppError } = require("../utils/AppError");

// Keep each HTTP request below the serverless request size limit.
const partSize = 3 * 1024 * 1024;
const secret = createHmac("sha256", env.JWT_SECRET).update("guide-pdf-parts-v1").digest();
const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: "guidePdfs" });
const parts = () => mongoose.connection.db.collection("guidePdfStaging");
let indexReady;
async function prepare(req, size) {
  indexReady ??= parts().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    .catch(error => { indexReady = undefined; throw error; });
  await indexReady;
  const token = jwt.sign({ upload: randomUUID(), scope: req.params.scope, size }, secret,
    { subject: String(req.user._id), expiresIn: "30m" });
  return { direct: false, partSize, token };
}

function verify(req, token) {
  try {
    return jwt.verify(token, secret, { subject: String(req.user._id), algorithms: ["HS256"] });
  } catch {
    throw new AppError("Invalid or expired PDF upload. Choose the file again.", 400);
  }
}

async function acceptPart(req, res) {
  const { upload, size, exp } = verify(req, req.get("X-Pdf-Upload"));
  const n = Number(req.params.part);
  const data = req.body;
  if (!Number.isSafeInteger(n) || n < 0 || n >= Math.ceil(size / partSize) ||
      !Buffer.isBuffer(data) || data.length !== Math.min(partSize, size - n * partSize) ||
      (n === 0 && data.subarray(0, 5).toString() !== "%PDF-")) {
    throw new AppError("Invalid PDF part", 400);
  }
  await parts().updateOne({ _id: upload + "/" + n }, {
    $setOnInsert: { data, expiresAt: new Date(exp * 1000) },
  }, { upsert: true });
  res.json({ received: n });
}

async function save(source, size) {
  const output = bucket().openUploadStream("guide.pdf", { metadata: { contentType: "application/pdf" } });
  try {
    await pipeline(Readable.from(source), output);
    return { key: "gridfs/" + output.id, size };
  } catch (error) {
    await bucket().delete(output.id).catch(() => {});
    throw error;
  }
}

async function finalize(req) {
  const { upload, size, scope } = verify(req, req.body.gridToken);
  if (scope !== req.params.scope) throw new AppError("Wrong PDF destination", 400);
  async function* consume() {
    for (let n = 0; n < Math.ceil(size / partSize); n++) {
      const row = await parts().findOneAndDelete({ _id: upload + "/" + n }, { includeResultMetadata: false });
      if (!row) throw new AppError("Incomplete PDF upload. Please retry.", 400);
      yield row.data.buffer;
    }
  }
  return save(consume(), size);
}

function fileId(key) {
  return new mongoose.Types.ObjectId(key.slice("gridfs/".length));
}

async function send(res, key, filename) {
  const id = fileId(key);
  const storage = bucket();
  const file = await storage.find({ _id: id }).next();
  if (!file) throw new AppError("PDF not found", 404);
  if (filename) res.attachment(filename);
  else res.set("Content-Disposition", "inline");
  res.set({ "Content-Type": "application/pdf", "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff", "Accept-Ranges": "bytes" });
  const ranges = res.req.range(file.length);
  if (ranges === -1) return res.status(416).set("Content-Range", "bytes */" + file.length).end();
  const range = ranges?.type === "bytes" && ranges.length === 1 && ranges[0];
  const start = range ? range.start : 0;
  const end = range ? range.end + 1 : file.length;
  if (range) res.status(206).set("Content-Range", "bytes " + start + "-" + (end - 1) + "/" + file.length);
  res.set("Content-Length", String(end - start));
  if (res.req.method === "HEAD") return res.end();
  try {
    await pipeline(storage.openDownloadStream(id, { start, end }), res);
  } catch (error) {
    if (!res.destroyed) throw error;
  }
}

module.exports = { prepare, acceptPart, finalize, save, send, remove: key => bucket().delete(fileId(key)), partSize };
