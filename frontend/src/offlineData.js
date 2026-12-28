// Offline-first loader para sa customs_law.db at sql.js wasm.
// Naka-save sa Cache Storage "cmta-data-v1" (hindi binubura ng sw.js).
// Ang page mismo ang nagse-save, hindi umaasa sa service worker.
/* global __DB_HASH__ */
export const DATA_CACHE = "cmta-data-v1"; // dapat pareho sa public/sw.js
const DB_HASH = typeof __DB_HASH__ !== "undefined" ? __DB_HASH__ : "dev";

export const absUrl = (p) => new URL(p, document.baseURI).href;
export const DB_URL = absUrl(import.meta.env.BASE_URL + "customs_law.db") + "?v=" + DB_HASH;

const MAGIC = {
  db: [0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33, 0x00],
  wasm: [0x00, 0x61, 0x73, 0x6d],
};
const looksValid = (b, kind) => !!b && b.length > MAGIC[kind].length && MAGIC[kind].every((x, i) => b[i] === x);
const isNative = () => {
  try { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); } catch (_) { return false; }
};
// APK: ang db + wasm ay NASA LOOB NA ng app (https://localhost/...), kaya gumagana ang fetch
// kahit walang internet. Dati, "offline" ang akala dito at hindi na sinubukan ang fetch -> error.
const isOnline = () => isNative() || typeof navigator === "undefined" || navigator.onLine !== false;
// APK (bundled na) at dev: walang cache, kapareho ng dati.
const cacheOn = () => typeof caches !== "undefined" && !isNative() && !import.meta.env.DEV;

async function readCached(key, kind, loose) {
  if (!cacheOn()) return null;
  try {
    const res = await caches.match(key, loose ? { ignoreSearch: true } : undefined);
    if (!res) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (looksValid(bytes, kind)) return bytes;
    if (!loose) for (const n of await caches.keys()) await (await caches.open(n)).delete(key);
  } catch (_) {}
  return null;
}

async function fetchValid(url, kind, timeoutMs = 30000) {
  // Timeout sa pagkuha ng response: iwas "lie-fi" (may wifi/signal pero walang totoong
  // connection) na nakabitin nang walang hanggan. Ang haba ng paghihintay ay depende sa
  // tumatawag: mas maikli kapag may lumang copy naman tayong maipapakita, mas mahaba
  // kapag ito lang talaga ang pag-asa (unang beses, walang saved copy).
  const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  let res;
  try {
    res = await fetch(url, { cache: "no-cache", signal: ctl ? ctl.signal : undefined });
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (!res.ok) throw new Error("HTTP " + res.status);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!looksValid(bytes, kind)) throw new Error("invalid file");
  return bytes;
}

// Kapag may lumang saved copy na tayo, 6s lang ang hihintayin sa bagong bersyon bago
// gamitin ang luma (mas mabilis mag-recover kapag "online" raw ayon sa navigator.onLine
// pero walang totoong load — ang dating sanhi ng 30s na "freeze"). Kapag wala pang
// anumang na-save (talagang unang beses), 30s pa rin ang hintay dahil wala tayong
// ibang maipapakita kundi ito.
const REVALIDATE_TIMEOUT_MS = 6000;
const FRESH_TIMEOUT_MS = 30000;

async function store(key, bytes, kind) {
  if (!cacheOn()) return;
  try {
    const cache = await caches.open(DATA_CACHE);
    await cache.put(key, new Response(bytes, { headers: { "Content-Type": kind === "wasm" ? "application/wasm" : "application/octet-stream" } }));
    const ext = kind === "wasm" ? ".wasm" : ".db";
    for (const req of await cache.keys()) {
      if (req.url !== key && new URL(req.url).pathname.endsWith(ext)) await cache.delete(req); // lumang version
    }
    if (kind === "db") {
      const legacy = key.split("?")[0]; // lumang un-versioned copy
      for (const n of await caches.keys()) await (await caches.open(n)).delete(legacy);
    }
  } catch (_) {}
}

export async function loadOfflineBytes(key, kind) {
  const exact = await readCached(key, kind, false); // kasalukuyang bersyon mismo — instant, walang network
  if (exact) return exact;

  const native = isNative();
  const online = isOnline();
  // Kunin agad kung may ANUMANG lumang saved copy tayo (kahit ibang bersyon). Ito ang
  // magpapabilis sa fallback sa halip na maghintay ng buong 30s bago malaman kung meron.
  const stale = await readCached(key, kind, true);
  let netErr = null;

  if (online) {
    try {
      const bytes = await fetchValid(key, kind, stale ? REVALIDATE_TIMEOUT_MS : FRESH_TIMEOUT_MS);
      await store(key, bytes, kind);
      return bytes;
    } catch (e) { netErr = e; }
  }

  if (stale) return stale; // may lumang copy tayo — gamitin na, wag nang patagalin ang hintay

  const err = new Error(
    native
      ? "Could not load the CMTA data bundled in the app" + (netErr ? " (" + netErr.message + ")" : "") + ". Please reinstall the latest APK."
      : online
        ? "Could not download the CMTA data" + (netErr ? " (" + netErr.message + ")" : "") + ". Check your connection and try again."
        : "The CMTA data isn't saved on this device yet. Connect to the internet and open the app once — after that it works fully offline."
  );
  err.offline = !online;
  throw err;
}

// Download + save kung wala pa, para offline-ready agad.
export async function ensureOffline(items) {
  if (!cacheOn() || !isOnline()) return;
  try { if (navigator.storage && navigator.storage.persist) Promise.resolve(navigator.storage.persist()).catch(() => {}); } catch (_) {}
  for (const [key, kind] of items) {
    try {
      if (await caches.match(key)) continue;
      await store(key, await fetchValid(key, kind), kind);
    } catch (_) {}
  }
}

// Hinahanap sa LAHAT ng cache: ang wasm ay puwedeng nasa build cache (sw.js) at hindi sa data cache.
async function anyCacheHas(re) {
  for (const n of await caches.keys()) {
    const keys = await (await caches.open(n)).keys();
    if (keys.some((r) => re.test(r.url))) return true;
  }
  return false;
}

// Tinitignan kung kumpleto na ang offline data (sql.js wasm + customs_law.db) —
// gamitin ito bago maniwala na "offline-ready na" base lang sa UI.
export async function isOfflineDataReady() {
  if (!cacheOn()) return isNative(); // APK (bundled na) = laging "ready"
  try {
    return (await anyCacheHas(/\.db(\?|$)/i)) && (await anyCacheHas(/\.wasm(\?|$)/i));
  } catch (_) {
    return false;
  }
}
