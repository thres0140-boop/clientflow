import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { verifyClientImportToken } from "@/features/scripts/server/clientImportToken";

export const runtime = "nodejs";

// POST /api/client-import/[token]/presign — public, token-gated presigned PUT so a client can
// upload raw footage straight to R2 from their import link. Same shape as the QR upload's
// presign. Body: { filename, contentType }. Returns { uploadUrl, publicUrl }.
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!verifyClientImportToken(token)) return NextResponse.json({ error: "Invalid link" }, { status: 404 });

  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucket = process.env.R2_BUCKET;
  const publicBase = process.env.R2_PUBLIC_BASE_URL;
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicBase) {
    return NextResponse.json({ error: "Uploads aren't available right now" }, { status: 500 });
  }

  const body = await req.json().catch(() => ({}));
  const contentType = String(body.contentType || "video/mp4").toLowerCase();
  // Anyone with the link can upload, so only media — no html/svg on our storage domain.
  if (!/^(video|image)\/[\w.+-]+$/.test(contentType) || contentType.includes("svg")) {
    return NextResponse.json({ error: "Only videos and photos can be uploaded" }, { status: 400 });
  }
  const safe = String(body.filename || "clip.mp4").replace(/[^\w.\-]+/g, "_").slice(-100);
  const key = `videos/${Date.now()}-${randomUUID().slice(0, 8)}-${safe}`;

  try {
    const s3 = new S3Client({
      region: "auto",
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId, secretAccessKey },
    });
    const uploadUrl = await getSignedUrl(
      s3,
      new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType }),
      { expiresIn: 3600 }
    );
    return NextResponse.json({ uploadUrl, publicUrl: `${publicBase.replace(/\/$/, "")}/${key}` });
  } catch (e) {
    console.error("[client-import] presign failed", e);
    return NextResponse.json({ error: "Couldn't start the upload" }, { status: 500 });
  }
}
