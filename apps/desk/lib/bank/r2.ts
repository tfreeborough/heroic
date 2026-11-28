/**
 * The bank's shelf in R2. Everything the Desk reads or writes there is
 * under `bank/`: the bucket holds other projects' files too, and nothing
 * here lists or touches them. Keys come from apps/desk/.env.
 */
const PREFIX = "bank/";

const env = () => {
  const { R2_ACCOUNT_ID: account, R2_ACCESS_KEY_ID: id, R2_SECRET_ACCESS_KEY: secret, R2_BUCKET: bucket } = process.env;
  return account && id && secret && bucket ? { account, id, secret, bucket } : null;
};

/** The four R2 lines are in .env. */
export const hasR2 = (): boolean => env() !== null;

let client: Bun.S3Client | null = null;
const s3 = (): Bun.S3Client => {
  const e = env();
  if (!e) throw new Error("R2 isn't set up: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET go in apps/desk/.env");
  client ??= new Bun.S3Client({ accessKeyId: e.id, secretAccessKey: e.secret, bucket: e.bucket, endpoint: `https://${e.account}.r2.cloudflarestorage.com`, region: "auto" });
  return client;
};

/** Never out of the bank's own prefix. */
const key = (path: string): string => {
  if (path.includes("..") || path.startsWith("/")) throw new Error(`not a bank path: ${path}`);
  return PREFIX + path;
};

/** A file on disk up to R2 (in parts, so a multi-gigabyte original never sits in memory). */
export const putFile = async (path: string, local: string, type?: string): Promise<void> => {
  await s3().file(key(path)).write(Bun.file(local), { ...(type ? { type } : {}), partSize: 16 * 1024 * 1024, queueSize: 4 });
};

export const putText = async (path: string, text: string, type = "application/json"): Promise<void> => {
  await s3().file(key(path)).write(text, { type });
};

export const getText = (path: string): Promise<string> => s3().file(key(path)).text();

export const exists = (path: string): Promise<boolean> => s3().file(key(path)).exists();

/** R2 → a file on disk, streamed. */
export const getFile = async (path: string, local: string): Promise<void> => {
  const out = Bun.file(local).writer();
  for await (const chunk of s3().file(key(path)).stream()) out.write(chunk);
  await out.end();
};

/** A link the browser can play or fetch from R2 directly, good for `hours`. */
export const signed = (path: string, hours = 12): string => s3().presign(key(path), { expiresIn: hours * 3600 });

/**
 * The same link for a file for a few hours, so a browser playing it keeps what it has already fetched
 * (a fresh link each time would look like a different file). Good for at least six hours from when it's given out.
 */
const links = new Map<string, { url: string; until: number }>();
export const steady = (path: string): string => {
  const have = links.get(path);
  if (have && have.until > Date.now()) return have.url;
  const url = signed(path, 12);
  links.set(path, { url, until: Date.now() + 6 * 3600_000 });
  return url;
};

/** Every path under a folder of the bank (without the bank/ prefix). */
export const list = async (folder: string): Promise<{ path: string; size: number }[]> => {
  const out: { path: string; size: number }[] = [];
  let startAfter: string | undefined;
  for (;;) {
    const r = await s3().list({ prefix: key(folder), maxKeys: 1000, ...(startAfter ? { startAfter } : {}) });
    for (const o of r.contents ?? []) out.push({ path: o.key.slice(PREFIX.length), size: o.size ?? 0 });
    if (!r.isTruncated || !r.contents?.length) return out;
    startAfter = r.contents[r.contents.length - 1]!.key;
  }
};

/** Remove a folder of the bank and everything in it. */
export const removeFolder = async (folder: string): Promise<void> => {
  if (!folder.replace(/\/+$/, "")) throw new Error("won't empty the whole bank");
  for (const o of await list(folder.replace(/\/*$/, "/"))) await s3().delete(key(o.path));
};

export const remove = (path: string): Promise<void> => s3().delete(key(path));
