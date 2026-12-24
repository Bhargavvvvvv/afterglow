import { skyAt, aligned, nextWindow, welcomeSky } from "../../server/sky.js";

const utf8 = new TextEncoder();
const digest = async text => new Uint8Array(await crypto.subtle.digest("SHA-256", utf8.encode(text)));
const encode = bytes => btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/, "");
const decode = value => Uint8Array.from(atob(value.replaceAll("-","+").replaceAll("_","/")), c => c.charCodeAt(0));
const reply = (data, status = 200, headers = {}) => Response.json(data, {
  status, headers: {
    ...headers,
    "Cache-Control": "private, no-store",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer"
  }
});
const invalid = () => reply({ error: "invalid" }, 400);
const missing = () => reply({ error: "missing" }, 404);
const MAX_BYTES = 5000;
const tooLarge = () => reply({error:"too_large"},413);

// Bound the bytes consumed even when the request has no Content-Length.
async function readInput(request) {
  if (Number(request.headers.get("Content-Length")) > MAX_BYTES) return tooLarge();
  if (!request.body) return invalid();
  const reader = request.body.getReader();
  const buffer = new Uint8Array(MAX_BYTES);
  let length = 0;
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      if (value.byteLength > MAX_BYTES - length) {
        reader.cancel().catch(() => {});
        return tooLarge();
      }
      buffer.set(value,length);
      length += value.byteLength;
    }
    const text = new TextDecoder("utf-8",{fatal:true}).decode(buffer.subarray(0,length));
    const input = JSON.parse(text);
    if (!input || typeof input !== "object" || Array.isArray(input)) return invalid();
    return input;
  } catch {
    return invalid();
  } finally {
    reader.releaseLock();
  }
}

function validLetter({sender, recipient, note, light}) {
  const valid = (value, limit) => typeof value === "string" && value.trim() && value.length <= limit;
  return valid(sender,28) && valid(recipient,28) && valid(note,480) && ["sun","moon"].includes(light);
}

async function canSend(db, ip) {
  // A short-lived, per-hour counter limits bulk writes. Never put the
  // counter or location on a letter, and don't store the raw address.
  const hour = Math.floor(Date.now()/3600000);
  const bucket = encode(await digest(hour + ":" + ip));
  await db.prepare("CREATE TABLE IF NOT EXISTS quotas (bucket TEXT PRIMARY KEY, hour INTEGER, total INTEGER)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS quota_hour ON quotas(hour)").run();
  const [, quota] = await db.batch([
    db.prepare("DELETE FROM quotas WHERE bucket IN (SELECT bucket FROM quotas WHERE hour < ? LIMIT 100)").bind(hour),
    db.prepare(`INSERT INTO quotas VALUES (?, ?, 1)
      ON CONFLICT(bucket) DO UPDATE SET total=total+1 WHERE total < 30 RETURNING total`).bind(bucket, hour)
  ]);
  return quota.results.length > 0;
}

// Each link holds a fresh AES key. D1 stores only its digest and the sealed
// letter. No link, message, sender or recipient is stored in plaintext.
async function keyFor(token) {
  return crypto.subtle.importKey("raw", decode(token), "AES-GCM", false, ["encrypt","decrypt"]);
}
async function create(db, input) {
  const { sender, recipient, note, light } = input;
  const token = encode(crypto.getRandomValues(new Uint8Array(16)));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = utf8.encode(JSON.stringify({sender, recipient, note, light}));
  const sealed = await crypto.subtle.encrypt({name:"AES-GCM", iv}, await keyFor(token), bytes);
  const expires = Date.now() + 30*24*3600_000;
  await db.prepare("DELETE FROM letters WHERE id IN (SELECT id FROM letters WHERE expires <= ? LIMIT 100)")
    .bind(Date.now()).run();
  await db.prepare(`INSERT INTO letters (id,iv,sealed,expires) VALUES (?,?,?,?)`)
    .bind(encode(await digest(token)), encode(iv), encode(new Uint8Array(sealed)), expires).run();
  return reply({ token, expires }, 201);
}

function validLocation(lat, lng) {
  return Number.isFinite(lat) && Math.abs(lat)<=90 && Number.isFinite(lng) && Math.abs(lng)<=180;
}

function currentSky(light, lat, lng, expires = Infinity) {
  const now = Date.now();
  const sky = skyAt(light,lat,lng,now);
  if (sky.wait) return {...sky, next:nextWindow(light,lat,lng,now)};
  // Revalidate while reading, including at the exact end of a link's lifetime.
  sky.validFor = Math.min(expires-now, 60_000);
  while (sky.validFor > 1000 && !skyAt(light,lat,lng,now+sky.validFor).target) {
    sky.validFor = Math.floor(sky.validFor/2);
  }
  return sky;
}

async function handle(request, db) {
  if (request.method !== "POST") return reply({error:"method"},405,{Allow:"POST"});
  const origin = request.headers.get("Origin");
  const site = request.headers.get("Sec-Fetch-Site");
  if ((origin !== null && origin !== new URL(request.url).origin) ||
      (site !== null && site !== "same-origin")) return reply({error:"origin"},403);
  const type = request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/json") return reply({error:"media_type"},415);
  const input = await readInput(request);
  if (input instanceof Response) return input;
  const {action, token, lat, lng, direction} = input;
  // Neither route can retrieve a personal letter. Drafts keep their chosen light.
  if (action === "welcome") {
    if (!validLocation(lat,lng)) return invalid();
    return reply({...welcomeSky(lat,lng,Date.now()), validFor:60_000});
  }
  if (action === "preview") {
    if (!["sun","moon"].includes(input.light) || !validLocation(lat,lng)) return invalid();
    return reply(currentSky(input.light,lat,lng));
  }
  if (action === "create") {
    if (!validLetter(input)) return invalid();
    if (!await canSend(db,request.headers.get("CF-Connecting-IP") || "local")) {
      return reply({error:"limit"},429);
    }
  } else {
    if (!["envelope", "sky", "open"].includes(action)) return invalid();
    if (typeof token !== "string" || !/^[\w-]{22}$/.test(token)) return missing();
    if (action !== "envelope" && !validLocation(lat,lng)) return invalid();
  }
  await db.prepare("CREATE TABLE IF NOT EXISTS letters (id TEXT PRIMARY KEY, iv TEXT NOT NULL, sealed TEXT NOT NULL, expires INTEGER NOT NULL)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS expiration ON letters(expires)").run();
  if (action === "create") return create(db,input);
  const row = await db.prepare("SELECT iv,sealed,expires FROM letters WHERE id=?")
    .bind(encode(await digest(token))).first();
  if (!row || !Number.isSafeInteger(row.expires) || row.expires <= Date.now()) return missing();
  const bytes = await crypto.subtle.decrypt({name:"AES-GCM", iv:decode(row.iv)},await keyFor(token),decode(row.sealed));
  const {sender,recipient,note,light} = JSON.parse(new TextDecoder().decode(bytes));
  if (row.expires <= Date.now()) return missing();
  if (action === "envelope") return reply({sender,light});
  const sky = currentSky(light,lat,lng,row.expires);
  if (row.expires <= Date.now()) return missing();
  if (sky.wait || action === "sky") return reply(sky);
  if (!aligned(direction,sky.target)) return reply({ ...sky, wait:"aim" });
  return reply({ ...sky, recipient, note });
}

export async function onRequest({request, env}) {
  try {
    return await handle(request, env.DB);
  } catch {
    // Don't log a request body or a URL that could identify the letter.
    return reply({error:"service"},503);
  }
}
