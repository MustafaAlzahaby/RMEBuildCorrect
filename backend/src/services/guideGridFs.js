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
async function prepare(req, size, mime = 'application/pdf') {
  indexReady ??= parts().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    .catch(error => { indexReady = undefined; throw error; });
  await indexReady;
  const token = jwt.sign({ upload: randomUUID(), mime, scope: req.params.scope, size }, secret,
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

function validHeader(data, mime = "application/pdf") {
  if (mime === "image/png") return data.subarray(0,8).toString("hex") === "89504e470d0a1a0a";
  if (mime === "image/jpeg") return data.subarray(0,3).toString("hex") === "ffd8ff";
  if (mime === "image/webp") return data.toString("ascii",0,4) === "RIFF" && data.toString("ascii",8,12) === "WEBP";
  return mime === "application/pdf" && data.subarray(0,5).toString() === "%PDF-";
}

async function acceptPart(req, res) {
  const { upload, size, exp, mime } = verify(req, req.get("X-Pdf-Upload"));
  const n = Number(req.params.part);
  const data = req.body;
  if (!Number.isSafeInteger(n) || n < 0 || n >= Math.ceil(size / partSize) ||
      !Buffer.isBuffer(data) || data.length !== Math.min(partSize, size - n * partSize) ||
      (n === 0 && !validHeader(data, mime))) {
    throw new AppError("Invalid file format or upload part", 400);
  }
  await parts().updateOne({ _id: upload + "/" + n }, {
    $setOnInsert: { data, expiresAt: new Date(exp * 1000) },
  }, { upsert: true });
  res.json({ received: n });
}

async function save(source, size, mime = 'application/pdf') {
  const output = bucket().openUploadStream(mime === "application/pdf" ? "guide.pdf" : "guide-image", { metadata: { contentType: mime } });
  try {
    await pipeline(Readable.from(source), output);
    return { key: "gridfs/" + output.id, size };
  } catch (error) {
    await bucket().delete(output.id).catch(() => {});
    throw error;
  }
}

async function finalize(req, expected = 'application/pdf') {
  const { upload, size, scope, mime = 'application/pdf' } = verify(req, req.body.gridToken);
  if (mime !== expected || scope !== req.params.scope) throw new AppError("Wrong PDF destination", 400);
  async function* consume() {
    for (let n = 0; n < Math.ceil(size / partSize); n++) {
      const row = await parts().findOneAndDelete({ _id: upload + "/" + n }, { includeResultMetadata: false });
      if (!row) throw new AppError("Incomplete PDF upload. Please retry.", 400);
      yield row.data.buffer;
    }
  }
  return save(consume(), size, mime);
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
  res.set({ "Content-Type": file.metadata?.contentType || "application/pdf", "Cache-Control": "private, no-store",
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

module.exports = { validHeader, prepare, acceptPart, finalize, save, send, remove: key => bucket().delete(fileId(key)), partSize };
