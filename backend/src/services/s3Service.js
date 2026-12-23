const grid = require("./guideGridFs");
const { CopyObjectCommand, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");
const crypto = require("crypto");
const fs = require("fs/promises");
const path = require("path");
const { Readable } = require("stream");
const { env } = require("../config/env");
const { getS3Client, getS3UploadSigner } = require("../config/s3");
const { AppError } = require("../utils/AppError");

const localUploadRoot = path.resolve(__dirname, "../../uploads");
const privateUploadRoot = path.resolve(__dirname, "../../uploads-private");

function localAsset(key) {
  if (key.startsWith("local-private/")) {
    return { root: privateUploadRoot, file: key.slice("local-private/".length) };
  }
  if (key.startsWith("local/")) {
    return { root: localUploadRoot, file: key.slice("local/".length) };
  }
}

function isS3Configured() {
  return Boolean(
    env.AWS_REGION &&
      env.AWS_ACCESS_KEY_ID &&
      env.AWS_SECRET_ACCESS_KEY &&
      env.AWS_S3_BUCKET &&
      env.AWS_ACCESS_KEY_ID !== "replace-me" &&
      env.AWS_SECRET_ACCESS_KEY !== "replace-me" &&
      env.AWS_S3_BUCKET !== "replace-me",
  );
}

function extensionFor(file) {
  const originalExtension = path.extname(file.originalname || "");
  return originalExtension || "";
}

function buildObjectKey(folder, file) {
  const id = crypto.randomUUID();
  return `${folder}/${Date.now()}-${id}${extensionFor(file)}`;
}

async function uploadFile(file, folder) {
  const key = buildObjectKey(folder, file);

  if (env.FILE_STORAGE === "local") {
    const isPrivate = folder === "submission-pdfs";
    const root = isPrivate ? privateUploadRoot : localUploadRoot;
    const localPath = path.resolve(root, key);
    if (!localPath.startsWith(`${root}${path.sep}`)) {
      throw new AppError("Invalid upload path", 400);
    }

    await fs.mkdir(path.dirname(localPath), { recursive: true });
    await fs.writeFile(localPath, file.buffer);
    return `${isPrivate ? "local-private" : "local"}/${key.replaceAll("\\", "/")}`;
  }

  if (!isS3Configured()) {
    throw new AppError("File uploads are not configured yet. Add AWS S3 settings before uploading files.", 503);
  }

  await getS3Client().send(
    new PutObjectCommand({
      Bucket: env.AWS_S3_BUCKET,
      Key: key,
      Body: Readable.from(file.buffer),
      ContentType: file.mimetype,
    }),
  );

  return key;
}

async function getPresignedUrl(key, responseContentDisposition) {
  if (!key) {
    return "";
  }

  if (key.startsWith("local/")) {
    const relativePath = key
      .slice("local/".length)
      .split("/")
      .map(encodeURIComponent)
      .join("/");
    return `${env.API_BASE_URL.replace(/\/$/, "")}/uploads/${relativePath}`;
  }

  if (!isS3Configured()) {
    throw new AppError("File downloads are unavailable until S3 is configured", 503);
  }

  const command = new GetObjectCommand({
    Bucket: env.AWS_S3_BUCKET,
    Key: key,
    ResponseContentDisposition: responseContentDisposition,
  });

  return getSignedUrl(getS3Client(), command, {
    expiresIn: env.S3_SIGNED_URL_EXPIRES_SECONDS,
  });
}

async function sendPdfDownload(res, key, filename = "guide.pdf") {
  if (key.startsWith("gridfs/")) return grid.send(res, key, filename);
  const local = localAsset(key);
  if (local) {
    return res.download(local.file, filename, { root: local.root });
  }

  const encoded = encodeURIComponent(filename).replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16)}`);
  const url = await getPresignedUrl(key, `attachment; filename="guide.pdf"; filename*=UTF-8''${encoded}`);
  return res.redirect(url);
}

async function signLessonAssets(lesson) {
  const data = typeof lesson.toJSON === "function" ? lesson.toJSON() : { ...lesson };

  data.videoUrl = await getPresignedUrl(data.videoUrl);
  data.pdfUrl = await getPresignedUrl(data.pdfUrl);
  data.images = await Promise.all((data.images || []).map((key) => getPresignedUrl(key)));

  return data;
}

async function deleteFile(key) {
  if (!key) return;
  if (key.startsWith("gridfs/")) return grid.remove(key);
  const local = localAsset(key);
  if (local) {
    const localPath = path.resolve(local.root, local.file);
    if (!localPath.startsWith(`${local.root}${path.sep}`)) return;
    await fs.rm(localPath, { force: true });
    return;
  }
  await getS3Client().send(new DeleteObjectCommand({ Bucket: env.AWS_S3_BUCKET, Key: key }));
}

async function createPdfUploadUrl(key, size) {
  if (!isS3Configured()) throw new AppError("S3 uploads are not configured", 503);
  return getSignedUrl(
    getS3UploadSigner(),
    new PutObjectCommand({
      Bucket: env.AWS_S3_BUCKET,
      Key: key,
      ContentType: "application/pdf",
      ContentLength: size,
    }),
    { expiresIn: 600, signableHeaders: new Set(["content-type", "content-length"]) },
  );
}

async function finalizePdfUpload(key, expectedSize, folder = "subdivision-pdfs") {
  const Bucket = env.AWS_S3_BUCKET;
  const s3 = getS3Client();
  const object = await s3.send(new HeadObjectCommand({ Bucket, Key: key }));
  if (object.ContentLength !== expectedSize || object.ContentType !== "application/pdf") {
    throw new AppError("Uploaded file does not match the requested PDF", 400);
  }
  const prefix = await s3.send(new GetObjectCommand({
    Bucket, Key: key, Range: "bytes=0-4", IfMatch: object.ETag,
  }));
  if (Buffer.from(await prefix.Body.transformToByteArray()).toString() !== "%PDF-") {
    throw new AppError("Choose a valid PDF file", 400);
  }
  const destination = buildObjectKey(folder, { originalname: "document.pdf" });
  await s3.send(new CopyObjectCommand({
    Bucket,
    Key: destination,
    CopySource: `${Bucket}/${key}`,
    CopySourceIfMatch: object.ETag,
  }));
  return destination;
}

async function sendPdfPreview(res, key) {
  if (key.startsWith("gridfs/")) return grid.send(res, key);
  const local = localAsset(key);
  if (local) return res.sendFile(local.file, { root: local.root });
  return res.redirect(await getPresignedUrl(key, "inline"));
}

module.exports = {
  createPdfUploadUrl, deleteFile, finalizePdfUpload, getPresignedUrl, sendPdfDownload, sendPdfPreview, signLessonAssets, uploadFile,
};
