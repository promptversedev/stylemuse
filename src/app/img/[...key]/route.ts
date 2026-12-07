import { getCloudflareContext } from "@opennextjs/cloudflare";
import { r2PublicUrl } from "@/lib/r2";

/**
 * GET /img/<kind>/thumbnails/<name>.webp — a catalogue thumbnail, read straight from the R2 bucket.
 *
 * The bucket's public r2.dev address is slow for the people using the site: it is not cached, and from India it is
 * answered in Europe (about a second before the first byte of a 40 KB picture). This Worker runs near the viewer and
 * reads the bucket (APAC) through its binding, so the grids fill much faster. Only thumbnails are served here, by
 * an exact pattern; originals and makeup are still sent to partner sites by their r2.dev address.
 *
 * Every thumbnail key is unique and never rewritten (a new picture gets a new random name), so the answer may be
 * cached for a year; a repeat request with the ETag gets 304 Not Modified.
 */

const THUMBNAIL = /^(models|backgrounds|jewellery|hairstyles)\/thumbnails\/[A-Za-z0-9._-]+\.webp$/;

/** The part of the R2 binding used here (the full types clash with the DOM Request / Response types). */
type Bucket = {
  get(
    key: string,
    options?: { onlyIf?: Headers },
  ): Promise<{ body?: ReadableStream; httpEtag: string; writeHttpMetadata(headers: Headers): void } | null>;
};

export async function GET(request: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const key = (await params).key.join("/");
  if (!THUMBNAIL.test(key)) return new Response("Not found", { status: 404 });

  let bucket: Bucket | undefined;
  try {
    bucket = ((await getCloudflareContext({ async: true })).env as unknown as { BUCKET?: Bucket }).BUCKET;
  } catch {
    bucket = undefined;
  }
  // No binding (a plain `next dev`, or a deploy without it): send the browser to the public address instead.
  if (!bucket) return Response.redirect(r2PublicUrl(key), 302);

  const object = await bucket.get(key, { onlyIf: request.headers });
  if (!object) return new Response("Not found", { status: 404 });

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  headers.set("cache-control", "public, max-age=31536000, immutable");
  if (!headers.has("content-type")) headers.set("content-type", "image/webp");
  // With onlyIf, a matching If-None-Match gives back the object without a body: the browser's copy is current.
  if (!object.body) return new Response(null, { status: 304, headers });
  return new Response(object.body, { headers });
}
