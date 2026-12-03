import crypto from 'node:crypto';
import { logger } from '../utils/logger.js';


const sha256Hex = (data) => crypto.createHash('sha256').update(data).digest('hex');

const hmacSha256 = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

const getStorageConfig = () => {
  const endpoint = (process.env.S3_ENDPOINT || '').trim().replace(/\/+$/, '');
  const bucket = (process.env.S3_BUCKET || '').trim();
  const accessKeyId = (process.env.S3_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.S3_SECRET_ACCESS_KEY || '').trim();
  const region = (process.env.S3_REGION || 'auto').trim();
  const publicUrl = (process.env.S3_PUBLIC_URL || '').trim().replace(/\/+$/, '');

  return { endpoint, bucket, accessKeyId, secretAccessKey, region, publicUrl };
};

export const isObjectStorageConfigured = () => {
  const { endpoint, bucket, accessKeyId, secretAccessKey } = getStorageConfig();
  return Boolean(endpoint && bucket && accessKeyId && secretAccessKey);
};

/**
 * បង្កើត AWS Signature V4 headers សម្រាប់ S3 / Cloudflare R2 PUT request
 */
export const buildSigV4Headers = ({
  method = 'PUT',
  url,
  region,
  accessKeyId,
  secretAccessKey,
  body,
  contentType,
  now = new Date(),
}) => {
  const parsed = new URL(url);
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body);
  const service = 's3';

  const canonicalHeaders =
    `content-type:${contentType}\n` +
    `host:${parsed.host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = [
    method,
    parsed.pathname,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  return {
    'Content-Type': contentType,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
};

/**
 * បង្ហោះ Base64 data URL ទៅ S3 / Cloudflare R2 (បើបានកំណត់ config)
 * បើមិនបានកំណត់ ឬបរាជ័យ នឹងត្រឡប់ URL/dataUrl ដើមវិញដោយសុវត្ថិភាព។
 */
export const uploadDataUrlToObjectStorage = async (
  value,
  { fetchImpl = globalThis.fetch, now = new Date() } = {}
) => {
  if (typeof value !== 'string') {
    return { uploaded: false, url: value };
  }

  const match = value.match(/^data:(image\/([a-zA-Z0-9+.-]+));base64,(.+)$/);
  if (!match) {
    return { uploaded: false, url: value };
  }

  if (!isObjectStorageConfigured()) {
    return { uploaded: false, url: value };
  }

  const contentType = match[1];
  const ext = match[2] === 'jpeg' ? 'jpg' : match[2];
  const buffer = Buffer.from(match[3], 'base64');
  const { endpoint, bucket, accessKeyId, secretAccessKey, region, publicUrl } = getStorageConfig();

  const key = `thumbnails/${now.getTime()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
  const uploadUrl = `${endpoint}/${bucket}/${key}`;
  const headers = buildSigV4Headers({
    method: 'PUT',
    url: uploadUrl,
    region,
    accessKeyId,
    secretAccessKey,
    body: buffer,
    contentType,
    now,
  });

  try {
    const res = await fetchImpl(uploadUrl, {
      method: 'PUT',
      headers,
      body: buffer,
    });

    if (!res.ok) {
      logger.warn({ res_status: res.status }, '⚠️ Object storage upload failed ({res_status}) — fallback to original value');
      return { uploaded: false, url: value };
    }

    const basePublic = publicUrl || `${endpoint}/${bucket}`;
    return {
      uploaded: true,
      url: `${basePublic}/${key}`,
      key,
    };
  } catch (error) {
    logger.warn({ error: error.message }, '⚠️ Object storage upload error — fallback to original value:');
    return { uploaded: false, url: value };
  }
};
