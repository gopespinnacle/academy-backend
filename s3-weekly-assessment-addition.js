/*
ADD THESE IMPORTS to the existing config/s3.js alongside the current AWS SDK imports:

const { GetObjectCommand } = require("@aws-sdk/client-s3");

ADD THIS EXPORT to the existing config/s3.js. It reuses the existing `client` and bucket:
*/
exports.getFileUrl = async (key, expiresIn = 300, disposition = "inline") => {
    if (!key) throw new Error("S3 object key is required");

    const command = new GetObjectCommand({
        Bucket: process.env.AWS_BUCKET,
        Key: key,
        ResponseContentDisposition: disposition
    });

    return getSignedUrl(client, command, { expiresIn });
};
