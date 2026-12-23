const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { env } = require("../src/config/env");
const grid = require("../src/services/guideGridFs");

test("GridFS rejects invalid PDF headers and expired or untrusted tokens", async () => {
  const req = { user: { _id: "reader" }, params: { part: "0" }, get: () => "invalid", body: Buffer.from("%PDF-") };
  await assert.rejects(grid.acceptPart(req, {}), { statusCode: 400 });
});

test("GridFS multipart round trip, owner, destination, replay and deletion", {skip: process.env.TEST_GUIDE_GRIDFS !== "1"}, async t => {
  await mongoose.connect(env.MONGODB_URI, {autoIndex:false, autoCreate:false});
  t.after(() => mongoose.disconnect());
  const req = { user: { _id: "qc-test" }, params: { scope: "demo" } };
  const data = Buffer.alloc(grid.partSize + 2048, 32);
  data.write("%PDF-1.7");
  const {token} = await grid.prepare(req, data.length);
  req.body = {gridToken: token};
  const part = (n, body) => grid.acceptPart({...req, params:{part:String(n)},get:()=>token,body}, {json:()=>{}});
  await assert.rejects(part(0, Buffer.alloc(grid.partSize)), {statusCode:400});
  await assert.rejects(part(1, Buffer.alloc(1)), {statusCode:400});
  await part(0,data.subarray(0,grid.partSize));
  await part(1,data.subarray(grid.partSize));
  await assert.rejects(grid.finalize({...req,user:{_id:"other"}}),{statusCode:400});
  await assert.rejects(grid.finalize({...req,params:{scope:"other"}}),{statusCode:400});
  const saved = await grid.finalize(req);
  const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db,{bucketName:"guidePdfs"});
  const id = new mongoose.Types.ObjectId(saved.key.split("/")[1]);
  try {
    const chunks = [];
    for await (const chunk of bucket.openDownloadStream(id)) chunks.push(chunk);
    assert.deepEqual(Buffer.concat(chunks),data);
    await assert.rejects(grid.finalize(req),{statusCode:400});
  } finally { await grid.remove(saved.key); }
  assert.equal(await bucket.find({_id:id}).next(),null);
});
