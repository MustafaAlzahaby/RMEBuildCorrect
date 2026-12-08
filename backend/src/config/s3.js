const { S3Client } = require("@aws-sdk/client-s3");
const { env } = require("./env");

let s3Client;
let s3UploadSigner;

function createS3Client(options) {
  return new S3Client({
    region: env.AWS_REGION,
    credentials: {
      accessKeyId: env.AWS_ACCESS_KEY_ID,
      secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
    },
    ...options,
  });
}

function getS3Client() {
  return (s3Client ??= createS3Client());
}

function getS3UploadSigner() {
  // The browser sends the body after signing, so there is no payload checksum to sign here.
  return (s3UploadSigner ??= createS3Client({ requestChecksumCalculation: "WHEN_REQUIRED" }));
}

module.exports = { getS3Client, getS3UploadSigner };
