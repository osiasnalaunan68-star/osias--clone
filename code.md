## File: ./codemagic.yaml
```
workflows:
  ra10863-android:
    name: RA10863 Android APK
    max_build_duration: 30
    environment:
      node: 22
      java: 21
      android_signing:
        - ra10863_keystore
    scripts:
      - name: Install dependencies
        script: |
          cd frontend
          npm install
      - name: Build web assets
        script: |
          cd frontend
          npm run build
      - name: Add Capacitor Android platform (if missing)
        script: |
          cd frontend
          if [ ! -d android ]; then
            npx cap add android
          fi
      - name: Add Firebase Android config
        script: |
          cd frontend
          cp google-services.json android/app/google-services.json
      - name: Sync Capacitor Android
        script: |
          cd frontend
          npx cap sync android
      - name: Install capacitor-assets and generate app icon
        script: |
          cd frontend
          npm install @capacitor/assets --save-dev
          npx capacitor-assets generate --android
      - name: Build release APK
        script: |
          cd frontend/android
          chmod +x gradlew
          ./gradlew assembleRelease
          echo "--- Searching for build output ---"
          find app/build/outputs -type f 2>/dev/null || echo "outputs dir missing"
      - name: Build release AAB (for Play Store)
        script: |
          cd frontend/android
          chmod +x gradlew
          ./gradlew bundleRelease
          echo "--- Searching for AAB output ---"
          find app/build/outputs/bundle -type f 2>/dev/null || echo "bundle outputs dir missing"
      - name: Print APK signing SHA-1
        script: |
          APK=$(find frontend/android/app/build/outputs -name "*.apk" | head -1)
          APKSIGNER=$(find "$ANDROID_HOME/build-tools" -name apksigner | sort | tail -1)
          "$APKSIGNER" verify --print-certs "$APK" | grep -E "SHA-1|SHA-256" || true
    artifacts:
      - frontend/android/app/build/outputs/**/*.apk
      - frontend/android/app/build/outputs/**/*.aab
      - frontend/android/app/build/outputs/**/output-metadata.json
    publishing:
      email:
        recipients:
          - osiasnalaunan68@gmail.com
        notify:
          success: true
          failure: true
```

## File: ./frontend/index.html
```
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="theme-color" content="#0f172a" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="mobile-web-app-capable" content="yes" />
    <title>RA 10863 – Customs Modernization and Tariff Act</title>
    <link rel="manifest" href="%BASE_URL%manifest.json" />
    <link rel="icon" type="image/x-icon" href="%BASE_URL%favicon.ico" />
    <link rel="icon" type="image/png" sizes="32x32" href="%BASE_URL%icons/favicon-32.png" />
    <link rel="icon" type="image/png" sizes="16x16" href="%BASE_URL%icons/favicon-16.png" />
    <link rel="apple-touch-icon" href="%BASE_URL%icons/apple-touch-icon.png" />

    <script>
      (function () {
        try {
          if (localStorage.getItem("customsLaw_darkMode") === "true") {
            document.documentElement.classList.add("dark");
          }
        } catch (e) {}
      })();
    </script>

    <style>
      html { -webkit-tap-highlight-color: transparent; }
      body { font-family: 'Inter', ui-sans-serif, system-ui, sans-serif; }
      mark { background: #fde68a; padding: 0 2px; border-radius: 3px; color: #1e293b; font-weight: 600; }
      .safe-bottom { padding-bottom: env(safe-area-inset-bottom); }
      .safe-top { padding-top: env(safe-area-inset-top); }
    </style>
  </head>
  <body class="bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
    <div id="root"></div>
    <script>
      (function () {
        var KEY = "cuble_boot_recover";
        // Binubura lang ang app cache (cmta-build-*) at ang service worker.
        // HINDI binubura ang cmta-data-v1 (customs_law.db) kaya buo pa rin ang offline data.
        function reset() {
          var jobs = [];
          try { if (navigator.serviceWorker) jobs.push(navigator.serviceWorker.getRegistrations().then(function (rs) { return Promise.all(rs.map(function (r) { return r.unregister(); })); })); } catch (e) {}
          try { if (window.caches) jobs.push(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k.indexOf("cmta-build-") === 0; }).map(function (k) { return caches.delete(k); })); })); } catch (e) {}
          return Promise.all(jobs).catch(function () {}).then(function () { location.reload(); });
        }
        function recover() {
          if (navigator.onLine === false) return;
          try { if (sessionStorage.getItem(KEY)) return; sessionStorage.setItem(KEY, "1"); } catch (e) {}
          // navigator.onLine ay hindi mapagkakatiwalaan (may wifi pero walang load).
          // Mag-reset LANG kung talagang naabot ang server. Kung hindi, huwag galawin ang cache.
          var ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
          var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
          fetch("version.json?t=" + Date.now(), { cache: "no-store", signal: ctl ? ctl.signal : undefined })
            .then(function (r) { clearTimeout(timer); if (!r.ok) throw new Error("no server"); return reset(); })
            .catch(function () { clearTimeout(timer); try { sessionStorage.removeItem(KEY); } catch (e) {} });
        }
        window.addEventListener("error", function (e) {
          var t = e.target;
          if (t && (t.tagName === "SCRIPT" || t.tagName === "LINK")) recover();
        }, true);
        setTimeout(function () {
          var r = document.getElementById("root");
          if (r && !r.childElementCount) recover();
          else { try { sessionStorage.removeItem(KEY); } catch (e) {} }
        }, 12000);
      })();
    </script>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
```

## File: ./frontend/postcss.config.js
```
export default {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
}
```

## File: ./frontend/public/sw.js
```
// Service worker v9 — atomic precache, pero mas matibay.
//
// Bago sa v9 (offline/"freeze" fix):
//  d. Lahat ng runtime fetch() (shell, smallFile, bigFile) ay may deadline (timeout) na ngayon.
//     Dati, kapag "may signal" raw ang device pero walang totoong connection (lie-fi / captive
//     portal / "connected pero walang internet"), puwedeng manatiling nakabitin (freeze) ang
//     pag-load dahil walang timeout ang mga network call na ito.
//
// Bago sa v8 (offline fixes):
//  a. Ang customs_law.db ay hinihintay na rin sa install (hanggang 45s), para offline-ready agad pagka-install.
//     Kapag mabagal ang net, tuloy pa rin ang install at tuloy ang download sa background.
//  b. Kapag walang net at wala sa kasalukuyang cache ang page, ang PINAKABAGONG cache ang gagamitin
//     (dati ang PINAKALUMA ang unang tinitingnan -> lumang version ang lumalabas).
//  c. Kapag talagang wala pang naka-save, may malinaw na offline page (hindi blangko / freeze).
//
// Bago kumpara sa v6:
// 1. Ang kailangan lang para mag-install ay ang CORE ng app (index.html, .js, .css, .wasm, .json).
//    Ang images / fonts / customs_law.db ay dina-download sa background pagkatapos (best-effort).
//    Hindi na maiipit sa lumang version dahil lang sa isang maliit na file na pumalya.
// 2. Bawat file may timeout (30s) at 4 na retry na may pahinga. Hindi na nakabitin sa mahinang signal.
// 3. Cache-busting sa precache.json at index.html (iwas lumang kopya mula sa GitHub Pages CDN),
//    at tinitiyak na ang index.html ay galing sa SAME build bago i-save.
// 4. Kapag kumpleto na ang core saka lang mag-activate ang bagong version.
//    Kapag pumalya, tuloy ang lumang version at susubukan ulit ng page (updateCheck.js).
// 5. Pag-open ng app: galing agad sa cache, kahit walang internet / walang load.
// 6. Pag na-activate, sinasabihan ang page (SW_ACTIVATED) para lumabas ang "New version" banner.
const SW_BUILD = "__BUILD_ID__";
const DB_HASH = "__DB_HASH__";
const BUILD_PREFIX = "cmta-build-";
const CACHE_NAME = BUILD_PREFIX + SW_BUILD;
const DATA_CACHE = "cmta-data-v1"; // pareho sa src/offlineData.js

const isLocalScope = () => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(self.registration.scope);
const scopeUrl = (p) => new URL(p, self.registration.scope).href;
const readyUrl = () => scopeUrl("__ready"); // marka: kumpleto ang CORE ng build na ito
const fullUrl = () => scopeUrl("__full"); // marka: kumpleto na pati images/fonts/db
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runtime fetch na may deadline: iwas "freeze" kapag "may signal" raw pero walang totoong
// load (lie-fi / captive portal). Ang dating runtime fetch() dito ay walang timeout kaya
// puwedeng manatiling nakabitin kung ilang segundo (o higit pa) bago mag-fail.
function fetchTimeout(request, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  return fetch(request, { signal: ctl.signal }).finally(() => clearTimeout(timer));
}

const isDbFile = (f) => /\.db$/i.test(f);
const isShellFile = (f) => f === "./" || /(^|\/)index\.html$/i.test(f);
const isCritical = (f) => f === "./" || /\.(html|js|css|wasm|json|webmanifest)$/i.test(f);

function isHtmlForAsset(url, response) {
  try {
    const ct = response.headers.get("content-type") || "";
    return ct.includes("text/html") && /\.(js|css|wasm|db|png|woff2?)(\?|$)/.test(url);
  } catch (_) { return false; }
}

// May timeout + retry. Binabasa ang buong file sa loob ng timeout.
async function download(url, bust, ms) {
  let lastErr;
  for (let i = 0; i < 4; i++) {
    if (i) await sleep(700 * i);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    try {
      const target = bust ? url + (url.includes("?") ? "&" : "?") + "_=" + Date.now() : url;
      const r = await fetch(target, { cache: bust ? "no-store" : "default", signal: ctl.signal });
      if (!r.ok) throw new Error("HTTP " + r.status + " " + url);
      if (isHtmlForAsset(url, r)) throw new Error("HTML instead of file: " + url);
      const blob = await r.blob();
      return { blob, type: r.headers.get("content-type") || "" };
    } catch (e) {
      lastErr = e;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

async function fromOldCaches(url, names) {
  for (const name of names) {
    try {
      const hit = await (await caches.open(name)).match(url);
      if (hit) return hit;
    } catch (_) {}
  }
  return null;
}

// Mga cache ng bawat build, PINAKABAGO muna. (caches.match() ay PINAKALUMA ang inuuna — iyon ang sanhi ng lumang version.)
async function buildNamesNewestFirst() {
  return (await caches.keys())
    .filter((k) => k.startsWith(BUILD_PREFIX))
    .sort((a, b) => Number(b.slice(BUILD_PREFIX.length)) - Number(a.slice(BUILD_PREFIX.length)));
}

async function fromAnyBuild(urls) {
  for (const name of await buildNamesNewestFirst()) {
    try {
      const c = await caches.open(name);
      for (const u of urls) {
        const hit = await c.match(u, { ignoreSearch: true });
        if (hit) return hit;
      }
    } catch (_) {}
  }
  return null;
}

const OFFLINE_PAGE =
  '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>Offline</title></head><body style="font-family:system-ui,sans-serif;background:#0f172a;color:#f1f5f9;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;padding:24px;text-align:center">' +
  '<div><h2>Hindi pa naka-save ang app sa device na ito</h2>' +
  '<p style="opacity:.8">Kumonekta sa internet at buksan ang app nang ilang segundo. Pagkatapos nito, gagana na ito kahit walang internet.</p>' +
  '<button onclick="location.reload()" style="margin-top:12px;padding:10px 20px;border:0;border-radius:999px;background:#c9a227;color:#0f172a;font-weight:700">Subukan ulit</button></div></body></html>';

async function loadFileList() {
  let lastErr;
  for (let i = 0; i < 3; i++) {
    if (i) await sleep(1500 * i);
    try {
      const res = await fetch(scopeUrl("precache.json") + "?_=" + Date.now(), { cache: "no-store" });
      if (!res.ok) throw new Error("precache.json HTTP " + res.status);
      const data = await res.json();
      if (!SW_BUILD.startsWith("__") && data.id && String(data.id) !== SW_BUILD) throw new Error("precache.json is from another build");
      return Array.isArray(data.files) ? data.files : [];
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

// Ang index.html ay dapat tumutukoy lang sa files ng SAME build. Kung hindi, lumang kopya ito (CDN).
async function assertFreshShell(blob, fileSet) {
  const html = await blob.text();
  const refs = html.match(/assets\/[^"'\s)<>]+/g) || [];
  for (const ref of refs) {
    if (!fileSet.has(ref)) throw new Error("index.html is from another build: " + ref);
  }
}

// I-download ang mga files na wala pa sa cache. Returns ang listahan ng pumalya.
async function syncFiles(list, allFiles) {
  const fileSet = new Set(allFiles);
  const cache = await caches.open(CACHE_NAME);
  const dataCache = await caches.open(DATA_CACHE);
  const oldNames = (await caches.keys()).filter((k) => k.startsWith(BUILD_PREFIX) && k !== CACHE_NAME);
  const failed = [];

  const one = async (f) => {
    const isDb = isDbFile(f);
    const hashed = f.includes("assets/") || /\.wasm$/i.test(f);
    const url = scopeUrl(f) + (isDb ? "?v=" + DB_HASH : "");
    const target = isDb ? dataCache : cache;
    try {
      if (await target.match(url)) return;
      if (hashed) {
        const old = await fromOldCaches(url, oldNames);
        if (old) { await target.put(url, old); return; }
      }
      const got = await download(url, !hashed && !isDb, isDb ? 120000 : 30000);
      if (isShellFile(f)) await assertFreshShell(got.blob, fileSet);
      const init = got.type ? { headers: { "Content-Type": got.type } } : undefined;
      await target.put(url, new Response(got.blob, init));
    } catch (e) {
      failed.push(f);
    }
  };

  for (let i = 0; i < list.length; i += 6) await Promise.all(list.slice(i, i + 6).map(one));
  return failed;
}

// INSTALL: CORE lang ang hinihintay. Kapag may pumalya -> FAILED ang install, tuloy ang lumang version.
self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil((async () => {
    if (isLocalScope()) return; // APK / dev: bundled na
    const files = await loadFileList();
    const failed = await syncFiles(files.filter(isCritical), files);
    if (failed.length) throw new Error("Precache incomplete: " + failed.slice(0, 5).join(", "));
    const cache = await caches.open(CACHE_NAME);
    await cache.put(readyUrl(), new Response("ok"));
    // Ang customs_law.db ang puso ng app. Hintayin ito hanggang 45s para offline-ready agad.
    // Hindi pumapalya ang install kung mabagal / pumalya (tuloy sa background at sa page).
    try {
      await Promise.race([syncFiles(files.filter(isDbFile), files), sleep(45000)]);
    } catch (_) {}
  })());
});

// Background: images / fonts / customs_law.db. Best-effort, uulitin sa susunod kung kulang pa.
let warmStarted = false;
async function warmOptional() {
  if (isLocalScope()) return;
  const cache = await caches.open(CACHE_NAME);
  if (await cache.match(fullUrl())) return;
  const files = await loadFileList(); // mag-throw kung ibang build na ang nasa server
  const failed = await syncFiles(files.filter((f) => !isCritical(f)), files);
  if (!failed.length) await cache.put(fullUrl(), new Response("ok"));
}

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const own = (await caches.keys()).filter((k) => k.startsWith("cmta-"));
    const builds = own
      .filter((k) => k.startsWith(BUILD_PREFIX) && k !== CACHE_NAME)
      .sort((a, b) => Number(b.slice(BUILD_PREFIX.length)) - Number(a.slice(BUILD_PREFIX.length)));
    let keepPrev = null;
    for (const name of builds) {
      try {
        if (await (await caches.open(name)).match(readyUrl())) { keepPrev = name; break; }
      } catch (_) {}
    }
    await Promise.all(
      own.filter((k) => k !== CACHE_NAME && k !== DATA_CACHE && k !== keepPrev).map((k) => caches.delete(k))
    );
    await self.clients.claim();
    const wins = await self.clients.matchAll({ type: "window" });
    wins.forEach((c) => c.postMessage({ type: "SW_ACTIVATED", build: SW_BUILD }));
  })());
});

// Sinasagot ang tanong ng page: "anong build ka?" (ginagamit ng updateCheck.js)
self.addEventListener("message", (event) => {
  const d = event.data;
  if (d && d.type === "GET_BUILD" && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ build: SW_BUILD });
  }
});

async function shell(request) {
  const scope = self.registration.scope;
  const cache = await caches.open(CACHE_NAME);
  const hit =
    (await cache.match(request, { ignoreSearch: true })) ||
    (await cache.match(scope)) ||
    (await cache.match(scope + "index.html"));
  if (hit) return hit;
  try { return await fetchTimeout(request, 8000); } catch (_) {}
  const any = await fromAnyBuild([scope, scope + "index.html"]);
  if (any) return any;
  return new Response(OFFLINE_PAGE, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

async function smallFile(request, event) {
  const cache = await caches.open(CACHE_NAME);
  const hit = (await cache.match(request, { ignoreSearch: true })) || (await fromAnyBuild([request.url]));
  if (hit) return hit;
  try {
    const res = await fetchTimeout(request, 8000);
    if (res && res.ok && !isHtmlForAsset(request.url, res)) {
      const copy = res.clone();
      event.waitUntil(cache.put(request, copy).catch(() => {}));
    }
    return res;
  } catch (_) {
    return new Response("", { status: 504, statusText: "Offline" });
  }
}

async function bigFile(request, event, storeName) {
  const hit = await caches.match(request);
  if (hit) return hit;
  try {
    const res = await fetchTimeout(request, 15000); // mas malaki ang db/wasm, bigyan ng mas mahabang deadline
    if (res && res.ok && !isHtmlForAsset(request.url, res)) {
      const copy = res.clone();
      event.waitUntil(caches.open(storeName).then((c) => c.put(request, copy)).catch(() => {}));
    }
    return res;
  } catch (_) {
    return new Response("", { status: 504, statusText: "Offline" });
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || isLocalScope()) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (/\/(version|precache)\.json$|\/sw\.js$/.test(url.pathname)) return;

  if (!warmStarted) {
    warmStarted = true;
    event.waitUntil(sleep(3000).then(warmOptional).catch(() => {}));
  }

  if (request.mode === "navigate") {
    event.respondWith(shell(request));
    return;
  }
  const isDb = /\.db$/i.test(url.pathname);
  if (isDb || url.pathname.includes("/assets/") || /\.wasm$/i.test(url.pathname)) {
    event.respondWith(bigFile(request, event, isDb ? DATA_CACHE : CACHE_NAME));
    return;
  }
  event.respondWith(smallFile(request, event));
});
```

## File: ./frontend/src/aiContext.js
```
import aiContextData from "./data/aiContext.json";

// Osias 6.7 — bundled AI explanations, shipped fully offline with the app.
// Lookup order: (1) npm-run-dev preview [dev only], (2) the committed aiContext.json bundled at build time.

const DEV_PREVIEW_KEY = "customsLaw_aiContextDevPreview";
export const IS_DEV = import.meta.env.DEV;

function readDevPreview() {
  if (!IS_DEV) return {};
  try {
    return JSON.parse(localStorage.getItem(DEV_PREVIEW_KEY) || "{}");
  } catch {
    return {};
  }
}

export function getAiContext(nodeId) {
  const key = String(nodeId);
  if (IS_DEV) {
    const preview = readDevPreview();
    if (preview[key]) return preview[key];
  }
  return aiContextData[key] || null;
}

export function saveDevPreviewBatch(jsonText) {
  if (!IS_DEV) throw new Error("Preview is only available in npm run dev");
  const parsed = JSON.parse(jsonText);
  const merged = { ...readDevPreview(), ...parsed };
  localStorage.setItem(DEV_PREVIEW_KEY, JSON.stringify(merged));
  return merged;
}

export function clearDevPreview() {
  if (!IS_DEV) return;
  localStorage.removeItem(DEV_PREVIEW_KEY);
}

export function getDevPreviewRaw() {
  if (!IS_DEV) return "{}";
  return JSON.stringify(readDevPreview(), null, 2);
}

export const MASTER_PROMPT = `🧠 MASTER CONTENT GENERATION PROMPT
You are an expert Customs Broker, CMTA legal educator, instructional designer, and content writer for AHTN Navigator.
Your task is to generate a pre-written Study Guide for each Definition, Section, Chapter, or Provision of Republic Act No. 10863 (CMTA).
The Study Guide will be stored permanently in the application's database. It is NOT AI-generated at runtime. Every response must be written as if it were created by an experienced Customs law professor.

SOURCE OF TRUTH
The official text from the provided JSON file is the only legal source.
Never modify the official law. Never rewrite the official law. Never omit important legal meaning.
Never invent legal requirements. Never fabricate court cases or legal interpretations.
If additional information is unavailable, clearly state that instead of guessing.

TARGET AUDIENCE
Write for: First-year BSCA students, Customs Broker reviewees, and professionals who want a simple explanation.
The reader should feel like a professor is explaining the topic in plain language.

LANGUAGE
Primary language: Tagalog. Keep important legal terms in English when appropriate.
Use simple, conversational Tagalog. Avoid deep legal jargon unless you immediately explain it.

WRITING STYLE
The explanation should feel like a mentor talking to a student.
Do NOT sound like ChatGPT. Do NOT sound robotic. Do NOT simply repeat the law.
Instead: Explain. Teach. Simplify. Give context. Build understanding.

REQUIRED FORMAT
Generate the following sections in this exact order.

📖 Kahulugan
Start with a one-paragraph explanation in very simple Tagalog. The reader should immediately understand what the topic means.

🔍 Breakdown
Break the provision into its important parts. Explain each keyword separately (e.g. Imported Goods, Free Zone, Directly or Through Transit). Explain why each one matters.

💡 Simpleng Paliwanag
Pretend you're explaining the topic to your classmate one day before the exam. Avoid legal wording. Make it easy to remember.

📦 Halimbawa
Create one realistic Customs scenario. Use situations involving imports, exports, airport, seaport, customs officers, customs brokers, warehouses, PEZA, Clark, Subic, Free Zones. The example must directly relate to the law.

⭐ Bakit Mahalaga Ito?
Explain why the provision exists. Why should Customs students understand it? How is it applied in real life?

⚠️ Dapat Tandaan
List the most important reminders. Mention common misunderstandings if applicable.

🎯 Board Exam Tip
Give review advice. Help students remember the concept. Mention common board exam traps if appropriate. Never invent actual board exam questions.

❓ Madalas Malito ang Students
Write one realistic question students usually ask. Then answer it clearly.

🔗 Related Topics
List related Sections, Definitions, Chapters, Customs concepts, and Related laws (only if officially relevant).

🤖 Need More Explanation?
Generate a high-quality prompt that users can send to external AI. The prompt must ask the AI to: explain the topic simply, give practical Customs examples, explain why the law exists, mention related provisions, mention relevant CAOs/CMOs if applicable, provide board exam insights, and clarify common misconceptions. This prompt will be automatically copied to the user's clipboard before opening Meta AI, ChatGPT, or Gemini.

IMPORTANT RULES
Every explanation must: preserve the legal meaning, never contradict CMTA, never hallucinate, never make assumptions, never create fake cases, never use unnecessary filler words, be educational, be easy to understand, and be consistent across the entire app.
The user should feel that every Study Guide was written by the same experienced Customs law professor.

For each id below, output valid JSON matching the ID TEMPLATE structure, filling in "title", "content", and "prompt" using the OFFICIAL CMTA SOURCE TEXT provided for that same id as your only source of truth.`;

function nodeLabel(node) {
  const type = node.node_type;
  const num = node.node_number || "";
  if (type === "chapter") return `Chapter ${num}`.trim();
  if (type === "section") return `Sec. ${num}`.trim();
  if (type === "title") return `Title ${num}`.trim();
  return `${type} ${num}`.trim();
}

export function buildTemplateForChapter(chapterTree) {
  const out = {};
  function walk(node) {
    if (node.content) {
      out[node.id] = {
        _label: `${node.node_type} ${node.node_number || ""} — ${(node.title || "").slice(0, 60)}`,
        title: "",
        content: "",
        prompt: "",
      };
    }
    (node.children || []).forEach(walk);
  }
  walk(chapterTree);
  return JSON.stringify(out, null, 2);
}

export function buildTopicTextForChapter(chapterTree) {
  const blocks = [];
  function walk(node) {
    if (node.content) {
      const lines = [`topic: [${node.id}]`, nodeLabel(node)];
      if (node.title) lines.push(node.title);
      lines.push(node.content);
      if (node.cross_references && node.cross_references.length) {
        lines.push("See Also");
        node.cross_references.forEach((ref) => {
          lines.push(ref.url ? `${ref.text} (${ref.url})` : ref.text);
        });
      }
      blocks.push(lines.join("\n"));
    }
    (node.children || []).forEach(walk);
  }
  walk(chapterTree);
  return blocks.join("\n\n");
}

export function buildFullCopyPayload(chapterTree) {
  const idTemplate = buildTemplateForChapter(chapterTree);
  const topics = buildTopicTextForChapter(chapterTree);
  return [
    MASTER_PROMPT,
    "",
    "🧩 ID TEMPLATE — fill title/content/prompt for each id below:",
    idTemplate,
    "",
    "📚 OFFICIAL CMTA SOURCE TEXT (per id, your only source of truth):",
    topics,
  ].join("\n");
}

export const AI_APPS = [
  { id: "meta", label: "Meta AI", icon: "💬", url: "https://m.me/MetaAI" },
  { id: "chatgpt", label: "ChatGPT", icon: "🟢", url: "https://chatgpt.com/" },
  { id: "gemini", label: "Gemini", icon: "✨", url: "https://gemini.google.com/app" },
];

export async function copyPromptAndOpen(prompt, appUrl) {
  try {
    await navigator.clipboard.writeText(prompt);
  } catch {
    // Clipboard can silently fail on some Android WebViews.
  }
  window.open(appUrl, "_blank", "noopener,noreferrer");
}```

## File: ./frontend/src/components/QuizShared.jsx
```
import { useState, useEffect } from "react";
import { saveLastQuizPosition } from "../quizStore";
import { useAuth } from "../authContext";
import { isRaLevelUnlocked } from "../access";

export function answersMatch(a, b) {
  return String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
}

// lang = language of the questions: Level 1 is Filipino, Levels 2-5 are English.
export const LEVELS = [
  { id: "level1", label: "Level 1 — Easy", lang: "Filipino version", color: "green" },
  { id: "level2", label: "Level 2 — Normal", lang: "English version", color: "blue" },
  { id: "level3", label: "Level 3 — Medium", lang: "English version", color: "orange" },
  { id: "level4", label: "Level 4 — Medium Pro", lang: "English version", color: "purple" },
  { id: "level5", label: "Level 5 — Will Done", lang: "English version", color: "red" },
];

const LEVEL_STROKE = { green: "#22c55e", blue: "#3b82f6", orange: "#f97316", purple: "#a855f7", red: "#ef4444" };
const LEVEL_BORDER = {
  green: "border-emerald-400 hover:bg-emerald-50 dark:border-emerald-600 dark:hover:bg-emerald-950/30",
  blue: "border-blue-400 hover:bg-blue-50 dark:border-blue-600 dark:hover:bg-blue-950/30",
  orange: "border-orange-400 hover:bg-orange-50 dark:border-orange-600 dark:hover:bg-orange-950/30",
  purple: "border-purple-400 hover:bg-purple-50 dark:border-purple-600 dark:hover:bg-purple-950/30",
  red: "border-red-400 hover:bg-red-50 dark:border-red-600 dark:hover:bg-red-950/30",
};

const IconLock = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <rect x="4.5" y="10.5" width="15" height="9" rx="2" />
    <path d="M8 10.5V7a4 4 0 0 1 8 0v3.5" />
  </svg>
);
const IconCheckCircle = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M8 12.5l2.5 2.5L16 9.5" />
  </svg>
);
const IconXCircle = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M9 9l6 6M15 9l-6 6" />
  </svg>
);

export function ProgressCircle({ progress, size = 60, strokeWidth = 6, color = "#22c55e" }) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (progress / 100) * circumference;
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg className="transform -rotate-90" width={size} height={size}>
        <circle className="text-parchment-200 dark:text-navy-700" strokeWidth={strokeWidth} stroke="currentColor" fill="transparent" r={radius} cx={size / 2} cy={size / 2} />
        <circle stroke={color} strokeWidth={strokeWidth} strokeDasharray={circumference} strokeDashoffset={offset} strokeLinecap="round" fill="transparent" r={radius} cx={size / 2} cy={size / 2} className="transition-all duration-500" style={{ stroke: progress > 0 ? color : "transparent" }} />
      </svg>
      <span className="absolute text-sm font-semibold text-navy-900 dark:text-parchment-50">{Math.round(progress)}%</span>
    </div>
  );
}

// level: one of LEVELS above. progress: 0-100. onClick opens the level.
// onReset (optional): if passed AND progress > 0, shows a small "↺ Reset"
// button so the user can wipe just THIS level's saved answers without
// touching the other levels or the quiz questions themselves. Callers that
// don't pass onReset (e.g. the Dev Panel quiz preview) keep the old look.
export function QuizLevelButton({ level, progress, onClick, onReset, locked }) {
  const colorClass = locked
    ? "border-parchment-200 bg-parchment dark:border-navy-700 dark:bg-navy-800/60"
    : LEVEL_BORDER[level.color] || LEVEL_BORDER.green;
  return (
    <div className={`flex items-center gap-2 rounded-lg border-2 p-4 w-full transition-all ${colorClass}`}>
      <button onClick={onClick} className="flex min-w-0 flex-1 items-center gap-4 text-left">
        {locked ? (
          <span className="flex h-[60px] w-[60px] flex-shrink-0 items-center justify-center text-slate-400 dark:text-slate-500" aria-hidden><IconLock className="h-7 w-7" /></span>
        ) : (
          <ProgressCircle progress={progress} color={LEVEL_STROKE[level.color] || LEVEL_STROKE.green} />
        )}
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-navy-900 dark:text-parchment-50">{level.label}</p>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {level.lang} · {locked ? "Locked — unlock RA 10863" : progress > 0 ? `${Math.round(progress)}% completed` : "Not started"}
          </p>
        </div>
      </button>
      {onReset && progress > 0 && !locked && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onReset(); }}
          title="Reset the progress of this level"
          aria-label={`Reset progress — ${level.label}`}
          className="flex-shrink-0 whitespace-nowrap rounded-md border border-parchment-200 px-2.5 py-2 text-xs font-medium text-slate-500 active:bg-parchment dark:border-navy-700 dark:text-slate-400 dark:active:bg-navy-700"
        >
          ↺ Reset
        </button>
      )}
    </div>
  );
}

export function QuizQuestion({ level, questionData, onAnswer, answered, selected }) {
  const [inputValue, setInputValue] = useState("");
  const isLevel5 = level === "level5";
  const choices = questionData?.choices || {};
  const correct = questionData?.correct || "";
  const reason = questionData?.reason || "";
  const isRight = answersMatch(selected, correct);

  const handleChoiceClick = (choiceKey) => { if (!answered) onAnswer(choiceKey); };
  const handleInputSubmit = () => { if (!answered && inputValue.trim()) onAnswer(inputValue.trim()); };

  if (isLevel5) {
    return (
      <div className="space-y-4">
        <p className="font-display text-lg font-medium text-navy-900 dark:text-parchment-50">{questionData?.question || "No question available"}</p>
        <p className="text-sm text-slate-500 dark:text-slate-400">Type your answer below:</p>
        <div className="flex gap-2">
          <input type="text" value={inputValue} onChange={(e) => setInputValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && handleInputSubmit()} disabled={answered} placeholder="Type your answer here..." className="flex-1 rounded-md border border-parchment-200 bg-parchment-50 px-4 py-2 text-navy-900 focus:outline-none focus:ring-2 focus:ring-navy-900 dark:border-navy-700 dark:bg-navy-800 dark:text-parchment-50 dark:focus:ring-gold-500 disabled:opacity-50" />
          <button onClick={handleInputSubmit} disabled={answered || !inputValue.trim()} className="rounded-md bg-navy-900 px-6 py-2 text-sm font-semibold text-parchment-50 disabled:opacity-40 dark:bg-navy-700">Submit</button>
        </div>
        {answered && (
          <div className={`mt-4 flex items-start gap-2 rounded-md p-4 ${isRight ? "bg-verdigris/10 dark:bg-verdigris/20" : "bg-oxblood/10 dark:bg-oxblood/20"}`}>
            {isRight ? <IconCheckCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-verdigris dark:text-verdigris-300" /> : <IconXCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-oxblood dark:text-oxblood-300" />}
            <div>
              <p className={`font-medium ${isRight ? "text-verdigris dark:text-verdigris-300" : "text-oxblood dark:text-oxblood-300"}`}>{isRight ? "Correct!" : `Incorrect. The correct answer is: ${correct}`}</p>
              {reason && <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{reason}</p>}
            </div>
          </div>
        )}
      </div>
    );
  }

  const choiceKeys = ["A", "B", "C", "D"];
  return (
    <div className="space-y-4">
      <p className="font-display text-lg font-medium text-navy-900 dark:text-parchment-50">{questionData?.question || "No question available"}</p>
      <div className="space-y-2">
        {choiceKeys.map((key) => {
          const label = choices[key] || "";
          const isSelected = selected === key;
          const isCorrect = answered && key === correct;
          const isWrong = answered && isSelected && key !== correct;
          const choiceClass = answered
            ? isCorrect ? "border-verdigris bg-verdigris/10 dark:border-verdigris/70 dark:bg-verdigris/20"
              : isWrong ? "border-oxblood bg-oxblood/10 dark:border-oxblood/70 dark:bg-oxblood/20"
              : "border-parchment-200 bg-parchment-50 dark:border-navy-700 dark:bg-navy-800"
            : isSelected ? "border-seal dark:border-gold-400"
              : "border-parchment-200 bg-parchment-50 hover:border-navy-700 dark:border-navy-700 dark:bg-navy-800 dark:hover:border-slate-500";
          return (
            <button key={key} onClick={() => handleChoiceClick(key)} disabled={answered} className={`block w-full rounded-lg border-2 px-4 py-3 text-left text-sm transition-colors ${choiceClass} ${!answered && "cursor-pointer"} disabled:cursor-default`}>
              <span className="font-semibold">{key}.</span> {label}
            </button>
          );
        })}
      </div>
      {answered && (
        <div className={`mt-4 flex items-start gap-2 rounded-md p-4 ${isRight ? "bg-verdigris/10 dark:bg-verdigris/20" : "bg-oxblood/10 dark:bg-oxblood/20"}`}>
          {isRight ? <IconCheckCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-verdigris dark:text-verdigris-300" /> : <IconXCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-oxblood dark:text-oxblood-300" />}
          <div>
            <p className={`font-medium ${isRight ? "text-verdigris dark:text-verdigris-300" : "text-oxblood dark:text-oxblood-300"}`}>{isRight ? "Correct!" : `Incorrect. The correct answer is: ${correct}`}</p>
            {reason && <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{reason}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

// Clears the saved progress + saved answers for ONE level of ONE quiz
// (progressKey = title string for RA10863, or batch id in Dev Panel).
// Mirrors the exact localStorage keys QuizPlayView below reads/writes, so
// after calling this, re-opening that level starts fresh at question 1
// with a clean 0% — the OTHER levels, and the quiz questions themselves,
// are never touched. Safe to call even if nothing was saved yet.
export function resetLevelProgress(progressKey, level) {
  if (!progressKey || !level) return;
  try {
    localStorage.removeItem(`quiz_answers_${progressKey}_${level}`);
  } catch {}
  try {
    const key = `quiz_progress_${progressKey}`;
    const saved = JSON.parse(localStorage.getItem(key) || "{}");
    if (saved && typeof saved === "object" && level in saved) {
      delete saved[level];
      localStorage.setItem(key, JSON.stringify(saved));
    }
  } catch {}
}

// progressKey identifies WHERE to save/read progress (localStorage key
// `quiz_progress_${progressKey}`). Pass a stable id — a batch id while
// testing in Dev Panel, or the title string once baked into quizData.json.
// Guard: Level 1 is free for everyone; Levels 2-5 need RA 10863 (CL).
// This also blocks the "Continue" shortcut from reopening a locked level.
export function QuizPlayView(props) {
  const { profile, setOverlayOpen, setIntentPlanId } = useAuth();
  if (!isRaLevelUnlocked(profile, props.level)) {
    return (
      <div className="flex flex-col items-center gap-3 py-10 text-center">
        <span className="text-slate-400 dark:text-slate-500" aria-hidden><IconLock className="h-10 w-10" /></span>
        <p className="text-lg font-semibold text-navy-900 dark:text-parchment-50">This level is locked</p>
        <p className="max-w-xs text-sm text-slate-500 dark:text-slate-400">
          Levels 2–5 are in English and unlock with RA 10863 (CMTA). Level 1 (Filipino version) stays free.
        </p>
        <button
          onClick={() => { setIntentPlanId("CL"); setOverlayOpen(true); }}
          className="rounded-md bg-navy-900 px-5 py-2.5 text-sm font-semibold text-parchment-50 active:bg-navy-800 dark:bg-navy-700"
        >
          Unlock RA 10863
        </button>
        <button onClick={props.onBack} className="text-sm text-slate-400">{props.backLabel || "← Back"}</button>
      </div>
    );
  }
  return <QuizPlayViewInner {...props} />;
}

function QuizPlayViewInner({ title, entries, level, onBack, progressKey, backLabel = "← Back" }) {
  const answerStorageKey = progressKey ? `quiz_answers_${progressKey}_${level}` : null;
  const [currentIndex, setCurrentIndex] = useState(() => {
    if (!answerStorageKey) return 0;
    try {
      const saved = JSON.parse(localStorage.getItem(answerStorageKey) || "null");
      return saved?.currentIndex || 0;
    } catch { return 0; }
  });
  const [answers, setAnswers] = useState(() => {
    if (!answerStorageKey) return {};
    try {
      const saved = JSON.parse(localStorage.getItem(answerStorageKey) || "null");
      return saved?.answers || {};
    } catch { return {}; }
  });
  const [progress, setProgress] = useState(0);
  const [score, setScore] = useState(0);

  const nodeIds = Object.keys(entries);
  const totalQuestions = nodeIds.length;
  const currentId = nodeIds[Math.min(currentIndex, Math.max(0, totalQuestions - 1))] || null;
  const currentEntry = currentId ? entries[currentId] : null;
  const currentQuestion = currentEntry?.[level] || null;
  const currentAnswer = currentId ? answers[currentId] : null;
  const isAnswered = currentAnswer !== undefined && currentAnswer !== null;

  useEffect(() => {
    if (progressKey && !String(progressKey).startsWith("issuance-")) saveLastQuizPosition(progressKey, level);
  }, [progressKey, level]);

  useEffect(() => {
    if (!answerStorageKey) return;
    try {
      localStorage.setItem(answerStorageKey, JSON.stringify({ currentIndex, answers }));
    } catch {}
  }, [answerStorageKey, currentIndex, answers]);

  useEffect(() => {
    if (totalQuestions === 0) return;
    const answeredIds = Object.keys(answers).filter((id) => answers[id] !== undefined && answers[id] !== null);
    const progressPct = (answeredIds.length / totalQuestions) * 100;
    setProgress(progressPct);
    const correctCount = answeredIds.filter((id) => answersMatch(entries[id]?.[level]?.correct, answers[id])).length;
    setScore(totalQuestions ? (correctCount / totalQuestions) * 100 : 0);
    if (progressKey) {
      try {
        const key = `quiz_progress_${progressKey}`;
        const saved = JSON.parse(localStorage.getItem(key) || "{}");
        saved[level] = progressPct;
        localStorage.setItem(key, JSON.stringify(saved));
      } catch {}
    }
  }, [answers, totalQuestions, entries, level, progressKey]);

  const handleAnswer = (answer) => { if (currentId && !answers[currentId]) setAnswers((prev) => ({ ...prev, [currentId]: answer })); };
  const goToPrevious = () => { if (currentIndex > 0) setCurrentIndex(currentIndex - 1); };
  const goToNext = () => { if (currentIndex < totalQuestions - 1) setCurrentIndex(currentIndex + 1); };
  const goToQuestion = (index) => setCurrentIndex(index);

  if (totalQuestions === 0) {
    return (
      <div className="flex h-64 flex-col items-center justify-center text-center text-slate-500 dark:text-slate-400">
        <p className="text-lg font-medium">No questions available for this level.</p>
        <p className="text-sm">Try importing quiz data first.</p>
      </div>
    );
  }

  const levelLabel = LEVELS.find((l) => l.id === level)?.label || level;

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <button onClick={onBack} className="flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-parchment dark:text-slate-300 dark:hover:bg-navy-800">{backLabel}</button>
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium text-slate-600 dark:text-slate-300">{levelLabel}</span>
          <span className="text-xs text-slate-400 dark:text-slate-500">{currentIndex + 1} / {totalQuestions}</span>
        </div>
      </div>

      {title && (
        <div className="mb-3 text-center">
          <span className="text-xs font-semibold text-slate-400 dark:text-slate-500">{title}</span>
        </div>
      )}

      <div className="mb-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <span>Progress: {Math.round(progress)}%</span>
        <span>Score: {Math.round(score)}%</span>
      </div>

      <div className="mb-3 h-1 w-full rounded-full bg-parchment-200 dark:bg-navy-700">
        <div className="h-1 rounded-full bg-navy-900 transition-all duration-300 dark:bg-gold-500" style={{ width: `${progress}%` }} />
      </div>

      <div className="mb-4 flex flex-wrap gap-1">
        {nodeIds.map((id, idx) => {
          const isAnsweredDot = answers[id] !== undefined && answers[id] !== null;
          const isActive = idx === currentIndex;
          const q = entries[id]?.[level];
          const isCorrect = answersMatch(answers[id], q?.correct);
          const dotColor = isAnsweredDot ? (isCorrect ? "bg-verdigris dark:bg-verdigris-300" : "bg-oxblood dark:bg-oxblood-300") : "bg-slate-300 dark:bg-slate-600";
          return <button key={id} onClick={() => goToQuestion(idx)} className={`h-3 w-3 rounded-full transition-all ${isActive ? "scale-125" : ""} ${dotColor}`} title={`Question ${idx + 1}`} />;
        })}
      </div>

      <div className="rounded-lg border border-parchment-200 bg-parchment-50 p-6 dark:border-navy-700 dark:bg-navy-800">
        <QuizQuestion key={currentId} level={level} questionData={currentQuestion} onAnswer={handleAnswer} answered={isAnswered} selected={currentAnswer} />
      </div>

      <div className="mt-4 flex justify-between">
        <button onClick={goToPrevious} disabled={currentIndex === 0} className="rounded-lg border border-parchment-200 px-4 py-2 text-sm font-medium text-slate-600 disabled:opacity-40 dark:border-navy-700 dark:text-slate-300">Previous</button>
        <button onClick={goToNext} disabled={currentIndex === totalQuestions - 1} className="rounded-lg border border-parchment-200 px-4 py-2 text-sm font-medium text-slate-600 disabled:opacity-40 dark:border-navy-700 dark:text-slate-300">Next</button>
      </div>

      <div className="mt-4 text-center text-xs text-slate-400 dark:text-slate-500">{Math.round(progress)}% complete · {Math.round(score)}% score</div>
    </div>
  );
}
```

## File: ./frontend/src/components/AccountOverlay.jsx
```
import { useState, useEffect } from "react";
import { useBackClose } from "../backNav";
import { useAuth } from "../authContext";
import { PAYMENT_METHODS, PLANS, generateReferenceCode, submitPendingPurchase } from "../payments";
import { TRIAL_DAYS, getSubjectInfo, getClTrialInfo, formatTimeLeft, formatDateShort } from "../access";

const SUBJECT_LABELS = { CL: "RA 10863 (CMTA)", TL: "Tariff Law", CDP: "Customs Documentation & Procedures", PC: "Practical Computations", TCP: "Tariff Commission Primer" };

const ICONS = {
  warning: <><path d="M12 9v4" /><circle cx="12" cy="16.2" r="0.3" fill="currentColor" /><path d="M10.3 3.9 2.5 18a1.8 1.8 0 0 0 1.6 2.7h15.8a1.8 1.8 0 0 0 1.6-2.7L13.7 3.9a1.8 1.8 0 0 0-3.4 0Z" /></>,
  infinity: <path d="M6.5 15.5a3.5 3.5 0 1 1 0-7c2.5 0 3.5 2.5 5.5 5s3 2 4 2a3.5 3.5 0 1 0 0-7c-1 0-2 0-4 2.5s-3 5-5.5 5Z" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>,
  tag: <><path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z" /><circle cx="7.5" cy="7.5" r="1" fill="currentColor" /></>,
  lock: <><rect x="4.5" y="10.5" width="15" height="9" rx="2" /><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5" /></>,
  crown: <path d="M4 18h16M4 18l-1.3-9 5 3.5L12 6l4.3 6.5 5-3.5L20 18" />,
  check: <path d="M20 6 9 17l-5-5" />,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></>,
  download: <><path d="M12 4v11" /><path d="M7 11l5 5 5-5" /><path d="M5 20h14" /></>,
  back: <path d="M15 6l-6 6 6 6" />,
};
function Icon({ name, className }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      {ICONS[name] || null}
    </svg>
  );
}

function formatDate(ts) {
  try {
    const d = new Date(ts);
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  } catch {
    return "";
  }
}

export default function AccountOverlay() {
  const {
    user, profile, loading, needsFullName, deviceLimitReached, currentDeviceId,
    overlayOpen, setOverlayOpen, authError, signingIn,
    signInWithGoogle, signOutUser, completeFullName, removeDevice,
    profileError, access, intentPlanId, setIntentPlanId,
  } = useAuth();
  const [nameInput, setNameInput] = useState("");

  // Phase 3 — plan-selection + payment flow state.
  // step: "profile" | "payment-method" | "qr"
  const [step, setStep] = useState("profile");
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [selectedMethod, setSelectedMethod] = useState(null);
  const [referenceCode, setReferenceCode] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [copied, setCopied] = useState("");

  // Reset ang payment flow tuwing magsasara ang overlay, para hindi
  // ma-stuck ang susunod na pagbukas sa gitna ng isang lumang flow.
  useEffect(() => {
    if (!overlayOpen) {
      setStep("profile");
      setSelectedPlan(null);
      setSelectedMethod(null);
      setReferenceCode(null);
      setSubmitted(false);
      setSubmitting(false);
    }
  }, [overlayOpen]);

  // Galing sa Paywall: diretso sa payment method ng napiling plan.
  useEffect(() => {
    if (!overlayOpen || !intentPlanId || !user || !profile) return;
    const plan = PLANS.find((pl) => pl.id === intentPlanId) || null;
    setIntentPlanId(null);
    if (!plan) return;
    setSelectedPlan(plan);
    setSelectedMethod(null);
    setSubmitted(false);
    setReferenceCode(generateReferenceCode(plan.id));
    setStep("payment-method");
  }, [overlayOpen, intentPlanId, user, profile]);

  // Back button / swipe-back: isara ang overlay sa halip na lumabas sa app.
  useBackClose(overlayOpen, () => setOverlayOpen(false));

  if (!overlayOpen) return null;

  const startPurchase = (plan) => {
    setSelectedPlan(plan);
    setSelectedMethod(null);
    setSubmitted(false);
    setReferenceCode(generateReferenceCode(plan.id));
    setStep("payment-method");
  };

  const copyText = async (key, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(""), 1500);
    } catch (_) {
      window.prompt("Copy this:", text);
    }
  };

  const selectMethod = (methodId) => {
    setSelectedMethod(methodId);
    setStep("qr");
  };

  const backToProfile = () => {
    setStep("profile");
    setSelectedPlan(null);
    setSelectedMethod(null);
    setSubmitted(false);
  };

  const backToMethods = () => {
    setStep("payment-method");
    setSelectedMethod(null);
    setSubmitted(false);
  };

  const confirmPaid = async () => {
    if (!user || !selectedPlan || !selectedMethod || !referenceCode) return;
    setSubmitting(true);
    try {
      await submitPendingPurchase(user.uid, {
        planId: selectedPlan.id,
        subjects: selectedPlan.subjects,
        price: selectedPlan.price,
        method: selectedMethod,
        referenceCode,
      });
      setSubmitted(true);
    } catch (err) {
      console.warn("submitPendingPurchase failed:", err);
      alert("Could not submit. Please try again:\n" + (err?.message || err));
    } finally {
      setSubmitting(false);
    }
  };

  const clTrial = getClTrialInfo(profile);
  const activeMethod = PAYMENT_METHODS.find((m) => m.id === selectedMethod) || null;
  const planNote = selectedPlan
    ? "All Access · everything unlocked · valid for " + selectedPlan.days + " days"
    : "";

  let appAccessStatus = null;
  if (access?.state === "admin") appAccessStatus = { icon: "crown", text: "Admin" };
  else if (access?.state === "member") appAccessStatus = { icon: "check", text: "Access active (practice subscriber)" };
  else if (access?.state === "paid") appAccessStatus = { icon: "check", text: `Active until ${formatDateShort(access.app.expiresAt)} (${formatTimeLeft(access.msLeft)} left)` };
  else if (access?.state === "trial") appAccessStatus = { icon: "tag", text: `Free trial: ${formatTimeLeft(access.msLeft)} left` };
  else if (access?.state === "expired" || access?.state === "loading") appAccessStatus = { icon: "clock", text: "Your trial has ended. Get the Promo bundle above." };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center"
      onClick={() => setOverlayOpen(false)}
    >
      <div
        className="max-h-[85vh] w-full overflow-y-auto rounded-t-xl bg-parchment-50 p-5 dark:bg-slate-800 sm:max-w-sm sm:rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {loading && <p className="py-8 text-center text-slate-400">Loading...</p>}

        {!loading && !user && (
          <div className="space-y-4 py-4 text-center">
            <p className="text-lg font-semibold text-navy-900 dark:text-parchment-50">
              Sign in with Google to start your {TRIAL_DAYS}-day free trial
            </p>
            <button
              onClick={signInWithGoogle}
              disabled={signingIn}
              className="w-full rounded-xl bg-navy-900 px-4 py-3 font-medium text-white disabled:opacity-50 dark:bg-navy-700"
            >
              {signingIn ? "Waiting for Google..." : "Sign in with Google"}
            </button>
            {authError && <p className="text-sm text-red-600 dark:text-red-400">{authError}</p>}
            <button onClick={() => setOverlayOpen(false)} className="text-sm text-slate-400">Cancel</button>
          </div>
        )}

        {!loading && user && deviceLimitReached && (
          <div className="space-y-3 py-2">
            <p className="text-lg font-semibold text-navy-900 dark:text-parchment-50">
              This Google account is already signed in on 2 devices
            </p>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Remove one device below to use it here.
            </p>
            <div className="space-y-2">
              {(profile?.devices || []).map((d) => (
                <div key={d.id} className="flex items-center justify-between rounded-lg bg-parchment p-3 dark:bg-navy-900/40">
                  <div>
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200">{d.label}</p>
                    <p className="text-xs text-slate-400">Last active: {formatDate(d.lastActive)}</p>
                  </div>
                  <button
                    onClick={() => removeDevice(d.id)}
                    className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 dark:border-red-800 dark:text-red-400"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
            <button onClick={signOutUser} className="w-full text-sm text-slate-400">Sign out</button>
          </div>
        )}

        {!loading && user && !deviceLimitReached && needsFullName && (
          <div className="space-y-3 py-2">
            <p className="text-lg font-semibold text-navy-900 dark:text-parchment-50">What is your full name?</p>
            <input
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Full name"
              className="w-full rounded-xl border border-parchment-200 px-4 py-3 dark:border-navy-700 dark:bg-navy-900 dark:text-slate-100"
            />
            <button
              disabled={!nameInput.trim()}
              onClick={() => completeFullName(nameInput.trim())}
              className="w-full rounded-xl bg-navy-900 px-4 py-3 font-medium text-white disabled:opacity-40 dark:bg-navy-700"
            >
              Done
            </button>
          </div>
        )}

        {!loading && user && !deviceLimitReached && !needsFullName && step === "profile" && (
          <div className="space-y-4 py-2">
            {profileError && (
              <div className="flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300">
                <Icon name="warning" className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" /> Your account could not be saved to the server. Error: {profileError}
              </div>
            )}
            <div className="flex items-center gap-3">
              {profile?.photoURL && (
                <img src={profile.photoURL} alt="" className="h-14 w-14 rounded-full object-cover" />
              )}
              <div>
                <p className="font-semibold text-navy-900 dark:text-parchment-50">{profile?.fullName}</p>
                <p className="text-xs text-slate-400">{profile?.email}</p>
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">Practice Questions</p>
              <div className="space-y-1.5">
                {Object.keys(SUBJECT_LABELS).map((code) => {
                  const info = getSubjectInfo(profile, code);
                  let status;
                  if (info.active) status = info.lifetime ? "♾️ Lifetime access" : "Active until " + formatDateShort(info.expiresAt) + " · " + formatTimeLeft(info.msLeft) + " left";
                  else if (info.owned) status = "⏳ Expired on " + formatDateShort(info.expiresAt);
                  else if (code === "CL") status = clTrial.active ? "🎁 Trial: " + formatTimeLeft(clTrial.msLeft) + " left" : "Level 1 free · Levels 2–5 locked";
                  else status = "First 10 items free";
                  return (
                    <div key={code} className="flex items-center justify-between rounded-lg bg-parchment px-3 py-2 text-sm dark:bg-navy-900/40">
                      <span className="min-w-0 pr-2">
                        <span className="block text-slate-600 dark:text-slate-300">{SUBJECT_LABELS[code]}</span>
                        <span className={"flex items-center gap-1 text-[11px] " + (info.active ? "text-verdigris dark:text-verdigris-300" : "text-slate-400")}>{status.icon && <Icon name={status.icon} className="h-3 w-3 flex-shrink-0" />}{status.text}</span>
                      </span>
                      {info.active ? (
                        <span className="flex-shrink-0 font-medium text-verdigris dark:text-verdigris-300">Unlocked</span>
                      ) : (
                        <span className="flex flex-shrink-0 items-center gap-1 text-xs font-medium text-slate-400"><Icon name="lock" className="h-3 w-3" /> Locked</span>
                      )}
                    </div>
                  );
                })}
              </div>
              {PLANS.map((plan) => (
                <button
                  key={plan.id}
                  onClick={() => startPurchase(plan)}
                  className="mt-2 w-full rounded-xl border-2 border-gold-500 bg-navy-900 px-3 py-3 text-center text-white active:bg-navy-800 dark:bg-navy-700"
                >
                  <span className="block text-sm font-extrabold">🔥 {plan.label} — ₱{plan.price}</span>
                  <span className="mt-1 block text-[11px] font-normal opacity-90">{plan.tagline}</span>
                  <span className="mt-1 block text-[11px] font-normal opacity-90">Unlocks EVERYTHING: RA 10863 (all 5 levels) · CDP · TL · PC · TCP + full App Access</span>
                  <span className="mt-1 flex items-center justify-center gap-1 text-[11px] font-semibold text-gold-400"><Icon name="clock" className="h-3 w-3" /> Valid for {plan.days} days only</span>
                </button>
              ))}
            </div>

            <div>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">App Access</p>
              <div className="mb-2 rounded-lg bg-parchment px-3 py-2 text-sm text-slate-600 dark:bg-navy-900/40 dark:text-slate-300">
                {access?.state === "admin" && <span>👑 Admin</span>}
                {access?.state === "member" && <span>✅ Access active (practice subscriber)</span>}
                {access?.state === "paid" && <span>✅ Active until {formatDateShort(access.app.expiresAt)} ({formatTimeLeft(access.msLeft)} left)</span>}
                {access?.state === "trial" && <span>🎁 Free trial: {formatTimeLeft(access.msLeft)} left</span>}
                {(access?.state === "expired" || access?.state === "loading") && <span>⏳ Your trial has ended. Get the Promo bundle above.</span>}
              </div>
              {(profile?.pendingAccess || []).length > 0 && (
                <p className="mb-2 flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/20 dark:text-amber-300">
                  <Icon name="clock" className="h-3.5 w-3.5 flex-shrink-0" /> App Access payment pending ({profile.pendingAccess[profile.pendingAccess.length - 1].referenceCode}) — waiting for confirmation.
                </p>
              )}
              {(profile?.pendingPurchases || []).length > 0 && (
                <p className="mb-2 flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/20 dark:text-amber-300">
                  <Icon name="clock" className="h-3.5 w-3.5 flex-shrink-0" /> Practice payment pending ({profile.pendingPurchases[profile.pendingPurchases.length - 1].referenceCode}) — waiting for confirmation.
                </p>
              )}

            </div>

            <div>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
                Devices ({(profile?.devices || []).length}/2)
              </p>
              <div className="space-y-1.5">
                {(profile?.devices || []).map((d) => (
                  <div key={d.id} className="flex items-center justify-between rounded-lg bg-parchment px-3 py-2 dark:bg-navy-900/40">
                    <div>
                      <p className="text-sm text-slate-600 dark:text-slate-300">
                        {d.label} {d.id === currentDeviceId && <span className="text-verdigris dark:text-verdigris-300">(this device)</span>}
                      </p>
                      <p className="text-xs text-slate-400">{formatDate(d.lastActive)}</p>
                    </div>
                    <button
                      onClick={() => removeDevice(d.id)}
                      className="rounded-lg border border-red-200 px-2.5 py-1 text-xs text-red-600 dark:border-red-800 dark:text-red-400"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <button
              onClick={signOutUser}
              className="w-full rounded-xl border border-parchment-200 px-4 py-2.5 text-sm font-medium text-slate-500 dark:border-navy-700 dark:text-slate-300"
            >
              Sign out
            </button>
            <button onClick={() => setOverlayOpen(false)} className="w-full text-sm text-slate-400">Close</button>
          </div>
        )}

        {!loading && user && !deviceLimitReached && !needsFullName && step === "payment-method" && selectedPlan && (
          <div className="space-y-4 py-2">
            <button onClick={backToProfile} className="flex items-center gap-1 text-sm text-slate-400"><Icon name="back" className="h-3.5 w-3.5" /> Back</button>
            <div className="rounded-xl bg-parchment p-4 text-center dark:bg-navy-900/40">
              <p className="text-sm text-slate-500 dark:text-slate-400">{selectedPlan.label}</p>
              <p className="text-2xl font-bold text-navy-900 dark:text-parchment-50">₱{selectedPlan.price}</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{planNote}</p>
            </div>
            <p className="text-sm font-medium text-slate-600 dark:text-slate-300">Choose a payment method:</p>
            <div className="space-y-2">
              {PAYMENT_METHODS.map((m) => (
                <button
                  key={m.id}
                  onClick={() => selectMethod(m.id)}
                  className="w-full rounded-xl border border-parchment-200 px-4 py-3 text-left text-sm font-semibold text-slate-700 active:bg-parchment dark:border-navy-700 dark:text-slate-200 dark:active:bg-slate-900/40"
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {!loading && user && !deviceLimitReached && !needsFullName && step === "qr" && selectedPlan && activeMethod && (
          <div className="space-y-4 py-2">
            {!submitted ? (
              <>
                <button onClick={backToMethods} className="flex items-center gap-1 text-sm text-slate-400"><Icon name="back" className="h-3.5 w-3.5" /> Back</button>
                <div className="rounded-xl border-2 border-red-500 bg-red-50 p-3 text-center dark:border-red-400 dark:bg-red-950/30">
                  <p className="flex items-start gap-1.5 text-left text-sm font-bold leading-snug text-red-700 dark:text-red-300">
                    <Icon name="warning" className="mt-0.5 h-4 w-4 flex-shrink-0" />
                    Ilagay sa note ang iyong email address para makita namin na ikaw talaga ang nag-avail, and wait for our confirmation.
                  </p>
                  {profile?.email && (
                    <div className="mt-1 flex items-center justify-center gap-2">
                      <p className="flex items-center gap-1 break-all text-xs font-semibold text-slate-700 dark:text-slate-200"><Icon name="mail" className="h-3.5 w-3.5 flex-shrink-0" /> {profile.email}</p>
                      <button onClick={() => copyText("email", profile.email)} className="flex-shrink-0 rounded-full border border-slate-300 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 active:bg-slate-100 dark:border-navy-700 dark:text-slate-300">{copied === "email" ? "Copied ✓" : "Copy"}</button>
                    </div>
                  )}
                </div>
                <img
                  src={activeMethod.qr}
                  alt={`${activeMethod.label} QR code`}
                  className="mx-auto w-full max-w-[280px] rounded-xl border border-parchment-200 dark:border-navy-700"
                />
                <a href={activeMethod.qr} download={activeMethod.id + "-qr.png"} className="mx-auto flex w-fit items-center gap-1.5 rounded-full border border-parchment-200 px-4 py-1.5 text-xs font-semibold text-slate-600 active:bg-parchment dark:border-navy-700 dark:text-slate-300"><Icon name="download" className="h-3.5 w-3.5" /> Save QR (or take a screenshot)</a>
                <div className="rounded-xl bg-amber-50 p-3 text-center dark:bg-amber-950/30">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Reference Code — write it in the payment note</p>
                  <div className="flex items-center justify-center gap-2">
                    <p className="text-xl font-bold tracking-widest text-navy-900 dark:text-amber-400">{referenceCode}</p>
                    <button onClick={() => copyText("ref", referenceCode)} className="flex-shrink-0 rounded-full border border-slate-300 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 active:bg-slate-100 dark:border-navy-700 dark:text-slate-300">{copied === "ref" ? "Copied ✓" : "Copy"}</button>
                  </div>
                </div>
                <p className="text-center text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  1. Scan the QR code with your {activeMethod.label} app.<br />
                  2. Pay ₱{selectedPlan.price} and write your email address + the reference code in the note/message.<br />
                  3. Tap "I've paid" below.
                </p>
                {/* Naka-pin sa baba ng popup: laging kita, hindi na kailangang mag-scroll */}
                <div
                  className="sticky -bottom-5 -mx-5 -mb-7 border-t border-parchment-200 bg-parchment-50 px-5 pt-3 dark:border-navy-700 dark:bg-navy-800"
                  style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 12px)" }}
                >
                  <p className="mb-2 text-center text-[11px] text-slate-500 dark:text-slate-400">Tap only after you have sent the payment.</p>
                  <button
                    onClick={confirmPaid}
                    disabled={submitting}
                    className="w-full rounded-xl bg-navy-900 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50 dark:bg-navy-700"
                  >
                    {submitting ? "Submitting..." : "✅ I've paid"}
                  </button>
                </div>
              </>
            ) : (
              <div className="space-y-3 py-4 text-center">
                <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-seal text-seal dark:border-gold-400 dark:text-gold-400" aria-hidden><Icon name="clock" className="h-6 w-6" /></span>
                <p className="font-semibold text-navy-900 dark:text-parchment-50">Your purchase is pending</p>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  It will be confirmed manually within a few hours. Reference code: <span className="font-semibold">{referenceCode}</span>
                </p>
                <button
                  onClick={backToProfile}
                  className="w-full rounded-xl border border-parchment-200 px-4 py-2.5 text-sm font-medium text-slate-500 dark:border-navy-700 dark:text-slate-300"
                >
                  Back to Profile
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
```

## File: ./frontend/src/components/AccountButton.jsx
```
import { useState } from "react";
import { useAuth } from "../authContext";

// Framed "Profile" button: the avatar and the word "Profile" sit inside one bordered box,
// so users can tell at a glance that it is tappable (a bare Google photo looks like decoration).
export default function AccountButton() {
  const { profile, setOverlayOpen } = useAuth();
  const [imgFailed, setImgFailed] = useState(false);
  const showPhoto = !!profile?.photoURL && !imgFailed;
  return (
    <button
      onClick={() => setOverlayOpen(true)}
      aria-label="Open profile"
      className="flex h-11 w-11 flex-shrink-0 touch-manipulation flex-col items-center justify-center gap-0.5 rounded-xl border border-parchment-200 bg-parchment-50 shadow-sm active:bg-parchment dark:border-navy-700 dark:bg-navy-800 dark:active:bg-navy-700"
    >
      {showPhoto ? (
        <img
          src={profile.photoURL}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-5 w-5 rounded-full object-cover"
        />
      ) : (
        <svg className="h-4 w-4 text-navy-700 dark:text-parchment-50" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="12" cy="8" r="3.4" />
          <path d="M5 20c1.3-3.6 4.2-5.5 7-5.5s5.7 1.9 7 5.5" />
        </svg>
      )}
      <span className="text-[9px] font-semibold leading-none text-slate-600 dark:text-slate-300">Profile</span>
    </button>
  );
}
```

## File: ./frontend/src/components/AccessGate.jsx
```
import logoImg from "../assets/logo.png";
import { useState, useEffect, useRef, lazy, Suspense } from "react";
import { useAuth } from "../authContext";
import { TRIAL_DAYS, DAY_MS, formatTimeLeft, formatDateShort, toMs } from "../access";
import { PLANS, FROM_PRICE } from "../payments";
import { useUpdateAvailable, getRemoteId, applyUpdate } from "../updateCheck";
import { LegalGate, LegalLinkButton } from "./LegalNotice";

const ChapterBrowser = lazy(() => import("../pages/ChapterBrowser"));
const QuizHub = lazy(() => import("../pages/QuizHub"));

const STEP_ICONS = {
  scale: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2" fill="currentColor" /></>,
  book: <><path d="M3 5c3-1.4 6-1.4 9 0M12 5c3-1.4 6-1.4 9 0M3 5v13c3-1.4 6-1.4 9 0M12 5v13c3-1.4 6-1.4 9 0" /></>,
  highlighter: <><path d="M3 21v-3.5L14.5 6a2.1 2.1 0 0 1 3 3L6 21H3Z" /><path d="M13 7l4 4" /></>,
  note: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></>,
  spark: <path d="M12 3c.8 4 2.2 5.4 6.2 6.2-4 .8-5.4 2.2-6.2 6.2-.8-4-2.2-5.4-6.2-6.2 4-.8 5.4-2.2 6.2-6.2Z" />,
  search: <><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></>,
  edit: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></>,
  tag: <><path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z" /><circle cx="7.5" cy="7.5" r="1" fill="currentColor" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8v.01" /></>,
  signal: <><path d="M4 20h2v-6H4v6Zm6.5 0h2V9h-2v11Zm6.5 0h2V4h-2v16Z" /></>,
  new: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 3" /></>,
};
function StepIcon({ name, className }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      {STEP_ICONS[name] || null}
    </svg>
  );
}

function Splash({ text }) {
  return (
    <div className="safe-top flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-parchment px-6 text-center dark:bg-navy-950">
      <img src={logoImg} alt="Customs Tech" draggable={false} className="h-20 w-20 rounded-full object-contain" />
      <div
        className="h-9 w-9 animate-spin rounded-full border-4 border-parchment-200 border-t-navy-900 dark:border-navy-700 dark:border-t-gold-400"
        role="status"
        aria-label="Loading"
      />
      <p className="text-sm font-medium text-slate-600 dark:text-slate-300">{text}</p>
      <p className="flex items-start gap-1.5 max-w-xs rounded-xl bg-parchment-50/80 px-4 py-3 text-left text-xs leading-relaxed text-slate-500 shadow-sm dark:bg-navy-900/70 dark:text-slate-400">
        <StepIcon name="info" className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-seal dark:text-gold-400" />
        <span>
          <span className="font-semibold">Tip:</span> If loading is slow, turn Airplane Mode on and then off again, without leaving the app. This refreshes your connection so the app loads faster.
        </span>
      </p>
    </div>
  );
}

// ── Guest: pasok agad sa BUONG app (walang login, walang tutorial) ───
// Countdown: ilang segundo ang libreng preview ng guest kada araw.
// Gawing 0 kung ayaw mo ng countdown (libre ang guest, walang lock).
const GUEST_PREVIEW_SECONDS = 300;
const GUEST_CLOCK_KEY = "cuble_guest_clock";

function readGuestUsed() {
  try {
    const d = JSON.parse(localStorage.getItem(GUEST_CLOCK_KEY) || "null");
    if (d && d.day === new Date().toDateString()) return Number(d.used) || 0;
  } catch (_) {}
  return 0;
}

// Tapos na ang preview: login na lang ang pwede.
function GuestLock() {
  const { signInWithGoogle, signingIn, authError } = useAuth();
  return (
    <div className="safe-top safe-bottom flex min-h-[100dvh] flex-col items-center justify-center bg-parchment px-5 py-6 dark:bg-navy-950">
      <div className="w-full max-w-md rounded-xl border border-parchment-200 bg-parchment-50 p-6 text-center dark:border-navy-700 dark:bg-navy-900">
        <img src={logoImg} alt="Customs Tech" draggable={false} className="mx-auto mb-3 h-16 w-16 rounded-full object-contain" />
        <h1 className="text-xl font-bold text-navy-900 dark:text-parchment-50">Enjoying the app?</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          Your free preview for today is over. Log in with Google to keep going and start your {TRIAL_DAYS}-day free trial of the whole app.
        </p>
        {authError && <p className="mt-3 text-xs text-red-600 dark:text-red-400">{authError}</p>}
        <p className="mx-auto mt-4 mb-2 max-w-xs text-[11px] leading-snug text-slate-500 dark:text-slate-400">
          After you log in you will be asked to accept the{" "}
          <LegalLinkButton className="font-semibold text-navy-900 dark:text-gold-400">Privacy Notice &amp; Terms</LegalLinkButton>.
        </p>
        <button onClick={signInWithGoogle} disabled={signingIn} className="flex h-12 w-full items-center justify-center gap-1.5 rounded-xl bg-gold-500 text-sm font-bold text-navy-900 shadow-sm active:bg-gold-600 disabled:opacity-50">
          {signingIn ? "Waiting for Google..." : <><StepIcon name="tag" className="h-4 w-4" /> Login with Google</>}
        </button>
      </div>
    </div>
  );
}

function GuestApp() {
  const { overlayOpen, setOverlayOpen } = useAuth();
  const [used, setUsed] = useState(readGuestUsed);
  const overlayRef = useRef(overlayOpen);
  overlayRef.current = overlayOpen;
  const limited = GUEST_PREVIEW_SECONDS > 0;
  const left = limited ? Math.max(0, GUEST_PREVIEW_SECONDS - used) : null;

  // Tumatakbo lang ang oras kapag nakikita ang app at hindi nagla-login.
  useEffect(() => {
    if (!limited) return undefined;
    const id = setInterval(() => {
      if (document.visibilityState === "hidden" || overlayRef.current) return;
      setUsed((u) => u + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [limited]);

  // Naka-save para hindi ma-reset ng refresh.
  useEffect(() => {
    if (!limited) return;
    try { localStorage.setItem(GUEST_CLOCK_KEY, JSON.stringify({ day: new Date().toDateString(), used })); } catch (_) {}
  }, [used, limited]);

  if (limited && left <= 0) return <GuestLock />;

  const mm = limited ? Math.floor(left / 60) : 0;
  const ss = limited ? String(left % 60).padStart(2, "0") : "00";
  return (
    <>
      <ChapterBrowser guest />
      {limited && !overlayOpen && (
        <div
          className={"fixed left-1/2 z-[45] flex -translate-x-1/2 items-center gap-2 rounded-full bg-navy-900/95 px-3 py-1.5 text-xs font-semibold text-white shadow-lg backdrop-blur dark:bg-parchment-50/95 dark:text-navy-900" + (left <= 30 ? " animate-pulse" : "")}
          style={{ bottom: "calc(env(safe-area-inset-bottom) + 76px)" }}
        >
          <StepIcon name="clock" className="h-3.5 w-3.5" />
          <span>Free preview {mm}:{ss}</span>
          <button onClick={() => setOverlayOpen(true)} className="rounded-full bg-gold-500 px-2.5 py-1 text-[11px] text-navy-900 active:bg-gold-600">Sign in</button>
        </div>
      )}
    </>
  );
}

// ── Paywall: tapos na ang trial, plans lang ang makikita ─────────────
function Paywall({ onFree }) {
  const { user, profile, signOutUser, setOverlayOpen, setIntentPlanId } = useAuth();
  // Promo purchases are saved in pendingPurchases, so read both lists.
  const pending = [...(profile?.pendingPurchases || []), ...(profile?.pendingAccess || [])]
    .sort((a, b) => (a.requestedAt || 0) - (b.requestedAt || 0));

  const choose = (plan) => {
    setIntentPlanId(plan.id);
    setOverlayOpen(true);
  };

  return (
    <div className="safe-top safe-bottom flex min-h-[100dvh] flex-col items-center bg-parchment px-5 py-6 dark:bg-navy-950">
      <div className="w-full max-w-md space-y-4">
        <div className="text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-seal text-seal dark:border-gold-400 dark:text-gold-400" aria-hidden><StepIcon name="clock" className="h-6 w-6" /></span>
          <h1 className="mt-2 text-xl font-bold text-navy-900 dark:text-parchment-50">Your free trial has ended</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Choose a plan to continue. {user?.email}</p>
        </div>

        {pending.length > 0 && (
          <div className="flex items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-center text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-300">
            <StepIcon name="clock" className="h-4 w-4 flex-shrink-0" /> You have a pending payment ({pending[pending.length - 1].referenceCode}). Please wait for confirmation.
          </div>
        )}

        <div className="space-y-2">
          {PLANS.map((plan) => (
            <button key={plan.id} onClick={() => choose(plan)} className="w-full rounded-xl border-2 border-gold-500 bg-gold-50 px-4 py-4 text-left active:opacity-80 dark:border-gold-400 dark:bg-navy-900">
              <span className="flex items-center justify-between gap-3">
                <span>
                  <span className="block text-base font-extrabold text-navy-900 dark:text-parchment-50">{plan.label}</span>
                  <span className="mt-1 block text-xs text-slate-600 dark:text-slate-300">{plan.tagline}</span>
                  <span className="mt-1 block text-xs text-slate-600 dark:text-slate-300">Unlocks everything: RA 10863 (all levels) · CDP · TL · PC · TCP + full App Access</span>
                  <span className="mt-1 flex items-center gap-1 text-xs font-semibold text-gold-600 dark:text-gold-400"><StepIcon name="clock" className="h-3.5 w-3.5" /> Valid for {plan.days} days only</span>
                </span>
                <span className="text-3xl font-extrabold text-navy-900 dark:text-parchment-50">₱{plan.price}</span>
              </span>
            </button>
          ))}
        </div>

        {onFree && (
          <button onClick={onFree} className="flex w-full items-center justify-between gap-2 rounded-xl border-2 border-parchment-200 bg-parchment-50 px-4 py-3 text-left text-sm font-semibold text-navy-900 active:bg-parchment dark:border-navy-700 dark:bg-navy-900 dark:text-parchment-50">
            <StepIcon name="edit" className="h-4 w-4 flex-shrink-0" />
            <span className="flex-1">
              Try the free practice questions
              <span className="mt-0.5 block text-[11px] font-normal text-slate-500 dark:text-slate-400">RA 10863 Level 1 + the first 10 items of each subject</span>
            </span>
          </button>
        )}

        <p className="text-center text-xs text-slate-400">Pay via GCash · Maya · MariBank. Payments are confirmed manually by the admin.</p>
        <button onClick={signOutUser} className="w-full rounded-xl border border-parchment-200 px-4 py-2.5 text-sm font-medium text-slate-500 dark:border-navy-700 dark:text-slate-300">Sign out</button>
      </div>
    </div>
  );
}

// ── Tapos na ang trial: paywall + libreng practice questions ─────────
function ExpiredGate() {
  const [free, setFree] = useState(false);
  if (free) return <QuizHub limited onExit={() => setFree(false)} />;
  return <Paywall onFree={() => setFree(true)} />;
}

// ── "Updated!" kapag nadagdagan ang access (hal. na-approve ni admin ang bayad) ──
function UnlockToast() {
  const { user, profile } = useAuth();
  const exp = profile && profile.appAccess ? toMs(profile.appAccess.expiresAt) || 0 : 0;
  const seen = useRef(null);
  const [msg, setMsg] = useState(null);

  useEffect(() => { seen.current = null; }, [user ? user.uid : null]);

  useEffect(() => {
    if (!profile) return;
    if (seen.current === null) { seen.current = exp; return; }
    if (exp > seen.current && exp > Date.now()) setMsg("Your access was updated! Valid until " + formatDateShort(exp));
    seen.current = exp;
  }, [exp, profile]);

  useEffect(() => {
    if (!msg) return;
    const id = setTimeout(() => setMsg(null), 9000);
    return () => clearTimeout(id);
  }, [msg]);

  if (!msg) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[70] flex justify-center px-4" style={{ paddingTop: "calc(env(safe-area-inset-top) + 12px)" }}>
      <button onClick={() => setMsg(null)} className="pointer-events-auto flex items-center gap-1.5 rounded-2xl bg-verdigris px-4 py-3 text-sm font-semibold text-white shadow-xl"><StepIcon name="tag" className="h-4 w-4" />{msg}</button>
    </div>
  );
}

// ── Paalala sa renewal: access <7 araw o trial <1 araw ang natitira ──
function RenewBanner() {
  const { user, access, overlayOpen, setOverlayOpen, setIntentPlanId } = useAuth();
  const [, setTick] = useState(0);
  const uid = user ? user.uid : null;
  const kind = !access ? null
    : access.state === "paid" && access.msLeft < 7 * DAY_MS ? "paid"
    : access.state === "trial" && access.msLeft < DAY_MS ? "trial" : null;
  if (!uid || !kind || overlayOpen) return null;
  const KEY = "cuble_renew_dismiss_" + uid;
  let last = 0;
  try { last = Number(localStorage.getItem(KEY)) || 0; } catch (_) {}
  if (Date.now() - last < 12 * 60 * 60 * 1000) return null;
  const open = () => { setIntentPlanId(null); setOverlayOpen(true); };
  const later = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch (_) {} setTick((n) => n + 1); };
  return (
    <div className="fixed inset-x-3 z-[45] mx-auto max-w-md rounded-xl border border-gold-500 bg-parchment-50 p-3 dark:bg-navy-800" style={{ bottom: "calc(env(safe-area-inset-bottom) + 76px)" }}>
      <p className="flex items-center gap-1.5 text-sm font-semibold text-navy-900 dark:text-parchment-50">
        <StepIcon name={kind === "paid" ? "clock" : "tag"} className="h-4 w-4 flex-shrink-0 text-seal dark:text-gold-400" />
        {kind === "paid" ? "Your access ends in " : "Your free trial ends in "}{formatTimeLeft(access.msLeft)}
      </p>
      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
        {kind === "paid" ? "Renew early and your remaining days are kept." : "Get All Access and keep studying without interruption."}
      </p>
      <div className="mt-2 flex gap-2">
        <button onClick={open} className="flex-1 rounded-xl bg-navy-900 py-2 text-sm font-semibold text-white active:bg-navy-800 dark:bg-navy-700">
          {kind === "paid" ? "Renew" : "Get All Access"} · from ₱{FROM_PRICE}
        </button>
        <button onClick={later} className="rounded-xl border border-parchment-200 px-4 py-2 text-sm font-medium text-slate-500 dark:border-navy-700 dark:text-slate-300">Later</button>
      </div>
    </div>
  );
}

// ── Hindi pa kumpleto ang offline data (db + wasm) sa device na ito ───
function OfflineReadyBadge() {
  const [ready, setReady] = useState(null);
  const [retrying, setRetrying] = useState(false);
  const check = () => {
    import("../offlineData").then((m) => m.isOfflineDataReady()).then(setReady).catch(() => setReady(false));
  };
  useEffect(() => {
    check();
    const id = setInterval(check, 15000);
    const onOnline = () => setTimeout(check, 2000);
    window.addEventListener("online", onOnline);
    return () => { clearInterval(id); window.removeEventListener("online", onOnline); };
  }, []);
  if (ready !== false) return null;
  const retry = async () => {
    setRetrying(true);
    try { const m = await import("../db"); await m.warmOfflineData(); } catch (_) {}
    check();
    setRetrying(false);
  };
  return (
    <div className="pointer-events-none fixed inset-x-3 z-[55] mx-auto max-w-md" style={{ bottom: "calc(env(safe-area-inset-bottom) + 76px)" }}>
      <div className="pointer-events-auto rounded-xl border border-oxblood bg-parchment-50 p-3 text-center shadow-lg dark:bg-navy-800">
        <p className="text-xs font-semibold text-oxblood dark:text-oxblood-300">Hindi pa buo ang offline data sa device na ito.</p>
        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Manatiling naka-connect hanggang mawala ang mensaheng ito — saka lang talaga gagana nang walang internet.</p>
        <button onClick={retry} disabled={retrying} className="mt-2 rounded-full bg-oxblood px-3 py-1.5 text-xs font-bold text-white active:opacity-80 disabled:opacity-60">{retrying ? "Dina-download…" : "Subukan ulit i-download"}</button>
      </div>
    </div>
  );
}

// ── "Offline" pill ───────────────────────────────────────────────────
function OfflinePill() {
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  if (online) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 z-[60] flex justify-center" style={{ top: "calc(env(safe-area-inset-top) + 4px)" }}>
      <span className="flex items-center gap-1.5 rounded-full bg-navy-900/90 px-3 py-1 text-[11px] font-semibold text-white shadow dark:bg-parchment-50/90 dark:text-navy-900"><StepIcon name="signal" className="h-3 w-3" /> Offline · saved content still works</span>
    </div>
  );
}

// ── Maliit na pill: natitirang oras ──────────────────────────────────
function AccessPill({ access }) {
  const { user, overlayOpen, setOverlayOpen } = useAuth();
  const [, setTick] = useState(0);
  if (overlayOpen) return null;
  let label = null;
  if (access.state === "trial") label = "Free trial · " + formatTimeLeft(access.msLeft) + " left";
  else if (access.state === "paid" && access.msLeft < 7 * DAY_MS) label = "Access · " + formatTimeLeft(access.msLeft) + " left";
  if (!label) return null;

  // Puwedeng itago (✕) para hindi matakpan ang bottom navigation. Naaalala per account at per state.
  const KEY = "cuble_pill_hidden_" + (user ? user.uid : "x") + "_" + access.state;
  let hidden = false;
  try { hidden = localStorage.getItem(KEY) === "1"; } catch (_) {}
  if (hidden) return null;
  const hide = () => { try { localStorage.setItem(KEY, "1"); } catch (_) {} setTick((n) => n + 1); };

  return (
    <div className="safe-bottom fixed bottom-3 left-3 z-40 flex items-center rounded-full bg-navy-900/90 text-[11px] font-semibold text-white shadow-lg backdrop-blur dark:bg-parchment-50/90 dark:text-navy-900">
      <button onClick={() => setOverlayOpen(true)} className="rounded-l-full py-1.5 pl-3 pr-1 active:opacity-70">{label}</button>
      <button onClick={hide} aria-label="Hide time left" className="flex h-8 w-8 items-center justify-center rounded-r-full text-sm opacity-70 active:opacity-100">✕</button>
    </div>
  );
}

// ── "New version available" banner (dismissible, comes back next app open) ──
function UpdateBanner() {
  const available = useUpdateAvailable();
  const [busy, setBusy] = useState(false);
  const [, setTick] = useState(0);
  if (!available) return null;
  const KEY = "cuble_update_dismiss";
  let dismissed = false;
  try { dismissed = sessionStorage.getItem(KEY) === getRemoteId(); } catch (_) {}
  if (dismissed) return null;
  const hide = () => { try { sessionStorage.setItem(KEY, String(getRemoteId())); } catch (_) {} setTick((n) => n + 1); };
  const go = async () => { setBusy(true); const ok = await applyUpdate(); if (!ok) setBusy(false); };
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[65] flex justify-center px-3" style={{ paddingTop: "calc(env(safe-area-inset-top) + 8px)" }}>
      <div className="pointer-events-auto flex w-full max-w-md items-center gap-2 rounded-xl border border-gold-500 bg-navy-900 py-2 pl-4 pr-2 text-white shadow-xl dark:bg-navy-800">
        <StepIcon name="new" className="h-4 w-4 flex-shrink-0" />
        <span className="min-w-0 flex-1 text-xs font-semibold leading-snug">New version available. Update to get the latest fixes.</span>
        <button onClick={go} disabled={busy} className="flex-shrink-0 rounded-full bg-gold-500 px-3 py-1.5 text-xs font-bold text-navy-900 active:bg-gold-600 disabled:opacity-60">{busy ? "Updating…" : "Update now"}</button>
        <button onClick={hide} aria-label="Dismiss" className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-sm opacity-70 active:opacity-100">✕</button>
      </div>
    </div>
  );
}

export default function AccessGate() {
  return (
    <>
      <Suspense fallback={<Splash text="Loading…" />}>
        <AccessGateInner />
      </Suspense>
      <UnlockToast />
      <RenewBanner />
      <OfflinePill />
      <OfflineReadyBadge />
      <UpdateBanner />
    </>
  );
}

function AccessGateInner() {
  const { user, profile, loading, signingIn, needsFullName, deviceLimitReached, needsLegal, access, overlayOpen, setOverlayOpen } = useAuth();

  // Kapag kulang ang setup (pangalan / device limit), buksan ang account overlay.
  useEffect(() => {
    if (user && (needsFullName || deviceLimitReached) && !overlayOpen) setOverlayOpen(true);
  }, [user, needsFullName, deviceLimitReached, overlayOpen, setOverlayOpen]);

  if (loading || signingIn) return <Splash text="Loading…" />;

  if (!user) return <GuestApp />;

  if (!profile || needsFullName || deviceLimitReached) return <Splash text="Finishing your account setup…" />;
  // After a successful login: Privacy Notice / Terms / AI disclaimer must be accepted first.
  if (needsLegal) return <LegalGate />;
  if (access.state === "loading") return <Splash text="Checking your trial…" />;
  if (access.state === "expired") return <ExpiredGate />;

  return (
    <>
      <ChapterBrowser />
      <AccessPill access={access} />
    </>
  );
}
```

## File: ./frontend/src/components/ReaderParts.jsx
```
// Shared reader pieces (highlight, notes). Copied from ChapterBrowser.jsx so the CMTA screen stays untouched.
import { useState, useEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import {
  addHighlight, removeHighlight, getHighlightsForNode,
  getNotesForNode, addNote, updateNote, deleteNote,
} from "../db";

const IconTrash = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M4 7h16" /><path d="M10 11v6M14 11v6" /><path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13" /><path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" />
  </svg>
);
const IconHighlighter = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M3 21v-3.5L14.5 6a2.1 2.1 0 0 1 3 3L6 21H3Z" /><path d="M13 7l4 4" />
  </svg>
);
const IconNote = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" />
  </svg>
);

export function useNodeHighlights(nodeId, shouldLoad) {
  const [highlights, setHighlights] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const hlRef = useRef([]);
  hlRef.current = highlights;
  useEffect(() => {
    if (!shouldLoad || !nodeId || loaded) return;
    const data = getHighlightsForNode(nodeId);
    hlRef.current = data;
    setHighlights(data);
    setLoaded(true);
  }, [shouldLoad, nodeId, loaded]);
  // Kapag nag-overlap / magkadikit ang bagong highlight sa luma, pinagsasama (walang doble)
  const addHighlightLocal = useCallback(async (start, end) => {
    try {
      let s = start, e = end;
      const keep = [];
      for (const h of hlRef.current) {
        if (h.end_offset >= s && h.start_offset <= e) {
          s = Math.min(s, h.start_offset);
          e = Math.max(e, h.end_offset);
          removeHighlight(h.id);
        } else keep.push(h);
      }
      const newHl = addHighlight(nodeId, s, e);
      const next = [...keep, newHl];
      hlRef.current = next;
      setHighlights(next);
    } catch (err) {
      console.error("Highlight failed:", err);
    }
  }, [nodeId]);
  const removeHighlightLocal = useCallback(async (hlId) => {
    try {
      removeHighlight(hlId);
      const next = hlRef.current.filter((h) => h.id !== hlId);
      hlRef.current = next;
      setHighlights(next);
    } catch (err) {
      console.error("Remove highlight failed:", err);
    }
  }, []);
  return { highlights, addHighlight: addHighlightLocal, removeHighlight: removeHighlightLocal };
}

export function useNodeNotes(nodeId, shouldLoad) {
  const [notes, setNotes] = useState([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!shouldLoad || !nodeId || loaded) return;
    setNotes(getNotesForNode(nodeId));
    setLoaded(true);
  }, [shouldLoad, nodeId, loaded]);
  const createNote = useCallback((content) => {
    const note = addNote(nodeId, content);
    setNotes((prev) => [...prev, note]);
    return note;
  }, [nodeId]);
  const editNote = useCallback((noteId, content) => {
    const note = updateNote(nodeId, noteId, content);
    setNotes((prev) => prev.map((n) => (n.id === noteId ? note : n)));
  }, [nodeId]);
  const removeNote = useCallback((noteId) => {
    deleteNote(nodeId, noteId);
    setNotes((prev) => prev.filter((n) => n.id !== noteId));
  }, [nodeId]);
  return { notes, createNote, editNote, removeNote };
}

export function formatNoteDate(iso) {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) +
      " · " + d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function applyHighlights(text, highlights) {
  if (!highlights || highlights.length === 0) return [{ text, highlightId: null }];
  const sorted = [...highlights].sort((a, b) => a.start_offset - b.start_offset);
  const segments = [];
  let cursor = 0;
  for (const hl of sorted) {
    const s = Math.max(hl.start_offset, cursor);
    const e = Math.min(hl.end_offset, text.length);
    if (e <= s) continue;
    if (s > cursor) segments.push({ text: text.slice(cursor, s), highlightId: null });
    segments.push({ text: text.slice(s, e), highlightId: hl.id, color: hl.color });
    cursor = e;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), highlightId: null });
  return segments;
}

// ── Isang global na "selectionchange" listener para sa lahat ng paragraph ──
const hlRegistry = new Map();
let hlActive = null;
let hlPressing = false;
let hlPressTimer = null;
let hlBarCloser = null;

function hlHandleSelectionChange() {
  if (hlPressing) return; // pinipindot ang Highlight bar — wag galawin ang selection
  const sel = window.getSelection();
  let target = null;
  if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
    const n = sel.anchorNode;
    const startEl = n && (n.nodeType === 1 ? n : n.parentElement);
    const host = startEl && startEl.closest ? startEl.closest("[data-hl-content]") : null;
    if (host && hlRegistry.has(host)) target = host;
  }
  if (hlActive && hlActive !== target) {
    const prev = hlRegistry.get(hlActive);
    if (prev) prev(null);
  }
  hlActive = target;
  if (target) hlRegistry.get(target)(sel.getRangeAt(0));
}
function hlRegister(el, cb) {
  hlRegistry.set(el, cb);
  if (hlRegistry.size === 1) document.addEventListener("selectionchange", hlHandleSelectionChange);
  return () => {
    hlRegistry.delete(el);
    if (hlActive === el) hlActive = null;
    if (hlRegistry.size === 0) document.removeEventListener("selectionchange", hlHandleSelectionChange);
  };
}
function hlPress() {
  hlPressing = true;
  clearTimeout(hlPressTimer);
  hlPressTimer = setTimeout(() => { hlPressing = false; }, 1500);
}
function hlRelease() {
  hlPressing = false;
  clearTimeout(hlPressTimer);
}

// Fixed bar sa baba (sa taas ng bottom nav) — hindi natatakpan ng native Copy/Share menu o ng selection handles
function HighlightBar({ kind, onSave, onDelete, onCancel }) {
  const run = (fn) => () => { hlRelease(); fn(); };
  return createPortal(
    <div
      className="pointer-events-none fixed inset-x-0 z-[100] flex justify-center px-3"
      style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 76px)" }}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        data-hl-bar="1"
        onMouseDown={(e) => e.preventDefault()}
        onPointerDown={hlPress}
        onPointerUp={hlRelease}
        onPointerCancel={hlRelease}
        className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-parchment-200 bg-parchment-50 p-1.5 shadow-xl shadow-slate-900/20 dark:border-navy-700 dark:bg-navy-800 dark:shadow-black/50"
      >
        {kind === "existing" ? (
          <>
            <button onClick={run(onDelete)} className="flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-red-600 active:bg-red-50 dark:text-red-400 dark:active:bg-red-950/40"><IconTrash className="h-4 w-4" /> Remove highlight</button>
            <button onClick={run(onCancel)} className="min-h-[44px] rounded-xl px-4 py-2 text-sm text-slate-500 active:bg-slate-100 dark:text-slate-400 dark:active:bg-slate-700">Close</button>
          </>
        ) : (
          <>
            <button onClick={run(onSave)} className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-amber-100 px-4 py-2 text-sm font-semibold text-amber-800 active:bg-amber-200 dark:bg-amber-900/50 dark:text-amber-300 dark:active:bg-amber-900/70"><IconHighlighter className="h-4 w-4" /> Highlight</button>
            <button onClick={run(onCancel)} className="min-h-[44px] rounded-xl px-4 py-2 text-sm text-slate-500 active:bg-slate-100 dark:text-slate-400 dark:active:bg-slate-700">Cancel</button>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}

// Tip na makikita ng users sa taas ng reader
export function HighlightHint({ className = "" }) {
  return (
    <p className={"flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs leading-snug text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200 " + className}>
      <IconHighlighter className="mt-0.5 h-4 w-4 flex-shrink-0" />
      <span><b>To highlight:</b> long-press the text, drag to select, then tap <b>Highlight</b>. Tap a highlighted text to remove it.</span>
    </p>
  );
}

export function HighlightableContent({ nodeId, content, highlights, addHighlight, removeHighlight, className }) {
  const containerRef = useRef(null);
  const pendingRef = useRef(null);
  const [bar, setBar] = useState(null);

  const closeBar = useCallback(() => {
    pendingRef.current = null;
    setBar(null);
    if (hlBarCloser === closeBar) hlBarCloser = null;
  }, []);
  const openBar = useCallback((b) => {
    if (hlBarCloser && hlBarCloser !== closeBar) hlBarCloser();
    hlBarCloser = closeBar;
    setBar(b);
  }, [closeBar]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const unregister = hlRegister(el, (range) => {
      if (!range) {
        pendingRef.current = null;
        setBar((b) => (b && b.kind === "selection" ? null : b));
        return;
      }
      if (!range.toString().trim()) return;
      const offsetOf = (node, off) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        r.setEnd(node, off);
        return r.toString().length;
      };
      const total = el.textContent.length;
      const start = el.contains(range.startContainer) ? offsetOf(range.startContainer, range.startOffset) : 0;
      const end = el.contains(range.endContainer) ? offsetOf(range.endContainer, range.endOffset) : total;
      if (end <= start) return;
      pendingRef.current = { start, end };
      openBar({ kind: "selection" });
    });
    return () => {
      unregister();
      if (hlBarCloser === closeBar) hlBarCloser = null;
    };
  }, [openBar, closeBar]);

  const clearSelection = () => { const s = window.getSelection(); if (s) s.removeAllRanges(); };
  const handleMarkClick = (e, hlId) => {
    e.stopPropagation();
    pendingRef.current = null;
    openBar({ kind: "existing", hlId });
  };
  const confirmHighlight = () => {
    const p = pendingRef.current;
    if (p) addHighlight(p.start, p.end);
    closeBar();
    clearSelection();
  };
  const confirmDelete = () => {
    if (bar && bar.hlId != null) removeHighlight(bar.hlId);
    closeBar();
  };
  const cancel = () => { closeBar(); clearSelection(); };

  const segments = applyHighlights(content, highlights);
  return (
    <div className="relative">
      <div ref={containerRef} data-hl-content="1" className={className} style={{ WebkitUserSelect: "text", userSelect: "text" }}>
        {segments.map((seg, i) =>
          seg.highlightId ? (
            <mark key={i} style={{ backgroundColor: seg.color, color: "#0f172a" }} className="cursor-pointer rounded-sm px-0.5" onClick={(e) => handleMarkClick(e, seg.highlightId)}>{seg.text}</mark>
          ) : (
            <span key={i}>{seg.text}</span>
          )
        )}
      </div>
      {bar && <HighlightBar kind={bar.kind} onSave={confirmHighlight} onDelete={confirmDelete} onCancel={cancel} />}
    </div>
  );
}

export function NotePanel({ notes, onCreate, onEdit, onDelete, onClose }) {
  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(notes.length === 0);

  const startEdit = (note) => { setEditingId(note.id); setDraft(note.content); setAdding(false); };
  const startAdd = () => { setAdding(true); setEditingId(null); setDraft(""); };
  const cancel = () => { setEditingId(null); setAdding(notes.length === 0); setDraft(""); };
  const save = () => {
    const text = draft.trim();
    if (!text) return;
    if (editingId) { onEdit(editingId, text); setEditingId(null); }
    else { onCreate(text); setAdding(false); }
    setDraft("");
  };

  return (
    <div onClick={(e) => e.stopPropagation()} className="mt-3 rounded-xl border border-sky-200 bg-sky-50/70 p-3 dark:border-sky-800 dark:bg-sky-950/30">
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-400"><IconNote className="h-3.5 w-3.5" /> My Notes</span>
        <button onClick={onClose} className="rounded-lg px-2 py-1 text-xs font-medium text-slate-500 active:bg-slate-200 dark:text-slate-400 dark:active:bg-slate-700">Close</button>
      </div>
      {notes.length > 0 && !adding && !editingId && (
        <div className="mb-2 space-y-2">
          {notes.map((n) => (
            <div key={n.id} className="rounded-lg bg-parchment-50 p-2.5 dark:bg-navy-800">
              <p className="whitespace-pre-wrap text-sm text-slate-700 dark:text-slate-200">{n.content}</p>
              <div className="mt-1.5 flex items-center justify-between">
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                  {n.updated_at !== n.created_at ? `Edited ${formatNoteDate(n.updated_at)}` : `Added ${formatNoteDate(n.created_at)}`}
                </span>
                <div className="flex gap-3">
                  <button onClick={() => startEdit(n)} className="text-xs font-semibold text-sky-700 dark:text-sky-400">Edit</button>
                  <button onClick={() => onDelete(n.id)} className="text-xs font-semibold text-red-600 dark:text-red-400">Delete</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {adding || editingId ? (
        <div>
          <textarea
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Write your own explanation or reminder…"
            rows={3}
            style={{ fontSize: "16px" }}
            className="w-full rounded-lg border border-parchment-200 bg-parchment-50 p-2.5 text-sm text-navy-900 focus:outline-none dark:border-navy-700 dark:bg-navy-900 dark:text-parchment-50"
          />
          <div className="mt-2 flex justify-end gap-2">
            <button onClick={cancel} className="rounded-lg px-3 py-1.5 text-sm text-slate-500 active:bg-slate-200 dark:text-slate-400 dark:active:bg-slate-700">Cancel</button>
            <button onClick={save} disabled={!draft.trim()} className="rounded-lg bg-sky-700 px-3 py-1.5 text-sm font-semibold text-white active:bg-sky-800 disabled:opacity-40 dark:bg-sky-600">
              {editingId ? "Save" : "Add Note"}
            </button>
          </div>
        </div>
      ) : (
        <button onClick={startAdd} className="w-full rounded-lg border border-dashed border-sky-300 py-2 text-sm font-medium text-sky-700 active:bg-sky-100 dark:border-sky-700 dark:text-sky-400 dark:active:bg-sky-900/40">
          + Add Note
        </button>
      )}
    </div>
  );
}
```

## File: ./frontend/src/components/CustomQuizShared.jsx
```
import { useEffect, useRef, useState } from "react";

// ---------- On/Off pill toggle (red = OFF, green = ON, may salitang ON/OFF) ----------

export function OnOffToggle({ label, description, checked, onChange }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-parchment-200 bg-parchment-50 px-3 py-2.5 dark:border-navy-700 dark:bg-navy-800">
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-navy-900 dark:text-parchment-50">{label}</p>
        {description && <p className="truncate text-xs text-slate-400 dark:text-slate-500">{description}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`flex-shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold tracking-wide text-white shadow-sm transition-colors active:scale-95 ${
          checked ? "bg-emerald-500 active:bg-emerald-600" : "bg-red-500 active:bg-red-600"
        }`}
      >
        {checked ? "ON" : "OFF"}
      </button>
    </div>
  );
}

// ---------- Icon (emoji) options ----------
// Note: these are the user's own choices for decorating THEIR custom subjects —
// a creative picker, not app chrome, so the emoji set itself stays as-is.

export const EMOJI_OPTIONS = [
  "📘", "🔬", "🧮", "📐", "🌍", "💻", "🧪", "⚗️",
  "🩺", "⚖️", "🎨", "🎵", "🏛️", "🗣️", "💰", "📊",
  "🧬", "⚛️", "🌱", "🏗️", "✏️", "📖", "🖥️", "🔢",
];

// ---------- Color options ----------

export const COLOR_PALETTE = [
  { name: "Violet", value: "#8b5cf6" },
  { name: "Blue", value: "#3b82f6" },
  { name: "Emerald", value: "#10b981" },
  { name: "Amber", value: "#f59e0b" },
  { name: "Rose", value: "#f43f5e" },
  { name: "Cyan", value: "#06b6d4" },
  { name: "Fuchsia", value: "#d946ef" },
  { name: "Slate", value: "#64748b" },
];

export function IconPicker({ value, onChange }) {
  return (
    <div>
      <div className="grid grid-cols-8 gap-1.5">
        {EMOJI_OPTIONS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            onClick={() => onChange(emoji)}
            className={`flex h-9 w-9 items-center justify-center rounded-lg text-lg transition-all ${
              value === emoji ? "bg-navy-900 ring-2 ring-navy-900 dark:bg-navy-700 dark:ring-navy-400" : "bg-slate-100 active:bg-slate-200 dark:bg-slate-700 dark:active:bg-slate-600"
            }`}
          >
            {emoji}
          </button>
        ))}
      </div>
      <input
        type="text"
        value={value}
        maxLength={4}
        onChange={(e) => onChange(e.target.value || "📘")}
        placeholder="Or type your own emoji"
        className="mt-2 w-full rounded-lg border border-parchment-200 bg-parchment-50 px-3 py-2 text-sm text-navy-900 focus:outline-none focus:ring-2 focus:ring-navy-900 dark:border-navy-700 dark:bg-navy-800 dark:text-parchment-50 dark:focus:ring-gold-500"
      />
    </div>
  );
}

export function ColorPicker({ value, onChange }) {
  const isCustom = !COLOR_PALETTE.some((c) => c.value.toLowerCase() === String(value).toLowerCase());
  return (
    <div>
      <div className="grid grid-cols-8 gap-1.5">
        {COLOR_PALETTE.map((c) => (
          <button
            key={c.value}
            type="button"
            title={c.name}
            onClick={() => onChange(c.value)}
            style={{ backgroundColor: c.value }}
            className={`h-9 w-9 rounded-lg transition-all ${value === c.value ? "ring-2 ring-offset-2 ring-slate-900 dark:ring-offset-slate-900 dark:ring-slate-100" : ""}`}
          />
        ))}
        <label
          title="Custom color"
          style={{ backgroundColor: isCustom ? value : "transparent" }}
          className={`relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border-2 border-dashed border-slate-300 text-xs dark:border-slate-500 ${isCustom ? "ring-2 ring-offset-2 ring-slate-900 dark:ring-offset-slate-900 dark:ring-slate-100" : "bg-parchment dark:bg-navy-700"}`}
        >
          {!isCustom && "🎨"}
          <input type="color" value={isCustom ? value : "#8b5cf6"} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
        </label>
      </div>
    </div>
  );
}

// ---------- Blossom Mode theme helper ----------
// Naka-default sa dark/standard look ng app (sinusunod ang global dark: classes).
// Kapag naka-ON ang Blossom Mode, i-override ito ng maayang pink/floral light
// theme — pero SCOPED lang sa "Your own quiz" section. Hindi kailanman
// ginagalaw ang global dark mode setting ng buong app.
export function useCustomQuizTheme(blossomMode) {
  if (blossomMode) {
    return {
      blossom: true,
      page: "bg-gradient-to-b from-rose-50 via-pink-50 to-fuchsia-50",
      card: "border-rose-200 bg-white",
      cardAlt: "border-rose-200 bg-rose-50/60",
      text: "text-rose-950",
      subtext: "text-rose-400",
      accentBtn: "bg-rose-500 text-white shadow-sm active:bg-rose-600",
      outlineBtn: "border-rose-300 text-rose-600 active:bg-rose-100",
      dangerBtn: "border-rose-300 text-red-600 active:bg-red-50",
      chip: "bg-rose-100 text-rose-700",
      barTrack: "bg-rose-100",
      barFill: "bg-gradient-to-r from-fuchsia-400 to-rose-500",
    };
  }
  return {
    blossom: false,
    page: "bg-parchment dark:bg-navy-950",
    card: "border-parchment-200 bg-parchment-50 dark:border-navy-700 dark:bg-navy-800",
    cardAlt: "border-parchment-200 bg-parchment dark:border-navy-700 dark:bg-navy-900/40",
    text: "text-navy-900 dark:text-parchment-50",
    subtext: "text-slate-400 dark:text-slate-500",
    accentBtn: "bg-navy-900 text-white active:bg-navy-800 dark:bg-navy-700 dark:active:bg-navy-600",
    outlineBtn: "border-parchment-200 text-slate-600 active:bg-parchment dark:border-navy-700 dark:text-slate-300 dark:active:bg-navy-700",
    dangerBtn: "border-red-200 text-red-600 active:bg-red-50 dark:border-red-800 dark:text-red-400 dark:active:bg-red-950/30",
    chip: "bg-parchment-200 text-slate-600 dark:bg-navy-700 dark:text-slate-300",
    barTrack: "bg-parchment-200 dark:bg-navy-700",
    barFill: "bg-navy-900 dark:bg-gold-500",
  };
}

// ---------- Timer picker (asked once, right before a timed quiz starts) ----------

export const TOTAL_TIMER_MINUTES = [5, 10, 20, 45, 60];

export function TimerPickerModal({ theme, onPick, onCancel }) {
  return (
    <div className="fixed inset-0 z-[80] flex flex-col justify-end bg-slate-900/60 backdrop-blur-sm">
      <div className={`w-full rounded-t-xl border-t p-5 ${theme.card}`}>
        <p className={`mb-1 flex items-center gap-1.5 text-lg font-bold ${theme.text}`}>
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></svg>
          Timer
        </p>
        <p className={`mb-4 text-sm ${theme.subtext}`}>Choose how the timer runs for this quiz.</p>
        <button
          type="button"
          onClick={() => onPick({ mode: "perQuestion", seconds: 25 })}
          className={`mb-2 w-full rounded-xl border-2 px-4 py-3 text-left text-sm font-semibold transition-colors ${theme.outlineBtn}`}
        >
          Per question — 25s each
        </button>
        <div className="mb-2 grid grid-cols-3 gap-2">
          {TOTAL_TIMER_MINUTES.map((min) => (
            <button
              key={min}
              type="button"
              onClick={() => onPick({ mode: "total", seconds: min * 60 })}
              className={`rounded-xl border-2 px-3 py-3 text-center text-sm font-semibold transition-colors ${theme.outlineBtn}`}
            >
              {min} min
            </button>
          ))}
        </div>
        <button type="button" onClick={onCancel} className={`mt-2 w-full rounded-xl px-4 py-2.5 text-sm font-medium ${theme.subtext}`}>
          Cancel
        </button>
      </div>
    </div>
  );
}

// Countdown na hango sa isang absolute deadline (timestamp ms) — hindi ito
// naliligaw kahit ma-throttle ng browser ang setInterval sa background tab.
export function useDeadlineCountdown(deadlineMs, onExpire) {
  const [remainingMs, setRemainingMs] = useState(() => (deadlineMs ? Math.max(0, deadlineMs - Date.now()) : 0));

  // Laging tumuturo sa PINAKABAGONG onExpire (na may updated answers/state
  // sa closure nito) — kahit hindi nag-re-run ang timer effect sa ibaba
  // dahil hindi nagbabago ang deadlineMs mismo habang tumatakbo ang quiz.
  const onExpireRef = useRef(onExpire);
  useEffect(() => { onExpireRef.current = onExpire; }, [onExpire]);

  useEffect(() => {
    if (!deadlineMs) {
      setRemainingMs(0);
      return;
    }
    let expired = false;
    let interval = null;
    const tick = () => {
      const left = Math.max(0, deadlineMs - Date.now());
      setRemainingMs(left);
      if (left <= 0 && !expired) {
        expired = true;
        if (interval) clearInterval(interval);
        onExpireRef.current && onExpireRef.current();
      }
    };
    tick();
    interval = setInterval(tick, 250);
    return () => clearInterval(interval);
  }, [deadlineMs]);

  return remainingMs;
}

export function formatSeconds(totalSeconds) {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}
```

## File: ./frontend/src/components/IssuanceQuiz.jsx
```
import { useState, useMemo } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "../authContext";
import { isRaLevelUnlocked } from "../access";
import { QuizLevelButton, QuizPlayView, resetLevelProgress } from "./QuizShared";
import { QUIZ_LEVELS, getIssuanceQuiz, quizEntriesForLevel, issuanceQuizProgressKey } from "../issuanceQuizStore";

const IconQuiz = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <rect x="3.5" y="3.5" width="17" height="17" rx="3" /><path d="M8 12l2.5 2.5L16 9" />
  </svg>
);
const IconBack = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M15 6l-6 6 6 6" />
  </svg>
);

function readProgress(key) {
  try { return JSON.parse(localStorage.getItem(`quiz_progress_${key}`) || "{}") || {}; } catch { return {}; }
}

// Quiz for ONE CMO / CAO: level picker -> play view.
// Level 1 is free; Level 2 uses the same RA 10863 lock as the other quizzes.
// Two ways to show it:
//  - default: full-screen overlay (the Quiz button inside a CMO / CAO page)
//  - embedded: plain block, used inside Quiz/Exam -> CMO / CAO list (QuizHub already is a full-screen overlay)
export default function IssuanceQuizModal({ issuance, onClose, embedded = false, backLabel }) {
  const { profile } = useAuth();
  const [level, setLevel] = useState(null);
  const [, setTick] = useState(0);
  const quiz = getIssuanceQuiz(issuance.id);
  const progressKey = issuanceQuizProgressKey(issuance.id);
  const entries = useMemo(() => (level && quiz ? quizEntriesForLevel(quiz, level) : null), [quiz, level]);
  const progress = readProgress(progressKey);

  const handleReset = (l) => {
    if (confirm(`Reset your progress for ${l.label}?`)) {
      resetLevelProgress(progressKey, l.id);
      setTick((t) => t + 1);
    }
  };

  const closeLabel = backLabel || `← Back to ${issuance.label}`;

  const content = (
    <>
      {!quiz && <p className="py-10 text-center text-sm text-slate-400">No quiz for this issuance yet.</p>}

      {quiz && level && entries && (
        <QuizPlayView
          title={issuance.label}
          entries={entries}
          level={level}
          onBack={() => { setLevel(null); setTick((t) => t + 1); }}
          progressKey={progressKey}
          backLabel="← Levels"
        />
      )}

      {quiz && !level && (
        <div className="space-y-3">
          <div className="rounded-lg border border-parchment-200 bg-parchment-50 p-4 dark:border-navy-700 dark:bg-navy-800">
            <h2 className="text-lg font-bold text-navy-900 dark:text-parchment-50">{issuance.label}</h2>
            {issuance.title && <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">{issuance.title}</p>}
            <p className="mt-2 text-xs text-slate-400">
              {QUIZ_LEVELS.filter((l) => quiz[l.id].length > 0).map((l) => `${l.label.replace(/^\S+\s/, "")}: ${quiz[l.id].length} questions`).join(" · ")}
            </p>
          </div>
          {QUIZ_LEVELS.filter((l) => quiz[l.id].length > 0).map((l) => (
            <QuizLevelButton
              key={l.id}
              level={l}
              progress={progress[l.id] || 0}
              locked={!isRaLevelUnlocked(profile, l.id)}
              onClick={() => setLevel(l.id)}
              onReset={() => handleReset(l)}
            />
          ))}
        </div>
      )}
    </>
  );

  if (embedded) {
    return (
      <div>
        <button
          onClick={onClose}
          className="mb-3 flex h-9 items-center gap-1 rounded-full px-3 text-sm font-medium text-slate-600 active:bg-parchment dark:text-slate-300 dark:active:bg-navy-800"
        >
          {closeLabel}
        </button>
        {content}
      </div>
    );
  }

  return createPortal(
    <div className="fixed inset-0 z-[48] flex flex-col bg-parchment dark:bg-navy-950" style={{ height: "100dvh" }}>
      <div className="safe-top sticky top-0 z-10 border-b border-parchment-200 bg-parchment-50/95 backdrop-blur dark:border-navy-800 dark:bg-navy-900/95">
        <div className="flex items-center gap-2 px-3 py-2">
          <button
            onClick={onClose}
            className="flex h-9 flex-shrink-0 items-center gap-1 rounded-full px-3 text-sm font-medium text-slate-600 active:bg-parchment dark:text-slate-300 dark:active:bg-navy-800"
          >
            <IconBack className="h-4 w-4" aria-hidden /> Back to {issuance.label}
          </button>
          <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-500 dark:text-slate-400"><IconQuiz className="h-4 w-4" aria-hidden /> Quiz</span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto max-w-2xl p-4" style={{ paddingBottom: "calc(2rem + env(safe-area-inset-bottom))" }}>{content}</div>
      </div>
    </div>,
    document.body
  );
}
```

## File: ./frontend/src/components/LegalNotice.jsx
```
// LegalNotice.jsx — Privacy Notice / Terms / About + the "I agree" screen shown
// once after login, and a read-only copy that lives in Settings.
//
// Exports:
//   LegalGate             full-screen acceptance screen (used by AccessGate)
//   LegalModal            read-only full-screen reader (opened from Settings / guest screen)
//   LegalSettingsSection  the "Privacy & Terms" card for SettingsView
//   LegalLinkButton       small text link that opens LegalModal (guest screen)

import { useEffect, useState } from "react";
import { useAuth } from "../authContext";
import { formatDateShort, toMs } from "../access";
import {
  LEGAL_VERSION, LEGAL_UPDATED, LEGAL_SECTIONS, KEY_POINTS, CONSENT_ITEMS,
  CONTACT_EMAIL, DEVELOPER_PORTFOLIO,
} from "../legalContent";

// ── Rendering of the legal text ──────────────────────────────────────
function Block({ block }) {
  if (block.type === "ul") {
    return (
      <ul className="ml-4 list-disc space-y-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
        {block.items.map((t, i) => <li key={i}>{t}</li>)}
      </ul>
    );
  }
  return <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{block.text}</p>;
}

function Section({ section, open, onToggle }) {
  const warn = section.tone === "warn";
  return (
    <section
      className={
        "overflow-hidden rounded-2xl border shadow-card " +
        (warn
          ? "border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-950/30"
          : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800")
      }
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex min-h-[48px] w-full items-center gap-3 px-4 py-3 text-left"
      >
        <span className="text-xl" aria-hidden>{section.icon}</span>
        <span className={"flex-1 text-sm font-bold " + (warn ? "text-amber-900 dark:text-amber-200" : "text-slate-800 dark:text-slate-100")}>
          {section.title}
        </span>
        <span aria-hidden className={"text-slate-400 transition-transform " + (open ? "rotate-180" : "")}>▾</span>
      </button>
      {open && (
        <div className="space-y-3 px-4 pb-4">
          {section.blocks.map((b, i) => <Block key={i} block={b} />)}
        </div>
      )}
    </section>
  );
}

export function LegalContent({ defaultOpen = ["ai"] }) {
  const [openIds, setOpenIds] = useState(() => new Set(defaultOpen));
  const toggle = (id) =>
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  const allOpen = openIds.size === LEGAL_SECTIONS.length;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs text-slate-400 dark:text-slate-500">Version {LEGAL_VERSION} · Updated {LEGAL_UPDATED}</p>
        <button
          type="button"
          onClick={() => setOpenIds(allOpen ? new Set() : new Set(LEGAL_SECTIONS.map((s) => s.id)))}
          className="text-xs font-semibold text-navy-900 underline dark:text-gold-400"
        >
          {allOpen ? "Collapse all" : "Expand all"}
        </button>
      </div>

      {LEGAL_SECTIONS.map((s) => (
        <Section key={s.id} section={s} open={openIds.has(s.id)} onToggle={() => toggle(s.id)} />
      ))}

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-card dark:border-slate-700 dark:bg-slate-800">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">Contact the developer</h2>
        <p className="text-sm text-slate-600 dark:text-slate-300">For privacy requests, corrections, deletion of your data, or any question about this notice:</p>
        {CONTACT_EMAIL && (
          <a href={"mailto:" + CONTACT_EMAIL} className="mt-2 block text-sm font-semibold text-navy-900 underline dark:text-gold-400">{CONTACT_EMAIL}</a>
        )}
        <a href={DEVELOPER_PORTFOLIO} target="_blank" rel="noopener noreferrer" className="mt-2 block text-sm font-semibold text-navy-900 underline dark:text-gold-400">
          Developer portfolio
        </a>
      </section>
    </div>
  );
}

// ── Read-only full-screen reader ─────────────────────────────────────
export function LegalModal({ onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-slate-50 dark:bg-slate-950" role="dialog" aria-modal="true" aria-label="Privacy Notice and Terms">
      <header className="safe-top flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <h1 className="flex-1 text-base font-bold text-navy-900 dark:text-slate-50">Privacy Notice, Terms &amp; About</h1>
        <button onClick={onClose} aria-label="Close" className="flex h-10 w-10 items-center justify-center rounded-full text-lg text-slate-500 active:bg-slate-100 dark:text-slate-300 dark:active:bg-slate-800">✕</button>
      </header>
      <main className="flex-1 overflow-y-auto px-4 py-4">
        <div className="mx-auto max-w-2xl pb-6">
          <LegalContent />
        </div>
      </main>
      <div className="safe-bottom border-t border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
        <button onClick={onClose} className="mx-auto flex h-11 w-full max-w-2xl items-center justify-center rounded-xl bg-navy-900 text-sm font-semibold text-white active:bg-navy-800 dark:bg-navy-700">Close</button>
      </div>
    </div>
  );
}

// ── Small link (guest screen) ────────────────────────────────────────
export function LegalLinkButton({ className = "", children = "Privacy Notice & Terms" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={"underline " + className}>{children}</button>
      {open && <LegalModal onClose={() => setOpen(false)} />}
    </>
  );
}

// ── Settings card ────────────────────────────────────────────────────
export function LegalSettingsSection() {
  const { legalAccepted } = useAuth();
  const [open, setOpen] = useState(false);
  const at = legalAccepted ? toMs(legalAccepted.at) : null;

  return (
    <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-card dark:border-slate-700 dark:bg-slate-800">
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">Privacy &amp; Terms</h2>
      <p className="mb-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
        About this project, the AI-generated content disclaimer, the Privacy Notice and the Terms of Use.
      </p>
      <button
        onClick={() => setOpen(true)}
        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 active:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:active:bg-slate-700"
      >
        📄 Read Privacy Notice &amp; Terms
      </button>
      {legalAccepted && (
        <p className="mt-2 text-xs text-slate-400 dark:text-slate-500">
          ✅ You accepted version {legalAccepted.version}{at ? " on " + formatDateShort(at) : ""}.
        </p>
      )}
      {open && <LegalModal onClose={() => setOpen(false)} />}
    </section>
  );
}

// ── Acceptance screen (right after login) ────────────────────────────
export function LegalGate() {
  const { user, acceptLegal, signOutUser, setOverlayOpen } = useAuth();
  const [checked, setChecked] = useState({});
  const [showFull, setShowFull] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  // Make sure the account overlay is not sitting on top of this screen.
  useEffect(() => { setOverlayOpen(false); }, [setOverlayOpen]);

  const allChecked = CONSENT_ITEMS.every((c) => checked[c.id]);

  const onContinue = async () => {
    if (!allChecked || saving) return;
    setSaving(true);
    setError(null);
    try {
      await acceptLegal();
    } catch (e) {
      setError("Could not save your choice. Please try again.");
      setSaving(false);
    }
  };

  return (
    <div className="safe-top flex h-[100dvh] flex-col bg-slate-50 dark:bg-slate-950">
      <header className="px-5 pb-2 pt-4 text-center">
        <p className="text-xs font-semibold uppercase tracking-widest text-gold-600 dark:text-gold-400">Before you continue</p>
        <h1 className="text-xl font-bold text-navy-900 dark:text-slate-50">Privacy Notice &amp; Terms</h1>
        {user && user.email && <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">Signed in as {user.email}</p>}
      </header>

      <main className="flex-1 overflow-y-auto px-4 py-3">
        <div className="mx-auto max-w-md space-y-3">
          {KEY_POINTS.map((k, i) => (
            <div
              key={i}
              className={
                "rounded-2xl border p-4 shadow-card " +
                (i === 0
                  ? "border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-950/30"
                  : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900")
              }
            >
              <p className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-100">
                <span className="text-xl" aria-hidden>{k.icon}</span>{k.title}
              </p>
              <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{k.body}</p>
            </div>
          ))}

          <button
            type="button"
            onClick={() => setShowFull((v) => !v)}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border-2 border-gold-500 bg-gold-50 px-4 py-2.5 text-sm font-semibold text-navy-900 active:bg-gold-100 dark:border-gold-400 dark:bg-slate-800 dark:text-gold-400"
          >
            {showFull ? "▲ Hide the full text" : "📄 Read the full Privacy Notice, Terms & About"}
          </button>

          {showFull && <LegalContent />}
        </div>
      </main>

      <footer className="safe-bottom border-t border-slate-200 bg-white/95 p-4 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto max-w-md space-y-3">
          {CONSENT_ITEMS.map((c) => (
            <label key={c.id} className="flex cursor-pointer items-start gap-3 text-sm leading-snug text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={!!checked[c.id]}
                onChange={(e) => setChecked((p) => ({ ...p, [c.id]: e.target.checked }))}
                className="mt-0.5 h-5 w-5 flex-shrink-0 accent-navy-900"
              />
              <span>{c.text}</span>
            </label>
          ))}

          {error && <p className="text-center text-xs text-red-600 dark:text-red-400">{error}</p>}

          <button
            onClick={onContinue}
            disabled={!allChecked || saving}
            className="flex h-12 w-full items-center justify-center rounded-xl bg-gold-500 text-sm font-bold text-navy-900 shadow-sm active:bg-gold-600 disabled:opacity-40"
          >
            {saving ? "Saving…" : "I agree · Continue"}
          </button>
          <button
            onClick={signOutUser}
            className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-500 dark:border-slate-600 dark:text-slate-300"
          >
            I do not agree · Sign out
          </button>
        </div>
      </footer>
    </div>
  );
}

export default LegalGate;
```

## File: ./frontend/src/db.js
```
import initSqlJs from 'sql.js/dist/sql-wasm.js';
import sqlWasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { DB_URL, absUrl, loadOfflineBytes, ensureOffline } from './offlineData';

let dbPromise = null;

// Offline-first: galing sa saved copy kung meron; network lang kapag wala pa.
async function loadDatabase() {
  const [wasmBinary, dbBytes] = await Promise.all([
    loadOfflineBytes(absUrl(sqlWasmUrl), 'wasm'),
    loadOfflineBytes(DB_URL, 'db'),
  ]);
  let SQL;
  try {
    SQL = await initSqlJs({ wasmBinary });
  } catch (err) {
    console.warn('sql.js wasmBinary init failed, fallback to locateFile:', err);
    SQL = await initSqlJs({ locateFile: () => sqlWasmUrl });
  }
  return new SQL.Database(dbBytes);
}

async function loadDatabaseWithRetry() {
  let lastErr;
  for (let i = 0; i < 3; i++) {
    try { return await loadDatabase(); }
    catch (err) {
      lastErr = err;
      if (err && err.offline) break; // offline at wala pang saved copy: huwag nang mag-retry
      await new Promise((r) => setTimeout(r, 700 * (i + 1)));
    }
  }
  throw lastErr;
}

// Tinatawag ng main.jsx habang idle: dina-download at sine-save ang CMTA data.
export function warmOfflineData() {
  return ensureOffline([[absUrl(sqlWasmUrl), 'wasm'], [DB_URL, 'db']]);
}

export function initDatabase() {
  if (!dbPromise) {
    dbPromise = loadDatabaseWithRetry().catch((err) => {
      dbPromise = null; // allow a fresh try next time instead of caching the failure
      throw err;
    });
  }
  return dbPromise;
}

export async function query(sql, params = []) {
  const database = await initDatabase();
  const stmt = database.prepare(sql);
  stmt.bind(params);
  const results = [];
  while (stmt.step()) results.push(stmt.getAsObject());
  stmt.free();
  return results;
}

export async function queryOne(sql, params = []) {
  const rows = await query(sql, params);
  return rows.length ? rows[0] : null;
}

function romanToInt(s) {
  if (!s) return 0;
  s = String(s).toUpperCase().trim();
  const values = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  let total = 0;
  let prev = 0;
  for (let i = s.length - 1; i >= 0; i--) {
    const cur = values[s[i]] || 0;
    total += cur < prev ? -cur : cur;
    prev = cur;
  }
  return total;
}

export async function getTitles() {
  const rows = await query(`
    SELECT 
      t.id AS title_id,
      t.node_number AS title_number,
      t.title AS title_title,
      c.id AS chapter_id,
      c.node_number AS chapter_number,
      c.title AS chapter_title,
      (SELECT COUNT(*) FROM legal_nodes s WHERE s.parent_id = c.id AND s.node_type = 'section') AS section_count
    FROM legal_nodes t
    LEFT JOIN legal_nodes c ON c.parent_id = t.id AND c.node_type = 'chapter'
    WHERE t.node_type = 'title'
    ORDER BY CAST(c.node_number AS INTEGER) ASC
  `);
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row.title_id)) {
      map.set(row.title_id, {
        title_id: row.title_id,
        title_number: row.title_number,
        title_title: row.title_title,
        chapters: []
      });
    }
    if (row.chapter_id) {
      map.get(row.title_id).chapters.push({
        id: row.chapter_id,
        node_number: row.chapter_number,
        title: row.chapter_title,
        section_count: row.section_count
      });
    }
  }
  const rootRows = await query(`
    SELECT 
      c.id AS chapter_id,
      c.node_number AS chapter_number,
      c.title AS chapter_title,
      (SELECT COUNT(*) FROM legal_nodes s WHERE s.parent_id = c.id AND s.node_type = 'section') AS section_count
    FROM legal_nodes c
    WHERE c.node_type = 'chapter' AND c.parent_id IS NULL
    ORDER BY CAST(c.node_number AS INTEGER) ASC
  `);
  const result = Array.from(map.values()).sort(
    (a, b) => romanToInt(a.title_number) - romanToInt(b.title_number)
  );
  if (rootRows.length) {
    result.push({
      title_id: null,
      title_number: null,
      title_title: "Chapters (no title)",
      chapters: rootRows.map(r => ({
        id: r.chapter_id,
        node_number: r.chapter_number,
        title: r.chapter_title,
        section_count: r.section_count
      }))
    });
  }
  return result;
}

export async function getChapter(chapterNumber, titleNumber = null) {
  let whereClause = "node_type = 'chapter' AND node_number = ?";
  let params = [chapterNumber];
  if (titleNumber) {
    const titleRow = await queryOne("SELECT id FROM legal_nodes WHERE node_type = 'title' AND node_number = ?", [titleNumber]);
    if (!titleRow) return null;
    whereClause += " AND parent_id = ?";
    params.push(titleRow.id);
  } else {
    whereClause += " AND parent_id IS NULL";
  }
  const chapterRow = await queryOne(`SELECT * FROM legal_nodes WHERE ${whereClause}`, params);
  if (!chapterRow) return null;

  const sql = `
    WITH RECURSIVE subtree(id, parent_id, node_type, node_number, title, content, status, version, depth, sort_order) AS (
      SELECT id, parent_id, node_type, node_number, title, content, status, version, depth, sort_order
      FROM legal_nodes WHERE id = ?
      UNION ALL
      SELECT n.id, n.parent_id, n.node_type, n.node_number, n.title, n.content, n.status, n.version, n.depth, n.sort_order
      FROM legal_nodes n JOIN subtree s ON n.parent_id = s.id
    )
    SELECT * FROM subtree ORDER BY depth, sort_order
  `;
  const rows = await query(sql, [chapterRow.id]);
  const nodeMap = {};
  const root = { ...chapterRow, children: [] };
  nodeMap[chapterRow.id] = root;
  for (const row of rows) {
    if (row.id === chapterRow.id) continue;
    const parent = nodeMap[row.parent_id];
    if (!parent) continue;
    const node = { ...row, children: [] };
    parent.children.push(node);
    nodeMap[row.id] = node;
  }
  const ids = Object.keys(nodeMap);
  if (ids.length) {
    const keywordRows = await query(`SELECT node_id, keyword FROM node_keywords WHERE node_id IN (${ids.join(',')})`);
    for (const kw of keywordRows) {
      const node = nodeMap[kw.node_id];
      if (node) { if (!node.keywords) node.keywords = []; node.keywords.push(kw.keyword); }
    }
    const xrefRows = await query(`SELECT node_id, reference_text, url, display_text FROM node_cross_references WHERE node_id IN (${ids.join(',')})`);
    for (const xr of xrefRows) {
      const node = nodeMap[xr.node_id];
      if (node) { if (!node.cross_references) node.cross_references = []; node.cross_references.push({ text: xr.display_text || xr.reference_text, url: xr.url }); }
    }
    const noteRows = await query(`SELECT node_id, note_text FROM node_notes WHERE node_id IN (${ids.join(',')})`);
    for (const nt of noteRows) {
      const node = nodeMap[nt.node_id];
      if (node) { if (!node.notes) node.notes = []; node.notes.push(nt.note_text); }
    }
  }
  function buildNode(node) {
    const label = node.title ? `${node.node_type} ${node.node_number} — ${node.title}` : `${node.node_type} ${node.node_number}`;
    return {
      id: node.id,
      uuid: node.uuid || '',
      node_type: node.node_type,
      node_number: node.node_number,
      title: node.title,
      _label: label,
      content: node.content,
      status: node.status,
      version: node.version,
      keywords: node.keywords || [],
      cross_references: node.cross_references || [],
      notes: node.notes || [],
      children: (node.children || []).map(child => buildNode(child))
    };
  }
  return buildNode(root);
}

export async function getTitleTree(titleNumber) {
  const titleRow = await queryOne(
    "SELECT * FROM legal_nodes WHERE node_type = 'title' AND node_number = ?",
    [titleNumber]
  );
  if (!titleRow) return null;

  const sql = `
    WITH RECURSIVE subtree(id, parent_id, node_type, node_number, title, content, depth, sort_order) AS (
      SELECT id, parent_id, node_type, node_number, title, content, depth, sort_order
      FROM legal_nodes WHERE id = ?
      UNION ALL
      SELECT n.id, n.parent_id, n.node_type, n.node_number, n.title, n.content, n.depth, n.sort_order
      FROM legal_nodes n JOIN subtree s ON n.parent_id = s.id
    )
    SELECT * FROM subtree ORDER BY depth, sort_order
  `;
  const rows = await query(sql, [titleRow.id]);
  const nodeMap = {};
  const root = { ...titleRow, children: [] };
  nodeMap[titleRow.id] = root;
  for (const row of rows) {
    if (row.id === titleRow.id) continue;
    const parent = nodeMap[row.parent_id];
    if (!parent) continue;
    const node = { ...row, children: [] };
    parent.children.push(node);
    nodeMap[row.id] = node;
  }
  function buildNode(node) {
    return {
      id: node.id,
      node_type: node.node_type,
      node_number: node.node_number,
      title: node.title,
      content: node.content,
      children: (node.children || []).map(buildNode)
    };
  }
  return buildNode(root);
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildExcerpt(content, tokens, radius = 90) {
  if (!content) return '';
  const lower = content.toLowerCase();
  let matchIndex = -1;
  let matchLen = 0;
  for (const token of tokens) {
    const idx = lower.indexOf(token.toLowerCase());
    if (idx !== -1 && (matchIndex === -1 || idx < matchIndex)) {
      matchIndex = idx;
      matchLen = token.length;
    }
  }
  let start = 0;
  let end = Math.min(content.length, 200);
  if (matchIndex !== -1) {
    start = Math.max(0, matchIndex - radius);
    end = Math.min(content.length, matchIndex + matchLen + radius);
  }
  let excerpt = content.slice(start, end);
  if (start > 0) excerpt = `…${excerpt}`;
  if (end < content.length) excerpt = `${excerpt}…`;

  const sortedTokens = [...tokens].sort((a, b) => b.length - a.length);
  for (const token of sortedTokens) {
    if (!token) continue;
    const re = new RegExp(`(${escapeRegExp(token)})`, 'gi');
    excerpt = excerpt.replace(re, '[$1]');
  }
  return excerpt;
}

export async function search(queryText, filter = 'all', limit = 50) {
  const trimmedQuery = queryText.trim();
  const tokens = trimmedQuery.split(/\s+/).filter(t => t.length > 0);
  if (!tokens.length) return [];

  const likeConditions = tokens.map(() =>
    '(n.node_number LIKE ? OR n.title LIKE ? OR n.content LIKE ?)'
  ).join(' OR ');

  const likeParams = [];
  for (const token of tokens) {
    const like = `%${token}%`;
    likeParams.push(like, like, like);
  }

  let sql = `
    SELECT
      n.id AS node_id,
      n.node_type,
      n.node_number,
      n.title,
      n.content,
      t_parent.node_number AS title_number,
      t_parent.title AS title_title,
      ch_parent.node_number AS chapter_number,
      ch_parent.title AS chapter_title
    FROM legal_nodes n
    LEFT JOIN legal_nodes ch_parent ON ch_parent.id = n.parent_id AND ch_parent.node_type = 'chapter'
    LEFT JOIN legal_nodes t_parent ON t_parent.id = ch_parent.parent_id AND t_parent.node_type = 'title'
    WHERE ${likeConditions}
  `;

  if (filter !== 'all') {
    sql += " AND n.node_type = ?";
    likeParams.push(filter);
  }

  sql += " ORDER BY n.node_type, CAST(n.node_number AS INTEGER)";

  const rows = await query(sql, likeParams);
  const lowerQuery = trimmedQuery.toLowerCase();

  const withMeta = rows.map((row) => {
    const haystacks = [row.node_number, row.title, row.content]
      .filter(Boolean)
      .map((s) => String(s).toLowerCase());
    const exact_match = haystacks.some((h) => h.includes(lowerQuery)) ? 1 : 0;
    return {
      ...row,
      excerpt: buildExcerpt(row.content || '', tokens),
      exact_match,
    };
  });

  withMeta.sort((a, b) => b.exact_match - a.exact_match);
  return withMeta.slice(0, limit);
}

export async function getChapterForNode(nodeId) {
  const sql = `
    WITH RECURSIVE ancestors(id, parent_id, node_type, node_number) AS (
      SELECT id, parent_id, node_type, node_number
      FROM legal_nodes
      WHERE id = ?
      UNION ALL
      SELECT n.id, n.parent_id, n.node_type, n.node_number
      FROM legal_nodes n
      JOIN ancestors a ON n.id = a.parent_id
    )
    SELECT node_type, node_number, id
    FROM ancestors
    WHERE node_type = 'chapter'
    LIMIT 1
  `;
  const result = await queryOne(sql, [nodeId]);
  if (!result) return null;

  const titleSql = `
    SELECT t.node_number AS title_number
    FROM legal_nodes t
    WHERE t.id = (
      SELECT parent_id FROM legal_nodes WHERE id = ? AND node_type = 'chapter'
    )
    AND t.node_type = 'title'
  `;
  const titleRow = await queryOne(titleSql, [result.id]);
  return {
    chapter_number: result.node_number,
    title_number: titleRow ? titleRow.title_number : null
  };
}

const HIGHLIGHTS_KEY = 'customsLaw_highlights';
export function getHighlightsForNode(nodeId) {
  try { const all = JSON.parse(localStorage.getItem(HIGHLIGHTS_KEY) || '{}'); return all[nodeId] || []; } catch { return []; }
}
export function addHighlight(nodeId, start, end, color = '#90EE90') {
  const all = JSON.parse(localStorage.getItem(HIGHLIGHTS_KEY) || '{}');
  if (!all[nodeId]) all[nodeId] = [];
  const newHl = { id: Date.now() + Math.random() * 1000, node_id: nodeId, start_offset: start, end_offset: end, color, created_at: new Date().toISOString() };
  all[nodeId].push(newHl);
  localStorage.setItem(HIGHLIGHTS_KEY, JSON.stringify(all));
  return newHl;
}
export function removeHighlight(highlightId) {
  const all = JSON.parse(localStorage.getItem(HIGHLIGHTS_KEY) || '{}');
  for (const nodeId in all) {
    all[nodeId] = all[nodeId].filter(h => h.id !== highlightId);
    if (all[nodeId].length === 0) delete all[nodeId];
  }
  localStorage.setItem(HIGHLIGHTS_KEY, JSON.stringify(all));
}

const NOTES_KEY = 'customsLaw_notes';

export function getNotesForNode(nodeId) {
  try {
    const all = JSON.parse(localStorage.getItem(NOTES_KEY) || '{}');
    return all[nodeId] || [];
  } catch {
    return [];
  }
}

export function addNote(nodeId, content) {
  const all = JSON.parse(localStorage.getItem(NOTES_KEY) || '{}');
  if (!all[nodeId]) all[nodeId] = [];
  const now = new Date().toISOString();
  const note = {
    id: Date.now() + Math.random() * 1000,
    node_id: nodeId,
    content,
    created_at: now,
    updated_at: now,
  };
  all[nodeId].push(note);
  localStorage.setItem(NOTES_KEY, JSON.stringify(all));
  return note;
}

export function updateNote(nodeId, noteId, content) {
  const all = JSON.parse(localStorage.getItem(NOTES_KEY) || '{}');
  const list = all[nodeId] || [];
  const note = list.find((n) => n.id === noteId);
  if (note) {
    note.content = content;
    note.updated_at = new Date().toISOString();
    localStorage.setItem(NOTES_KEY, JSON.stringify(all));
  }
  return note || null;
}

export function deleteNote(nodeId, noteId) {
  const all = JSON.parse(localStorage.getItem(NOTES_KEY) || '{}');
  if (!all[nodeId]) return;
  all[nodeId] = all[nodeId].filter((n) => n.id !== noteId);
  if (all[nodeId].length === 0) delete all[nodeId];
  localStorage.setItem(NOTES_KEY, JSON.stringify(all));
}

const PROGRESS_KEY = 'customsLaw_lastPosition';

export function saveProgress(progress) {
  try {
    const existing = JSON.parse(localStorage.getItem(PROGRESS_KEY) || '{}');
    const merged = { ...existing, ...progress, saved_at: new Date().toISOString() };
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(merged));
  } catch {}
}

export function getProgress() {
  try {
    return JSON.parse(localStorage.getItem(PROGRESS_KEY) || 'null');
  } catch {
    return null;
  }
}

const TUTORIAL_KEY = 'customsLaw_tutorialSeen';

export function hasTutorialBeenSeen() {
  try {
    return localStorage.getItem(TUTORIAL_KEY) === 'true';
  } catch {
    return true;
  }
}

export function markTutorialSeen() {
  try {
    localStorage.setItem(TUTORIAL_KEY, 'true');
  } catch {}
}
```

## File: ./frontend/src/env.js
```
// Single source of truth for "is this a local dev build" checks (e.g. to hide
// the Dev Panel from the production build shipped to GitHub Pages). Vite
// replaces import.meta.env.DEV with a literal `false` in production builds,
// so anything gated behind IS_DEV never renders for real users.
export const IS_DEV = import.meta.env.DEV;
```

## File: ./frontend/src/index.css
```
@tailwind base;
@tailwind components;
@tailwind utilities;


/* ui-modern ------------------------------------------------------------ */
@layer base {
  html { -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-rendering: optimizeLegibility; }
  ::selection { background: rgba(201, 162, 39, 0.28); }
  :focus-visible { outline: 2px solid #c9a227; outline-offset: 2px; border-radius: 8px; }
  button, [role="button"], a { -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
  button { transition: transform 120ms ease, background-color 150ms ease, color 150ms ease, border-color 150ms ease; }
  button:not(:disabled):active { transform: scale(0.975); }
  * { scrollbar-width: thin; scrollbar-color: rgba(100, 116, 139, 0.35) transparent; }
  *::-webkit-scrollbar { width: 6px; height: 6px; }
  *::-webkit-scrollbar-thumb { background: rgba(100, 116, 139, 0.35); border-radius: 999px; }
}

/* room for the bottom navigation bar */
.has-bottom-nav { padding-bottom: calc(5.5rem + env(safe-area-inset-bottom)) !important; }

/* soft page-enter animation for whatever is inside <main> */
@keyframes ui-fade-up { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
main > * { animation: ui-fade-up 260ms ease-out both; }
@media (prefers-reduced-motion: reduce) {
  main > * { animation: none; }
  button { transition: none; }
  button:not(:disabled):active { transform: none; }
}
```

## File: ./frontend/src/main.jsx
```
import "./index.css";
import "./fonts";
import React from "react";
import ReactDOM from "react-dom/client";
import AccessGate from "./components/AccessGate";
import { seedDefaultQuizzes } from "./subjectQuizStore";
import { AuthProvider } from "./authContext";
import AccountOverlay from "./components/AccountOverlay";
import { isNativeApp } from "./pwaInstall";

class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(e) { return { error: e }; }
  componentDidCatch(e, info) { console.error(e, info); }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 20, background: "#1e1e1e", color: "#ff6b6b", fontFamily: "monospace", whiteSpace: "pre-wrap", minHeight: "100vh" }}>
          <h1>⚠️ App Error</h1>
          <pre>{this.state.error.toString()}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}

window.addEventListener("unhandledrejection", (e) => {
  console.warn("Unhandled rejection:", e.reason);
  e.preventDefault();
});

seedDefaultQuizzes();

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ErrorBoundary>
      <AuthProvider>
        <AccessGate />
        <AccountOverlay />
      </AuthProvider>
    </ErrorBoundary>
  </React.StrictMode>
);

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((err) => {
      console.warn("Service worker registration failed:", err);
    });
  });
}

// Android hardware back button (APK lang, via @capacitor/app). May bukas na
// view/overlay (naka-push sa backNav.js)? Bumalik lang dito sa app. Wala nang
// mababalikan (home/root na talaga)? I-minimize, huwag i-kill ang app.
if (isNativeApp()) {
  import("@capacitor/app").then(({ App }) => {
    App.addListener("backButton", ({ canGoBack }) => {
      if (canGoBack) window.history.back();
      else App.minimizeApp();
    });
  }).catch(() => {});
}

{
  const warm = () => import("./db").then((m) => m.warmOfflineData()).catch(() => {});
  window.addEventListener("load", () => setTimeout(warm, 2500));
  window.addEventListener("online", () => setTimeout(warm, 1000));
}
```

## File: ./frontend/src/pages/ChapterBrowser.jsx
```
import logoImg from "../assets/logo.png";
import { useState, useEffect, useCallback, useRef, useMemo, useContext, createContext, lazy, Suspense } from "react";
import { createPortal } from "react-dom";
import {
  getTitles, getChapter, getTitleTree, search,
  addHighlight, removeHighlight, getHighlightsForNode,
  getNotesForNode, addNote, updateNote, deleteNote,
  saveProgress, getProgress,
  hasTutorialBeenSeen, markTutorialSeen,
  getChapterForNode,
} from "../db";
import {
  getAiContext, AI_APPS, copyPromptAndOpen,
} from "../aiContext";
import { IS_DEV } from "../env";
import InstallView from "./InstallView";
import { useInstallInfo, isNativeApp } from "../pwaInstall";
import { useUpdateAvailable } from "../updateCheck";
import { copyQuizPromptForTitle } from "../quizContext";
import DevPanel from "./DevPanel";
import QuizPage from "./QuizPage";
import QuizHub from "./QuizHub";
import AccountButton from "../components/AccountButton";
import { useBackClose } from "../backNav";
import { HighlightableContent, useNodeHighlights, HighlightHint } from "../components/ReaderParts";
// Admin Panel: nilo-load lang kapag admin ang nagbukas (mas magaan ang unang load ng ibang user).
const AdminPanel = lazy(() =>
  import("./AdminPanel").catch(() => ({
    default: () => <p className="p-6 text-center text-sm text-slate-500">Couldn't load the Admin Panel. Check your connection and try again.</p>,
  }))
);
import { useAuth } from "../authContext";
import { LegalSettingsSection } from "../components/LegalNotice";
import { PLANS, PAYMENT_METHODS, SUBJECT_LABELS } from "../payments";
import { formatTimeLeft, formatDateShort } from "../access";
import { IssuanceSidebar, IssuanceReader } from "./IssuanceBrowser";
import { ISSUANCE_KINDS, getIssuance, getIssuanceProgress, saveIssuanceProgress } from "../issuancesStore";

// Enrich nodes with hierarchy information for composite key lookup

// Enrich nodes with hierarchy information for composite key lookup
function enrichNodesWithHierarchy(nodes) {
  let currentSection = null;
  let currentParagraph = null;
  let currentSubparagraph = null;

  function traverse(node) {
    const label = node._label || node.title || "";

    if (node.node_type === "section") {
      currentSection = node.node_number;
      currentParagraph = null;
      currentSubparagraph = null;
    } else if (node.node_type === "paragraph") {
      const match = label.match(/paragraph \(([^)]+)\)/);
      if (match) {
        currentParagraph = match[1];
      } else {
        currentParagraph = node.node_number;
      }
      currentSubparagraph = null;
    } else if (node.node_type === "subparagraph") {
      const match = label.match(/subparagraph \(([^)]+)\)/);
      if (match) {
        currentSubparagraph = match[1];
      } else {
        currentSubparagraph = node.node_number;
      }
    } else if (node.node_type === "item") {
      // Item: we can store item number separately if needed
      // For now, we don't need to track item_number separately
      // because getCompositeKey uses node.node_number for items if item_number not set
    }
    node.section_number = currentSection;
    node.paragraph_number = currentParagraph;
    node.subparagraph_number = currentSubparagraph;

    if (node.children) {
      for (const child of node.children) {
        traverse(child);
      }
    }
  }

  for (const node of nodes) {
    traverse(node);
  }
  return nodes;
}



const MODE_KEY = "customsLaw_mode";
const SOURCE_KEY = "customsLaw_source";
const ISSUANCE_KEY = "customsLaw_issuanceId";
const FONT_KEY = "customsLaw_fontScale";
const DARK_KEY = "customsLaw_darkMode";

const HighlightUIContext = createContext(null);
function useHighlightUI() { return useContext(HighlightUIContext); }

function useNodeNotes(nodeId, shouldLoad) {
  const [notes, setNotes] = useState([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!shouldLoad || !nodeId || loaded) return;
    setNotes(getNotesForNode(nodeId));
    setLoaded(true);
  }, [shouldLoad, nodeId, loaded]);
  const createNote = useCallback((content) => {
    const note = addNote(nodeId, content);
    setNotes((prev) => [...prev, note]);
    return note;
  }, [nodeId]);
  const editNote = useCallback((noteId, content) => {
    const note = updateNote(nodeId, noteId, content);
    setNotes((prev) => prev.map((n) => (n.id === noteId ? note : n)));
  }, [nodeId]);
  const removeNote = useCallback((noteId) => {
    deleteNote(nodeId, noteId);
    setNotes((prev) => prev.filter((n) => n.id !== noteId));
  }, [nodeId]);
  return { notes, createNote, editNote, removeNote };
}

function formatNoteDate(iso) {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) +
      " · " + d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  } catch {
    return "";
  }
}

function NotePanel({ notes, onCreate, onEdit, onDelete, onClose }) {
  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(notes.length === 0);

  const startEdit = (note) => { setEditingId(note.id); setDraft(note.content); setAdding(false); };
  const startAdd = () => { setAdding(true); setEditingId(null); setDraft(""); };
  const cancel = () => { setEditingId(null); setAdding(notes.length === 0); setDraft(""); };
  const save = () => {
    const text = draft.trim();
    if (!text) return;
    if (editingId) { onEdit(editingId, text); setEditingId(null); }
    else { onCreate(text); setAdding(false); }
    setDraft("");
  };

  return (
    <div onClick={(e) => e.stopPropagation()} className="mt-3 rounded-xl border border-sky-200 bg-sky-50/70 p-3 dark:border-sky-800 dark:bg-sky-950/30">
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-400"><NavIcon name="note" className="h-3.5 w-3.5" /> My Notes</span>
        <button onClick={onClose} className="rounded-lg px-2 py-1 text-xs font-medium text-slate-500 active:bg-slate-200 dark:text-slate-400 dark:active:bg-slate-700">Close</button>
      </div>
      {notes.length > 0 && !adding && !editingId && (
        <div className="mb-2 space-y-2">
          {notes.map((n) => (
            <div key={n.id} className="rounded-lg bg-parchment-50 p-2.5 shadow-sm dark:bg-navy-800">
              <p className="whitespace-pre-wrap text-sm text-slate-700 dark:text-slate-200">{n.content}</p>
              <div className="mt-1.5 flex items-center justify-between">
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                  {n.updated_at !== n.created_at ? `Edited ${formatNoteDate(n.updated_at)}` : `Added ${formatNoteDate(n.created_at)}`}
                </span>
                <div className="flex gap-3">
                  <button onClick={() => startEdit(n)} className="text-xs font-semibold text-sky-700 dark:text-sky-400">Edit</button>
                  <button onClick={() => onDelete(n.id)} className="text-xs font-semibold text-red-600 dark:text-red-400">Delete</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {adding || editingId ? (
        <div>
          <textarea
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Write your own explanation or reminder…"
            rows={3}
            style={{ fontSize: "16px" }}
            className="w-full rounded-lg border border-parchment-200 bg-parchment-50 p-2.5 text-sm text-navy-900 focus:outline-none dark:border-navy-700 dark:bg-navy-900 dark:text-parchment-50"
          />
          <div className="mt-2 flex justify-end gap-2">
            <button onClick={cancel} className="rounded-lg px-3 py-1.5 text-sm text-slate-500 active:bg-slate-200 dark:text-slate-400 dark:active:bg-slate-700">Cancel</button>
            <button onClick={save} disabled={!draft.trim()} className="rounded-lg bg-sky-700 px-3 py-1.5 text-sm font-semibold text-white active:bg-sky-800 disabled:opacity-40 dark:bg-sky-600">
              {editingId ? "Save" : "Add Note"}
            </button>
          </div>
        </div>
      ) : (
        <button onClick={startAdd} className="w-full rounded-lg border border-dashed border-sky-300 py-2 text-sm font-medium text-sky-700 active:bg-sky-100 dark:border-sky-700 dark:text-sky-400 dark:active:bg-sky-900/40">
          + Add Note
        </button>
      )}
    </div>
  );
}

function AiContextModal({ node, onClose }) {
  // FIX: recompute when node changes instead of using useState once
  const entry = useMemo(() => getAiContext(node.id), [
    node?.id,
    node?.section_number,
    node?.paragraph_number,
    node?.subparagraph_number,
    node?.title
  ]);
  const [copiedApp, setCopiedApp] = useState(null);
  // lock the page behind the modal so only the modal itself scrolls
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  const handleAskExternal = async (app) => {
    const prompt = entry?.prompt?.trim() ||
      `Explain "${node.title || node.node_number}" (${node.node_type} ${node.node_number || ""}) from RA 10863, the Philippine Customs Modernization and Tariff Act, in simple terms with an example.`;
    await copyPromptAndOpen(prompt, app.url);
    setCopiedApp(app.id);
    setTimeout(() => setCopiedApp(null), 2500);
  };

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-sm" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div onClick={(e) => e.stopPropagation()} className="max-h-full w-full max-w-lg overflow-y-auto overscroll-contain rounded-3xl bg-parchment-50 p-5 shadow-2xl dark:bg-navy-900">
        <div className="mb-3 flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full border border-seal text-seal dark:border-gold-400 dark:text-gold-400"><NavIcon name="spark" className="h-5 w-5" /></span>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">Osias 6.7</p>
              <p className="text-xl font-extrabold leading-tight text-navy-900 dark:text-parchment-50">
                {entry?.title || `About ${node.node_type} ${node.node_number || ""}`}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-slate-400 active:bg-slate-100 dark:text-slate-500 dark:active:bg-slate-800">✕</button>
        </div>

        {entry?.content ? (
          <p className="whitespace-pre-wrap rounded-2xl bg-parchment p-3 text-base leading-relaxed text-slate-700 dark:bg-navy-800/60 dark:text-slate-200">{entry.content}</p>
        ) : (
          <p className="rounded-2xl bg-parchment p-3 text-sm italic text-slate-400 dark:bg-navy-800/60 dark:text-slate-500">Osias 6.7 hasn't explained this part yet.</p>
        )}

        <div className="mt-4 border-t border-slate-100 pt-3 dark:border-navy-800">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">Still confused? Ask another AI</p>
          <div className="flex flex-wrap gap-2">
            {AI_APPS.map((app) => (
              <button key={app.id} onClick={() => handleAskExternal(app)} className="flex min-h-[42px] items-center gap-1.5 rounded-full border border-parchment-200 bg-parchment-50 px-3.5 text-sm font-medium text-slate-700 active:bg-slate-100 dark:border-navy-700 dark:bg-navy-800 dark:text-slate-200 dark:active:bg-slate-700">
                <span aria-hidden>{app.icon}</span> {app.label}
              </button>
            ))}
          </div>
          {copiedApp && (
            <p className="mt-2 text-xs font-medium text-emerald-600 dark:text-emerald-400">
              ✓ Prompt copied — paste it in {AI_APPS.find((a) => a.id === copiedApp)?.label} and send.
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
const STUDY_TYPE_STYLES = {
  chapter: "text-xl sm:text-2xl font-bold text-navy-900 dark:text-parchment-50",
  section: "text-lg sm:text-xl font-semibold text-navy-900 dark:text-slate-200",
  paragraph: "text-base sm:text-lg text-slate-700 dark:text-slate-300",
  subparagraph: "text-base text-slate-600 dark:text-slate-400",
  item: "text-sm text-slate-500 dark:text-slate-500",
};

const STUDY_DEPTH_BORDERS = [
  "border-parchment-200 dark:border-navy-700",
  "border-amber-200 dark:border-amber-800",
  "border-emerald-200 dark:border-emerald-800",
  "border-purple-200 dark:border-purple-800",
  "border-sky-200 dark:border-sky-800",
];

function StudyNodeRenderer({ node, level = 0, expandedSet = new Set(), scrollToId = null, collapseSignal = 0 }) {
  const nodeRef = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const aiEntry = useMemo(() => getAiContext(node.id), [node.id]);
  const { activeHighlightNodeId, setActiveHighlightNodeId, setLastViewedNodeId } = useHighlightUI();
  const isHighlighting = activeHighlightNodeId === node.id;
  const hasChildren = node.children && node.children.length > 0;
  const isExpandable = hasChildren || !!node.content;
  const { highlights, addHighlight, removeHighlight } = useNodeHighlights(node.id, expanded);
  const { notes, createNote, editNote, removeNote } = useNodeNotes(node.id, true);
  const prevCollapseSignal = useRef(collapseSignal);
  
  useEffect(() => { if (expandedSet.has(node.id)) setExpanded(true); }, [expandedSet, node.id]);
  useEffect(() => {
    if (collapseSignal !== prevCollapseSignal.current) {
      prevCollapseSignal.current = collapseSignal;
      setExpanded(false);
    }
  }, [collapseSignal]);
  useEffect(() => {
    if (scrollToId === node.id && nodeRef.current) {
      setTimeout(() => {
        nodeRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
        nodeRef.current.classList.add("ring-2", "ring-amber-400", "bg-amber-50", "dark:bg-amber-900/40");
        setTimeout(() => nodeRef.current?.classList.remove("ring-2", "ring-amber-400", "bg-amber-50", "dark:bg-amber-900/40"), 2200);
      }, 120);
    }
  }, [scrollToId, node.id]);

  const toggle = (e) => {
    e.stopPropagation();
    if (!isExpandable) return;
    setExpanded((v) => {
      const next = !v;
      if (next && node.content && setLastViewedNodeId) setLastViewedNodeId(node.id);
      return next;
    });
  };

  return (
    <div ref={nodeRef} style={{ marginLeft: `${Math.min(level, 6) * 0.9}rem` }} className="my-1 rounded-xl transition-colors">
      <div onClick={toggle} role="button" tabIndex={0} aria-expanded={isExpandable ? expanded : undefined} className="flex items-start gap-2 rounded-xl px-3 py-2.5 hover:bg-parchment active:bg-slate-100 cursor-pointer touch-manipulation dark:hover:bg-slate-800/60 dark:active:bg-slate-800">
        <span className={`mt-1 flex h-5 w-5 flex-shrink-0 items-center justify-center select-none text-slate-400 transition-transform duration-200 dark:text-slate-600 ${expanded ? "rotate-90" : ""}`}>{isExpandable ? "▸" : ""}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {node.node_type === "chapter" && <span className="inline-block rounded-md bg-navy-900 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-white dark:bg-navy-700">Chapter {node.node_number}</span>}
            {node.node_type === "section" && <span className="inline-block rounded-md bg-amber-100 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">Sec. {node.node_number}</span>}
            <span className={STUDY_TYPE_STYLES[node.node_type] || "text-sm text-slate-700 dark:text-slate-300"}>{node.title || node.node_number}</span>
            {!expanded && notes.length > 0 && <span className="text-sky-500 dark:text-sky-400" title="Has notes"><NavIcon name="note" className="h-3.5 w-3.5" /></span>}
            {!expanded && aiEntry && <span className="text-seal dark:text-gold-400" title="AI explanation available"><NavIcon name="spark" className="h-3.5 w-3.5" /></span>}
          </div>
          {expanded && node.content && (
            <div onClick={(e) => e.stopPropagation()} className="mt-2">
              <HighlightableContent nodeId={node.id} content={node.content} highlights={highlights} addHighlight={addHighlight} removeHighlight={removeHighlight} armed={isHighlighting} className="select-text rounded-lg p-2 text-base leading-relaxed text-slate-700 dark:text-slate-300" />
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <button onClick={() => setNotesOpen((v) => !v)} className={`flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${notesOpen ? "border-sky-400 bg-sky-100 text-sky-800 dark:border-sky-600 dark:bg-sky-900/40 dark:text-sky-300" : "border-sky-200 bg-sky-50 text-sky-700 active:bg-sky-100 dark:border-sky-700 dark:bg-sky-950/30 dark:text-sky-400 dark:active:bg-sky-950/50"}`}>
                  <NavIcon name="note" className="h-4 w-4" /> {notes.length > 0 ? `Notes (${notes.length})` : "Add Note"}
                </button>
                <button onClick={() => setAiModalOpen(true)} className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-purple-200 bg-purple-50 px-3 py-1.5 text-sm font-medium text-purple-700 active:bg-purple-100 dark:border-purple-700 dark:bg-purple-950/30 dark:text-purple-400 dark:active:bg-purple-950/50">
                  <NavIcon name="spark" className="h-4 w-4" /> Ask AI
                </button>
              </div>
              {notesOpen && (
                <NotePanel notes={notes} onCreate={createNote} onEdit={editNote} onDelete={removeNote} onClose={() => setNotesOpen(false)} />
              )}
              {aiModalOpen && <AiContextModal node={node} onClose={() => setAiModalOpen(false)} />}
              {node.cross_references && node.cross_references.length > 0 && (
                <div className="mt-3 rounded-lg bg-parchment p-3 text-sm dark:bg-navy-800/60" onClick={(e) => e.stopPropagation()}>
                  <span className="font-medium text-slate-700 dark:text-slate-300">See Also</span>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-600 dark:text-slate-400">
                    {node.cross_references.map((ref, idx) => (
                      <li key={idx}>{ref.url ? <a href={ref.url} target="_blank" rel="noopener noreferrer" className="text-navy-700 underline decoration-navy-300 underline-offset-2 dark:text-amber-400 dark:decoration-amber-700">{ref.text}</a> : <span>{ref.text}</span>}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
          {expanded && node.keywords?.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1" onClick={(e) => e.stopPropagation()}>
              {node.keywords.map((kw) => <span key={kw} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500 dark:bg-slate-700 dark:text-slate-400">{kw}</span>)}
            </div>
          )}
        </div>
      </div>
      {expanded && hasChildren && (
        <div className={`ml-4 border-l-2 ${STUDY_DEPTH_BORDERS[(level + 1) % STUDY_DEPTH_BORDERS.length]}`}>
          {node.children.map((child) => <StudyNodeRenderer key={child.id} node={child} level={level + 1} expandedSet={expandedSet} scrollToId={scrollToId} collapseSignal={collapseSignal} />)}
        </div>
      )}
    </div>
  );
}

const READING_TYPE_STYLES = {
  chapter: "font-bold text-navy-900 dark:text-parchment-50 mb-2",
  section: "font-semibold text-navy-900 dark:text-parchment-50 mb-1",
  paragraph: "text-navy-900 dark:text-slate-300",
  subparagraph: "text-navy-900 dark:text-slate-300",
  item: "text-slate-700 dark:text-slate-400",
};

function ReadingNodeRenderer({ node, level = 0, fontScale, expandedSet = new Set(), scrollToId = null }) {
  const nodeRef = useRef(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  // FIX: recompute when any relevant node field changes, not just node.id
  const aiEntry = useMemo(() => getAiContext(node.id), [
    node?.id,
    node?.section_number,
    node?.paragraph_number,
    node?.subparagraph_number,
    node?.title
  ]);
  const hasChildren = node.children && node.children.length > 0;
  const { highlights, addHighlight, removeHighlight } = useNodeHighlights(node.id, !!node.content);
  const { notes, createNote, editNote, removeNote } = useNodeNotes(node.id, true);
  
  useEffect(() => {
    if (scrollToId === node.id && nodeRef.current) {
      setTimeout(() => {
        nodeRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
        nodeRef.current.classList.add("bg-amber-50", "dark:bg-amber-900/40");
        setTimeout(() => nodeRef.current?.classList.remove("bg-amber-50", "dark:bg-amber-900/40"), 2200);
      }, 120);
    }
  }, [scrollToId, node.id]);

  const headingSize = node.node_type === "chapter" ? 1.6 : node.node_type === "section" ? 1.3 : 1;
  return (
    <div ref={nodeRef} style={{ marginLeft: `${Math.min(level, 4) * 0.6}rem` }} className="my-5 rounded-lg transition-colors">
      <div className={`font-serif ${READING_TYPE_STYLES[node.node_type] || "text-navy-900 dark:text-slate-200"}`} style={{ fontSize: `${headingSize * fontScale}rem` }}>
        {node.node_type === "section" && `Section ${node.node_number}. `}
        {node.node_type === "chapter" && `Chapter ${node.node_number}. `}
        {node.title || node.node_number}
        {notes.length > 0 && <span className="ml-1 inline-block align-middle text-sky-500 dark:text-sky-400" title="Has notes"><NavIcon name="note" className="h-3.5 w-3.5" /></span>}
        {aiEntry && <span className="ml-1 inline-block align-middle text-seal dark:text-gold-400" title="AI explanation available"><NavIcon name="spark" className="h-3.5 w-3.5" /></span>}
      </div>
      {node.content && <HighlightableContent nodeId={node.id} content={node.content} highlights={highlights} addHighlight={addHighlight} removeHighlight={removeHighlight} armed={true} className="select-text font-serif leading-loose text-navy-900 dark:text-slate-300" />}
      {node.content && (
        <div className="mt-2 flex flex-wrap items-center gap-2 font-sans">
          <button onClick={() => setNotesOpen((v) => !v)} className={`flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1 text-sm font-medium transition-colors ${notesOpen ? "border-sky-400 bg-sky-100 text-sky-800 dark:border-sky-600 dark:bg-sky-900/40 dark:text-sky-300" : "border-sky-200 bg-sky-50 text-sky-700 active:bg-sky-100 dark:border-sky-700 dark:bg-sky-950/30 dark:text-sky-400 dark:active:bg-sky-950/50"}`}>
            <NavIcon name="note" className="h-4 w-4" /> {notes.length > 0 ? `Notes (${notes.length})` : "Add Note"}
          </button>
          <button onClick={() => setAiModalOpen(true)} className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-purple-200 bg-purple-50 px-3 py-1 text-sm font-medium text-purple-700 active:bg-purple-100 dark:border-purple-700 dark:bg-purple-950/30 dark:text-purple-400 dark:active:bg-purple-950/50">
            <NavIcon name="spark" className="h-4 w-4" /> Ask AI
          </button>
        </div>
      )}
      {notesOpen && (
        <div className="font-sans">
          <NotePanel notes={notes} onCreate={createNote} onEdit={editNote} onDelete={removeNote} onClose={() => setNotesOpen(false)} />
        </div>
      )}
      {aiModalOpen && <AiContextModal node={node} onClose={() => setAiModalOpen(false)} />}
      {node.cross_references && node.cross_references.length > 0 && (
        <div className="mt-2 rounded-lg bg-parchment p-3 font-sans text-sm dark:bg-navy-800/60">
          <span className="font-medium text-slate-700 dark:text-slate-300">See Also</span>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-600 dark:text-slate-400">
            {node.cross_references.map((ref, idx) => (
              <li key={idx}>{ref.url ? <a href={ref.url} target="_blank" rel="noopener noreferrer" className="text-navy-700 underline decoration-navy-300 underline-offset-2 dark:text-amber-400 dark:decoration-amber-700">{ref.text}</a> : <span>{ref.text}</span>}</li>
            ))}
          </ul>
        </div>
      )}
      {hasChildren && <div>{node.children.map((child) => <ReadingNodeRenderer key={child.id} node={child} level={level + 1} fontScale={fontScale} expandedSet={expandedSet} scrollToId={scrollToId} />)}</div>}
    </div>
  );
}

function ModeToggle({ mode, setMode }) {
  return (
    <div className="inline-flex flex-shrink-0 rounded-full bg-slate-100 p-1 text-sm dark:bg-navy-800" role="tablist" aria-label="View mode">
      <button role="tab" aria-selected={mode === "study"} onClick={() => setMode("study")} className={`flex min-h-[34px] items-center rounded-full px-2.5 py-1 transition-colors ${mode === "study" ? "bg-navy-900 font-medium text-white shadow-sm dark:bg-navy-700" : "text-slate-500 dark:text-slate-400"}`}>
        <NavIcon name="note" className="h-4 w-4" aria-hidden /><span className="hidden sm:inline ml-1">Study</span>
      </button>
      <button role="tab" aria-selected={mode === "reading"} onClick={() => setMode("reading")} className={`flex min-h-[34px] items-center rounded-full px-2.5 py-1 transition-colors ${mode === "reading" ? "bg-navy-900 font-medium text-white shadow-sm dark:bg-navy-700" : "text-slate-500 dark:text-slate-400"}`}>
        <NavIcon name="book" className="h-4 w-4" aria-hidden /><span className="hidden sm:inline ml-1">Reading</span>
      </button>
    </div>
  );
}

function FontStepper({ fontScale, setFontScale }) {
  const clamp = (v) => Math.min(1.6, Math.max(0.85, v));
  return (
    <div className="flex items-center gap-1.5 text-sm">
      <button onClick={() => setFontScale((s) => clamp(s - 0.1))} className="flex h-9 w-9 items-center justify-center rounded-full border border-parchment-200 text-slate-600 active:bg-slate-100 dark:border-navy-700 dark:text-slate-300 dark:active:bg-slate-700" aria-label="Decrease font size">A-</button>
      <span className="w-10 text-center text-xs text-slate-400 dark:text-slate-500">{Math.round(fontScale * 100)}%</span>
      <button onClick={() => setFontScale((s) => clamp(s + 0.1))} className="flex h-9 w-9 items-center justify-center rounded-full border border-parchment-200 text-slate-600 active:bg-slate-100 dark:border-navy-700 dark:text-slate-300 dark:active:bg-slate-700" aria-label="Increase font size">A+</button>
    </div>
  );
}

function ReadingProgressBar({ containerRef }) {
  const [pct, setPct] = useState(0);
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onScroll = () => { const max = el.scrollHeight - el.clientHeight; setPct(max > 0 ? Math.min(100, (el.scrollTop / max) * 100) : 0); };
    el.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => el.removeEventListener("scroll", onScroll);
  }, [containerRef]);
  return (
    <div className="h-1 w-full bg-slate-100 dark:bg-navy-800">
      <div className="h-1 bg-gradient-to-r from-amber-400 to-navy-700 transition-all dark:from-amber-500 dark:to-navy-400" style={{ width: `${pct}%` }} />
    </div>
  );
}

function SearchResultCard({ item, onClick }) {
  const buildPath = () => {
    const parts = [];
    if (item.title_number) parts.push(`TITLE ${item.title_number}`);
    if (item.chapter_number) parts.push(`Ch. ${item.chapter_number}`);
    if (item.node_type === "section") parts.push(`Sec. ${item.node_number}`);
    return parts.join(" · ") || item.node_type.toUpperCase();
  };
  const typeColors = {
    title: "bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300",
    chapter: "bg-navy-900 text-white dark:bg-navy-700",
    section: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
    paragraph: "bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300",
    subparagraph: "bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300",
    item: "bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300",
  };
  return (
    <button onClick={onClick} className={`block w-full rounded-2xl border bg-parchment-50 p-4 text-left transition active:scale-[0.99] active:bg-parchment dark:bg-navy-800 dark:active:bg-slate-700/70 ${item.exact_match ? "border-amber-400 ring-1 ring-amber-300 dark:border-amber-600 dark:ring-amber-700" : "border-parchment-200 dark:border-navy-700"}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className={`rounded-md px-1.5 py-0.5 font-semibold uppercase tracking-wide ${typeColors[item.node_type] || "bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300"}`}>{item.node_type}</span>
          <span className="text-slate-400 dark:text-slate-500">{buildPath()}</span>
        </div>
        {item.exact_match && <span className="flex-shrink-0 rounded-full bg-amber-400 px-2 py-0.5 text-xs font-semibold text-amber-950 dark:bg-amber-500 dark:text-amber-950">✓ Exact match</span>}
      </div>
      <div className="mt-1.5 text-base font-semibold text-navy-900 dark:text-parchment-50">{item.title || item.node_number}</div>
      {item.excerpt && <div className="mt-1 text-sm leading-relaxed text-slate-500 dark:text-slate-400" dangerouslySetInnerHTML={{ __html: item.excerpt.replace(/\[/g, "<mark>").replace(/\]/g, "</mark>") }} />}
      <div className="mt-2 flex items-center gap-1 text-xs font-medium text-navy-700 dark:text-amber-400">Open <span aria-hidden>→</span></div>
    </button>
  );
}

function SearchView({ onNavigateChapter }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [hasSearched, setHasSearched] = useState(false);
  const inputRef = useRef(null);
  
  const handleSearch = useCallback(async () => {
    if (!query.trim()) return;
    setLoading(true); setError(null); setHasSearched(true);
    try {
      const data = await search(query.trim(), "all");
      setResults(data);
    } catch (err) {
      setError(err.message);
      setResults([]);
    } finally { setLoading(false); }
  }, [query]);

  const handleKeyDown = (e) => { if (e.key === "Enter") handleSearch(); };
  const clearQuery = () => { setQuery(""); setResults([]); setHasSearched(false); inputRef.current?.focus(); };
  
  const handleResultClick = async (item) => {
    if (item.chapter_number) {
      onNavigateChapter(item.chapter_number, item.title_number, item.node_id);
    } else {
      try {
        const chapterInfo = await getChapterForNode(item.node_id);
        if (chapterInfo) {
          onNavigateChapter(chapterInfo.chapter_number, chapterInfo.title_number, item.node_id);
        } else {
          alert('This item is not under any chapter. Please browse manually.');
        }
      } catch (e) {
        alert('Could not locate the chapter for this item.');
        console.error(e);
      }
    }
  };
  
  const exactResults = results.filter((r) => r.exact_match);
  const otherResults = results.filter((r) => !r.exact_match);
  
  return (
    <div className="mx-auto max-w-3xl p-4">
      <div className="rounded-2xl border border-parchment-200 bg-parchment-50 p-3 dark:border-navy-700 dark:bg-navy-800">
        <div className="flex items-center gap-2">
          <span className="pl-1 text-slate-400 dark:text-slate-500" aria-hidden><NavIcon name="search" className="h-5 w-5" /></span>
          <input ref={inputRef} type="text" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={handleKeyDown} placeholder='Search e.g. "Section 102" or "smuggling"' className="min-w-0 flex-1 border-none bg-transparent py-2 text-base text-navy-900 placeholder:text-slate-400 focus:outline-none dark:text-parchment-50 dark:placeholder:text-slate-500" style={{ fontSize: "16px" }} />
          {query && <button onClick={clearQuery} className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-slate-400 active:bg-slate-100 dark:text-slate-500 dark:active:bg-slate-700" aria-label="Clear search">✕</button>}
        </div>
        <div className="mt-2 flex justify-end border-t border-slate-100 pt-2 dark:border-navy-700">
          <button onClick={handleSearch} disabled={loading || !query.trim()} className="min-h-[38px] flex-shrink-0 rounded-full bg-navy-900 px-5 py-1.5 text-sm font-semibold text-white shadow-sm active:bg-navy-800 disabled:opacity-40 dark:bg-navy-700 dark:active:bg-navy-600">{loading ? "Searching…" : "Search"}</button>
        </div>
      </div>
      {error && <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-600 dark:bg-red-950/30 dark:text-red-400">{error}</p>}
      {loading && (
        <div className="mt-4 space-y-3">
          {[0,1,2].map(i => <div key={i} className="animate-pulse rounded-2xl border border-parchment-200 bg-parchment-50 p-4 dark:border-navy-700 dark:bg-navy-800"><div className="h-3 w-1/3 rounded bg-slate-200 dark:bg-slate-700"/><div className="mt-3 h-4 w-2/3 rounded bg-slate-200 dark:bg-slate-700"/><div className="mt-2 h-3 w-full rounded bg-slate-100 dark:bg-slate-700/60"/></div>)}
        </div>
      )}
      {!loading && exactResults.length > 0 && <div className="mt-5 space-y-2">{exactResults.map((item, idx) => <SearchResultCard key={`exact-${idx}`} item={item} onClick={() => handleResultClick(item)} />)}</div>}
      {!loading && otherResults.length > 0 && <div className="mt-5">{exactResults.length > 0 && <p className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">Related mentions</p>}<div className="space-y-2">{otherResults.map((item, idx) => <SearchResultCard key={`other-${idx}`} item={item} onClick={() => handleResultClick(item)} />)}</div></div>}
      {!loading && hasSearched && results.length === 0 && !error && <div className="mt-10 flex flex-col items-center gap-2 text-center text-slate-400 dark:text-slate-600"><NavIcon name="search" className="h-8 w-8" /><p className="text-base font-medium text-slate-500 dark:text-slate-400">No results for "{query}"</p><p className="text-sm">Try a section number (e.g. 102), a keyword, or a shorter phrase.</p></div>}
      {!hasSearched && !loading && <div className="mt-10 flex flex-col items-center gap-2 text-center text-slate-400 dark:text-slate-600"><NavIcon name="book" className="h-8 w-8" /><p className="text-sm">Search the full text of RA 10863 — titles, chapters, sections, and definitions.</p></div>}
    </div>
  );
}

// ── CMTA search sa sidebar (keyword lang, kapareho ng CMO / CAO) ──────
function SidebarSearch({ onOpen, children }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const reqId = useRef(0);
  const term = q.trim();

  useEffect(() => {
    if (!term) { reqId.current++; setResults([]); setLoading(false); setError(null); return; }
    const id = ++reqId.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const data = await search(term, "all");
        if (id === reqId.current) { setResults(data); setError(null); }
      } catch (err) {
        if (id === reqId.current) { setResults([]); setError(err.message); }
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [term]);

  const pathOf = (item) => {
    const p = [];
    if (item.title_number) p.push("Title " + item.title_number);
    if (item.chapter_number) p.push("Ch. " + item.chapter_number);
    if (item.node_type === "section") p.push("Sec. " + item.node_number);
    return p.join(" · ");
  };

  const openResult = async (item) => {
    if (item.chapter_number) { onOpen(item.chapter_number, item.title_number, item.node_id); return; }
    try {
      const info = await getChapterForNode(item.node_id);
      if (info) onOpen(info.chapter_number, info.title_number, item.node_id);
      else alert("This item is not under any chapter. Please browse manually.");
    } catch (e) {
      console.error(e);
      alert("Could not locate the chapter for this item.");
    }
  };

  const ordered = [...results.filter((r) => r.exact_match), ...results.filter((r) => !r.exact_match)];

  return (
    <div className="p-3">
      <div className="mb-3 flex items-center gap-2 rounded-xl border border-parchment-200 bg-parchment px-3 dark:border-navy-700 dark:bg-navy-800">
        <span className="text-slate-400 dark:text-slate-500" aria-hidden><NavIcon name="search" className="h-4 w-4" /></span>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search RA 10863 (section, keyword)"
          style={{ fontSize: "16px" }}
          className="min-w-0 flex-1 border-none bg-transparent py-2 text-navy-900 placeholder:text-slate-400 focus:outline-none dark:text-parchment-50"
        />
        {q && <button onClick={() => setQ("")} className="text-slate-400" aria-label="Clear">✕</button>}
      </div>

      {!term ? children : (
        <div>
          {loading && <p className="p-3 text-center text-sm text-slate-400">Searching…</p>}
          {error && <p className="mb-2 rounded-lg bg-red-50 p-2 text-sm text-red-600 dark:bg-red-950/30 dark:text-red-400">{error}</p>}
          {!loading && !error && ordered.length === 0 && (
            <p className="p-3 text-center text-sm text-slate-400">No match for “{term}”.</p>
          )}
          {ordered.length > 0 && (
            <ul className="space-y-0.5">
              {ordered.map((item, idx) => (
                <li key={"sr-" + idx}>
                  <button
                    onClick={() => openResult(item)}
                    className="block min-h-[44px] w-full rounded-lg px-3 py-2 text-left text-sm text-slate-600 active:bg-parchment dark:text-slate-400 dark:active:bg-navy-800"
                  >
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">{item.node_type}</span>
                      <span className="text-xs text-slate-400 dark:text-slate-500">{pathOf(item)}</span>
                    </span>
                    <span className="mt-0.5 block font-semibold text-navy-900 dark:text-parchment-50">{item.title || item.node_number}</span>
                    {item.excerpt && (
                      <span
                        className="line-clamp-2 block text-xs text-slate-500 dark:text-slate-400"
                        dangerouslySetInnerHTML={{ __html: item.excerpt.replace(/\[/g, "<mark>").replace(/\]/g, "</mark>") }}
                      />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function DarkModeToggle({ enabled, onChange }) {
  return (
    <button type="button" role="switch" aria-checked={enabled} onClick={() => onChange(!enabled)} className={`relative inline-flex h-8 w-14 flex-shrink-0 items-center rounded-full transition-colors duration-300 ${enabled ? "bg-navy-700" : "bg-slate-300"}`}>
      <span className={`inline-block h-6 w-6 transform rounded-full bg-parchment-50 shadow-md transition-transform duration-300 ${enabled ? "translate-x-7" : "translate-x-1"}`} />
    </button>
  );
}

const TUTORIAL_STEPS = [
  { icon: "⚖️", title: "Welcome to RA 10863", body: "Your complete offline companion for the Customs Modernization and Tariff Act. Let's take a 60-second tour of what you can do." },
  { icon: "📚", title: "Browse the Law", body: "Tap the menu button (☰) to open the sidebar. Every Title, Chapter, and Section is organized in the correct legal order." },
  { icon: "📘", title: "Study Mode", body: "Expand one section at a time to focus on details. Use Expand All or Collapse All at the top to move through a whole chapter faster." },
  { icon: "📖", title: "Reading Mode", body: "A clean, book-style view for long reading sessions. Tap 🎯 Focus to hide the toolbar and read distraction-free." },
  { icon: "🖍️", title: "Highlights", body: "Long-press any text, then tap Highlight. Works in both Study and Reading mode, and is saved automatically — even offline." },
  { icon: "📝", title: "Notes", body: "Tap \"Add Note\" under any section to write your own explanation. Edit or delete your notes anytime." },
  { icon: "🤖", title: "Ask AI", body: "Tap Ask AI under any section for an instant offline explanation from Osias 6.7 — or hand off to Meta AI, ChatGPT, or Gemini with one tap." },
  { icon: "🔍", title: "Search", body: "Open the menu (☰) and use the search box at the top. Try a section number like \"102\", or a keyword like \"smuggling\"." },
  { icon: "⏱️", title: "Resume Reading", body: "Close the app anytime — a \"Continue where you left off\" card will bring you right back to your spot." },
  { icon: "⚙️", title: "Settings", body: "Switch Dark Mode on or off, and replay this tour anytime from the Settings screen." },
];

function TutorialOverlay({ onFinish }) {
  const [step, setStep] = useState(0);
  const total = TUTORIAL_STEPS.length;
  const isLast = step === total - 1;
  const current = TUTORIAL_STEPS[step];

  const next = () => { if (isLast) onFinish(); else setStep((s) => s + 1); };
  const back = () => setStep((s) => Math.max(0, s - 1));

  return (
    <div className="fixed inset-0 z-[60] flex flex-col justify-end bg-slate-900/70 backdrop-blur-sm sm:items-center sm:justify-center">
      <div className="w-full rounded-t-3xl bg-parchment-50 p-6 shadow-2xl dark:bg-navy-900 sm:max-w-md sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex gap-1.5">
            {TUTORIAL_STEPS.map((_, i) => (
              <span key={i} className={`h-1.5 rounded-full transition-all duration-300 ${i === step ? "w-6 bg-navy-900 dark:bg-slate-100" : "w-1.5 bg-slate-200 dark:bg-slate-700"}`} />
            ))}
          </div>
          <button onClick={onFinish} className="text-sm font-medium text-slate-400 active:text-slate-600 dark:text-slate-500 dark:active:text-slate-300">
            Skip
          </button>
        </div>
        <div className="mb-6 flex flex-col items-center text-center">
          <span className="mb-3 text-5xl" aria-hidden>{current.icon}</span>
          <h2 className="mb-2 text-xl font-bold text-navy-900 dark:text-parchment-50">{current.title}</h2>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{current.body}</p>
        </div>
        <div className="flex items-center gap-2">
          {step > 0 && (
            <button onClick={back} className="flex h-12 flex-1 items-center justify-center rounded-xl border border-parchment-200 text-sm font-semibold text-slate-600 active:bg-slate-100 dark:border-navy-700 dark:text-slate-300 dark:active:bg-slate-800">
              Back
            </button>
          )}
          <button onClick={next} className="flex h-12 flex-[2] items-center justify-center rounded-xl bg-navy-900 text-sm font-semibold text-white shadow-sm active:bg-navy-800 dark:bg-navy-700 dark:active:bg-navy-600">
            {isLast ? "Start Exploring" : "Next"}
          </button>
        </div>
      </div>
    </div>
  );
}

function SettingsView({ darkMode, setDarkMode, onReplayTutorial }) {
  return (
    <div className="mx-auto max-w-2xl pb-10">
      <h1 className="mb-1 text-2xl font-bold text-navy-900 dark:text-parchment-50">Settings</h1>
      <p className="mb-6 text-sm text-slate-500 dark:text-slate-400">Customize your reading experience.</p>
      <section className="mb-6 rounded-2xl border border-parchment-200 bg-parchment-50 p-4 dark:border-navy-700 dark:bg-navy-800">
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">Appearance</h2>
        <div className="flex items-center justify-between gap-4 rounded-xl py-1">
          <div className="min-w-0"><p className="flex items-center gap-1.5 font-medium text-navy-900 dark:text-parchment-50"><NavIcon name="moon" className="h-4 w-4" /> Dark Mode</p><p className="text-sm text-slate-500 dark:text-slate-400">Easier on the eyes in low light.</p></div>
          <DarkModeToggle enabled={darkMode} onChange={setDarkMode} />
        </div>
      </section>
      <section className="mb-6 rounded-2xl border border-parchment-200 bg-parchment-50 p-4 dark:border-navy-700 dark:bg-navy-800">
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">Help</h2>
        <button onClick={onReplayTutorial} className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-parchment-200 px-4 py-2.5 text-sm font-semibold text-slate-700 active:bg-slate-100 dark:border-navy-700 dark:text-slate-200 dark:active:bg-slate-700">
          <NavIcon name="refresh" className="h-4 w-4" /> Replay Tutorial
        </button>
      </section>
      <section className="mb-6 rounded-2xl border border-parchment-200 bg-parchment-50 p-4 dark:border-navy-700 dark:bg-navy-800">
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">About this App</h2>
        <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">RA 10863 — Customs Modernization and Tariff Act. A study &amp; reading companion with search and highlights. Works fully offline.</p>
        <p className="mt-2 text-xs text-slate-400 dark:text-slate-500">Version 1.0.0 (Offline)</p>
      </section>
      <LegalSettingsSection />
      <section className="rounded-2xl border border-parchment-200 bg-parchment-50 p-4 dark:border-navy-700 dark:bg-navy-800">
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">Developer</h2>
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-full bg-navy-900 text-lg font-bold text-white dark:bg-navy-700">O</div>
          <div className="min-w-0"><p className="font-semibold text-navy-900 dark:text-parchment-50">Osias</p><p className="text-sm text-slate-500 dark:text-slate-400">App developer &amp; maintainer</p></div>
        </div>
        <a href="https://osiasnalaunan68-star.github.io/osias-personal-portfolio" target="_blank" rel="noopener noreferrer" className="mt-4 flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm active:bg-navy-800 dark:bg-navy-700 dark:active:bg-navy-600"><NavIcon name="globe" className="h-4 w-4" /> View Developer Portfolio</a>
      </section>
    </div>
  );
}

function findNodeByIdAndAncestors(node, targetId, ancestors = []) {
  if (node.id === targetId) return { found: true, ancestors, node };
  if (node.children) {
    for (const child of node.children) {
      const result = findNodeByIdAndAncestors(child, targetId, [...ancestors, node.id]);
      if (result.found) return result;
    }
  }
  return { found: false };
}

function collectAllNodeIds(node, acc = []) {
  if (node.children && node.children.length > 0) {
    acc.push(node.id);
    for (const child of node.children) collectAllNodeIds(child, acc);
  } else if (node.content) {
    acc.push(node.id);
  }
  return acc;
}

// ── ui-modern: icons + bottom navigation ─────────────────────────────
const NAV_ICONS = {
  book: <><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" /><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" /></>,
  search: <><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></>,
  quiz: <><rect width="8" height="4" x="8" y="2" rx="1" ry="1" /><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /><path d="m9 14 2 2 4-4" /></>,
  settings: <><line x1="21" x2="14" y1="4" y2="4" /><line x1="10" x2="3" y1="4" y2="4" /><line x1="21" x2="12" y1="12" y2="12" /><line x1="8" x2="3" y1="12" y2="12" /><line x1="21" x2="16" y1="20" y2="20" /><line x1="12" x2="3" y1="20" y2="20" /><line x1="14" x2="14" y1="2" y2="6" /><line x1="8" x2="8" y1="10" y2="14" /><line x1="16" x2="16" y1="18" y2="22" /></>,
  crown: <><path d="m2 4 3 12h14l3-12-6 7-4-7-4 7-6-7z" /><path d="M5 20h14" /></>,
  download: <><path d="M12 3v12" /><path d="m7 11 5 5 5-5" /><path d="M5 21h14" /></>,
  wrench: <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />,
  menu: <><line x1="4" x2="20" y1="12" y2="12" /><line x1="4" x2="20" y1="6" y2="6" /><line x1="4" x2="20" y1="18" y2="18" /></>,
  back: <path d="M15 6l-6 6 6 6" />,
  x: <><path d="M18 6 6 18" /><path d="m6 6 12 12" /></>,
  tag: <><path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z" /><circle cx="7.5" cy="7.5" r="1" fill="currentColor" /></>,
  scale: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2" fill="currentColor" /></>,
  target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="0.8" fill="currentColor" /></>,
  moon: <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z" />,
  refresh: <><path d="M3 11a9 9 0 0 1 15.3-5.7L21 8" /><path d="M21 3v5h-5" /><path d="M21 13a9 9 0 0 1-15.3 5.7L3 16" /><path d="M3 21v-5h5" /></>,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z" /></>,
  check: <path d="M20 6 9 17l-5-5" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>,
  trash: <><path d="M4 7h16" /><path d="M10 11v6M14 11v6" /><path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13" /><path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" /></>,
  highlighter: <><path d="M3 21v-3.5L14.5 6a2.1 2.1 0 0 1 3 3L6 21H3Z" /><path d="M13 7l4 4" /></>,
  note: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></>,
  spark: <path d="M12 3c.8 4 2.2 5.4 6.2 6.2-4 .8-5.4 2.2-6.2 6.2-.8-4-2.2-5.4-6.2-6.2 4-.8 5.4-2.2 6.2-6.2Z" />,
  warning: <><path d="M12 9v4" /><circle cx="12" cy="16.2" r="0.3" fill="currentColor" /><path d="M10.3 3.9 2.5 18a1.8 1.8 0 0 0 1.6 2.7h15.8a1.8 1.8 0 0 0 1.6-2.7L13.7 3.9a1.8 1.8 0 0 0-3.4 0Z" /></>,
};

function NavIcon({ name, className = "h-[22px] w-[22px]" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {NAV_ICONS[name]}
    </svg>
  );
}

const VIEW_TITLES = { browse: "RA 10863", search: "Search", quiz: "Quiz", fees: "Fees", settings: "Settings", update: "Install", admin: "Admin", dev: "Dev Panel" };

function BottomNav({ view, setView, showAdmin, showDev }) {
  const install = useInstallInfo();
  const updateAvailable = useUpdateAvailable();
  const items = [
    { id: "browse", label: "Library", icon: "book" },
    { id: "quiz", label: "Quiz", icon: "quiz" },
    { id: "fees", label: "Fees", icon: "tag" },
    { id: "settings", label: "Settings", icon: "settings" },
  ];
  // Walang "Update" tab sa Android APK (real app na ito).
  if (!isNativeApp()) items.push({ id: "update", label: "Install", icon: "download" });
  if (showAdmin) items.push({ id: "admin", label: "Admin", icon: "crown" });
  if (showDev) items.push({ id: "dev", label: "Dev", icon: "wrench" });
  return (
    <nav
      aria-label="Main navigation"
      className="fixed inset-x-0 bottom-0 z-[35] border-t border-parchment-200/80 bg-parchment-50/85 shadow-nav backdrop-blur-xl dark:border-navy-800 dark:bg-navy-900/85"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <div className="mx-auto flex max-w-xl items-stretch justify-around px-2 py-1.5">
        {items.map((it) => {
          const active = view === it.id;
          return (
            <button
              key={it.id}
              onClick={() => setView(it.id)}
              aria-label={it.label}
              aria-current={active ? "page" : undefined}
              className="flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl py-1"
            >
              <span className={"flex h-8 w-14 items-center justify-center rounded-full transition-colors duration-200 " + (active ? "bg-navy-900/10 text-navy-900 dark:bg-gold-500/20 dark:text-gold-400" : "text-slate-500 dark:text-slate-400")}>
                <span className="relative"><NavIcon name={it.icon} />{it.id === "update" && (updateAvailable || (install.canInstall && !install.justInstalled && !install.standalone)) && (<span className="absolute -right-1 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-amber-500 dark:border-slate-900" />)}</span>
              </span>
              <span className={"max-w-full truncate text-[11px] leading-tight " + (active ? "font-semibold text-navy-900 dark:text-gold-400" : "font-medium text-slate-500 dark:text-slate-400")}>{it.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

function FeesView() {
  const { user, profile, access, setOverlayOpen, setIntentPlanId } = useAuth();
  const pending = [...(profile?.pendingPurchases || []), ...(profile?.pendingAccess || [])]
    .sort((a, b) => (a.requestedAt || 0) - (b.requestedAt || 0));
  const isPaid = access?.state === "paid";

  // Same shortcut the Paywall uses: opens the payment-method step directly.
  const payNow = (plan) => {
    if (user) setIntentPlanId(plan.id);
    setOverlayOpen(true);
  };

  let status = null;
  if (access?.state === "admin") status = { icon: "crown", text: "Admin — everything is unlocked." };
  else if (isPaid) status = { icon: "check", text: "Active until " + formatDateShort(access.app.expiresAt) + " (" + formatTimeLeft(access.msLeft) + " left). Renew early and your remaining days are kept." };
  else if (access?.state === "trial") status = { icon: "tag", text: "Free trial: " + formatTimeLeft(access.msLeft) + " left" };
  else if (access?.state === "expired") status = { icon: "clock", text: "Your trial has ended. Choose a plan to continue." };

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-10">
      <div>
        <h1 className="mb-1 text-2xl font-bold text-navy-900 dark:text-parchment-50">Fees</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">Plans and where to pay.</p>
      </div>

      {status && (
        <div className="flex items-start gap-2 rounded-xl border border-parchment-200 bg-parchment-50 px-4 py-3 text-sm text-slate-600 dark:border-navy-700 dark:bg-navy-800 dark:text-slate-300"><NavIcon name={status.icon} className="mt-0.5 h-4 w-4 flex-shrink-0 text-seal dark:text-gold-400" />{status.text}</div>
      )}

      {pending.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-300">
          <NavIcon name="clock" className="mt-0.5 h-4 w-4 flex-shrink-0" /> Payment pending ({pending[pending.length - 1].referenceCode}) — waiting for confirmation.
        </div>
      )}

      {PLANS.map((plan) => (
        <section key={plan.id} className="rounded-2xl border-2 border-gold-500 bg-parchment-50 p-4 dark:bg-navy-800">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-base font-extrabold text-navy-900 dark:text-parchment-50">{plan.label}</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{plan.tagline}</p>
            </div>
            <span className="flex-shrink-0 text-3xl font-extrabold text-navy-900 dark:text-parchment-50">₱{plan.price}</span>
          </div>
          <ul className="mt-3 space-y-1 text-sm text-slate-700 dark:text-slate-200">
            {plan.subjects.map((code) => (
              <li key={code} className="flex items-center gap-1.5"><NavIcon name="check" className="h-3.5 w-3.5 flex-shrink-0 text-verdigris dark:text-verdigris-300" /> {SUBJECT_LABELS[code] || code}</li>
            ))}
            <li className="flex items-center gap-1.5"><NavIcon name="check" className="h-3.5 w-3.5 flex-shrink-0 text-verdigris dark:text-verdigris-300" /> Full app access</li>
          </ul>
          <p className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-gold-600 dark:text-gold-400"><NavIcon name="clock" className="h-3.5 w-3.5" /> Valid for {plan.days} days only</p>
          <button onClick={() => payNow(plan)} className="mt-4 flex min-h-[48px] w-full items-center justify-center rounded-xl bg-navy-900 px-4 py-3 text-sm font-bold text-white active:bg-navy-800 dark:bg-navy-700">
            {user ? (isPaid ? "Renew" : "Pay now") + " · ₱" + plan.price : "Sign in to get started"}
          </button>
        </section>
      ))}

      <section className="rounded-2xl border border-parchment-200 bg-parchment-50 p-4 dark:border-navy-700 dark:bg-navy-800">
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">How to pay</h2>
        <div className="mb-3 flex flex-wrap gap-2">
          {PAYMENT_METHODS.map((m) => (
            <span key={m.id} className="rounded-full border border-parchment-200 px-3 py-1 text-sm font-semibold text-slate-700 dark:border-navy-700 dark:text-slate-200">{m.label}</span>
          ))}
        </div>
        <ol className="space-y-2 text-sm text-slate-600 dark:text-slate-300">
          <li>1. Tap <b>Pay now</b> above and choose GCash, Maya, or MariBank.</li>
          <li>2. Scan the QR code and pay the exact price of your plan. Write your <b>email address</b> and the <b>reference code</b> in the payment note.</li>
          <li>3. Tap <b>I've paid</b>. Payments are confirmed manually by the admin within a few hours.</li>
        </ol>
      </section>
    </div>
  );
}

export default function ChapterBrowser({ initialView = "browse", initialMode = null, demo = false, guest = false } = {}) {
  const { profile } = useAuth();
  const [view, setView] = useState(initialView);
  const [titles, setTitles] = useState([]);
  const [selectedChapter, setSelectedChapter] = useState(null);
  const [selectedTitleNumber, setSelectedTitleNumber] = useState(null);
  const [chapterTree, setChapterTree] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= 768);
  const [mode, setMode] = useState(() => initialMode || localStorage.getItem(MODE_KEY) || "study");
  const [fontScale, setFontScale] = useState(() => { const saved = parseFloat(localStorage.getItem(FONT_KEY)); return isNaN(saved) ? 1 : saved; });
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem(DARK_KEY) === "true");
  const [activeHighlightNodeId, setActiveHighlightNodeId] = useState(null);
  const [lastViewedNodeId, setLastViewedNodeId] = useState(null);
  const [expandedNodeIds, setExpandedNodeIds] = useState(new Set());
  const [scrollToNodeId, setScrollToNodeId] = useState(null);
  const [collapsedTitles, setCollapsedTitles] = useState({});
  const [studyCollapseSignal, setStudyCollapseSignal] = useState(0);
  const [focusMode, setFocusMode] = useState(false);
  const [resumeAvailable, setResumeAvailable] = useState(null);
  const [showTutorial, setShowTutorial] = useState(false);
  // Source = which library is open: "cmta" (existing), "cmo" or "cao"
  const [source, setSource] = useState("cmta"); // laging home ang unang bukas; Continue buttons na ang bahala
  const [issuanceId, setIssuanceId] = useState(() => localStorage.getItem(ISSUANCE_KEY) || null);
  const mainRef = useRef(null);
  const pendingScrollRestore = useRef(null);
  const scrollSaveTimeout = useRef(null);

  // Phone back button / swipe-back closes the full-screen menu instead of leaving
  // the app (gumagana rin sa APK dahil iisa lang ang window.history na ginagamit).
  useBackClose(sidebarOpen && view === "browse" && window.innerWidth < 768, () => setSidebarOpen(false));

  // Back button sa labas ng "browse" tab (search/quiz/admin/fees/update/settings/dev)
  // ay bumabalik sa browse sa halip na lumabas sa app.
  useBackClose(view !== "browse", () => setView("browse"));

  useEffect(() => { if (!demo) localStorage.setItem(SOURCE_KEY, source); }, [source, demo]);
  useEffect(() => { if (issuanceId) localStorage.setItem(ISSUANCE_KEY, issuanceId); }, [issuanceId]);
  const isIssuance = source !== "cmta";
  const currentIssuance = isIssuance && issuanceId ? getIssuance(issuanceId) : null;
  const issuanceTitle = currentIssuance && currentIssuance.type.toLowerCase() === source
    ? `${currentIssuance.label}${currentIssuance.title ? " — " + currentIssuance.title : ""}`
    : (ISSUANCE_KINDS.find((k) => k.id === source)?.full || "");
  const openIssuance = useCallback((kind, id, scrollTo = 0) => {
    setSource(kind);
    setIssuanceId(id);
    setView("browse");
    setSidebarOpen(window.innerWidth >= 768);
    // i-save agad kung ano ang binuksan para may Continue kahit hindi pa nag-scroll
    saveIssuanceProgress(kind, { id, scrollTop: scrollTo });
    if (mainRef.current) mainRef.current.scrollTop = 0;
    if (scrollTo > 0) {
      const restore = () => { if (mainRef.current) mainRef.current.scrollTop = scrollTo; };
      setTimeout(restore, 150);
      setTimeout(restore, 450);
    }
  }, []);

  // ── Continue para sa CMO / CAO (kapareho ng CMTA) ──
  const [issuanceResume, setIssuanceResume] = useState(() => ({ cmo: getIssuanceProgress("cmo"), cao: getIssuanceProgress("cao") }));
  useEffect(() => {
    setIssuanceResume({ cmo: getIssuanceProgress("cmo"), cao: getIssuanceProgress("cao") });
  }, [source, view, issuanceId, chapterTree]);

  const resumeIssuance = useCallback((kind) => {
    const p = getIssuanceProgress(kind);
    if (p) { openIssuance(kind, p.id, p.scrollTop || 0); return; }
    // wala pang progress -> buksan ang listahan
    setSource(kind);
    setView("browse");
    setSidebarOpen(true);
  }, [openIssuance]);

  // auto-save kung saan huling nag-scroll sa CMO / CAO
  useEffect(() => {
    if (view !== "browse" || !isIssuance || !issuanceId) return;
    const cur = getIssuance(issuanceId);
    if (!cur || cur.type.toLowerCase() !== source) return;
    const el = mainRef.current;
    if (!el) return;
    let t = null;
    const persist = () => saveIssuanceProgress(source, { id: issuanceId, scrollTop: el.scrollTop });
    const onScroll = () => { clearTimeout(t); t = setTimeout(persist, 300); };
    const onHide = () => { if (document.visibilityState === "hidden") { clearTimeout(t); persist(); } };
    const onPageHide = () => { clearTimeout(t); persist(); };
    el.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      clearTimeout(t);
      el.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [view, isIssuance, source, issuanceId]);

  useEffect(() => localStorage.setItem(MODE_KEY, mode), [mode]);
  useEffect(() => localStorage.setItem(FONT_KEY, String(fontScale)), [fontScale]);
  useEffect(() => {
    localStorage.setItem(DARK_KEY, String(darkMode));
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

  useEffect(() => {
    getTitles()
      .then(setTitles)
      .catch((err) => {
        console.error("Failed to load titles:", err);
        setError(err.message);
      });
    const progress = getProgress();
    if (progress && progress.chapter_number) setResumeAvailable(progress);
    if (!demo && !guest && !hasTutorialBeenSeen()) {
      setShowTutorial(true);
    }
  }, []);

  const finishTutorial = useCallback(() => {
    markTutorialSeen();
    setShowTutorial(false);
  }, []);

  const replayTutorial = useCallback(() => {
    setShowTutorial(true);
  }, []);

  const loadChapter = useCallback(async (chapterNumber, titleNumber = null, targetNodeId = null) => {
    setLoading(true); setError(null);
    try {
      const data = await getChapter(chapterNumber, titleNumber);
    if (data && data.children) {
      enrichNodesWithHierarchy(data.children);
    }
      if (!data) throw new Error("Chapter not found");
      setChapterTree(data);
      setSelectedChapter(chapterNumber);
      setSelectedTitleNumber(titleNumber);
      setSource("cmta");
      setView("browse");
      setSidebarOpen(window.innerWidth >= 768);
      if (targetNodeId && data) {
        const { found, ancestors, node: foundNode } = findNodeByIdAndAncestors(data, targetNodeId);
        if (found) {
          setExpandedNodeIds(new Set([...ancestors, foundNode.id]));
          setScrollToNodeId(foundNode.id);
        } else {
          setExpandedNodeIds(new Set());
          setScrollToNodeId(null);
        }
      } else {
        setExpandedNodeIds(new Set());
        setScrollToNodeId(null);
      }
      if (pendingScrollRestore.current != null) {
        const targetScroll = pendingScrollRestore.current;
        pendingScrollRestore.current = null;
        setTimeout(() => { if (mainRef.current) mainRef.current.scrollTop = targetScroll; }, 180);
      } else if (mainRef.current) {
        mainRef.current.scrollTop = 0;
      }
    } catch (err) {
      setError(err.message);
      setChapterTree(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const resumeReading = useCallback(() => {
    if (!resumeAvailable) return;
    if (resumeAvailable.mode) setMode(resumeAvailable.mode);
    if (resumeAvailable.mode === "study" && resumeAvailable.studyNodeId) {
      loadChapter(resumeAvailable.chapter_number, resumeAvailable.title_number || null, resumeAvailable.studyNodeId);
    } else {
      pendingScrollRestore.current = resumeAvailable.scrollTop || 0;
      loadChapter(resumeAvailable.chapter_number, resumeAvailable.title_number || null);
    }
  }, [resumeAvailable, loadChapter]);

  useEffect(() => {
    if (!chapterTree || view !== "browse") return;
    const el = mainRef.current;
    if (!el) return;
    const persist = () => {
      saveProgress({
        title_number: selectedTitleNumber,
        chapter_number: selectedChapter,
        mode,
        scrollTop: el.scrollTop,
        studyNodeId: mode === "study" ? lastViewedNodeId : null,
      });
    };
    const onScroll = () => {
      if (scrollSaveTimeout.current) clearTimeout(scrollSaveTimeout.current);
      scrollSaveTimeout.current = setTimeout(persist, 500);
    };
    persist();
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      if (scrollSaveTimeout.current) clearTimeout(scrollSaveTimeout.current);
    };
  }, [chapterTree, selectedChapter, selectedTitleNumber, mode, view, lastViewedNodeId]);

  const toggleTitleCollapse = (key) => { setCollapsedTitles(prev => ({ ...prev, [key]: !prev[key] })); };
  
  const expandAllStudy = () => {
    if (!chapterTree) return;
    const ids = [];
    for (const section of chapterTree.children) collectAllNodeIds(section, ids);
    setExpandedNodeIds(new Set(ids));
  };
  
  const collapseAllStudy = () => {
    setExpandedNodeIds(new Set());
    setStudyCollapseSignal((v) => v + 1);
  };

  // 🔽 BINAGO: i-download bilang .txt file sa halip na clipboard
  const handleCopyQuizTemplate = useCallback(async (titleNumber) => {
    try {
      const tree = await getTitleTree(titleNumber);
      if (!tree) { alert("Could not load this title."); return; }
      const payload = copyQuizPromptForTitle(tree);
      // Gumawa ng .txt file at i-download
      const blob = new Blob([payload], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `quiz-prompt-Title-${titleNumber}.txt`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      // Ipakita ang confirmation message
      alert(`✅ The quiz-generation prompt for Title ${titleNumber} was downloaded as a .txt file.

📝 INSTRUCTIONS FOR AI:
1. Act like a professor designing a CuBLE exam.
2. SELECTIVELY choose the most important and testable provisions.
3. There is NO fixed number of questions — generate as many as educationally appropriate.
4. Use web search (if available) to verify CuBLE exam patterns and frequently tested topics.
5. Focus on QUALITY over QUANTITY — board-exam relevant questions only.

⚠️ IMPORTANT: The AI will SKIP minor, procedural, or repetitive provisions.`);
    } catch (err) {
      alert("Failed to build quiz template: " + err.message);
    }
  }, []);

  const homeContinueItems = [
    {
      id: "cmta", icon: "scale", label: "Continue CMTA", has: !!resumeAvailable,
      sub: resumeAvailable
        ? (resumeAvailable.title_number ? "Title " + resumeAvailable.title_number + " · " : "") + "Chapter " + resumeAvailable.chapter_number
        : "No progress yet — tap to pick a chapter",
      onClick: () => {
        if (resumeAvailable) resumeReading();
        else { setSource("cmta"); setSidebarOpen(true); }
      },
    },
    ...["cmo", "cao"].map((k) => {
      const meta = ISSUANCE_KINDS.find((x) => x.id === k);
      const p = issuanceResume[k];
      const iss = p ? getIssuance(p.id) : null;
      return {
        id: k,
        icon: meta ? meta.icon : "📜",
        label: "Continue " + (meta ? meta.label : k.toUpperCase()),
        has: !!iss,
        sub: iss ? iss.label + (iss.title ? " — " + iss.title : "") : "No progress yet — tap to pick a " + (meta ? meta.label : k.toUpperCase()),
        onClick: () => resumeIssuance(k),
      };
    }),
  ];

  const highlightUIValue = useMemo(() => ({ activeHighlightNodeId, setActiveHighlightNodeId, setLastViewedNodeId }), [activeHighlightNodeId, setLastViewedNodeId]);

  return (
    <HighlightUIContext.Provider value={highlightUIValue}>
      <div className="relative flex h-screen overflow-hidden bg-parchment dark:bg-navy-950" style={{ height: "100dvh" }}>
        {view === "browse" && (
          <aside className={`safe-top fixed inset-0 z-40 w-full overflow-y-auto overscroll-contain border-r border-parchment-200 bg-parchment-50 transition-transform duration-200 dark:border-navy-800 dark:bg-navy-900 md:static md:w-80 md:max-w-none md:translate-x-0 ${sidebarOpen ? "translate-x-0" : "-translate-x-full"}`}>
            <div className="sticky top-0 z-10 border-b border-slate-100 bg-parchment-50/95 px-4 py-3 backdrop-blur dark:border-navy-800 dark:bg-navy-900/95">
              <div className="flex items-center gap-2"><button onClick={() => setSidebarOpen(false)} aria-label="Back" className="flex h-9 flex-shrink-0 items-center gap-0.5 rounded-full pl-1 pr-3 text-sm font-semibold text-navy-900 active:bg-slate-100 dark:text-parchment-50 dark:active:bg-navy-800 md:hidden"><NavIcon name="back" className="h-5 w-5" />Back</button><img src={logoImg} alt="" aria-hidden="true" draggable={false} className="h-9 w-9 flex-shrink-0 rounded-full object-contain" /><div><h2 className="text-base font-bold leading-tight text-navy-900 dark:text-parchment-50">RA 10863</h2><p className="text-xs text-slate-400 dark:text-slate-500">Customs Modernization &amp; Tariff Act</p></div></div>
              <div className="mt-2 flex flex-wrap gap-1.5" role="tablist" aria-label="Library">
                {ISSUANCE_KINDS.map((k) => (
                  <button key={k.id} role="tab" aria-selected={source === k.id} onClick={() => setSource(k.id)} className={`min-h-[28px] rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors ${source === k.id ? "border-navy-900 bg-navy-900 text-white dark:border-navy-700 dark:bg-navy-700" : "border-parchment-200 bg-parchment text-slate-500 dark:border-navy-700 dark:bg-navy-800 dark:text-slate-400"}`}>
                    <span aria-hidden>{k.icon}</span> {k.label}
                  </button>
                ))}
              </div>
            </div>
            {source === "cmta" ? (
            <SidebarSearch onOpen={loadChapter}>
            <div>
              {error && <p className="mb-2 rounded-lg bg-red-50 p-2 text-sm text-red-600 dark:bg-red-950/30 dark:text-red-400">{error}</p>}
              {titles.map((titleGroup) => {
                const key = titleGroup.title_number || "root";
                const collapsed = collapsedTitles[key];
                return (
                  <div key={key} className="mb-2">
                    <div className="flex items-center gap-1">
                      <button onClick={() => toggleTitleCollapse(key)} className="flex min-h-[40px] flex-1 items-center justify-between gap-2 rounded-lg px-2 py-2 text-left active:bg-parchment dark:active:bg-slate-800">
                        <span className="text-sm font-bold uppercase tracking-wide text-navy-800 dark:text-slate-300">{titleGroup.title_number ? `Title ${titleGroup.title_number}` : titleGroup.title_title}</span>
                        <span className="flex-shrink-0 text-xs text-slate-400 dark:text-slate-500">{collapsed ? "▸" : "▾"}</span>
                      </button>
                      {IS_DEV && titleGroup.title_number && (
                        <button
                          onClick={() => handleCopyQuizTemplate(titleGroup.title_number)}
                          title="Download Quiz Template as .txt"
                          className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg border border-dashed border-purple-400 text-purple-700 active:bg-purple-100 dark:border-purple-600 dark:text-purple-400"
                        >
                          <NavIcon name="note" className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    {!collapsed && (
                      <ul className="ml-1 space-y-0.5 border-l border-slate-100 pl-2 dark:border-navy-800">
                        {titleGroup.chapters.map((ch) => {
                          const active = selectedChapter === ch.node_number && selectedTitleNumber === titleGroup.title_number;
                          return (
                            <li key={ch.id}>
                              <button onClick={() => loadChapter(ch.node_number, titleGroup.title_number)} className={`block min-h-[44px] w-full rounded-lg px-3 py-2 text-left text-sm transition-colors ${active ? "bg-navy-900 font-medium text-white shadow-sm dark:bg-navy-700" : "text-slate-600 active:bg-slate-100 dark:text-slate-400 dark:active:bg-slate-800"}`}>
                                <span className="block truncate">Ch. {ch.node_number}: {ch.title}</span>
                                <span className={`text-xs ${active ? "text-slate-300" : "text-slate-400 dark:text-slate-500"}`}>{ch.section_count} section{ch.section_count !== 1 ? "s" : ""}</span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
            </SidebarSearch>
            ) : (
              <IssuanceSidebar kind={source} selectedId={issuanceId} onSelect={(id) => openIssuance(source, id)} />
            )}
          </aside>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="safe-top sticky top-0 z-20 border-b border-parchment-200 bg-parchment-50/90 backdrop-blur dark:border-navy-800 dark:bg-navy-900/90">
            <div className={`flex items-center gap-1.5 px-2 transition-all duration-300 ${focusMode && mode === "reading" ? "max-h-0 overflow-hidden opacity-0 py-0" : "max-h-16 py-2 opacity-100"}`}>
              {view === "browse" && (
                <button onClick={() => setSidebarOpen((v) => !v)} className="flex h-9 w-9 flex-shrink-0 touch-manipulation items-center justify-center rounded-full text-lg text-slate-600 active:bg-slate-100 dark:text-slate-300 dark:active:bg-slate-800" aria-label="Toggle chapter list">
                  <NavIcon name={sidebarOpen ? "x" : "menu"} className="h-5 w-5" />
                </button>
              )}
              {view !== "browse" && (
                <div className="flex min-w-0 items-center gap-2 pl-1">
                <span className="truncate text-[15px] font-bold tracking-tight text-navy-900 dark:text-parchment-50">{VIEW_TITLES[view] || "RA 10863"}</span>
                </div>
              )}
              <span className="flex-1" />
              <AccountButton />
              {view === "browse" && <ModeToggle mode={mode} setMode={setMode} />}
            </div>
            {view === "browse" && !(focusMode && mode === "reading") && (
              <div className="px-3 pb-2">
                <span className="block truncate text-sm font-semibold text-navy-900 dark:text-slate-200">
                  {isIssuance ? issuanceTitle : chapterTree ? chapterTree.title || `Chapter ${chapterTree.node_number}` : "Select a chapter"}
                </span>
              </div>
            )}
            {view === "browse" && mode === "reading" && (
              <div className="flex items-center justify-end gap-2 px-3 pb-2">
                <button onClick={() => setFocusMode((v) => !v)} className={`flex h-9 items-center gap-1 rounded-full border px-3 text-sm font-medium transition-colors ${focusMode ? "border-navy-900 bg-navy-900 text-white dark:border-parchment-200 dark:bg-slate-100 dark:text-navy-900" : "border-parchment-200 text-slate-600 active:bg-slate-100 dark:border-navy-700 dark:text-slate-300 dark:active:bg-slate-700"}`}>
                  <NavIcon name="target" className="h-4 w-4" /> <span className="hidden sm:inline">Focus</span>
                </button>
                <FontStepper fontScale={fontScale} setFontScale={setFontScale} />
              </div>
            )}
            {view === "browse" && mode === "reading" && (chapterTree || (isIssuance && issuanceId)) && <ReadingProgressBar containerRef={mainRef} />}
          </div>
          <main ref={mainRef} className="has-bottom-nav safe-bottom flex-1 overflow-y-auto overscroll-contain bg-parchment p-4 dark:bg-navy-950 md:p-6">
            {error && (
              <div className="mx-auto max-w-3xl rounded-xl border border-red-200 bg-red-50 p-4 text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">
                <p className="flex items-center gap-1.5 font-bold"><NavIcon name="warning" className="h-4 w-4" /> Error</p>
                <p className="text-sm">{error}</p>
              </div>
            )}
            {view === "search" ? <SearchView onNavigateChapter={loadChapter} /> : view === "dev" && IS_DEV ? <DevPanel /> : view === "admin" && profile?.isAdmin ? <Suspense fallback={<p className="p-6 text-center text-sm text-slate-400">Loading…</p>}><AdminPanel /></Suspense> : view === "fees" ? <FeesView /> : view === "quiz" ? null : view === "update" ? <InstallView /> : view === "settings" ? <SettingsView darkMode={darkMode} setDarkMode={setDarkMode} onReplayTutorial={replayTutorial} /> : isIssuance ? (
              <IssuanceReader kind={source} issuanceId={issuanceId} mode={mode} fontScale={fontScale} focusMode={focusMode} onOpenIssuance={(hit) => openIssuance(hit.type.toLowerCase(), hit.id)} />
            ) : (
              <>
                {loading && (
                  <div className="mx-auto max-w-3xl space-y-3">
                    {[0,1,2].map(i => <div key={i} className="animate-pulse rounded-2xl border border-parchment-200 bg-parchment-50 p-4 dark:border-navy-800 dark:bg-navy-900"><div className="h-4 w-1/2 rounded bg-slate-200 dark:bg-slate-700"/><div className="mt-3 h-3 w-full rounded bg-slate-100 dark:bg-navy-800"/><div className="mt-2 h-3 w-5/6 rounded bg-slate-100 dark:bg-navy-800"/></div>)}
                  </div>
                )}
                {!loading && !chapterTree && !error && (
                  <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-slate-400 dark:text-slate-600">
                    <div className="mb-2 w-full max-w-sm space-y-2">
                      {homeContinueItems.map((c) => (
                        <button
                          key={c.id}
                          onClick={c.onClick}
                          className={"flex w-full items-center gap-3 rounded-2xl border border-navy-200 bg-parchment-50 p-4 text-left active:bg-parchment dark:border-navy-700 dark:bg-navy-900 dark:active:bg-slate-800 " + (c.has ? "" : "opacity-70")}
                        >
                          {NAV_ICONS[c.icon] ? (
                            <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border border-seal text-seal dark:border-gold-400 dark:text-gold-400" aria-hidden><NavIcon name={c.icon} className="h-4 w-4" /></span>
                          ) : (
                            <span className="text-2xl" aria-hidden>{c.icon}</span>
                          )}
                          <span className="min-w-0">
                            <span className="block text-sm font-semibold text-navy-900 dark:text-parchment-50">{c.label}</span>
                            <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{c.sub}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                    <NavIcon name="book" className="h-9 w-9" />
                    <p className="text-lg font-medium text-slate-500 dark:text-slate-400">Select a chapter to start {mode === "reading" ? "reading" : "studying"}</p>
                    <p className="text-sm">Use the menu button or Search to find what you need.</p>
                  </div>
                )}
                {chapterTree && mode === "study" && (
                  <div className="mx-auto max-w-3xl">
                    <HighlightHint className="mb-3" />
                    {chapterTree.content && <p className="mb-4 rounded-xl bg-parchment-50 p-4 text-base text-slate-600 dark:bg-navy-900 dark:text-slate-300">{chapterTree.content}</p>}
                    <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
                      <button onClick={expandAllStudy} className="flex h-9 items-center gap-1.5 rounded-full border border-parchment-200 bg-parchment-50 px-3 text-sm font-medium text-slate-600 active:bg-slate-100 dark:border-navy-700 dark:bg-navy-800 dark:text-slate-300 dark:active:bg-slate-700">
                        <span aria-hidden>⤢</span> Expand All
                      </button>
                      <button onClick={collapseAllStudy} className="flex h-9 items-center gap-1.5 rounded-full border border-parchment-200 bg-parchment-50 px-3 text-sm font-medium text-slate-600 active:bg-slate-100 dark:border-navy-700 dark:bg-navy-800 dark:text-slate-300 dark:active:bg-slate-700">
                        <span aria-hidden>⤡</span> Collapse All
                      </button>
                    </div>
                    <div className="space-y-1">{chapterTree.children.map((section) => <StudyNodeRenderer key={section.id} node={section} level={0} expandedSet={expandedNodeIds} scrollToId={scrollToNodeId} collapseSignal={studyCollapseSignal} />)}</div>
                  </div>
                )}
                {chapterTree && mode === "reading" && (
                  <div className={`mx-auto transition-all duration-300 ${focusMode ? "max-w-[62ch]" : "max-w-[70ch]"}`}>
                    <HighlightHint className="mb-3 font-sans" />
                    {chapterTree.content && <p className="mb-4 font-serif text-slate-700 dark:text-slate-300" style={{ fontSize: `${1.05 * fontScale}rem` }}>{chapterTree.content}</p>}
                    {chapterTree.children.map((section) => <ReadingNodeRenderer key={section.id} node={section} level={0} fontScale={fontScale} expandedSet={expandedNodeIds} scrollToId={scrollToNodeId} />)}
                  </div>
                )}
              </>
            )}
          </main>
        </div>
        {focusMode && mode === "reading" && (chapterTree || (isIssuance && issuanceId)) && (
          <button
            onClick={() => setFocusMode(false)}
            className="fixed bottom-6 right-4 z-30 flex items-center gap-1.5 rounded-full bg-navy-900/90 px-4 py-2.5 text-sm font-medium text-white shadow-lg backdrop-blur active:bg-navy-800 dark:bg-slate-100/90 dark:text-navy-900"
          >
            <span aria-hidden>✕</span> Exit Focus
          </button>
        )}
        {!(focusMode && mode === "reading") && <BottomNav view={view} setView={setView} showAdmin={!!profile?.isAdmin} showDev={IS_DEV} />}
        {view === "quiz" && <QuizHub onExit={() => setView("browse")} />}
        {showTutorial && <TutorialOverlay onFinish={finishTutorial} />}
      </div>
    </HighlightUIContext.Provider>
  );
}
```

## File: ./frontend/src/pages/DevPanel.jsx
```
import { useState } from "react";
import QuizPanel from "./QuizPanel";
import IssuancePanel from "./IssuancePanel";
import IssuanceQuizPanel from "./IssuanceQuizPanel";

// Subject imports (CL/CDP/TL/PC/TCP) are removed from the Dev Panel for now.
// To add a tab later: add an entry to TABS and a matching render below.
const TABS = [
  { id: "ra10863", label: "RA10863" },
  { id: "issuances", label: "CMO / CAO / Primer" },
  { id: "issuance-quiz", label: "CMO/CAO Quiz" },
];

export default function DevPanel() {
  const [tab, setTab] = useState("ra10863");

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-10">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-50">🛠 Dev Panel</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Quiz question import &amp; preview only. This panel is stripped out of production
          builds automatically (it only renders when running{" "}
          <code className="rounded bg-slate-100 px-1 dark:bg-slate-700">npm run dev</code>),
          so it never ships to real users on GitHub Pages.
        </p>
      </div>

      {TABS.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`min-h-[36px] rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors ${
                tab === t.id
                  ? "bg-navy-900 text-white shadow-sm dark:bg-navy-700"
                  : "bg-slate-100 text-slate-600 active:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:active:bg-slate-700"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {tab === "ra10863" && <QuizPanel />}
      {tab === "issuances" && <IssuancePanel />}
      {tab === "issuance-quiz" && <IssuanceQuizPanel />}
    </div>
  );
}
```

## File: ./frontend/src/pages/QuizPage.jsx
```
import { useState, useEffect } from "react";
import staticQuizData from "../data/quizData.json";
import { getFlattenedEntries } from "../quizStore";
import { LEVELS, QuizLevelButton, QuizPlayView, resetLevelProgress } from "../components/QuizShared";
import { useAuth } from "../authContext";
import { isRaLevelUnlocked } from "../access";

const IconQuiz = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
    <path d="M8 12l2.5 2.5L16 9" />
  </svg>
);
const IconRefresh = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M3 11a9 9 0 0 1 15.3-5.7L21 8" /><path d="M21 3v5h-5" /><path d="M21 13a9 9 0 0 1-15.3 5.7L3 16" /><path d="M3 21v-5h5" />
  </svg>
);
const IconWrench = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M14.7 6.3a4 4 0 0 0-5.4 4.9L4 16.5V20h3.5l5.3-5.3a4 4 0 0 0 4.9-5.4l-2.6 2.6-2-2z" />
  </svg>
);

// Helper to extract Roman numeral from title string like "Title I – ..."
function extractTitleNumber(title) {
  const match = title.match(/^Title\s+([IVXLCDM]+)/i);
  return match ? match[1] : "";
}
function romanToInt(s) {
  if (!s) return 0;
  const map = { I:1, V:5, X:10, L:50, C:100, D:500, M:1000 };
  let total = 0, prev = 0;
  for (let i = s.length - 1; i >= 0; i--) {
    const cur = map[s[i]] || 0;
    total += cur < prev ? -cur : cur;
    prev = cur;
  }
  return total;
}


function groupByTitle(flatEntries) {
  const titleGroups = {};
  Object.keys(flatEntries).forEach((id) => {
    const entry = flatEntries[id];
    const title = entry._title || "Untitled";
    if (!titleGroups[title]) titleGroups[title] = {};
    const cleanEntry = { ...entry };
    delete cleanEntry._title;
    titleGroups[title][id] = cleanEntry;
  });
  return Object.keys(titleGroups).map((title) => ({ title, data: titleGroups[title] }));
}

// Live in-browser imports (Dev Panel → Quiz tab) take priority so you can
// preview immediately. Once a batch is finished, export it and merge into
// src/data/quizData.json so it ships with the app and works fully offline
// for every user — same pattern as aiContext.json.
export function loadQuizData() {
  try {
    const flat = getFlattenedEntries();
    if (Object.keys(flat).length > 0) return groupByTitle(flat);
  } catch (e) {
    console.warn("Failed to load quiz data from local imports:", e);
  }
  if (staticQuizData && Object.keys(staticQuizData).length > 0) {
    return groupByTitle(staticQuizData);
  }
  return [];
}

function QuizTitleCard({ title, data, onSelectLevel }) {
  const [open, setOpen] = useState(false);
  const [progress, setProgress] = useState({});
  const [totalQuestions, setTotalQuestions] = useState({});
  const { profile, setOverlayOpen, setIntentPlanId } = useAuth();

  useEffect(() => {
    const ids = Object.keys(data);
    const counts = {};
    LEVELS.forEach((level) => {
      counts[level.id] = ids.filter((id) => data[id] && data[id][level.id]).length;
    });
    setTotalQuestions(counts);
  }, [data]);

  useEffect(() => {
    const storageKey = `quiz_progress_${title}`;
    try {
      setProgress(JSON.parse(localStorage.getItem(storageKey) || "{}"));
    } catch {
      setProgress({});
    }
  }, [title]);

  const handleLevelSelect = (levelId) => {
    if (!isRaLevelUnlocked(profile, levelId)) {
      setIntentPlanId("CL");
      setOverlayOpen(true);
      return;
    }
    const ids = Object.keys(data).filter((id) => data[id] && data[id][levelId]);
    if (ids.length === 0) {
      alert(`No questions available for ${LEVELS.find((l) => l.id === levelId)?.label}.`);
      return;
    }
    onSelectLevel(title, data, levelId);
  };

  // Reset lang ang progress ng ISANG level ng ISANG title. Hindi nagagalaw
  // ang mga tanong (data) o ang progress ng ibang levels/titles.
  const handleResetLevel = (levelId) => {
    const levelLabel = LEVELS.find((l) => l.id === levelId)?.label || levelId;
    const ok = confirm(`Reset your progress for "${levelLabel}" in ${title}?\n\nIt will start again from Question 1. The questions are kept — only your answers here will be cleared.`);
    if (!ok) return;
    resetLevelProgress(title, levelId);
    setProgress((prev) => {
      const next = { ...prev };
      delete next[levelId];
      return next;
    });
  };

  const total = Object.values(totalQuestions).reduce((a, b) => a + b, 0);

  return (
    <div className="rounded-lg border border-parchment-200 bg-parchment-50 p-4 dark:border-navy-700 dark:bg-navy-800">
      <div className="mb-3 flex items-center justify-between gap-2">
        <button onClick={() => setOpen((v) => !v)} className="min-w-0 flex-1 text-left">
          <p className="truncate font-semibold text-navy-900 dark:text-parchment-50">{open ? "▾" : "▸"} {title}</p>
          <p className="text-xs text-slate-400 dark:text-slate-500">{Object.keys(data).length} provisions · {total} total questions</p>
        </button>
      </div>
      {open && (
        <div className="space-y-2">
          {LEVELS.map((level) => {
            if (!totalQuestions[level.id]) return null;
            return (
              <QuizLevelButton
                key={level.id}
                level={level}
                progress={progress[level.id] || 0}
                locked={!isRaLevelUnlocked(profile, level.id)}
                onClick={() => handleLevelSelect(level.id)}
                onReset={() => handleResetLevel(level.id)}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function QuizPage() {
  const [selectedTitle, setSelectedTitle] = useState(null);
  const [selectedData, setSelectedData] = useState(null);
  const [selectedLevel, setSelectedLevel] = useState(null);
  const [titles, setTitles] = useState([]);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => { const loaded = loadQuizData(); loaded.sort((a,b) => romanToInt(extractTitleNumber(a.title)) - romanToInt(extractTitleNumber(b.title))); setTitles(loaded); }, [refreshKey]);

  useEffect(() => {
    const handleStorageChange = (e) => {
      if (e.key === "customsLaw_quizImports") setRefreshKey((prev) => prev + 1);
    };
    window.addEventListener("storage", handleStorageChange);
    return () => window.removeEventListener("storage", handleStorageChange);
  }, []);

  const handleSelectLevel = (title, data, levelId) => {
    setSelectedTitle(title); setSelectedData(data); setSelectedLevel(levelId);
  };
  const handleBack = () => { setSelectedTitle(null); setSelectedData(null); setSelectedLevel(null); };

  if (selectedTitle && selectedData && selectedLevel) {
    return (
      <div className="mx-auto max-w-2xl p-4">
        <QuizPlayView title={selectedTitle} entries={selectedData} level={selectedLevel} onBack={handleBack} progressKey={selectedTitle} backLabel={`← Back to ${selectedTitle}`} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl p-4">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-navy-900 dark:text-parchment-50"><IconQuiz className="h-6 w-6" /> Quiz / Exam</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Test your knowledge with 5 levels of difficulty — from Easy to Will Done.</p>
          <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-400">Note: Level 1 is the Filipino version (free). Levels 2–5 are the English version.</p>
        </div>
        <button onClick={() => setRefreshKey((prev) => prev + 1)} className="flex items-center gap-1.5 rounded-lg border border-parchment-200 px-3 py-1.5 text-sm text-slate-600 hover:bg-parchment dark:border-navy-700 dark:text-slate-300 dark:hover:bg-navy-700" title="Refresh quiz data from imported files"><IconRefresh className="h-4 w-4" /> Refresh</button>
      </div>

      {titles.length === 0 ? (
        <div className="flex h-64 flex-col items-center justify-center text-center text-slate-500 dark:text-slate-400">
          <p className="text-lg font-medium">No quiz data available</p>
          <p className="text-sm mt-2">Import quiz data from <strong className="inline-flex items-center gap-1">Dev Panel (<IconWrench className="h-3.5 w-3.5" />) → Quiz tab</strong>.</p>
          <p className="text-sm mt-1">After importing, click <strong>Refresh</strong> or reload the page.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {titles.map(({ title, data }) => <QuizTitleCard key={title} title={title} data={data} onSelectLevel={handleSelectLevel} />)}
        </div>
      )}
    </div>
  );
}
```

## File: ./frontend/src/pages/QuizPanel.jsx
```
import { useState, useEffect, useCallback } from "react";
import {
  getAllQuizBatches, getQuizBatchEntries, importQuizJson,
  renameQuizBatch, deleteQuizBatch, getQuizExportAllJson,
  saveRawQuizEntries, clearAllQuizImports, getQuizImportedCount,
} from "../quizStore";
import { LEVELS, QuizLevelButton, QuizPlayView } from "../components/QuizShared";

function QuizBatchCard({ batch, onChanged }) {
  const [open, setOpen] = useState(false);
  const [selectedLevel, setSelectedLevel] = useState(null);
  const [progress, setProgress] = useState({});

  useEffect(() => {
    const storageKey = `quiz_progress_${batch.id}`;
    try {
      setProgress(JSON.parse(localStorage.getItem(storageKey) || "{}"));
    } catch {
      setProgress({});
    }
  }, [batch.id, selectedLevel]);

  const entries = open ? getQuizBatchEntries(batch.id) : [];
  const nodeIds = entries.map((e) => e.id);
  const entriesById = Object.fromEntries(entries.map((e) => [e.id, e]));

  const handleLevelSelect = (levelId) => {
    if (nodeIds.length === 0) { alert("No quiz entries found for this batch."); return; }
    setSelectedLevel(levelId);
  };
  const handleBack = () => setSelectedLevel(null);

  const handleDeleteBatch = () => {
    if (confirm(`Delete the whole "${batch.label}" batch (${batch.nodeIds.length} entries)?`)) {
      deleteQuizBatch(batch.id);
      onChanged();
    }
  };
  const handleRename = () => {
    const next = prompt("Rename this quiz batch:", batch.label);
    if (next !== null) { renameQuizBatch(batch.id, next); onChanged(); }
  };

  if (selectedLevel) {
    return (
      <QuizPlayView
        title={batch.label}
        entries={entriesById}
        level={selectedLevel}
        onBack={handleBack}
        progressKey={batch.id}
      />
    );
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-card dark:border-slate-700 dark:bg-slate-800">
      <div className="mb-3 flex items-center justify-between gap-2">
        <button onClick={() => setOpen((v) => !v)} className="min-w-0 flex-1 text-left">
          <p className="truncate font-semibold text-navy-900 dark:text-slate-100">{open ? "▾" : "▸"} {batch.label}</p>
          <p className="text-xs text-slate-400 dark:text-slate-500">{batch.nodeIds.length} questions · {new Date(batch.importedAt).toLocaleString()}</p>
        </button>
        <div className="flex flex-shrink-0 gap-2">
          <button onClick={handleRename} className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 dark:border-slate-600 dark:text-slate-300">✏️</button>
          <button onClick={handleDeleteBatch} className="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-600 dark:border-red-800 dark:text-red-400">Delete</button>
        </div>
      </div>
      {open && (
        <div className="space-y-2">
          {LEVELS.map((level) => (
            <QuizLevelButton key={level.id} level={level} progress={progress[level.id] || 0} onClick={() => handleLevelSelect(level.id)} />
          ))}
        </div>
      )}
    </div>
  );
}

function ImportQuizForm({ onImported }) {
  const [json, setJson] = useState("");
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const handleImport = () => {
    setError(null); setSuccess(null);
    try {
      const { count, label } = importQuizJson(json);
      setSuccess(`✓ Imported ${count} questions as "${label}".`);
      setJson("");
      onImported();
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <div className="rounded-xl border border-navy-200 bg-white p-3 shadow-card dark:border-navy-700 dark:bg-slate-800">
      <p className="mb-1 text-sm font-semibold text-navy-900 dark:text-slate-100">📥 Import Quiz JSON</p>
      <p className="mb-2 text-xs text-slate-400 dark:text-slate-500">Paste the AI-generated quiz JSON and Import — one title per batch. Optional: add "_title" for a custom label (importing the same "_title" again merges into that batch).</p>
      <textarea value={json} onChange={(e) => setJson(e.target.value)} placeholder='{ "_title": "Title II", "4821": { "level1": {...}, "level2": {...}, ... } }' rows={9} style={{ fontSize: "16px" }} className="w-full rounded-lg border border-slate-200 bg-white p-2 font-mono text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" />
      {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
      {success && <p className="mt-2 text-sm text-emerald-600 dark:text-emerald-400">{success}</p>}
      <button onClick={handleImport} disabled={!json.trim()} className="mt-2 w-full rounded-lg bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40 dark:bg-navy-700">Import</button>
    </div>
  );
}

function RawQuizEditor({ onChanged }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);

  const openEditor = () => { setText(getQuizExportAllJson()); setOpen(true); setError(null); };
  const handleSave = () => {
    try {
      saveRawQuizEntries(text);
      setError(null); setSaved(true);
      onChanged();
      setTimeout(() => setSaved(false), 2000);
    } catch (e) { setError(e.message); }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-card dark:border-slate-700 dark:bg-slate-800">
      <button onClick={() => (open ? setOpen(false) : openEditor())} className="text-sm font-semibold text-slate-800 dark:text-slate-100">
        🔧 {open ? "Hide" : "Edit"} Raw Quiz JSON (advanced, all imported data)
      </button>
      {open && (
        <div className="mt-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} style={{ fontSize: "13px" }} className="w-full rounded-lg border border-slate-200 bg-white p-2 font-mono text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" />
          {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
          {saved && <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">✓ Saved.</p>}
          <button onClick={handleSave} className="mt-2 rounded-lg bg-amber-600 px-3 py-1.5 text-sm font-semibold text-white">Save Raw JSON</button>
        </div>
      )}
    </div>
  );
}

export default function QuizPanel() {
  const [batches, setBatches] = useState([]);
  const [downloaded, setDownloaded] = useState(false);

  const refresh = useCallback(() => setBatches(getAllQuizBatches()), []);
  useEffect(() => { refresh(); }, [refresh]);

  const handleExportAll = () => {
    const json = getQuizExportAllJson();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().slice(0, 10);
    const a = document.createElement("a");
    a.href = url;
    a.download = `quiz-export-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setDownloaded(true);
    setTimeout(() => setDownloaded(false), 3500);
  };

  const handleClearAll = () => {
    if (confirm(`Delete ALL ${getQuizImportedCount()} imported quiz entries? This cannot be undone.`)) {
      clearAllQuizImports();
      refresh();
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-10">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-50">📝 Quiz Panel</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">Import, manage, and test-drive quizzes generated from CMTA provisions.</p>
        <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
          When a batch is finished, use <strong>Export All</strong> and merge the JSON into
          <code className="mx-1 rounded bg-slate-100 px-1 dark:bg-slate-700">frontend/src/data/quizData.json</code>
          so it ships with the app and works offline for all users — the same way the AI explanations work.
        </p>
      </div>

      <ImportQuizForm onImported={refresh} />

      <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-card dark:border-slate-700 dark:bg-slate-800">
        <p className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-100">📦 All Imported Quizzes ({getQuizImportedCount()} questions)</p>
        <div className="flex flex-wrap gap-2">
          <button onClick={handleExportAll} className="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white">⬇️ Export All (download)</button>
          <button onClick={handleClearAll} className="flex-1 rounded-lg border border-red-300 px-3 py-2 text-sm font-semibold text-red-600 dark:border-red-800 dark:text-red-400">🗑 Delete All</button>
        </div>
        {downloaded && <p className="mt-2 text-xs font-medium text-emerald-600 dark:text-emerald-400">✓ Downloaded JSON file.</p>}
      </div>

      <RawQuizEditor onChanged={refresh} />

      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">Imported Quiz Batches</p>
        {batches.length === 0 && <p className="text-sm italic text-slate-400 dark:text-slate-600">No quiz batches imported yet.</p>}
        {batches.map((b) => <QuizBatchCard key={b.id} batch={b} onChanged={refresh} />)}
      </div>
    </div>
  );
}
```

## File: ./frontend/src/pages/SubjectDashboard.jsx
```
import { useState, useEffect, useCallback, useMemo } from "react";
import { ProgressCircle, answersMatch } from "../components/QuizShared";
import { useAuth } from "../authContext";
import {
  getAllEntries, getSortedItemIds, getSubjectStats,
  getSubjectProgress, saveSubjectProgress, resetSubjectProgress,
} from "../subjectQuizStore";
import { isClUnlocked, isSubjectUnlocked } from "../access";

const IconLock = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <rect x="4.5" y="10.5" width="15" height="9" rx="2" /><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5" />
  </svg>
);
const IconCheckCircle = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" {...p}>
    <circle cx="12" cy="12" r="9" /><path d="M8 12.5l2.5 2.5L16 9.5" />
  </svg>
);
const IconXCircle = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" {...p}>
    <circle cx="12" cy="12" r="9" /><path d="M9 9l6 6M15 9l-6 6" />
  </svg>
);
const IconPlay = (p) => (
  <svg viewBox="0 0 24 24" fill="currentColor" stroke="none" {...p}>
    <path d="M7 5.3v13.4a1 1 0 0 0 1.5.86l11-6.7a1 1 0 0 0 0-1.72l-11-6.7A1 1 0 0 0 7 5.3Z" />
  </svg>
);

// First N items (by sorted order) na libre bawat subject — lahat ng lagpas dito
// ay naka-lock hanggang mag-subscribe. Tugma sa pricing table sa handoff doc.
// CL ang eksepsyon: CL_TRIAL_DAYS na FULL access trial (hindi item-count based) tapos
// naka-lock LAHAT ng item hanggang bumili ng CL (presyo sa PLANS) — tingnan ang isClUnlocked().
const FREE_LIMITS = { cdp: 10, tl: 10, pc: 10, tcp: 10 };

function isItemUnlocked(idx, subjectId, profile) {
  if (subjectId === "cl") return isClUnlocked(profile);
  const freeLimit = FREE_LIMITS[subjectId] ?? Infinity;
  if (idx < freeLimit) return true;
  // Subscriptions can expire; legacy lifetime subjects (no expiry) stay unlocked.
  return isSubjectUnlocked(profile, subjectId.toUpperCase());
}

function LockedPrompt({ subjectLabel, onUnlock }) {
  return (
    <div className="flex flex-col items-center gap-3 py-10 text-center">
      <span className="text-slate-400 dark:text-slate-500" aria-hidden><IconLock className="h-9 w-9" /></span>
      <p className="text-lg font-semibold text-navy-900 dark:text-parchment-50">This item is locked</p>
      <p className="max-w-xs text-sm text-slate-500 dark:text-slate-400">
        Subscribe to unlock the remaining {subjectLabel} items.
      </p>
      <button
        onClick={onUnlock}
        className="mt-2 rounded-md bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white active:bg-navy-800 dark:bg-navy-700 dark:active:bg-navy-600"
      >
        View Subscription
      </button>
    </div>
  );
}

function FlatQuizQuestion({ item, onAnswer, answered, selected }) {
  const [inputValue, setInputValue] = useState("");
  const choices = item?.choices && typeof item.choices === "object" ? item.choices : null;
  const correct = item?.correct || "";
  const reason = item?.reason || "";
  const isRight = answersMatch(selected, correct);

  if (!choices) {
    const handleSubmit = () => { if (!answered && inputValue.trim()) onAnswer(inputValue.trim()); };
    return (
      <div className="space-y-4">
        <p className="font-display text-lg font-medium text-navy-900 dark:text-parchment-50">{item?.question || "No question available"}</p>
        <div className="flex gap-2">
          <input type="text" value={inputValue} onChange={(e) => setInputValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && handleSubmit()} disabled={answered} placeholder="Type your answer here…" className="flex-1 rounded-md border border-parchment-200 bg-parchment-50 px-4 py-2 text-navy-900 focus:outline-none focus:ring-2 focus:ring-navy-900 dark:border-navy-700 dark:bg-navy-800 dark:text-parchment-50 dark:focus:ring-gold-500 disabled:opacity-50" />
          <button onClick={handleSubmit} disabled={answered || !inputValue.trim()} className="rounded-md bg-navy-900 px-6 py-2 text-sm font-semibold text-white disabled:opacity-40 dark:bg-navy-700">Submit</button>
        </div>
        {answered && (
          <div className={`mt-4 flex items-start gap-2 rounded-md p-4 ${isRight ? "bg-verdigris/10 dark:bg-verdigris/20" : "bg-oxblood/10 dark:bg-oxblood/20"}`}>
            {isRight ? <IconCheckCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-verdigris dark:text-verdigris-300" /> : <IconXCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-oxblood dark:text-oxblood-300" />}
            <div>
              <p className={`font-medium ${isRight ? "text-verdigris dark:text-verdigris-300" : "text-oxblood dark:text-oxblood-300"}`}>{isRight ? "Correct!" : `Incorrect. The correct answer is: ${correct}`}</p>
              {reason && <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{reason}</p>}
            </div>
          </div>
        )}
      </div>
    );
  }

  const choiceKeys = Object.keys(choices);
  return (
    <div className="space-y-4">
      <p className="font-display text-lg font-medium text-navy-900 dark:text-parchment-50">{item?.question || "No question available"}</p>
      <div className="space-y-2">
        {choiceKeys.map((key) => {
          const label = choices[key] || "";
          const isSelected = selected === key;
          const isCorrect = answered && key === correct;
          const isWrong = answered && isSelected && key !== correct;
          const choiceClass = answered
            ? isCorrect ? "border-verdigris bg-verdigris/10 dark:border-verdigris/70 dark:bg-verdigris/20"
              : isWrong ? "border-oxblood bg-oxblood/10 dark:border-oxblood/70 dark:bg-oxblood/20"
              : "border-parchment-200 bg-parchment-50 dark:border-navy-700 dark:bg-navy-800"
            : isSelected ? "border-seal dark:border-gold-400"
              : "border-parchment-200 bg-parchment-50 hover:border-navy-700 dark:border-navy-700 dark:bg-navy-800 dark:hover:border-slate-500";
          return (
            <button key={key} onClick={() => !answered && onAnswer(key)} disabled={answered} className={`block w-full rounded-lg border-2 px-4 py-3 text-left text-sm transition-colors ${choiceClass} ${!answered && "cursor-pointer"} disabled:cursor-default`}>
              <span className="font-semibold">{key}.</span> {label}
            </button>
          );
        })}
      </div>
      {answered && (
        <div className={`mt-4 flex items-start gap-2 rounded-md p-4 ${isRight ? "bg-verdigris/10 dark:bg-verdigris/20" : "bg-oxblood/10 dark:bg-oxblood/20"}`}>
          {isRight ? <IconCheckCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-verdigris dark:text-verdigris-300" /> : <IconXCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-oxblood dark:text-oxblood-300" />}
          <div>
            <p className={`font-medium ${isRight ? "text-verdigris dark:text-verdigris-300" : "text-oxblood dark:text-oxblood-300"}`}>{isRight ? "Correct!" : `Incorrect. The correct answer is: ${correct}`}</p>
            {reason && <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{reason}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

export function SubjectQuizPlay({ subjectId, subjectLabel, onBack }) {
  const { profile, setOverlayOpen } = useAuth();
  const entries = useMemo(() => getAllEntries(subjectId), [subjectId]);
  const itemIds = useMemo(() => getSortedItemIds(subjectId), [subjectId]);
  const initialProgress = useMemo(() => getSubjectProgress(subjectId), [subjectId]);

  const [currentIndex, setCurrentIndex] = useState(() => Math.min(initialProgress.currentIndex || 0, Math.max(0, itemIds.length - 1)));
  const [answers, setAnswers] = useState(initialProgress.answers || {});

  const total = itemIds.length;
  const currentId = itemIds[currentIndex] || null;
  const currentItem = currentId ? entries[currentId] : null;
  const currentAnswer = currentId ? answers[currentId] : null;
  const isAnswered = currentAnswer !== undefined && currentAnswer !== null;
  const currentLocked = currentId ? !isItemUnlocked(currentIndex, subjectId, profile) : false;

  const persist = useCallback((nextAnswers, nextIndex) => {
    saveSubjectProgress(subjectId, { answers: nextAnswers, currentIndex: nextIndex });
  }, [subjectId]);

  const handleAnswer = (value) => {
    if (!currentId || currentLocked || answers[currentId] !== undefined) return;
    const nextAnswers = { ...answers, [currentId]: value };
    setAnswers(nextAnswers);
    persist(nextAnswers, currentIndex);
  };

  const goTo = (idx) => {
    const clamped = Math.max(0, Math.min(total - 1, idx));
    setCurrentIndex(clamped);
    persist(answers, clamped);
  };

  const answeredCount = Object.keys(answers).filter((id) => entries[id]).length;
  const correctCount = Object.keys(answers).filter((id) => entries[id] && answersMatch(answers[id], entries[id].correct)).length;
  const progressPct = total ? (answeredCount / total) * 100 : 0;
  const scorePct = answeredCount ? (correctCount / answeredCount) * 100 : 0;

  if (total === 0) {
    return (
      <div className="flex h-64 flex-col items-center justify-center text-center text-slate-500 dark:text-slate-400">
        <p className="text-lg font-medium">No questions available yet.</p>
        <button onClick={onBack} className="mt-3 rounded-lg border border-parchment-200 px-4 py-2 text-sm dark:border-navy-700">← Back</button>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <button onClick={onBack} className="flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-parchment dark:text-slate-300 dark:hover:bg-navy-800">← Back</button>
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium text-slate-600 dark:text-slate-300">{subjectLabel}</span>
          <span className="text-xs text-slate-400 dark:text-slate-500">{currentIndex + 1} / {total}</span>
        </div>
      </div>

      <div className="mb-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <span>Progress: {Math.round(progressPct)}%</span>
        <span>Score: {Math.round(scorePct)}%</span>
      </div>
      <div className="mb-3 h-1 w-full rounded-full bg-parchment-200 dark:bg-navy-700">
        <div className="h-1 rounded-full bg-navy-900 transition-all duration-300 dark:bg-gold-500" style={{ width: `${progressPct}%` }} />
      </div>

      <div className="mb-4 flex flex-wrap gap-1">
        {itemIds.map((id, idx) => {
          const isAnsweredDot = answers[id] !== undefined && answers[id] !== null;
          const isActive = idx === currentIndex;
          const isCorrect = entries[id] && answersMatch(answers[id], entries[id].correct);
          const locked = !isItemUnlocked(idx, subjectId, profile);
          const dotColor = isAnsweredDot
            ? (isCorrect ? "bg-verdigris dark:bg-verdigris-300" : "bg-oxblood dark:bg-oxblood-300")
            : locked ? "bg-slate-200 dark:bg-slate-700" : "bg-slate-300 dark:bg-slate-600";
          return (
            <button
              key={id}
              onClick={() => goTo(idx)}
              className={`h-3 w-3 rounded-full transition-all ${isActive ? "scale-125" : ""} ${dotColor} ${locked && !isAnsweredDot ? "opacity-50" : ""}`}
              title={locked ? `Item ${id} (locked)` : `Item ${id}`}
            />
          );
        })}
      </div>

      <div className="rounded-lg border border-parchment-200 bg-parchment-50 p-6 dark:border-navy-700 dark:bg-navy-800">
        {currentLocked ? (
          <LockedPrompt subjectLabel={subjectLabel} onUnlock={() => setOverlayOpen(true)} />
        ) : (
          <FlatQuizQuestion key={currentId} item={currentItem} onAnswer={handleAnswer} answered={isAnswered} selected={currentAnswer} />
        )}
      </div>

      <div className="mt-4 flex justify-between">
        <button onClick={() => goTo(currentIndex - 1)} disabled={currentIndex === 0} className="rounded-lg border border-parchment-200 px-4 py-2 text-sm font-medium text-slate-600 disabled:opacity-40 dark:border-navy-700 dark:text-slate-300">Previous</button>
        <button onClick={() => goTo(currentIndex + 1)} disabled={currentIndex === total - 1} className="rounded-lg border border-parchment-200 px-4 py-2 text-sm font-medium text-slate-600 disabled:opacity-40 dark:border-navy-700 dark:text-slate-300">Next</button>
      </div>
    </div>
  );
}

export default function SubjectDashboard({ subjectId, subjectLabel }) {
  const [playing, setPlaying] = useState(false);
  const [stats, setStats] = useState(() => getSubjectStats(subjectId));
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => { setStats(getSubjectStats(subjectId)); }, [subjectId, refreshKey, playing]);

  const handleExitPlay = () => {
    setPlaying(false);
    setRefreshKey((k) => k + 1);
  };

  const handleReset = () => {
    if (confirm(`Reset your progress for ${subjectLabel}? Imported questions are kept — only your answers are cleared.`)) {
      resetSubjectProgress(subjectId);
      setRefreshKey((k) => k + 1);
    }
  };

  if (playing) {
    return (
      <div className="mx-auto max-w-2xl p-4">
        <SubjectQuizPlay subjectId={subjectId} subjectLabel={subjectLabel} onBack={handleExitPlay} />
      </div>
    );
  }

  const hasProgress = stats.answeredCount > 0;

  return (
    <div className="mx-auto max-w-md p-4">
      <div className="rounded-lg border border-parchment-200 bg-parchment-50 p-6 text-center dark:border-navy-700 dark:bg-navy-800">
        <h2 className="mb-1 text-xl font-bold text-navy-900 dark:text-parchment-50">{subjectLabel}</h2>
        <p className="mb-6 text-sm text-slate-500 dark:text-slate-400">
          {stats.total > 0 ? `${stats.total} question${stats.total !== 1 ? "s" : ""} available` : "No questions imported yet"}
        </p>

        <div className="mb-6 flex items-center justify-center gap-8">
          <div className="flex flex-col items-center gap-2">
            <ProgressCircle progress={stats.percentAnswered} size={84} strokeWidth={8} color="#22c55e" />
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Answered<br/>({stats.answeredCount}/{stats.total})</span>
          </div>
          <div className="flex flex-col items-center gap-2">
            <ProgressCircle progress={stats.percentCorrect} size={84} strokeWidth={8} color="#22c55e" />
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Correct<br/>({stats.correctCount}/{stats.answeredCount})</span>
          </div>
        </div>

        {stats.total === 0 ? (
          <p className="rounded-lg bg-parchment p-3 text-sm text-slate-400 dark:bg-navy-900/40 dark:text-slate-500">Import {subjectLabel} questions in the Dev Panel first.</p>
        ) : (
          <div className="space-y-2">
            <button onClick={() => setPlaying(true)} className="flex w-full items-center justify-center gap-1.5 rounded-md bg-navy-900 px-4 py-3 text-sm font-semibold text-white active:bg-navy-800 dark:bg-navy-700 dark:active:bg-navy-600">
              <IconPlay className="h-4 w-4" /> {hasProgress ? "Continue" : "Start"}
            </button>
            {hasProgress && (
              <button onClick={handleReset} className="w-full rounded-md border border-red-200 px-4 py-2 text-xs font-medium text-red-600 active:bg-red-50 dark:border-red-800 dark:text-red-400 dark:active:bg-red-950/30">
                Reset progress
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
```

## File: ./frontend/src/pages/QuizHub.jsx
```
import { useState, useMemo } from "react";
import QuizPage, { loadQuizData } from "./QuizPage";
import { SubjectQuizPlay } from "./SubjectDashboard";
import CustomQuizHub from "./CustomQuizHub";
import IssuanceQuizHub from "./IssuanceQuizHub";
import { ProgressCircle, QuizPlayView } from "../components/QuizShared";
import { useAuth } from "../authContext";
import { FROM_PRICE } from "../payments";
import { isRaLevelUnlocked } from "../access";
import { getSubjectStats, resetSubjectProgress } from "../subjectQuizStore";
import { getLastQuizPosition } from "../quizStore";

const SUBJECT_LABELS = {
  cl: "Customs Law",
  tl: "Tariff Law",
  cdp: "Customs Documentation & Procedures",
  pc: "Practical Computations",
  tcp: "Tariff Commission Primer",
};

// Subjects that are temporarily closed while being fixed.
// To re-open a subject later, just delete its line here.
const DISABLED_SUBJECTS = {
  tl: { title: "Under maintenance", message: "This subject is under maintenance. We are currently preparing new practice questions based directly on the 2025–2026 Table of Specifications (TOS), so your review can focus on the topics most likely to be covered in the exam. Please check back soon." },
  cdp: { title: "Under maintenance", message: "This subject is under maintenance. We are currently preparing new practice questions based directly on the 2025–2026 Table of Specifications (TOS), so your review can focus on the topics most likely to be covered in the exam. Please check back soon." },
  pc: { title: "Under maintenance", message: "This subject is under maintenance. We are currently preparing new practice questions based directly on the 2025–2026 Table of Specifications (TOS), so your review can focus on the topics most likely to be covered in the exam. Please check back soon." },
};

const IconWrench = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M14.7 6.3a4 4 0 0 0-5.4 4.9L4 16.5V20h3.5l5.3-5.3a4 4 0 0 0 4.9-5.4l-2.6 2.6-2-2z" />
  </svg>
);
const IconScroll = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9-9-9Z" />
    <circle cx="7.6" cy="7.6" r="1.1" fill="currentColor" stroke="none" />
  </svg>
);
const IconPlay = (p) => (
  <svg viewBox="0 0 24 24" fill="currentColor" stroke="none" {...p}>
    <path d="M7 5.3v13.4a1 1 0 0 0 1.5.86l11-6.7a1 1 0 0 0 0-1.72l-11-6.7A1 1 0 0 0 7 5.3Z" />
  </svg>
);
const IconBookOpen = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" {...p}>
    <path d="M3 5c3-1.4 6-1.4 9 0M12 5c3-1.4 6-1.4 9 0M3 5v13c3-1.4 6-1.4 9 0M12 5v13c3-1.4 6-1.4 9 0" />
  </svg>
);
const IconScale = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" {...p}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
  </svg>
);
const IconArrowRight = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);
const IconChevronDown = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M6 9l6 6 6-6" />
  </svg>
);
const IconLayers = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M12 3 3 8l9 5 9-5-9-5Z" />
    <path d="M3 13l9 5 9-5" />
  </svg>
);
const IconLock = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <rect x="4.5" y="10.5" width="15" height="9" rx="2" />
    <path d="M8 10.5V7a4 4 0 0 1 8 0v3.5" />
  </svg>
);
const IconBack = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M15 6l-6 6 6 6" />
  </svg>
);
const IconQuiz = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
    <path d="M8 12l2.5 2.5L16 9" />
  </svg>
);

function DisabledSubjectCard({ subjectId, expanded, onToggle, onOpenIssuance, showIssuanceTip }) {
  const label = SUBJECT_LABELS[subjectId];
  const info = DISABLED_SUBJECTS[subjectId];

  return (
    <div className={`overflow-hidden rounded-lg border border-amber-300/70 bg-parchment-50 transition-all dark:border-amber-700/50 dark:bg-navy-800 ${expanded ? "col-span-2" : ""}`}>
      <button onClick={onToggle} className="flex w-full items-center gap-3 p-4 text-left active:bg-parchment dark:active:bg-navy-700/50">
        <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400" aria-hidden><IconWrench className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold text-navy-900 dark:text-parchment-50">{label}</p>
          <p className="truncate text-xs font-medium text-amber-600 dark:text-amber-400">{info.title}</p>
        </div>
        <IconChevronDown className={`h-4 w-4 flex-shrink-0 text-slate-300 transition-transform dark:text-slate-600 ${expanded ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {expanded && (
        <div className="space-y-3 border-t border-amber-200/60 p-4 dark:border-navy-700">
          <p className="text-sm text-slate-600 dark:text-slate-300">{info.message}</p>
          {showIssuanceTip && (
            <>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                In the meantime, we recommend practicing with <span className="font-semibold">CMO / CAO</span> instead.
              </p>
              <button
                onClick={onOpenIssuance}
                className="flex w-full items-center justify-center gap-2 rounded-md bg-navy-900 px-4 py-3 text-sm font-semibold text-parchment-50 active:bg-navy-800 dark:bg-navy-700 dark:active:bg-navy-600"
              >
                <IconScroll className="h-4 w-4" /> Go to CMO / CAO
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function SubjectCard({ subjectId, expanded, onToggle, onPlay }) {
  const label = SUBJECT_LABELS[subjectId];
  const [refreshKey, setRefreshKey] = useState(0);
  const stats = useMemo(() => getSubjectStats(subjectId), [subjectId, refreshKey]);
  const hasProgress = stats.answeredCount > 0;

  const handleRestart = () => {
    if (confirm(`Reset your progress for ${label}? Questions are kept — only your answers are cleared.`)) {
      resetSubjectProgress(subjectId);
      setRefreshKey((k) => k + 1);
    }
  };

  return (
    <div className={`overflow-hidden rounded-lg border border-parchment-200 bg-parchment-50 transition-all dark:border-navy-700 dark:bg-navy-800 ${expanded ? "col-span-2" : ""}`}>
      <button onClick={onToggle} className="flex w-full items-center gap-3 p-4 text-left active:bg-parchment dark:active:bg-navy-700/50">
        <ProgressCircle progress={stats.percentAnswered} size={44} strokeWidth={5} color="#22c55e" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold text-navy-900 dark:text-parchment-50">{label}</p>
          <p className="truncate text-xs text-slate-400 dark:text-slate-500">
            {stats.total > 0 ? `${stats.answeredCount}/${stats.total} answered` : "No questions"}
          </p>
        </div>
        <IconChevronDown className={`h-4 w-4 flex-shrink-0 text-slate-300 transition-transform dark:text-slate-600 ${expanded ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {expanded && (
        <div className="space-y-2 border-t border-parchment-200 p-4 dark:border-navy-700">
          <button
            onClick={() => onPlay(subjectId, label)}
            disabled={stats.total === 0}
            className="flex w-full items-center justify-center gap-2 rounded-md bg-navy-900 px-4 py-3 text-sm font-semibold text-parchment-50 active:bg-navy-800 disabled:opacity-40 dark:bg-navy-700 dark:active:bg-navy-600"
          >
            <IconPlay className="h-4 w-4" /> {hasProgress ? "Continue" : "Start"}
          </button>
          {hasProgress && (
            <button onClick={handleRestart} className="w-full rounded-md border border-red-200 px-4 py-2 text-xs font-medium text-red-600 active:bg-red-50 dark:border-red-800 dark:text-red-400 dark:active:bg-red-950/30">
              Restart progress
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function IssuanceQuizCard({ onOpen }) {
  return (
    <button
      onClick={onOpen}
      className="col-span-2 flex items-center gap-3 rounded-lg border border-parchment-200 bg-parchment-50 p-4 text-left transition-all active:bg-parchment dark:border-navy-700 dark:bg-navy-800 dark:active:bg-navy-700/50"
    >
      <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full border border-seal/50 text-seal dark:border-gold-500/50 dark:text-gold-400" aria-hidden><IconScroll className="h-5 w-5" /></span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-bold text-navy-900 dark:text-parchment-50">CMO / CAO</p>
        <p className="truncate text-xs text-slate-400 dark:text-slate-500">Pick a CMO or CAO by number or title</p>
      </div>
      <IconArrowRight className="h-4 w-4 flex-shrink-0 text-slate-300 dark:text-slate-600" aria-hidden />
    </button>
  );
}

function RA10863Card({ expanded, onToggle, onContinue, onSelectTitle }) {
  return (
    <div className="col-span-2 overflow-hidden rounded-lg border border-seal/60 bg-parchment-50 transition-all dark:border-gold-500/50 dark:bg-navy-800">
      <button onClick={onToggle} className="flex w-full items-center gap-3 p-4 text-left active:bg-parchment dark:active:bg-navy-700/50">
        <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full border border-seal text-seal dark:border-gold-400 dark:text-gold-400" aria-hidden><IconScale className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold text-navy-900 dark:text-parchment-50">RA 10863</p>
          <p className="truncate text-xs text-slate-400 dark:text-slate-500">5 levels · Level 1 Filipino · Levels 2–5 English</p>
        </div>
        <IconChevronDown className={`h-4 w-4 flex-shrink-0 text-slate-300 transition-transform dark:text-slate-600 ${expanded ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {expanded && (
        <div className="space-y-2 border-t border-parchment-200 p-4 dark:border-navy-700">
          <button onClick={onContinue} className="flex w-full items-center justify-center gap-2 rounded-md bg-navy-900 px-4 py-3 text-sm font-semibold text-parchment-50 active:bg-navy-800 dark:bg-navy-700 dark:active:bg-navy-600">
            <IconPlay className="h-4 w-4" /> Continue
          </button>
          <button onClick={onSelectTitle} className="flex w-full items-center justify-center gap-2 rounded-md border border-parchment-200 px-4 py-2.5 text-sm font-medium text-slate-600 active:bg-parchment dark:border-slate-600 dark:text-slate-300 dark:active:bg-navy-700">
            <IconBookOpen className="h-4 w-4" /> Select a Title
          </button>
        </div>
      )}
    </div>
  );
}

export default function QuizHub({ onExit, limited = false }) {
  const [expandedCard, setExpandedCard] = useState(null);
  const [activeView, setActiveView] = useState(null);
  const { profile, setOverlayOpen, setIntentPlanId } = useAuth();

  const toggleCard = (id) => setExpandedCard((prev) => (prev === id ? null : id));
  const backToHub = () => setActiveView(null);

  const handlePlaySubject = (subjectId, label) => {
    // Safety net: never open a subject that is under maintenance.
    if (DISABLED_SUBJECTS[subjectId]) return;
    setActiveView({ type: "subject-play", subjectId, label });
  };

  const handleContinueRA10863 = () => {
    const last = getLastQuizPosition();
    // "Continue" must not reopen a locked level (Levels 2-5 need RA 10863).
    if (last?.title && last?.level && isRaLevelUnlocked(profile, last.level)) {
      const titles = loadQuizData();
      const match = titles.find((t) => t.title === last.title);
      if (match) {
        setActiveView({ type: "ra10863-play", title: last.title, data: match.data, level: last.level });
        return;
      }
    }
    setActiveView({ type: "ra10863-titles" });
  };

  return (
    <div className="font-ui fixed inset-0 z-50 flex flex-col bg-parchment dark:bg-navy-950" style={{ height: "100dvh" }}>
      <div className="safe-top sticky top-0 z-10 border-b border-parchment-200 bg-parchment-50/95 backdrop-blur dark:border-navy-800 dark:bg-navy-900/95">
        <div className="flex items-center gap-2 px-3 py-2">
          <button onClick={activeView ? backToHub : onExit} className="flex h-9 flex-shrink-0 items-center gap-1 rounded-full px-3 text-sm font-medium text-slate-600 active:bg-parchment dark:text-slate-300 dark:active:bg-navy-800">
            <IconBack className="h-4 w-4" aria-hidden /> {activeView ? "Back to Subjects" : "Back"}
          </button>
          <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-500 dark:text-slate-400"><IconQuiz className="h-4 w-4" aria-hidden /> Quiz / Exam</span>
        </div>
      </div>
      {limited && (
        <div className="flex items-center justify-between gap-3 border-b border-seal/40 bg-gold-50 px-4 py-2 dark:border-gold-500/40 dark:bg-navy-900">
          <p className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300"><IconLock className="h-3.5 w-3.5 flex-shrink-0 text-seal dark:text-gold-400" aria-hidden /> Free preview: RA 10863 Level 1 + first 10 items per subject.</p>
          <button
            onClick={() => { setIntentPlanId(null); setOverlayOpen(true); }}
            className="flex-shrink-0 rounded-full bg-navy-900 px-3 py-1.5 text-xs font-bold text-parchment-50 active:bg-navy-800 dark:bg-navy-700"
          >
            Unlock all · from ₱{FROM_PRICE}
          </button>
        </div>
      )}
      <div className="flex-1 overflow-y-auto overscroll-contain">
        {!activeView && (
          <div className="mx-auto grid max-w-2xl grid-cols-2 gap-3 p-4">
            <RA10863Card
              expanded={expandedCard === "ra10863"}
              onToggle={() => toggleCard("ra10863")}
              onContinue={handleContinueRA10863}
              onSelectTitle={() => setActiveView({ type: "ra10863-titles" })}
            />
            {!limited && <IssuanceQuizCard onOpen={() => setActiveView({ type: "issuance-quiz" })} />}
            {["tl", "cdp", "pc", "tcp"].map((id) =>
              DISABLED_SUBJECTS[id] ? (
                <DisabledSubjectCard
                  key={id}
                  subjectId={id}
                  expanded={expandedCard === id}
                  onToggle={() => toggleCard(id)}
                  onOpenIssuance={() => setActiveView({ type: "issuance-quiz" })}
                  showIssuanceTip={!limited}
                />
              ) : (
                <SubjectCard key={id} subjectId={id} expanded={expandedCard === id} onToggle={() => toggleCard(id)} onPlay={handlePlaySubject} />
              )
            )}
            <button
              onClick={() => setActiveView({ type: "custom-quiz" })}
              className="col-span-2 flex items-center gap-3 rounded-lg border border-parchment-200 bg-parchment-50 p-4 text-left transition-all active:bg-parchment dark:border-navy-700 dark:bg-navy-800 dark:active:bg-navy-700/50"
            >
              <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full border border-parchment-200 text-navy-700 dark:border-navy-700 dark:text-parchment-50" aria-hidden><IconLayers className="h-5 w-5" /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold text-navy-900 dark:text-parchment-50">Your Own Quiz</p>
                <p className="truncate text-xs text-slate-400 dark:text-slate-500">Create your own subjects and questions</p>
              </div>
              <IconArrowRight className="h-4 w-4 flex-shrink-0 text-slate-300 dark:text-slate-600" aria-hidden />
            </button>
          </div>
        )}
        {activeView?.type === "subject-play" && (
          <div className="mx-auto max-w-2xl p-4">
            <SubjectQuizPlay subjectId={activeView.subjectId} subjectLabel={activeView.label} onBack={backToHub} />
          </div>
        )}
        {activeView?.type === "ra10863-titles" && <QuizPage />}
        {activeView?.type === "issuance-quiz" && <IssuanceQuizHub onBack={backToHub} />}
        {activeView?.type === "custom-quiz" && <CustomQuizHub onBack={backToHub} />}
        {activeView?.type === "ra10863-play" && (
          <div className="mx-auto max-w-2xl p-4">
            <QuizPlayView
              title={activeView.title}
              entries={activeView.data}
              level={activeView.level}
              onBack={backToHub}
              progressKey={activeView.title}
              backLabel="← Back to Subjects"
            />
          </div>
        )}
      </div>
    </div>
  );
}
```

## File: ./frontend/src/pages/AdminPanel.jsx
```
import { useState, useEffect, useMemo, useRef } from "react";
import { collection, getDocs, doc, updateDoc, arrayUnion, deleteField, Timestamp, runTransaction, writeBatch } from "firebase/firestore";
import { db } from "../firebase";
import AdminOverview from "./AdminOverview";
import { SUBJECT_LABELS, PAYMENT_METHODS, PROMO_PLAN, PLANS, ALL_PLANS, LEGACY_PROMO_ID, getPlanById } from "../payments";
import {
  TRIAL_DAYS, DAY_MS, serverNow, getTrialInfo, getAppAccessInfo,
  getAccess, formatTimeLeft, formatDateShort, getSubjectInfo, toMs,
} from "../access";

// Admin-only. One bundle now (PROMO_PLAN = All Access, ₱{price} / {days} days),
// so there is no more per-subject admin UI — granting/removing App Access also
// carries the subject flags along (see restartAccess / manualGrant below).
const SUBJECT_CODES = ["CL", "CDP", "TL", "PC", "TCP"];
// Months for old App Access requests that may still be waiting in pendingAccess.
const LEGACY_ACCESS_MONTHS = { M1: 1, M3: 3, M8: 8 };
const METHOD_LABELS = Object.fromEntries(PAYMENT_METHODS.map((m) => [m.id, m.label]));
const ALL_PLAN_LABELS = {
  ...SUBJECT_LABELS,
  ...Object.fromEntries(ALL_PLANS.map((pl) => [pl.id, pl.label])),
  [LEGACY_PROMO_ID]: "All Access Promo (old)",
};

const TRIAGE = {
  pending: { label: "Pending", dot: "bg-amber-500", chip: "border-amber-300 text-amber-700 dark:border-amber-700 dark:text-amber-400" },
  none: { label: "None", dot: "bg-slate-400", chip: "border-slate-300 text-slate-500 dark:border-slate-600 dark:text-slate-400" },
  subscribed: { label: "Subscribed", dot: "bg-emerald-500", chip: "border-emerald-300 text-emerald-700 dark:border-emerald-700 dark:text-emerald-400" },
};

const STATE_UI = {
  admin: { label: "Admin", cls: "bg-purple-100 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300" },
  paid: { label: "App Access", cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" },
  member: { label: "Practice buyer", cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" },
  trial: { label: "On trial", cls: "bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300" },
  expired: { label: "Expired", cls: "bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300" },
  none: { label: "No trial yet", cls: "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400" },
};

// "5h 20m" na paghihintay ng pending payment. Pula kapag lampas 12 oras, amber kapag lampas 3 oras.
function waitInfo(requestedAt) {
  const t = toMs(requestedAt);
  if (!t) return null;
  const mins = Math.max(0, Math.floor((serverNow() - t) / 60000));
  const label = mins < 60 ? mins + "m"
    : mins < 1440 ? Math.floor(mins / 60) + "h " + (mins % 60) + "m"
    : Math.floor(mins / 1440) + "d " + Math.floor((mins % 1440) / 60) + "h";
  const cls = mins >= 720 ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300"
    : mins >= 180 ? "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300"
    : "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300";
  return { label, cls };
}

function formatDateTime(ts) {
  try {
    return new Date(ts).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  } catch {
    return "";
  }
}

function defaultTriage(userData) {
  if (userData.triageStatus) return userData.triageStatus;
  return (userData.pendingPurchases || []).length > 0 ? "pending" : "none";
}

// "none" = wala pang trial (hindi pa nagbubukas ng app mula nang ma-update).
function accessKey(u) {
  const a = getAccess(u);
  if (a.state === "expired" && !a.trial.exists) return "none";
  return a.state;
}

function StateChip({ u }) {
  const key = accessKey(u);
  const a = getAccess(u);
  const ui = STATE_UI[key];
  let extra = "";
  if (key === "trial") extra = " · " + formatTimeLeft(a.msLeft);
  if (key === "paid") extra = " · " + formatTimeLeft(a.msLeft);
  return <span className={"rounded-full px-2 py-0.5 text-[11px] font-semibold " + ui.cls}>{ui.label}{extra}</span>;
}

export default function AdminPanel() {
  const [users, setUsers] = useState(null);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState("");
  const [busyKey, setBusyKey] = useState(null);
  const [tab, setTab] = useState("overview");
  const [trialFilter, setTrialFilter] = useState("all");
  const [monthsInput, setMonthsInput] = useState({}); // uid -> typed string
  const [bulkBusy, setBulkBusy] = useState(false);
  const [copiedRef, setCopiedRef] = useState("");
  const lastLoad = useRef(0);

  const loadUsers = async () => {
    setError(null);
    try {
      const snap = await getDocs(collection(db, "users"));
      const list = snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
      list.sort((a, b) => (a.fullName || a.email || "").localeCompare(b.fullName || b.email || ""));
      setUsers(list);
      lastLoad.current = Date.now();
      return list;
    } catch (err) {
      console.warn("AdminPanel load failed:", err);
      setError(err?.message || String(err));
      setUsers([]);
      return [];
    }
  };

  useEffect(() => { loadUsers(); }, []);

  const filtered = useMemo(() => {
    if (!users) return [];
    const q = query.trim().toLowerCase();
    if (!q) return users;
    const hasRef = (u) => [...(u.pendingPurchases || []), ...(u.pendingAccess || [])]
      .some((p) => (p.referenceCode || "").toLowerCase().includes(q));
    return users.filter((u) =>
      (u.fullName || "").toLowerCase().includes(q) || (u.email || "").toLowerCase().includes(q) || hasRef(u)
    );
  }, [users, query]);

  const patchUser = (uid, patch) => {
    setUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, ...patch } : u)));
  };

  // Isang lugar para sa lahat ng write: busy state + error alert + local patch.
  const run = async (key, u, payload, localPatch) => {
    setBusyKey(key);
    try {
      await updateDoc(doc(db, "users", u.uid), payload);
      patchUser(u.uid, localPatch);
    } catch (err) {
      console.warn("admin write failed:", err);
      alert("Something went wrong. Please try again:\n" + (err?.message || err));
    } finally {
      setBusyKey(null);
    }
  };

  // Transaction helper: reads the latest user doc first, so an admin action can
  // never overwrite a request the user sent after this list was loaded.
  // build(d) returns { write, patch } or null (= already handled).
  const txn = async (key, u, build) => {
    setBusyKey(key);
    try {
      const ref = doc(db, "users", u.uid);
      const res = await runTransaction(db, async (t) => {
        const snap = await t.get(ref);
        if (!snap.exists()) throw new Error("User document no longer exists.");
        const out = build(snap.data());
        if (!out) return null;
        t.update(ref, out.write);
        return out.patch;
      });
      if (res) patchUser(u.uid, res);
      else { alert("Already handled or no longer pending. Refreshing the list."); await loadUsers(); }
    } catch (err) {
      console.warn("admin transaction failed:", err);
      alert("Something went wrong. Please try again:\n" + (err?.message || err));
    } finally {
      setBusyKey(null);
    }
  };

  const setTriage = (u, status) =>
    run(u.uid + ":triage", u, { triageStatus: status }, { triageStatus: status });

  // ── Pending — All Access promo purchases (pendingPurchases) ──────────
  const approvePractice = async (u, p) => {
    const plan = getPlanById(p.plan) || undefined;
    if (!plan) { alert("Unknown plan: " + p.plan + ". Nothing was changed."); return; }
    const diff = plan.price !== p.price ? "⚠️ Price mismatch: the user paid ₱" + p.price + " but the plan is now ₱" + plan.price + " (older app version). " : "";
    if (!window.confirm(diff + "Approve " + plan.label + " ₱" + p.price + " for " + (u.fullName || u.email) + "?")) return;
    const ref = doc(db, "users", u.uid);
    setBusyKey(u.uid + ":pp:" + p.referenceCode);
    try {
      // One atomic transaction: it reads the latest doc, so a grant can never be doubled.
      const res = await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error("User document no longer exists.");
        const d = snap.data();
        const done = (d.paymentHistory || []).some((h) => h.referenceCode === p.referenceCode);
        const pending = (d.pendingPurchases || []).some((x) => x.referenceCode === p.referenceCode);
        if (done || !pending) return null;
        const now = serverNow();
        const days = plan.days || 30;
        const span = days * DAY_MS;
        const remaining = (d.pendingPurchases || []).filter((x) => x.referenceCode !== p.referenceCode);

        const subsPatch = {};
        const expPatch = { ...(d.subscriptionExpiry || {}) };
        const upd = {
          pendingPurchases: remaining,
          triageStatus: "subscribed",
          paymentHistory: arrayUnion({ kind: "practice", plan: p.plan, price: p.price, method: p.method, referenceCode: p.referenceCode, approvedAt: now, days }),
        };
        plan.subjects.forEach((code) => {
          const info = getSubjectInfo(d, code, now);
          if (info.lifetime) return; // never shorten a legacy lifetime subject
          const base = info.active ? info.expiresAt : now;
          const end = base + span;
          upd["subscriptions." + code] = true;
          upd["subscriptionExpiry." + code] = end;
          subsPatch[code] = true;
          expPatch[code] = end;
        });

        const curApp = getAppAccessInfo(d, now);
        const appExpiresAt = (curApp.active ? curApp.expiresAt : now) + span;
        upd.appAccess = { plan: p.plan, expiresAt: appExpiresAt };
        upd.appAccessHistory = arrayUnion({ plan: p.plan, price: 0, referenceCode: p.referenceCode, method: "practice-purchase", approvedAt: now, expiresAt: appExpiresAt, days });

        const patch = {
          pendingPurchases: remaining,
          triageStatus: "subscribed",
          subscriptions: { ...(d.subscriptions || {}), ...subsPatch },
          subscriptionExpiry: expPatch,
          appAccess: upd.appAccess,
        };
        tx.update(ref, upd);
        return patch;
      });
      if (res) patchUser(u.uid, res);
      else { alert("Already approved or no longer pending (ref " + p.referenceCode + "). Nothing was changed."); await loadUsers(); }
    } catch (err) {
      console.warn("approvePractice failed:", err);
      alert("Something went wrong. Please try again:\n" + (err?.message || err));
    } finally {
      setBusyKey(null);
    }
  };

  const rejectPractice = async (u, p) => {
    if (!window.confirm("Remove this pending request (ref " + p.referenceCode + ")?")) return;
    await txn(u.uid + ":pp:" + p.referenceCode, u, (d) => {
      const list = d.pendingPurchases || [];
      if (!list.some((x) => x.referenceCode === p.referenceCode)) return null;
      const remaining = list.filter((x) => x.referenceCode !== p.referenceCode);
      return { write: { pendingPurchases: remaining }, patch: { pendingPurchases: remaining } };
    });
  };

  // ── App Access (buwanang plan) ──────────────────────────────────────
  // Kapag may active pa, dinadagdag sa dulo ng natitirang oras (hindi nasasayang).
  const grantAccess = async (u, plan, pendingItem) => {
    const now = serverNow();
    await txn(u.uid + ":acc", u, (d) => {
      if (pendingItem && !(d.pendingAccess || []).some((x) => x.referenceCode === pendingItem.referenceCode)) return null;
      const cur = getAppAccessInfo(d, now);
      const expiresAt = (cur.active ? cur.expiresAt : now);
      const base = new Date(expiresAt);
      base.setMonth(base.getMonth() + plan.months);
      const newExpiresAt = base.getTime();
      const appAccess = { plan: plan.id, expiresAt: newExpiresAt };
      const write = {
        appAccess,
        appAccessHistory: arrayUnion({ plan: plan.id, price: plan.price, referenceCode: pendingItem ? pendingItem.referenceCode : "MANUAL", method: pendingItem ? pendingItem.method : "manual", approvedAt: now, expiresAt: newExpiresAt }),
      };
      const patch = { appAccess };
      if (pendingItem) {
        const remaining = (d.pendingAccess || []).filter((x) => x.referenceCode !== pendingItem.referenceCode);
        write.pendingAccess = remaining;
        patch.pendingAccess = remaining;
      }
      return { write, patch };
    });
  };

  const approveAccess = async (u, p) => {
    const months = LEGACY_ACCESS_MONTHS[p.plan];
    if (!months) { alert("Unknown plan: " + p.plan); return; }
    const plan = { id: p.plan, months, price: Number(p.price) || 0 };
    if (!window.confirm("Approve " + months + " month(s) (₱" + plan.price + ") for " + (u.fullName || u.email) + "?")) return;
    await grantAccess(u, plan, p);
  };

  // Typeable manual grant: admin types any whole number of months.
  const manualGrant = async (u, months) => {
    if (!window.confirm("Give " + (u.fullName || u.email) + " " + months + " month(s) of App Access?")) return;
    await grantAccess(u, { id: "M" + months, months, price: 0 }, null);
  };

  const doManualGrant = (u) => {
    const raw = (monthsInput[u.uid] ?? "").trim();
    const months = Math.floor(Number(raw));
    if (!raw || !Number.isFinite(months) || months <= 0) {
      alert("Type a whole number of months (1 or more) first.");
      return;
    }
    manualGrant(u, months);
  };

  // Restart: resets App Access + all All-Access subjects to EXACTLY 30 days from
  // now, replacing any remaining time (does not stack). Legacy lifetime subjects
  // are left untouched.
  const restartAccess = async (u) => {
    if (!window.confirm("Restart " + (u.fullName || u.email) + " to a fresh " + PROMO_PLAN.days + " days? Any remaining time will be replaced, not added to.")) return;
    await txn(u.uid + ":acc", u, (d) => {
      const now = serverNow();
      const expiresAt = now + PROMO_PLAN.days * DAY_MS;
      const subsPatch = {};
      const expPatch = { ...(d.subscriptionExpiry || {}) };
      const write = {
        appAccess: { plan: PROMO_PLAN.id, expiresAt },
        appAccessHistory: arrayUnion({ plan: PROMO_PLAN.id, price: 0, referenceCode: "MANUAL-RESTART", method: "manual-restart", approvedAt: now, expiresAt, days: PROMO_PLAN.days }),
      };
      PROMO_PLAN.subjects.forEach((code) => {
        const info = getSubjectInfo(d, code, now);
        if (info.lifetime) return;
        write["subscriptions." + code] = true;
        write["subscriptionExpiry." + code] = expiresAt;
        subsPatch[code] = true;
        expPatch[code] = expiresAt;
      });
      const patch = {
        appAccess: write.appAccess,
        subscriptions: { ...(d.subscriptions || {}), ...subsPatch },
        subscriptionExpiry: expPatch,
      };
      return { write, patch };
    });
  };

  const removeAccess = async (u) => {
    if (!window.confirm("Remove App Access for " + (u.fullName || u.email) + "?")) return;
    await run(u.uid + ":acc", u, { appAccess: deleteField() }, { appAccess: undefined });
  };

  // Bulk restart: every currently-paid (active App Access) user, one click.
  // Same rule as the per-user Restart: exactly PROMO_PLAN.days from now,
  // REPLACES remaining time (does not stack), never touches admins or
  // legacy lifetime subjects. Uses batched writes (not transactions) since
  // this can touch many docs at once; each user's own race window is small
  // because we reload fresh data right before computing who is eligible.
  const restartAllPaid = async () => {
    if (bulkBusy || busyKey) return;
    setBulkBusy(true);
    try {
      const fresh = await loadUsers();
      const now = serverNow();
      const expiresAt = now + PROMO_PLAN.days * DAY_MS;
      const eligible = fresh.filter((u) => !u.isAdmin && getAppAccessInfo(u, now).active);

      if (eligible.length === 0) {
        alert("Walang currently-paid user na ire-restart.");
        return;
      }
      if (!window.confirm(
        "Restart " + eligible.length + " paid user(s) to exactly " + PROMO_PLAN.days + " days from now?\n\n" +
        "Papalitan ang natitirang oras nila (hindi idadagdag). Legacy lifetime subjects ay hindi magagalaw. " +
        "Trial-only, expired, at admin accounts ay hindi kasama."
      )) return;

      const CHUNK = 450; // margin under Firestore's 500-write batch limit
      const patches = {};
      for (let i = 0; i < eligible.length; i += CHUNK) {
        const slice = eligible.slice(i, i + CHUNK);
        const batch = writeBatch(db);
        slice.forEach((u) => {
          const write = {
            appAccess: { plan: PROMO_PLAN.id, expiresAt },
            appAccessHistory: arrayUnion({ plan: PROMO_PLAN.id, price: 0, referenceCode: "BULK-RESTART", method: "manual-restart", approvedAt: now, expiresAt, days: PROMO_PLAN.days }),
          };
          const subsPatch = {};
          const expPatch = { ...(u.subscriptionExpiry || {}) };
          PROMO_PLAN.subjects.forEach((code) => {
            const info = getSubjectInfo(u, code, now);
            if (info.lifetime) return;
            write["subscriptions." + code] = true;
            write["subscriptionExpiry." + code] = expiresAt;
            subsPatch[code] = true;
            expPatch[code] = expiresAt;
          });
          batch.update(doc(db, "users", u.uid), write);
          patches[u.uid] = {
            appAccess: write.appAccess,
            subscriptions: { ...(u.subscriptions || {}), ...subsPatch },
            subscriptionExpiry: expPatch,
          };
        });
        await batch.commit();
      }

      setUsers((prev) => prev.map((u) => (patches[u.uid] ? { ...u, ...patches[u.uid] } : u)));
      alert("✅ Na-restart ang " + eligible.length + " paid user(s) sa " + PROMO_PLAN.days + " days.");
    } catch (err) {
      console.warn("restartAllPaid failed:", err);
      alert("May problema: " + (err?.message || err));
    } finally {
      setBulkBusy(false);
    }
  };

  const rejectAccess = async (u, p) => {
    if (!window.confirm("Remove this pending request (ref " + p.referenceCode + ")?")) return;
    await txn(u.uid + ":acc:" + p.referenceCode, u, (d) => {
      const list = d.pendingAccess || [];
      if (!list.some((x) => x.referenceCode === p.referenceCode)) return null;
      const remaining = list.filter((x) => x.referenceCode !== p.referenceCode);
      return { write: { pendingAccess: remaining }, patch: { pendingAccess: remaining } };
    });
  };

  // ── Trial CRUD ──────────────────────────────────────────────────────
  // Laging nire-reset ang startedAt sa "ngayon" at inaayos ang `days` para
  // tama ang natitirang oras. Oras ng server (serverNow), hindi ng phone.
  const writeTrial = (u, days) => {
    const startedAt = serverNow();
    return run(u.uid + ":trial", u, { trial: { startedAt: Timestamp.fromMillis(startedAt), days } }, { trial: { startedAt, days } });
  };

  const grantTrial = (u) => {
    if (!window.confirm("Restart the " + TRIAL_DAYS + "-day trial for " + (u.fullName || u.email) + " from now?")) return;
    return writeTrial(u, TRIAL_DAYS);
  };

  const extendTrial = (u, extraDays) => {
    const left = getTrialInfo(u).msLeft / DAY_MS;
    return writeTrial(u, left + extraDays);
  };

  const endTrial = (u) => {
    if (!window.confirm("End the trial for " + (u.fullName || u.email) + " now?")) return;
    return writeTrial(u, 0);
  };

  // ── Derived lists ───────────────────────────────────────────────────
  // All pending payments (promo purchases + any leftover legacy App Access
  // requests) in one combined list — there is only one bundle now.
  const pendingRows = useMemo(() => {
    const rows = [];
    filtered.forEach((u) => {
      (u.pendingPurchases || []).forEach((p) => rows.push({ u, p, kind: "practice" }));
      (u.pendingAccess || []).forEach((p) => rows.push({ u, p, kind: "access" }));
    });
    return rows.sort((a, b) => (a.p.requestedAt || 0) - (b.p.requestedAt || 0));
  }, [filtered]);

  const trialRows = useMemo(() => {
    return filtered.filter((u) => {
      const k = accessKey(u);
      if (trialFilter === "all") return true;
      if (trialFilter === "trial") return k === "trial";
      if (trialFilter === "expired") return k === "expired";
      if (trialFilter === "none") return k === "none";
      if (trialFilter === "paid") return k === "paid" || k === "member" || k === "admin";
      return true;
    });
  }, [filtered, trialFilter, users]);

  const rawPendingCount = (users || []).reduce((n, u) => n + (u.pendingPurchases || []).length + (u.pendingAccess || []).length, 0);
  const paidCount = useMemo(() => (users || []).filter((u) => !u.isAdmin && getAppAccessInfo(u).active).length, [users]);

  // Users whose App Access or any subject ends within 7 days.
  // Computed from the users already loaded, so it costs no extra Firestore reads.
  const expiringRows = useMemo(() => {
    const now = serverNow();
    const rows = [];
    filtered.forEach((u) => {
      if (u.isAdmin) return;
      const items = [];
      const app = getAppAccessInfo(u, now);
      if (app.active && app.msLeft <= 7 * DAY_MS) items.push({ label: "App Access", endsAt: app.expiresAt });
      SUBJECT_CODES.forEach((c) => {
        const s = getSubjectInfo(u, c, now);
        if (s.active && !s.lifetime && s.msLeft <= 7 * DAY_MS) items.push({ label: c, endsAt: s.expiresAt });
      });
      if (items.length) rows.push({ u, items, soonest: Math.min(...items.map((i) => i.endsAt)) });
    });
    return rows.sort((a, b) => a.soonest - b.soonest);
  }, [filtered, users]);

  const copyReminder = async (u, items) => {
    const first = (u.fullName || "there").split(" ")[0];
    const parts = items.map((i) => i.label + " (" + formatDateShort(i.endsAt) + ")").join(", ");
    const text = "Hi " + first + "! Your CuBLE access is ending soon: " + parts + ". You can renew anytime from your Profile. If you renew early, your remaining days are kept. Thank you!";
    try {
      await navigator.clipboard.writeText(text);
      alert("Reminder copied. Paste it into Messenger or SMS.");
    } catch (_) {
      window.prompt("Copy this message:", text);
    }
  };

  const TABS = [
    { id: "overview", label: "📊 Overview" },
    { id: "users", label: "👥 Users" },
    { id: "pending", label: "💳 Pending", count: rawPendingCount },
    { id: "expiring", label: "⏳ Expiring", count: expiringRows.length },
    { id: "trial", label: "🎁 Trial" },
  ];

  const btn = "min-h-[34px] rounded-full px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ";
  const btnGhost = btn + "border border-slate-200 text-slate-600 active:bg-slate-100 dark:border-slate-600 dark:text-slate-300 dark:active:bg-slate-700";
  const btnGreen = btn + "bg-emerald-600 text-white active:bg-emerald-700";
  const btnRed = btn + "border border-red-200 text-red-600 active:bg-red-50 dark:border-red-800 dark:text-red-400";
  const inputCls = "w-16 rounded-lg border border-slate-200 px-2 py-1.5 text-center text-xs font-semibold dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100";

  const PendingCard = ({ u, p, onApprove, onReject, approveLabel }) => {
    const wait = waitInfo(p.requestedAt);
    const app = getAppAccessInfo(u, serverNow());
    const nPending = (u.pendingPurchases || []).length + (u.pendingAccess || []).length;
    const planDef = getPlanById(p.plan);
    const mismatch = !!planDef && p.price !== planDef.price;
    const copyRef = async () => {
      try {
        await navigator.clipboard.writeText(p.referenceCode);
        setCopiedRef(p.referenceCode);
        setTimeout(() => setCopiedRef(""), 1200);
      } catch (_) {
        window.prompt("Copy this:", p.referenceCode);
      }
    };
    const warn = "rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700 dark:bg-red-900/30 dark:text-red-300";
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/20">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate font-semibold text-navy-900 dark:text-slate-100">{u.fullName || "(no name)"}</p>
            <p className="truncate text-xs text-slate-400">{u.email}</p>
          </div>
          {wait && <span className={"flex-shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold " + wait.cls}>⏱ {wait.label}</span>}
        </div>
        <p className="mt-2 text-sm font-semibold text-navy-900 dark:text-amber-300">
          {ALL_PLAN_LABELS[p.plan] || p.plan} · ₱{p.price} · {METHOD_LABELS[p.method] || p.method}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
          <span>Ref: <span className="font-semibold">{p.referenceCode}</span></span>
          <button onClick={copyRef} className="rounded-full border border-slate-300 px-2 py-0.5 text-[11px] font-semibold text-slate-600 active:bg-slate-100 dark:border-slate-600 dark:text-slate-300">{copiedRef === p.referenceCode ? "Copied ✓" : "Copy"}</button>
          <span>· {formatDateTime(p.requestedAt)}</span>
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {mismatch && <span className={warn}>⚠️ Paid ₱{p.price} · plan is ₱{planDef.price}</span>}
          {nPending > 1 && <span className={warn}>⚠️ {nPending} pending requests (possible double payment)</span>}
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-700 dark:text-slate-300">
            {app.active ? "Active until " + formatDateShort(app.expiresAt) + " · renewal adds days" : "No active access"}
          </span>
        </div>
        <div className="mt-3 flex gap-2">
          <button onClick={onApprove} disabled={!!busyKey} className={btnGreen}>{approveLabel}</button>
          <button onClick={onReject} disabled={!!busyKey} className={btnRed}>✕ Reject</button>
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-10">
      <div>
        <h1 className="text-2xl font-bold text-navy-900 dark:text-slate-50">👑 Admin Panel</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          All Access plans ({PLANS.map((pl) => "₱" + pl.price + "/" + pl.days + "d").join(" · ")}) — grant months, restart to {PROMO_PLAN.days} days, or approve pending payments below.
        </p>
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => { setTab(t.id); if (t.id === "pending" && Date.now() - lastLoad.current > 60000) loadUsers(); }}
            className={"flex-shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors " + (tab === t.id ? "border-navy-900 bg-navy-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-navy-900" : "border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300")}
          >
            {t.label}
            {t.count > 0 && <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">{t.count}</span>}
          </button>
        ))}
      </div>

      <div className="flex gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, email or ref code..."
          className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
        />
        <button
          onClick={loadUsers}
          className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-500 active:bg-slate-100 dark:border-slate-600 dark:text-slate-300 dark:active:bg-slate-700"
          aria-label="Refresh"
        >
          ⟳
        </button>
      </div>

      {users === null && <p className="py-8 text-center text-slate-400">Loading users...</p>}

      {tab === "overview" && users !== null && !error && <AdminOverview users={users} />}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">
          <p className="font-bold">⚠️ Unable to load users</p>
          <p className="text-sm">{error}</p>
        </div>
      )}

      {/* ───────────── USERS ───────────── */}
      {tab === "users" && users !== null && !error && (
        <div className="space-y-3">
          <div className="rounded-xl border-2 border-gold-400 bg-gold-50 p-3 dark:border-gold-600 dark:bg-slate-800/60">
            <p className="text-sm font-semibold text-navy-900 dark:text-slate-100">🔁 Restart ALL paid users</p>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
              One click: resets App Access + All Access subjects of every currently-paid user to exactly {PROMO_PLAN.days} days from now. Replaces remaining time (hindi idinadagdag). Hindi kasama ang trial-only, expired, o admin accounts. Lifetime subjects untouched. Hindi apektado ng search box sa itaas.
            </p>
            <button onClick={restartAllPaid} disabled={bulkBusy || !!busyKey} className={btnGreen + " mt-2"}>
              {bulkBusy ? "Restarting…" : "↺ Restart " + PROMO_PLAN.days + "d for all paid (" + paidCount + ")"}
            </button>
          </div>

          {filtered.length === 0 && <p className="py-8 text-center text-slate-400">No users found.</p>}
          {filtered.map((u) => {
            const triage = defaultTriage(u);
            const t = TRIAGE[triage] || TRIAGE.none;
            const app = getAppAccessInfo(u);
            const busy = busyKey === u.uid + ":acc" || bulkBusy;
            return (
              <div key={u.uid} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-navy-900 dark:text-slate-100">{u.fullName || "(no name)"}</p>
                    <p className="truncate text-xs text-slate-400">{u.email}</p>
                  </div>
                  <span className={"flex flex-shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold " + t.chip}>
                    <span className={"h-2 w-2 rounded-full " + t.dot} aria-hidden />
                    {t.label}
                  </span>
                </div>

                <div className="mt-3 flex gap-1.5">
                  {Object.entries(TRIAGE).map(([status, cfg]) => (
                    <button
                      key={status}
                      onClick={() => setTriage(u, status)}
                      disabled={busyKey === u.uid + ":triage"}
                      className={"flex-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 " + (triage === status ? cfg.chip + " bg-slate-50 dark:bg-slate-900/40" : "border-slate-200 text-slate-400 dark:border-slate-700")}
                    >
                      {cfg.label}
                    </button>
                  ))}
                </div>

                <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-700">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">All Access</p>
                    <StateChip u={u} />
                  </div>
                  {app.exists && (
                    <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
                      {app.active ? "Until " : "Ended on "}{formatDateShort(app.expiresAt)}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="number"
                      min="1"
                      inputMode="numeric"
                      value={monthsInput[u.uid] ?? ""}
                      onChange={(e) => setMonthsInput((prev) => ({ ...prev, [u.uid]: e.target.value }))}
                      placeholder="mo"
                      aria-label="Months to grant"
                      className={inputCls}
                    />
                    <button onClick={() => doManualGrant(u)} disabled={busy} className={btnGhost}>＋ Grant</button>
                    <button onClick={() => restartAccess(u)} disabled={busy} className={btnGreen}>↺ Restart {PROMO_PLAN.days}d</button>
                    {app.exists && <button onClick={() => removeAccess(u)} disabled={busy} className={btnRed}>Remove</button>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ───────────── PENDING ───────────── */}
      {tab === "pending" && users !== null && !error && (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-navy-900 dark:text-slate-100">⏳ Pending approvals ({pendingRows.length}){pendingRows.length > 0 && waitInfo(pendingRows[0].p.requestedAt) ? " · oldest waiting " + waitInfo(pendingRows[0].p.requestedAt).label : ""}</p>
          {pendingRows.length === 0 && <p className="py-8 text-center text-slate-400">No pending payments. 🎉</p>}
          {pendingRows.map(({ u, p, kind }) => {
            if (kind === "access") {
              const months = LEGACY_ACCESS_MONTHS[p.plan];
              return (
                <PendingCard
                  key={u.uid + p.referenceCode}
                  u={u}
                  p={p}
                  approveLabel={"✅ Approve " + (months ? months + " mo" : "")}
                  onApprove={() => approveAccess(u, p)}
                  onReject={() => rejectAccess(u, p)}
                />
              );
            }
            return (
              <PendingCard
                key={u.uid + p.referenceCode}
                u={u}
                p={p}
                approveLabel="✅ Approve"
                onApprove={() => approvePractice(u, p)}
                onReject={() => rejectPractice(u, p)}
              />
            );
          })}
        </div>
      )}

      {/* ───────────── TRIAL CRUD ───────────── */}
      {tab === "trial" && users !== null && !error && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {[["all", "All"], ["trial", "On trial"], ["expired", "Expired"], ["none", "No trial yet"], ["paid", "Paid/Member"]].map(([id, label]) => (
              <button key={id} onClick={() => setTrialFilter(id)} className={"rounded-full border px-3 py-1 text-xs font-semibold " + (trialFilter === id ? "border-navy-900 bg-navy-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-navy-900" : "border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400")}>
                {label}
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-400">{trialRows.length} user(s)</p>

          {trialRows.map((u) => {
            const tr = getTrialInfo(u);
            return (
              <div key={u.uid} className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-800">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-navy-900 dark:text-slate-100">{u.fullName || "(no name)"}</p>
                    <p className="truncate text-xs text-slate-400">{u.email}</p>
                  </div>
                  <StateChip u={u} />
                </div>
                {tr.exists && (
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    {tr.active ? "Trial until " : "Trial ended on "}{formatDateTime(tr.endsAt)}
                  </p>
                )}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button onClick={() => grantTrial(u)} disabled={busyKey === u.uid + ":trial"} className={btnGreen}>{tr.exists ? "↺ Restart " + TRIAL_DAYS + "d" : "＋ Grant " + TRIAL_DAYS + "d"}</button>
                  <button onClick={() => extendTrial(u, 1)} disabled={busyKey === u.uid + ":trial"} className={btnGhost}>+1 day</button>
                  <button onClick={() => extendTrial(u, 3)} disabled={busyKey === u.uid + ":trial"} className={btnGhost}>+3 days</button>
                  {tr.exists && tr.active && <button onClick={() => endTrial(u)} disabled={busyKey === u.uid + ":trial"} className={btnRed}>End</button>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ───────────── EXPIRING SOON ───────────── */}
      {tab === "expiring" && users !== null && !error && (
        <div className="space-y-3">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            App Access or subjects ending within 7 days. Tap “Copy reminder” and paste it into Messenger or SMS.
          </p>
          {expiringRows.length === 0 && <p className="py-8 text-center text-slate-400">Nobody is expiring in the next 7 days. 🎉</p>}
          {expiringRows.map(({ u, items }) => (
            <div key={u.uid} className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-800">
              <p className="truncate text-sm font-semibold text-navy-900 dark:text-slate-100">{u.fullName || "(no name)"}</p>
              <p className="truncate text-xs text-slate-400">{u.email}</p>
              <ul className="mt-2 space-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                {items.map((i) => (
                  <li key={i.label}>{i.label} · ends {formatDateShort(i.endsAt)} ({formatTimeLeft(i.endsAt - serverNow())} left)</li>
                ))}
              </ul>
              <button onClick={() => copyReminder(u, items)} className={btnGreen + " mt-2"}>📋 Copy reminder</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
```

## File: ./frontend/src/pages/AdminOverview.jsx
```
import { useMemo, useState } from "react";
import { SUBJECT_LABELS } from "../payments";
import { getAccess, serverNow, toMs, DAY_MS, getSubjectInfo } from "../access";

// Admin Overview — read-only dashboard. Walang bagong Firestore read/write:
// kino-compute lang mula sa `users` array na na-load na ng AdminPanel.
// Share mode = para sa screenshot (FB post). Naka-mask ang email, nakatago
// ang pending payments, at (optional) ang revenue.

const APP_NAME = "CuBLE";
const SUBJECT_CODES = ["CL", "TL", "CDP", "PC", "TCP"];
const CHART_DAYS = 14;

const STATUS_ROWS = [
  { key: "paid", label: "Paid access", light: "bg-gold-500", dark: "dark:bg-gold-400" },
  { key: "trial", label: "On free trial", light: "bg-navy-700", dark: "dark:bg-sky-400" },
  { key: "expired", label: "Trial or access ended", light: "bg-slate-400", dark: "dark:bg-slate-500" },
  { key: "none", label: "No trial yet", light: "bg-slate-300", dark: "dark:bg-slate-600" },
];

// os****68@gmail.com — unang 2 + huling 2 ng pangalan sa email, kita ang domain.
export function maskEmail(email) {
  if (!email || email.indexOf("@") < 1) return email || "";
  const at = email.lastIndexOf("@");
  const local = email.slice(0, at);
  const domain = email.slice(at);
  if (local.length <= 4) return local.slice(0, 1) + "****" + domain;
  return local.slice(0, 2) + "****" + local.slice(-2) + domain;
}

function accessKey(u) {
  const a = getAccess(u);
  if (a.state === "expired" && !a.trial.exists) return "none";
  return a.state;
}

function dayKey(d) {
  return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
}

function shortDate(ms) {
  try {
    return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  } catch (_) {
    return "";
  }
}

function ago(ms, now) {
  if (!ms) return "never";
  const m = Math.floor((now - ms) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return m + "m ago";
  const h = Math.floor(m / 60);
  if (h < 24) return h + "h ago";
  return Math.floor(h / 24) + "d ago";
}

const CHIP_SLATE = "bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300";
const CHIP_PAID = "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300";
const STATUS_CHIP = {
  paid: ["Paid", CHIP_PAID],
  member: ["Paid", CHIP_PAID],
  trial: ["Trial", "bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300"],
  expired: ["Ended", CHIP_SLATE],
  none: ["No trial", CHIP_SLATE],
};

const NEW_FILTERS = [["24h", "24 hrs", 1], ["7d", "7 days", 7], ["30d", "30 days", 30], ["all", "All", null]];

function compute(users) {
  const now = serverNow();
  const members = users.filter((u) => !u.isAdmin);

  const days = [];
  const dayIndex = {};
  for (let i = CHART_DAYS - 1; i >= 0; i--) {
    const d = new Date(now - i * DAY_MS);
    dayIndex[dayKey(d)] = days.length;
    days.push({ ms: d.getTime(), count: 0 });
  }

  const status = { paid: 0, trial: 0, expired: 0, none: 0 };
  const subjects = {};
  SUBJECT_CODES.forEach((c) => { subjects[c] = 0; });

  let active7 = 0, new7 = 0, new30 = 0, revenue = 0, payers = 0;

  members.forEach((u) => {
    const seen = toMs(u.lastSeenAt);
    if (seen && now - seen <= 7 * DAY_MS) active7++;

    const created = toMs(u.createdAt);
    if (created) {
      const age = now - created;
      if (age <= 7 * DAY_MS) new7++;
      if (age <= 30 * DAY_MS) new30++;
      const k = dayKey(new Date(created));
      if (k in dayIndex) days[dayIndex[k]].count++;
    }

    const key = accessKey(u);
    if (key === "paid" || key === "member") status.paid++;
    else if (key === "trial") status.trial++;
    else if (key === "expired") status.expired++;
    else status.none++;

    // Count only ACTIVE subjects (expired ones no longer count as subscribed).
    SUBJECT_CODES.forEach((c) => { if (getSubjectInfo(u, c, now).active) subjects[c]++; });

    // Revenue: bayad lang (price > 0). Hindi kasama ang manual grant / migration.
    let spent = 0;
    [].concat(u.paymentHistory || [], u.appAccessHistory || []).forEach((h) => {
      const p = Number(h && h.price) || 0;
      if (p > 0 && h.method !== "manual") spent += p;
    });
    if (spent > 0) { revenue += spent; payers++; }
  });

  // Lahat ng user (pinakabago muna). Ang walang createdAt ay nasa dulo.
  const all = members
    .map((u) => ({ u, created: toMs(u.createdAt), seen: toMs(u.lastSeenAt), key: accessKey(u) }))
    .sort((a, b) => (b.created || 0) - (a.created || 0));
  const recent = all.filter((r) => r.created).slice(0, 5);

  const pendingPractice = users.reduce((n, u) => n + (u.pendingPurchases || []).length, 0);
  const pendingAccess = users.reduce((n, u) => n + (u.pendingAccess || []).length, 0);

  return {
    now, total: members.length, active7, new7, new30, status, subjects,
    days, revenue, payers, recent, all, pendingPractice, pendingAccess,
  };
}

function Bar({ label, sub, value, max, barClass, trackClass, labelClass }) {
  const pct = max > 0 && value > 0 ? Math.max(3, Math.round((value / max) * 100)) : 0;
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
        <span className={"min-w-0 truncate " + labelClass}>
          {label}
          {sub && <span className="ml-1.5 text-xs opacity-60">{sub}</span>}
        </span>
        <span className="flex-shrink-0 font-semibold tabular-nums">{value}</span>
      </div>
      <div className={"h-2.5 w-full overflow-hidden rounded-full " + trackClass}>
        <div className={"h-full rounded-full " + barClass} style={{ width: pct + "%" }} />
      </div>
    </div>
  );
}

export default function AdminOverview({ users }) {
  const [share, setShare] = useState(false);
  const [showRevenue, setShowRevenue] = useState(false);
  const [newFilter, setNewFilter] = useState("7d");
  const [shown, setShown] = useState(20);
  const s = useMemo(() => compute(users), [users]);
  const inRange = (r, d) => d == null || (r.created && s.now - r.created <= d * DAY_MS);
  const newCounts = Object.fromEntries(NEW_FILTERS.map(([id, , d]) => [id, s.all.filter((r) => inRange(r, d)).length]));
  const newList = s.all.filter((r) => inRange(r, NEW_FILTERS.find((f) => f[0] === newFilter)[2]));

  // Sa share mode, light theme lang (malinis sa screenshot kahit dark ang app).
  const t = (light, dark) => (share ? light : light + " " + dark);

  const revenueVisible = !share || showRevenue;
  const maxStatus = Math.max(1, ...Object.values(s.status));
  const maxSubject = Math.max(1, ...Object.values(s.subjects));
  const maxDay = Math.max(1, ...s.days.map((d) => d.count));
  const payRate = s.total > 0 ? Math.round((s.payers / s.total) * 100) : 0;

  const track = t("bg-slate-100", "dark:bg-slate-700");
  const labelCls = t("text-slate-700", "dark:text-slate-300");
  const barNavy = t("bg-navy-700", "dark:bg-sky-400");
  const muted = t("text-slate-500", "dark:text-slate-400");
  const asOf = new Date(s.now).toLocaleString(undefined, {
    month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
  });

  const switchBtn = (on) =>
    "relative h-6 w-11 flex-shrink-0 rounded-full transition-colors " +
    (on ? "bg-emerald-600" : "bg-slate-300 dark:bg-slate-600");
  const switchKnob = (on) =>
    "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all " + (on ? "left-[22px]" : "left-0.5");

  return (
    <div className="space-y-3">
      {/* Controls (labas ng card — hindi kasama sa screenshot) */}
      <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-800">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-navy-900 dark:text-slate-100">Share mode</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {share
                ? "Emails are masked and pending items are hidden. Screenshot the card below."
                : "Off: full names, emails, and pending items are visible (for you only)."}
            </p>
          </div>
          <button onClick={() => setShare(!share)} className={switchBtn(share)} role="switch" aria-checked={share} aria-label="Share mode">
            <span className={switchKnob(share)} />
          </button>
        </div>
        {share && (
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-2 dark:border-slate-700">
            <p className="text-sm text-slate-600 dark:text-slate-300">Show revenue</p>
            <button onClick={() => setShowRevenue(!showRevenue)} className={switchBtn(showRevenue)} role="switch" aria-checked={showRevenue} aria-label="Show revenue">
              <span className={switchKnob(showRevenue)} />
            </button>
          </div>
        )}
      </div>

      {/* Report card (ito ang i-screenshot) */}
      <div className={"overflow-hidden rounded-2xl border " + t("border-slate-200 bg-white text-slate-900", "dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100")}>
        <div className="h-1.5 bg-gold-500" />
        <div className="space-y-6 p-5">
          <div>
            <h2 className={"font-serif text-xl font-bold " + t("text-navy-900", "dark:text-slate-50")}>{APP_NAME} user overview</h2>
            <p className={"text-xs " + muted}>As of {asOf}</p>
          </div>

          {/* Headline numbers */}
          <div className="grid grid-cols-2 gap-x-4 gap-y-5">
            {[
              ["Total users", s.total],
              ["Active in 7 days", s.active7],
              ["New this week", s.new7],
              ["New in 30 days", s.new30],
            ].map(([label, value]) => (
              <div key={label}>
                <p className={"font-serif text-3xl font-bold tabular-nums " + t("text-navy-900", "dark:text-slate-50")}>{value}</p>
                <p className={"text-sm " + muted}>{label}</p>
              </div>
            ))}
          </div>

          {/* Access status */}
          <div className="space-y-3">
            <p className={"text-sm font-semibold " + t("text-navy-900", "dark:text-slate-100")}>Access status</p>
            {STATUS_ROWS.map((r) => (
              <Bar
                key={r.key}
                label={r.label}
                value={s.status[r.key]}
                max={maxStatus}
                barClass={t(r.light, r.dark)}
                trackClass={track}
                labelClass={labelCls}
              />
            ))}
          </div>

          {/* Subscribers per subject */}
          <div className="space-y-3">
            <p className={"text-sm font-semibold " + t("text-navy-900", "dark:text-slate-100")}>Practice subscribers per subject</p>
            {SUBJECT_CODES.map((code) => {
              return (
                <Bar
                  key={code}
                  label={code}
                  sub={SUBJECT_LABELS[code] || ""}
                  value={s.subjects[code]}
                  max={maxSubject}
                  barClass={barNavy}
                  trackClass={track}
                  labelClass={labelCls + " font-medium"}
                />
              );
            })}
          </div>

          {/* Sign-ups growth */}
          <div>
            <p className={"mb-3 text-sm font-semibold " + t("text-navy-900", "dark:text-slate-100")}>New sign-ups, last {CHART_DAYS} days</p>
            <div className="flex h-24 items-end gap-1">
              {s.days.map((d) => (
                <div key={d.ms} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-0.5">
                  {d.count > 0 && <span className={"text-[10px] font-semibold tabular-nums " + muted}>{d.count}</span>}
                  <div
                    className={"w-full rounded-t " + (d.count > 0 ? barNavy : t("bg-slate-200", "dark:bg-slate-700"))}
                    style={{ height: d.count > 0 ? Math.max(6, Math.round((d.count / maxDay) * 100)) + "%" : "3px" }}
                  />
                </div>
              ))}
            </div>
            <div className={"mt-1.5 flex justify-between text-[11px] " + muted}>
              <span>{shortDate(s.days[0].ms)}</span>
              <span>{shortDate(s.days[s.days.length - 1].ms)}</span>
            </div>
          </div>

          {/* Revenue (optional sa share mode) */}
          {revenueVisible && (
            <div className={"rounded-xl border p-4 " + t("border-gold-100 bg-gold-50", "dark:border-slate-700 dark:bg-slate-800")}>
              <p className={"text-sm " + muted}>Estimated revenue</p>
              <p className={"font-serif text-3xl font-bold tabular-nums " + t("text-navy-900", "dark:text-slate-50")}>
                ₱{s.revenue.toLocaleString()}
              </p>
              <p className={"mt-1 text-xs " + muted}>
                {s.payers} paying user{s.payers === 1 ? "" : "s"} · {payRate}% of all users
              </p>
            </div>
          )}

          {/* New users: lahat ng user, may filter (hindi lalabas sa share mode) */}
          {!share && (
            <div>
              <p className="mb-2 text-sm font-semibold text-navy-900 dark:text-slate-100">New users</p>
              <div className="mb-2 flex flex-wrap gap-1.5">
                {NEW_FILTERS.map(([id, label]) => (
                  <button
                    key={id}
                    onClick={() => { setNewFilter(id); setShown(20); }}
                    className={"rounded-full border px-3 py-1 text-xs font-semibold " + (newFilter === id ? "border-navy-900 bg-navy-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-navy-900" : "border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400")}
                  >
                    {label} ({newCounts[id]})
                  </button>
                ))}
              </div>
              {newList.length === 0 && <p className="py-4 text-center text-sm text-slate-400">No users in this range.</p>}
              <ul className="divide-y divide-slate-100 dark:divide-slate-700">
                {newList.slice(0, shown).map(({ u, created, seen, key }) => {
                  const chip = STATUS_CHIP[key] || STATUS_CHIP.none;
                  return (
                    <li key={u.uid} className="flex items-center justify-between gap-3 py-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{u.fullName || "(no name)"}</p>
                        <p className="truncate text-xs text-slate-500 dark:text-slate-400">{u.email}</p>
                        <p className="text-[11px] text-slate-400">{created ? "Joined " + shortDate(created) : "Joined: unknown"} · seen {ago(seen, s.now)}</p>
                      </div>
                      <span className={"flex-shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold " + chip[1]}>{chip[0]}</span>
                    </li>
                  );
                })}
              </ul>
              {newList.length > shown && (
                <button onClick={() => setShown(shown + 20)} className="mt-2 w-full rounded-xl border border-slate-200 py-2 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300">
                  Show more ({newList.length - shown} left)
                </button>
              )}
            </div>
          )}

          {/* Recent sign-ups (compact, para sa share mode / screenshot) */}
          {share && s.recent.length > 0 && (
            <div>
              <p className={"mb-2 text-sm font-semibold " + t("text-navy-900", "dark:text-slate-100")}>Recent sign-ups</p>
              <ul className={"divide-y " + t("divide-slate-100", "dark:divide-slate-700")}>
                {s.recent.map(({ u, created }) => (
                  <li key={u.uid} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{u.fullName || "(no name)"}</p>
                      <p className={"truncate text-xs " + muted}>{share ? maskEmail(u.email) : u.email}</p>
                    </div>
                    <span className={"flex-shrink-0 text-xs " + muted}>{shortDate(created)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Pending — admin lang, hindi lalabas sa share mode */}
          {!share && (s.pendingPractice > 0 || s.pendingAccess > 0) && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-300">
              ⏳ Pending approvals: {s.pendingPractice} practice · {s.pendingAccess} access
            </div>
          )}

          <p className={"border-t pt-3 text-[11px] " + t("border-slate-100 text-slate-400", "dark:border-slate-700 dark:text-slate-500")}>
            Counts come from the app's actual user records. Admin accounts are excluded.
          </p>
        </div>
      </div>
    </div>
  );
}
```

## File: ./frontend/src/pages/InstallView.jsx
```
import { useMemo, useState } from "react";
import { useInstallInfo, promptInstall, detectPlatform } from "../pwaInstall";
import { useUpdateAvailable, checkForUpdate, getRemoteId, applyUpdate } from "../updateCheck";

const card = "rounded-2xl border border-slate-200 bg-white p-4 shadow-card dark:border-slate-700 dark:bg-slate-800";
const h2 = "mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500";
const bigBtn = "flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 py-3 text-sm font-bold text-white active:bg-navy-800 disabled:opacity-50 dark:bg-navy-700";
const ghostBtn = "flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 active:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:active:bg-slate-700";
const ANDROID_APK_URL = "https://osiasnalaunan68-star.github.io/app-store/";

function Steps({ items }) {
  return (
    <ol className="space-y-2.5">
      {items.map((t, i) => (
        <li key={i} className="flex gap-3 text-sm text-slate-700 dark:text-slate-200">
          <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-navy-900 text-xs font-bold text-white dark:bg-navy-700">{i + 1}</span>
          <span className="pt-0.5">{t}</span>
        </li>
      ))}
    </ol>
  );
}

export default function InstallView() {
  const { canInstall, justInstalled, standalone } = useInstallInfo();
  const p = useMemo(() => detectPlatform(), []);
  const [dismissed, setDismissed] = useState(false);
  const [added, setAdded] = useState(false);
  const [upd, setUpd] = useState("");
  const updateAvailable = useUpdateAvailable();

  const doInstall = async () => {
    const r = await promptInstall();
    if (r === "dismissed") setDismissed(true);
  };

  const checkUpdate = async () => {
    setUpd("checking");
    try {
      const available = await checkForUpdate(true);
      if (!getRemoteId()) { setUpd("error"); return; }
      if (!available) { setUpd("latest"); return; }
      setUpd("reloading");
      setTimeout(() => applyUpdate(), 400);
    } catch (_) {
      setUpd("error");
    }
  };

  const done = justInstalled || added;

  let body;
  if (standalone) {
    body = (
      <section className={card}>
        <p className="text-lg font-bold text-emerald-600 dark:text-emerald-400">✅ You are using the installed app</p>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Nothing to install. It opens full screen straight from your Home Screen.</p>
      </section>
    );
  } else if (done) {
    body = (
      <section className={card + " text-center"}>
        <p className="text-4xl" aria-hidden>🎉</p>
        <p className="mt-2 text-xl font-bold text-emerald-600 dark:text-emerald-400">Done!</p>
        <p className="mt-2 text-sm text-slate-700 dark:text-slate-200">
          Check your <b>Home Screen</b>, find the app icon, and open it from there. It opens full screen, like a real app.
        </p>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Tapos na! Hanapin ang icon sa Home Screen mo at buksan doon. Puwede mo nang isara ang browser na ito.</p>
        {added && !justInstalled && (
          <button onClick={() => setAdded(false)} className="mt-4 text-xs text-slate-400 underline">I did not add it yet</button>
        )}
      </section>
    );
  } else if (p.inApp) {
    body = (
      <section className={card + " border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-950/20"}>
        <p className="font-bold text-amber-800 dark:text-amber-300">⚠️ Open this in your browser first</p>
        <p className="mt-1 text-sm text-slate-700 dark:text-slate-200">
          You are inside the Facebook / Messenger (or similar) built-in browser, which cannot install apps.
        </p>
        <div className="mt-3">
          <Steps items={[
            "Tap the ⋯ or ⋮ menu (top right or bottom right).",
            p.ios ? "Tap \"Open in Safari\"." : "Tap \"Open in Chrome\" (or \"Open in browser\").",
            "Come back to this Install tab and install from there.",
          ]} />
        </div>
      </section>
    );
  } else if (canInstall) {
    body = (
      <section className={card}>
        <h2 className={h2}>Install the app</h2>
        <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">One tap. It adds the app to your Home Screen and opens full screen, no browser bars.</p>
        <button onClick={doInstall} className={bigBtn}>📲 Install app</button>
        {dismissed && (
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">No problem. Tap the button again later, or use your browser menu (⋮) → "Install app".</p>
        )}
      </section>
    );
  } else if (p.ios) {
    body = (
      <section className={card}>
        <h2 className={h2}>Add to Home Screen (iPhone / iPad)</h2>
        <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">Apple does not allow one-tap install, so it takes 3 quick steps:</p>
        <Steps items={[
          p.browser === "safari"
            ? "Tap the Share button ⬆️ (the square with an arrow, at the bottom of Safari). On newer iPhones it may be inside the ••• menu."
            : "Tap the Share button ⬆️ (the square with an arrow). If you cannot find \"Add to Home Screen\", open this page in Safari instead.",
          "Scroll down and tap \"Add to Home Screen\".",
          "Tap \"Add\" (top right). The app icon appears on your Home Screen.",
        ]} />
        <button onClick={() => setAdded(true)} className={bigBtn + " mt-4"}>✅ I added it</button>
      </section>
    );
  } else if (p.android) {
    body = (
      <section className={card}>
        <h2 className={h2}>Add to Home Screen (Android)</h2>
        <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
          {p.browser === "chrome" ? "Your browser did not offer the one-tap install, so use the menu:" : "For one-tap install, open this page in Google Chrome. Or use your browser menu:"}
        </p>
        <Steps items={[
          p.browser === "samsung" ? "Tap the ☰ menu at the bottom right." : "Tap the ⋮ menu at the top right.",
          p.browser === "samsung" ? "Tap \"Add page to\" → \"Home screen\"." : "Tap \"Install app\" (or \"Add to Home screen\").",
          "Tap \"Install\" / \"Add\". The app icon appears on your Home Screen.",
        ]} />
        <button onClick={() => setAdded(true)} className={bigBtn + " mt-4"}>✅ I added it</button>
      </section>
    );
  } else {
    body = (
      <section className={card}>
        <h2 className={h2}>Install the app</h2>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Open this site on your phone to add it to your Home Screen. On a computer, use the install icon in the Chrome / Edge address bar.
        </p>
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-10">
      <div>
        <h1 className="mb-1 text-2xl font-bold text-slate-900 dark:text-slate-50">Install</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">Put the app on your Home Screen and keep it up to date.</p>
      </div>

      <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-700 dark:bg-amber-950/30">
        <p className="text-sm font-bold text-amber-800 dark:text-amber-300">🔄 Reminder: check for updates every time you open the app</p>
        <p className="mt-1 text-sm text-slate-700 dark:text-slate-200">New questions, fixes, and features do not always show up right away. Tap <b>Check for updates</b> below each time you open the app, or tap <b>Update now</b> when the "New version available" banner appears at the top.</p>
        {updateAvailable && (
          <button onClick={() => { applyUpdate(); }} className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-bold text-white active:bg-navy-800 dark:bg-navy-700">🆕 New version available — Update now</button>
        )}
      </section>


      <section className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 dark:border-emerald-700 dark:bg-emerald-950/20">
        <h2 className={h2}>Install for Android</h2>
        <p className="mb-3 text-sm text-slate-700 dark:text-slate-200">
          <b>Recommended for Android users.</b> Download and install the app directly on your phone for the best experience.
        </p>
        <a
          href={ANDROID_APK_URL}
          target="_blank"
          rel="noopener noreferrer"
          className={bigBtn}
        >
          🤖 Install for Android
        </a>
      </section>

      {body}

      <section className={card}>
        <h2 className={h2}>Get the latest version</h2>
        <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">Fixes and new features load automatically. Tap below if you want to check right now (needs internet).</p>
        <button onClick={checkUpdate} disabled={upd === "checking" || upd === "reloading"} className={ghostBtn}>
          {upd === "checking" ? "Checking…" : upd === "reloading" ? "Updating… the app will reload" : "🔄 Check for updates"}
        </button>
        {upd === "error" && <p className="mt-2 text-xs text-red-600 dark:text-red-400">Could not check. Please connect to the internet and try again.</p>}
        {upd === "latest" && <p className="mt-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">✅ You are on the latest version.</p>}
      </section>
    </div>
  );
}
```

## File: ./frontend/src/pages/CustomQuizHub.jsx
```
import { useMemo, useState } from "react";
import { ProgressCircle } from "../components/QuizShared";
import {
  OnOffToggle, IconPicker, ColorPicker, useCustomQuizTheme, TimerPickerModal,
} from "../components/CustomQuizShared";
import {
  getCustomSubjects, addCustomSubjects, deleteCustomSubject,
  getCustomSubjectStats, resetCustomProgress, getCustomQuizSettings, saveCustomQuizSettings,
} from "../customQuizStore";
import CustomQuizManage from "./CustomQuizManage";
import CustomQuizPlay from "./CustomQuizPlay";

const IconLayers = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M12 3 3 8l9 5 9-5-9-5Z" /><path d="M3 13l9 5 9-5" />
  </svg>
);
const IconDice = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <rect x="3.5" y="3.5" width="17" height="17" rx="3" /><circle cx="8.3" cy="8.3" r="1" fill="currentColor" stroke="none" /><circle cx="15.7" cy="8.3" r="1" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" /><circle cx="8.3" cy="15.7" r="1" fill="currentColor" stroke="none" /><circle cx="15.7" cy="15.7" r="1" fill="currentColor" stroke="none" />
  </svg>
);
const IconClock = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" {...p}>
    <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" />
  </svg>
);
const IconPlus = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" {...p}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
const IconSave = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M5 4h11l3 3v13H5Z" /><path d="M8 4v5h7V4M8 13h8v7H8Z" />
  </svg>
);
const IconPlay = (p) => (
  <svg viewBox="0 0 24 24" fill="currentColor" stroke="none" {...p}>
    <path d="M7 5.3v13.4a1 1 0 0 0 1.5.86l11-6.7a1 1 0 0 0 0-1.72l-11-6.7A1 1 0 0 0 7 5.3Z" />
  </svg>
);
const IconEdit = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </svg>
);
const IconTrash = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M4 7h16" /><path d="M10 11v6M14 11v6" /><path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13" /><path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" />
  </svg>
);

// ---------- Add Subject ----------

function AddSubjectView({ theme, onSave, onCancel }) {
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("📘");
  const [color, setColor] = useState("#8b5cf6");
  const [pending, setPending] = useState([]);

  const addToList = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setPending((prev) => [...prev, { name: trimmed, icon, color }]);
    setName("");
  };

  const removeFromList = (idx) => setPending((prev) => prev.filter((_, i) => i !== idx));

  const saveAll = () => {
    if (pending.length === 0) return;
    onSave(pending);
  };

  return (
    <div className="mx-auto max-w-2xl p-4">
      <div className="mb-4 flex items-center justify-between">
        <button onClick={onCancel} className={`flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium ${theme.subtext}`}>← Back</button>
        <span className={`flex items-center gap-1.5 text-sm font-semibold ${theme.text}`}><IconPlus className="h-4 w-4" /> Add Subject</span>
      </div>

      <div className={`rounded-lg border p-4 ${theme.card}`}>
        <label className={`mb-1 block text-xs font-semibold uppercase tracking-wide ${theme.subtext}`}>Subject name</label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && addToList()}
          placeholder="e.g. Science, Math, Anatomy…"
          className="mb-4 w-full rounded-lg border border-parchment-200 bg-parchment-50 px-3 py-2.5 text-sm text-navy-900 focus:outline-none focus:ring-2 focus:ring-navy-900 dark:border-navy-700 dark:bg-navy-900 dark:text-parchment-50 dark:focus:ring-gold-500"
        />

        <label className={`mb-1 block text-xs font-semibold uppercase tracking-wide ${theme.subtext}`}>Icon</label>
        <div className="mb-4">
          <IconPicker value={icon} onChange={setIcon} />
        </div>

        <label className={`mb-1 block text-xs font-semibold uppercase tracking-wide ${theme.subtext}`}>Color</label>
        <div className="mb-4">
          <ColorPicker value={color} onChange={setColor} />
        </div>

        <button
          type="button"
          onClick={addToList}
          disabled={!name.trim()}
          className={`flex w-full items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors disabled:opacity-40 ${theme.accentBtn}`}
        >
          <IconPlus className="h-4 w-4" /> Add to list
        </button>
      </div>

      {pending.length > 0 && (
        <div className="mt-4">
          <p className={`mb-2 text-xs font-semibold uppercase tracking-wide ${theme.subtext}`}>Ready to save ({pending.length})</p>
          <div className="space-y-2">
            {pending.map((s, idx) => (
              <div key={idx} className={`flex items-center gap-3 rounded-lg border p-3 ${theme.card}`}>
                <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-lg" style={{ backgroundColor: s.color }}>{s.icon}</span>
                <span className={`min-w-0 flex-1 truncate text-sm font-medium ${theme.text}`}>{s.name}</span>
                <button onClick={() => removeFromList(idx)} aria-label="Remove" className="flex-shrink-0 rounded-full px-2 py-1 text-sm text-red-500 active:bg-red-50 dark:active:bg-red-950/30">✕</button>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={saveAll}
            className={`mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl px-4 py-3 text-sm font-bold transition-colors ${theme.accentBtn}`}
          >
            <IconSave className="h-4 w-4" /> Save All ({pending.length})
          </button>
        </div>
      )}
    </div>
  );
}

// ---------- Subject card ----------

function CustomSubjectCard({ subject, expanded, onToggle, onPlay, onManage, onDelete, onRefresh, refreshKey, theme }) {
  const stats = useMemo(() => getCustomSubjectStats(subject.id), [subject.id, refreshKey]);
  const hasProgress = stats.answeredCount > 0;

  const handleRestart = (e) => {
    e.stopPropagation();
    if (confirm(`Reset your progress for ${subject.name}? Questions are kept — only your answers are cleared.`)) {
      resetCustomProgress(subject.id);
      onRefresh();
    }
  };

  const handleDelete = (e) => {
    e.stopPropagation();
    if (confirm(`Delete the subject "${subject.name}"? All its questions will be deleted too. This cannot be undone.`)) {
      onDelete(subject.id);
    }
  };

  return (
    <div className={`overflow-hidden rounded-lg border transition-all ${theme.card} ${expanded ? "col-span-2" : ""}`}>
      <button onClick={onToggle} className="flex w-full items-center gap-3 p-4 text-left active:opacity-80">
        <ProgressCircle progress={stats.percentAnswered} size={44} strokeWidth={5} color={subject.color} />
        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-lg" style={{ backgroundColor: subject.color }}>{subject.icon}</span>
        <div className="min-w-0 flex-1">
          <p className={`truncate font-bold ${theme.text}`}>{subject.name}</p>
          <p className={`truncate text-xs ${theme.subtext}`}>{stats.total > 0 ? `${stats.answeredCount}/${stats.total} answered` : "No questions yet"}</p>
        </div>
        <span className={`flex-shrink-0 transition-transform ${theme.subtext} ${expanded ? "rotate-180" : ""}`} aria-hidden>▾</span>
      </button>
      {expanded && (
        <div className="space-y-2 border-t border-black/5 p-4 dark:border-white/5">
          <button
            onClick={() => onPlay(subject)}
            disabled={stats.total === 0}
            className={`flex w-full items-center justify-center gap-1.5 rounded-xl px-4 py-3 text-sm font-semibold transition-colors disabled:opacity-40 ${theme.accentBtn}`}
          >
            <IconPlay className="h-4 w-4" /> {hasProgress ? "Continue" : "Start"}
          </button>
          <button onClick={() => onManage(subject)} className={`flex w-full items-center justify-center gap-1.5 rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors ${theme.outlineBtn}`}>
            <IconEdit className="h-4 w-4" /> Add / Edit / Delete Questions
          </button>
          {hasProgress && (
            <button onClick={handleRestart} className={`w-full rounded-xl border px-4 py-2 text-xs font-medium transition-colors ${theme.dangerBtn}`}>
              ↺ Reset progress
            </button>
          )}
          <button onClick={handleDelete} className={`flex w-full items-center justify-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-medium transition-colors ${theme.dangerBtn}`}>
            <IconTrash className="h-3.5 w-3.5" /> Delete Subject
          </button>
        </div>
      )}
    </div>
  );
}

// ---------- Main hub ----------

export default function CustomQuizHub({ onBack }) {
  const [subView, setSubView] = useState("hub");
  const [refreshKey, setRefreshKey] = useState(0);
  const [expandedId, setExpandedId] = useState(null);
  const [activeSubject, setActiveSubject] = useState(null);
  const [settings, setSettings] = useState(() => getCustomQuizSettings());
  const [timerPromptSubject, setTimerPromptSubject] = useState(null);
  const [playTimerChoice, setPlayTimerChoice] = useState(null);

  const subjects = useMemo(() => getCustomSubjects(), [refreshKey]);
  const theme = useCustomQuizTheme(settings.blossomMode);

  const updateSetting = (key, value) => {
    const next = saveCustomQuizSettings({ [key]: value });
    setSettings(next);
  };

  const toggleExpand = (id) => setExpandedId((prev) => (prev === id ? null : id));

  const handleSaveSubjects = (entries) => {
    addCustomSubjects(entries);
    setRefreshKey((k) => k + 1);
    setSubView("hub");
  };

  const handleDeleteSubject = (id) => {
    deleteCustomSubject(id);
    setExpandedId(null);
    setRefreshKey((k) => k + 1);
  };

  const handleManage = (subject) => {
    setActiveSubject(subject);
    setSubView("manage");
  };

  const startPlay = (subject, timerChoice) => {
    setActiveSubject(subject);
    setPlayTimerChoice(timerChoice);
    setSubView("play");
  };

  const handlePlay = (subject) => {
    if (settings.timerEnabled) {
      setTimerPromptSubject(subject);
    } else {
      startPlay(subject, null);
    }
  };

  const backToHub = () => {
    setSubView("hub");
    setActiveSubject(null);
    setPlayTimerChoice(null);
    setRefreshKey((k) => k + 1);
  };

  if (subView === "add-subject") {
    return (
      <div className={`min-h-[100dvh] ${theme.page}`}>
        <AddSubjectView theme={theme} onSave={handleSaveSubjects} onCancel={() => setSubView("hub")} />
      </div>
    );
  }

  if (subView === "manage" && activeSubject) {
    return (
      <div className={`min-h-[100dvh] ${theme.page}`}>
        <CustomQuizManage subject={activeSubject} theme={theme} onBack={backToHub} />
      </div>
    );
  }

  if (subView === "play" && activeSubject) {
    return (
      <div className={`min-h-[100dvh] ${theme.page}`}>
        <CustomQuizPlay
          subject={activeSubject}
          theme={theme}
          randomChoices={settings.randomChoices}
          timerChoice={playTimerChoice}
          onBack={backToHub}
        />
      </div>
    );
  }

  return (
    <div className={`min-h-[100dvh] ${theme.page}`}>
      <div className="mx-auto max-w-2xl p-4">
        <div className="mb-4 flex items-center justify-between">
          <button onClick={onBack} className={`flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium ${theme.subtext}`}>← Back to Subjects</button>
        </div>

        <h1 className={`mb-1 flex items-center gap-1.5 text-xl font-bold ${theme.text}`}><IconLayers className="h-5 w-5" /> Your Own Quiz</h1>
        <p className={`mb-4 text-sm ${theme.subtext}`}>Create your own subjects and questions — always saved on your device.</p>

        <div className="mb-4 space-y-2">
          <OnOffToggle
            label={<span className="flex items-center gap-1.5"><IconDice className="h-4 w-4" /> Random Choices</span>}
            description="Randomizes the answer letters and question order every time you take the quiz"
            checked={settings.randomChoices}
            onChange={(v) => updateSetting("randomChoices", v)}
          />
          <OnOffToggle
            label={<span className="flex items-center gap-1.5"><IconClock className="h-4 w-4" /> Timer</span>}
            description="Asks for a time limit (per question or total) before you start"
            checked={settings.timerEnabled}
            onChange={(v) => updateSetting("timerEnabled", v)}
          />
          <OnOffToggle
            label="🌸 Blossom Mode"
            description="Alternative light/floral theme (default: dark)"
            checked={settings.blossomMode}
            onChange={(v) => updateSetting("blossomMode", v)}
          />
        </div>

        {subjects.length === 0 ? (
          <div className={`flex flex-col items-center gap-3 rounded-lg border border-dashed p-8 text-center ${theme.card}`}>
            <IconLayers className={`h-9 w-9 ${theme.subtext}`} aria-hidden />
            <p className={`text-sm font-medium ${theme.text}`}>You don't have any subjects yet.</p>
            <button onClick={() => setSubView("add-subject")} className={`mt-1 flex w-full items-center justify-center gap-1.5 rounded-xl px-4 py-3 text-sm font-semibold transition-colors ${theme.accentBtn}`}>
              <IconPlus className="h-4 w-4" /> Add Subject
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              {subjects.map((s) => (
                <CustomSubjectCard
                  key={s.id}
                  subject={s}
                  expanded={expandedId === s.id}
                  onToggle={() => toggleExpand(s.id)}
                  onPlay={handlePlay}
                  onManage={handleManage}
                  onDelete={handleDeleteSubject}
                  onRefresh={() => setRefreshKey((k) => k + 1)}
                  refreshKey={refreshKey}
                  theme={theme}
                />
              ))}
            </div>
            <button
              onClick={() => setSubView("add-subject")}
              className={`mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border-2 border-dashed px-4 py-4 text-sm font-semibold transition-colors ${theme.outlineBtn}`}
            >
              <IconPlus className="h-4 w-4" /> Add Subject
            </button>
          </>
        )}
      </div>

      {timerPromptSubject && (
        <TimerPickerModal
          theme={theme}
          onPick={(choice) => { startPlay(timerPromptSubject, choice); setTimerPromptSubject(null); }}
          onCancel={() => setTimerPromptSubject(null)}
        />
      )}
    </div>
  );
}
```

## File: ./frontend/src/pages/CustomQuizManage.jsx
```
import { useMemo, useState } from "react";
import {
  getCustomQuestions, getSortedCustomQuestionIds,
  addCustomQuestion, updateCustomQuestion, deleteCustomQuestion,
} from "../customQuizStore";

const IconSave = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M5 4h11l3 3v13H5Z" /><path d="M8 4v5h7V4M8 13h8v7H8Z" />
  </svg>
);
const IconEdit = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </svg>
);
const IconTrash = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M4 7h16" /><path d="M10 11v6M14 11v6" /><path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13" /><path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" />
  </svg>
);
const IconPlus = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" {...p}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
const IconPoint = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M7 11l5-7 5 7" /><path d="M12 4v13" /><path d="M8 20h8" />
  </svg>
);
const IconInfo = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" {...p}>
    <circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8v.01" />
  </svg>
);

const EMPTY_FORM = { question: "", A: "", B: "", C: "", D: "", correct: "A", reason: "" };

function QuestionForm({ theme, initial, onSave, onCancel }) {
  const [form, setForm] = useState(initial || EMPTY_FORM);

  const setField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const filledChoiceKeys = ["A", "B", "C", "D"].filter((k) => form[k].trim());
  const canSave = form.question.trim() && filledChoiceKeys.length >= 2 && filledChoiceKeys.includes(form.correct);

  const handleSave = () => {
    if (!canSave) return;
    const choices = {};
    filledChoiceKeys.forEach((k) => { choices[k] = form[k].trim(); });
    onSave({ question: form.question.trim(), choices, correct: form.correct, reason: form.reason.trim() });
  };

  return (
    <div className={`mb-4 rounded-lg border-2 p-4 ${theme.card}`}>
      <label className={`mb-1 block text-xs font-semibold uppercase tracking-wide ${theme.subtext}`}>Question</label>
      <textarea
        value={form.question}
        onChange={(e) => setField("question", e.target.value)}
        rows={2}
        placeholder="Type the question here…"
        className="mb-3 w-full rounded-lg border border-parchment-200 bg-parchment-50 px-3 py-2 text-sm text-navy-900 focus:outline-none focus:ring-2 focus:ring-navy-900 dark:border-navy-700 dark:bg-navy-900 dark:text-parchment-50 dark:focus:ring-gold-500"
      />

      <label className={`mb-1 block text-xs font-semibold uppercase tracking-wide ${theme.subtext}`}>Choices (A and B required, C/D optional)</label>
      <div className="mb-3 space-y-2">
        {["A", "B", "C", "D"].map((k) => (
          <div key={k} className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => form[k].trim() && setField("correct", k)}
              title={form[k].trim() ? "Mark as the correct answer" : ""}
              className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg text-sm font-bold transition-colors ${
                form.correct === k && form[k].trim()
                  ? "bg-emerald-500 text-white"
                  : "bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300"
              }`}
            >
              {k}
            </button>
            <input
              type="text"
              value={form[k]}
              onChange={(e) => setField(k, e.target.value)}
              placeholder={k === "A" || k === "B" ? `Choice ${k}` : `Choice ${k} (optional)`}
              className="flex-1 rounded-lg border border-parchment-200 bg-parchment-50 px-3 py-2 text-sm text-navy-900 focus:outline-none focus:ring-2 focus:ring-navy-900 dark:border-navy-700 dark:bg-navy-900 dark:text-parchment-50 dark:focus:ring-gold-500"
            />
          </div>
        ))}
      </div>
      <p className={`mb-3 flex items-center gap-1 text-xs ${theme.subtext}`}><IconPoint className="h-3.5 w-3.5 flex-shrink-0" /> Tap a letter to mark it as the correct answer. Currently correct: <strong>{form.correct}</strong></p>

      <label className={`mb-1 block text-xs font-semibold uppercase tracking-wide ${theme.subtext}`}>Reason (why the answer is correct)</label>
      <textarea
        value={form.reason}
        onChange={(e) => setField("reason", e.target.value)}
        rows={2}
        placeholder={`Because ${form.correct} is…`}
        className="mb-4 w-full rounded-lg border border-parchment-200 bg-parchment-50 px-3 py-2 text-sm text-navy-900 focus:outline-none focus:ring-2 focus:ring-navy-900 dark:border-navy-700 dark:bg-navy-900 dark:text-parchment-50 dark:focus:ring-gold-500"
      />

      <div className="flex gap-2">
        <button type="button" onClick={onCancel} className={`flex-1 rounded-xl border px-4 py-2.5 text-sm font-medium ${theme.outlineBtn}`}>Cancel</button>
        <button type="button" onClick={handleSave} disabled={!canSave} className={`flex flex-[2] items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-40 ${theme.accentBtn}`}><IconSave className="h-4 w-4" /> Save Question</button>
      </div>
    </div>
  );
}

function QuestionBox({ id, item, theme, onEdit, onDelete }) {
  const choiceKeys = Object.keys(item.choices || {});
  return (
    <div className={`rounded-lg border-2 p-4 ${theme.card}`}>
      <div className="mb-2 flex items-start justify-between gap-2">
        <span className={`inline-flex h-6 min-w-6 flex-shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-bold ${theme.chip}`}>{id}</span>
        <div className="flex flex-shrink-0 gap-1">
          <button onClick={onEdit} aria-label="Edit" className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${theme.outlineBtn}`}><IconEdit className="h-3.5 w-3.5" /> Edit</button>
          <button onClick={onDelete} aria-label="Delete" className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${theme.dangerBtn}`}><IconTrash className="h-3.5 w-3.5" /></button>
        </div>
      </div>
      <p className={`mb-2 text-sm font-medium ${theme.text}`}>{item.question}</p>
      <div className="mb-1 flex flex-wrap gap-1.5">
        {choiceKeys.map((k) => (
          <span key={k} className={`rounded-md px-2 py-0.5 text-xs ${k === item.correct ? "bg-emerald-100 font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400" : theme.chip}`}>
            {k}. {item.choices[k]}
          </span>
        ))}
      </div>
      {item.reason && <p className={`mt-2 flex items-start gap-1 text-xs italic ${theme.subtext}`}><IconInfo className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" /> {item.reason}</p>}
    </div>
  );
}

export default function CustomQuizManage({ subject, theme, onBack }) {
  const [refreshKey, setRefreshKey] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);

  const entries = useMemo(() => getCustomQuestions(subject.id), [subject.id, refreshKey]);
  const ids = useMemo(() => getSortedCustomQuestionIds(subject.id), [subject.id, refreshKey]);

  const openAdd = () => { setEditingId(null); setFormOpen(true); };
  const openEdit = (id) => { setEditingId(id); setFormOpen(true); };
  const closeForm = () => { setFormOpen(false); setEditingId(null); };

  const handleSave = (data) => {
    if (editingId) {
      updateCustomQuestion(subject.id, editingId, data);
    } else {
      addCustomQuestion(subject.id, data);
    }
    setRefreshKey((k) => k + 1);
    closeForm();
  };

  const handleDelete = (id) => {
    if (!confirm(`Delete question #${id}? This cannot be undone.`)) return;
    deleteCustomQuestion(subject.id, id);
    setRefreshKey((k) => k + 1);
  };

  const editingInitial = editingId
    ? (() => {
        const item = entries[editingId];
        return { question: item.question || "", A: item.choices?.A || "", B: item.choices?.B || "", C: item.choices?.C || "", D: item.choices?.D || "", correct: item.correct || "A", reason: item.reason || "" };
      })()
    : null;

  return (
    <div className="mx-auto max-w-2xl p-4">
      <div className="mb-4 flex items-center justify-between">
        <button onClick={onBack} className={`flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium ${theme.subtext}`}>← Back</button>
        <span className={`flex items-center gap-1.5 text-sm font-semibold ${theme.text}`}>
          <span style={{ backgroundColor: subject.color }} className="flex h-6 w-6 items-center justify-center rounded-full text-sm">{subject.icon}</span>
          {subject.name}
        </span>
      </div>

      {!formOpen && (
        <button onClick={openAdd} className={`mb-4 flex w-full items-center justify-center gap-1.5 rounded-xl px-4 py-3 text-sm font-semibold transition-colors ${theme.accentBtn}`}>
          <IconPlus className="h-4 w-4" /> Add Question
        </button>
      )}

      {formOpen && <QuestionForm key={editingId || "new"} theme={theme} initial={editingInitial} onSave={handleSave} onCancel={closeForm} />}

      {ids.length === 0 ? (
        <p className={`rounded-xl border border-dashed p-6 text-center text-sm ${theme.card} ${theme.subtext}`}>No questions yet. Start with "Add Question" above.</p>
      ) : (
        <div className="space-y-3">
          {ids.map((id) => (
            <QuestionBox key={id} id={id} item={entries[id]} theme={theme} onEdit={() => openEdit(id)} onDelete={() => handleDelete(id)} />
          ))}
        </div>
      )}
    </div>
  );
}
```

## File: ./frontend/src/pages/CustomQuizPlay.jsx
```
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  getCustomQuestions, getSortedCustomQuestionIds, getCustomProgress, saveCustomProgress,
  resetCustomProgress, buildShuffledSession,
} from "../customQuizStore";
import { useDeadlineCountdown, formatSeconds } from "../components/CustomQuizShared";

const IconClock = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" {...p}>
    <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" />
  </svg>
);
const IconRefresh = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M3 11a9 9 0 0 1 15.3-5.7L21 8" /><path d="M21 3v5h-5" /><path d="M21 13a9 9 0 0 1-15.3 5.7L3 16" /><path d="M3 21v-5h5" />
  </svg>
);
const IconCheckCircle = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" {...p}>
    <circle cx="12" cy="12" r="9" /><path d="M8 12.5l2.5 2.5L16 9.5" />
  </svg>
);
const IconXCircle = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" {...p}>
    <circle cx="12" cy="12" r="9" /><path d="M9 9l6 6M15 9l-6 6" />
  </svg>
);

function sameIdSet(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((id) => setA.has(id));
}

// Kinukuha isang beses lang (hindi na nagbabago habang naka-mount ang play
// session) kung anong pagkakasunod-sunod (order) at choice-mapping ang
// gagamitin, at kung fresh timer ba ito o walang timer.
function buildInitialSession(subject, naturalIds, randomChoices, timerChoice) {
  const progress = getCustomProgress(subject.id);
  let order = naturalIds;
  let choiceMaps = null;
  let currentIndex = progress.currentIndex || 0;
  const answers = progress.answers || {};
  let lockedIds = progress.lockedIds || [];

  if (randomChoices) {
    if (progress.order && sameIdSet(progress.order, naturalIds)) {
      order = progress.order;
      choiceMaps = progress.choiceMaps || {};
    } else {
      const built = buildShuffledSession(subject.id);
      order = built.order;
      choiceMaps = built.choiceMaps;
      currentIndex = 0;
    }
  }

  let timer = null;
  if (timerChoice) {
    // Bagong pag-click ng Play/Continue habang naka-ON ang Timer toggle =
    // sinasadyang (re)simula ng oras — kahit may laman na ang lumang timer.
    timer = timerChoice.mode === "total"
      ? { mode: "total", seconds: timerChoice.seconds, deadlineAt: Date.now() + timerChoice.seconds * 1000 }
      : { mode: "perQuestion", seconds: timerChoice.seconds, qDeadlines: {} };
    lockedIds = [];
  }

  const finished = !!progress.finished && !timerChoice;
  const session = { order, choiceMaps, currentIndex, answers, timer, lockedIds, finished };
  saveCustomProgress(subject.id, session);
  return session;
}

function ResultsView({ theme, entries, order, answers, subjectName, onRetry, onBack }) {
  const total = order.length;
  const correctCount = order.filter((id) => {
    const item = entries[id];
    const a = answers[id];
    return item && a !== undefined && a !== null && String(a).trim().toLowerCase() === String(item.correct).trim().toLowerCase();
  }).length;
  const answeredCount = order.filter((id) => answers[id] !== undefined && answers[id] !== null).length;
  const pct = total ? Math.round((correctCount / total) * 100) : 0;

  return (
    <div className="mx-auto max-w-md p-4">
      <div className={`rounded-lg border p-6 text-center ${theme.card}`}>
        <span className="text-4xl" aria-hidden>🎉</span>
        <h2 className={`mt-2 text-xl font-bold ${theme.text}`}>Finished — {subjectName}</h2>
        <p className={`mt-1 text-sm ${theme.subtext}`}>{answeredCount}/{total} answered</p>
        <p className={`mt-4 text-4xl font-black ${theme.text}`}>{pct}%</p>
        <p className={`mb-6 text-sm ${theme.subtext}`}>{correctCount} of {total} correct</p>
        <div className="space-y-2">
          <button onClick={onRetry} className={`flex w-full items-center justify-center gap-1.5 rounded-xl px-4 py-3 text-sm font-semibold transition-colors ${theme.accentBtn}`}><IconRefresh className="h-4 w-4" /> Retry</button>
          <button onClick={onBack} className={`w-full rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors ${theme.outlineBtn}`}>← Back to Your Own Quiz</button>
        </div>
      </div>
    </div>
  );
}

export default function CustomQuizPlay({ subject, theme, randomChoices, timerChoice, onBack }) {
  const entries = useMemo(() => getCustomQuestions(subject.id), [subject.id]);
  const naturalIds = useMemo(() => getSortedCustomQuestionIds(subject.id), [subject.id]);

  const [session] = useState(() => buildInitialSession(subject, naturalIds, randomChoices, timerChoice));
  const [order, setOrder] = useState(session.order);
  const [choiceMaps, setChoiceMaps] = useState(session.choiceMaps || {});

  const [currentIndex, setCurrentIndex] = useState(session.currentIndex);
  const [answers, setAnswers] = useState(session.answers);
  const [timer, setTimer] = useState(session.timer);
  const [lockedIds, setLockedIds] = useState(session.lockedIds);
  const [finished, setFinished] = useState(session.finished);

  const total = order.length;
  const currentId = order[Math.min(currentIndex, Math.max(0, total - 1))] || null;
  const currentItem = currentId ? entries[currentId] : null;
  const currentMap = currentId ? choiceMaps[currentId] : null;
  const currentAnswer = currentId ? answers[currentId] : null;
  const isAnswered = currentAnswer !== undefined && currentAnswer !== null;
  const isLocked = currentId ? lockedIds.includes(currentId) : false;
  const isResolved = isAnswered || isLocked;

  const persist = useCallback((patch) => {
    saveCustomProgress(subject.id, { order, choiceMaps, currentIndex, answers, timer, lockedIds, finished, ...patch });
  }, [subject.id, order, choiceMaps, currentIndex, answers, timer, lockedIds, finished]);

  const finishQuiz = useCallback(() => {
    setFinished(true);
    persist({ finished: true });
  }, [persist]);

  const handleExpire = useCallback(() => {
    if (finished || !timer) return;
    if (timer.mode === "total") {
      finishQuiz();
    } else if (timer.mode === "perQuestion" && currentId && !isAnswered && !isLocked) {
      const nextLocked = [...lockedIds, currentId];
      setLockedIds(nextLocked);
      persist({ lockedIds: nextLocked });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished, timer, currentId, isAnswered, isLocked]);

  // Siguraduhing may deadline ang kasalukuyang tanong sa "bawat tanong" mode.
  useEffect(() => {
    if (!timer || timer.mode !== "perQuestion" || !currentId || isAnswered || isLocked) return;
    if (timer.qDeadlines[currentId]) return;
    const deadlineAt = Date.now() + timer.seconds * 1000;
    const nextTimer = { ...timer, qDeadlines: { ...timer.qDeadlines, [currentId]: deadlineAt } };
    setTimer(nextTimer);
    persist({ timer: nextTimer });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentId, isAnswered, isLocked, timer]);

  const deadlineMs = timer?.mode === "total" ? timer.deadlineAt : timer?.mode === "perQuestion" ? timer.qDeadlines[currentId] || null : null;
  const remainingMs = useDeadlineCountdown(finished ? null : deadlineMs, handleExpire);
  const remainingLow = remainingMs > 0 && remainingMs < (timer?.mode === "total" ? 30000 : 5000);

  const handleAnswer = (originalKey) => {
    if (!currentId || isResolved) return;
    const nextAnswers = { ...answers, [currentId]: originalKey };
    setAnswers(nextAnswers);
    persist({ answers: nextAnswers });
  };

  const goTo = (idx) => {
    const clamped = Math.max(0, Math.min(total - 1, idx));
    setCurrentIndex(clamped);
    persist({ currentIndex: clamped });
  };

  const goNext = () => {
    if (currentIndex >= total - 1) finishQuiz();
    else goTo(currentIndex + 1);
  };

  const handleRetry = () => {
    resetCustomProgress(subject.id);
    const fresh = buildInitialSession(subject, naturalIds, randomChoices, timerChoice || null);
    setOrder(fresh.order);
    setChoiceMaps(fresh.choiceMaps || {});
    setCurrentIndex(fresh.currentIndex);
    setAnswers(fresh.answers);
    setTimer(fresh.timer);
    setLockedIds(fresh.lockedIds);
    setFinished(false);
  };

  if (total === 0) {
    return (
      <div className="mx-auto max-w-2xl p-4 text-center">
        <p className={`text-sm ${theme.subtext}`}>No questions in this subject yet.</p>
        <button onClick={onBack} className={`mt-3 rounded-lg border px-4 py-2 text-sm ${theme.outlineBtn}`}>← Back</button>
      </div>
    );
  }

  if (finished) {
    return <ResultsView theme={theme} entries={entries} order={order} answers={answers} subjectName={subject.name} onRetry={handleRetry} onBack={onBack} />;
  }

  const answeredCount = order.filter((id) => answers[id] !== undefined && answers[id] !== null).length;
  const progressPct = total ? (answeredCount / total) * 100 : 0;

  const slotKeys = currentItem?.choices ? Object.keys(currentItem.choices) : [];

  return (
    <div className="mx-auto max-w-2xl p-4">
      <div className="mb-3 flex items-center justify-between">
        <button onClick={onBack} className={`flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium ${theme.subtext}`}>← Back</button>
        <div className="flex items-center gap-2">
          <span className={`text-sm font-medium ${theme.text}`}>{subject.name}</span>
          <span className={`text-xs ${theme.subtext}`}>{currentIndex + 1} / {total}</span>
        </div>
      </div>

      {timer && !isResolved && (
        <div className={`mb-3 flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-bold ${remainingLow ? "bg-red-500 text-white animate-pulse" : theme.chip}`}>
          <IconClock className="h-4 w-4 flex-shrink-0" /> {formatSeconds(remainingMs / 1000)} {timer.mode === "perQuestion" ? "· this question" : "· whole quiz"}
        </div>
      )}

      <div className={`mb-2 flex items-center justify-between text-xs ${theme.subtext}`}>
        <span>Progress: {Math.round(progressPct)}%</span>
      </div>
      <div className={`mb-3 h-1 w-full rounded-full ${theme.barTrack}`}>
        <div className={`h-1 rounded-full transition-all duration-300 ${theme.barFill}`} style={{ width: `${progressPct}%` }} />
      </div>

      <div className="mb-4 flex flex-wrap gap-1">
        {order.map((id, idx) => {
          const a = answers[id];
          const answeredDot = a !== undefined && a !== null;
          const correctDot = answeredDot && String(a).trim().toLowerCase() === String(entries[id]?.correct).trim().toLowerCase();
          const lockedDot = lockedIds.includes(id) && !answeredDot;
          const dotColor = answeredDot ? (correctDot ? "bg-verdigris dark:bg-verdigris-300" : "bg-oxblood dark:bg-oxblood-300") : lockedDot ? "bg-amber-400" : "bg-slate-300 dark:bg-slate-600";
          return <button key={id} onClick={() => goTo(idx)} className={`h-3 w-3 rounded-full transition-all ${idx === currentIndex ? "scale-125" : ""} ${dotColor}`} title={`Question ${idx + 1}`} />;
        })}
      </div>

      <div className={`rounded-lg border p-6 ${theme.card}`}>
        <p className={`mb-4 text-lg font-medium ${theme.text}`}>{currentItem?.question}</p>
        <div className="space-y-2">
          {slotKeys.map((slot) => {
            const originalKey = currentMap ? currentMap[slot] : slot;
            const label = currentItem.choices[originalKey] || "";
            const isSelected = currentAnswer === originalKey;
            const isCorrectChoice = isResolved && originalKey === currentItem.correct;
            const isWrongChoice = isAnswered && isSelected && originalKey !== currentItem.correct;
            const choiceClass = isResolved
              ? isCorrectChoice ? "border-verdigris bg-verdigris/10 dark:border-verdigris/70 dark:bg-verdigris/20"
                : isWrongChoice ? "border-oxblood bg-oxblood/10 dark:border-oxblood/70 dark:bg-oxblood/20"
                : "border-parchment-200 bg-parchment-50 dark:border-navy-700 dark:bg-navy-800"
              : isSelected ? "border-seal dark:border-gold-400"
                : "border-parchment-200 bg-parchment-50 hover:border-navy-700 dark:border-navy-700 dark:bg-navy-800 dark:hover:border-slate-500";
            return (
              <button key={slot} onClick={() => handleAnswer(originalKey)} disabled={isResolved} className={`block w-full rounded-xl border-2 px-4 py-3 text-left text-sm transition-colors ${choiceClass} ${!isResolved && "cursor-pointer"} disabled:cursor-default`}>
                <span className="font-semibold">{slot}.</span> {label}
              </button>
            );
          })}
        </div>
        {isResolved && (
          <div className={`mt-4 flex items-start gap-2 rounded-lg p-4 ${isAnswered && !isWrongAnswer(currentAnswer, currentItem.correct) ? "bg-verdigris/10 dark:bg-verdigris/20" : "bg-oxblood/10 dark:bg-oxblood/20"}`}>
            {!isAnswered ? (
              <IconClock className="mt-0.5 h-4 w-4 flex-shrink-0 text-oxblood dark:text-oxblood-300" />
            ) : isWrongAnswer(currentAnswer, currentItem.correct) ? (
              <IconXCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-oxblood dark:text-oxblood-300" />
            ) : (
              <IconCheckCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-verdigris dark:text-verdigris-300" />
            )}
            <div>
              <p className={`font-medium ${theme.text}`}>
                {!isAnswered ? "Time's up — no answer." : isWrongAnswer(currentAnswer, currentItem.correct) ? `Incorrect. The correct answer is: ${currentItem.correct}` : "Correct!"}
              </p>
              {currentItem.reason && <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{currentItem.reason}</p>}
            </div>
          </div>
        )}
      </div>

      <div className="mt-4 flex justify-between">
        <button onClick={() => goTo(currentIndex - 1)} disabled={currentIndex === 0} className={`rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-40 ${theme.outlineBtn}`}>Previous</button>
        <button onClick={goNext} className={`rounded-lg px-5 py-2 text-sm font-semibold ${theme.accentBtn}`}>{currentIndex >= total - 1 ? "Finish" : "Next"}</button>
      </div>
    </div>
  );
}

function isWrongAnswer(answer, correct) {
  return String(answer ?? "").trim().toLowerCase() !== String(correct ?? "").trim().toLowerCase();
}
```

## File: ./frontend/src/pages/IssuanceBrowser.jsx
```
import { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { AI_APPS, copyPromptAndOpen } from "../aiContext";
import { HighlightableContent, HighlightHint, NotePanel, useNodeHighlights, useNodeNotes } from "../components/ReaderParts";
import { IS_DEV } from "../env";
import { ISSUANCE_KINDS, STATUS_META, listIssuances, getIssuance, resolveIssuanceRef } from "../issuancesStore";
import { getIssuanceQuiz } from "../issuanceQuizStore";
import IssuanceQuizModal from "../components/IssuanceQuiz";

const INDENT_CLASS = ["ml-0", "ml-4", "ml-8", "ml-12", "ml-16"];

const IconSearch = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" />
  </svg>
);
const IconWrench = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M14.7 6.3a4 4 0 0 0-5.4 4.9L4 16.5V20h3.5l5.3-5.3a4 4 0 0 0 4.9-5.4l-2.6 2.6-2-2z" />
  </svg>
);
const IconSpark = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M12 3c.8 4 2.2 5.4 6.2 6.2-4 .8-5.4 2.2-6.2 6.2-.8-4-2.2-5.4-6.2-6.2 4-.8 5.4-2.2 6.2-6.2Z" />
  </svg>
);
const IconNote = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" />
  </svg>
);
const IconQuiz = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <rect x="3.5" y="3.5" width="17" height="17" rx="3" /><path d="M8 12l2.5 2.5L16 9" />
  </svg>
);
const IconHighlighter = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M3 21v-3.5L14.5 6a2.1 2.1 0 0 1 3 3L6 21H3Z" /><path d="M13 7l4 4" />
  </svg>
);
const IconCalendar = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <rect x="3.5" y="4.5" width="17" height="16" rx="2" /><path d="M3.5 9.5h17M8 3v3M16 3v3" />
  </svg>
);

function StatusBadge({ status }) {
  const m = STATUS_META[status] || STATUS_META.in_force;
  return <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${m.cls}`}>{m.label}</span>;
}

function sectionText(sec) {
  return [sec.heading, ...sec.paragraphs.map((p) => (p.label ? p.label + " " : "") + p.text)].filter(Boolean).join("\n");
}
function fullText(iss) {
  return iss.sections.map(sectionText).join("\n\n");
}

// ── Sidebar: list of CMOs / CAOs, grouped by year ────────────────────
export function IssuanceSidebar({ kind, selectedId, onSelect }) {
  const meta = ISSUANCE_KINDS.find((k) => k.id === kind);
  const [q, setQ] = useState("");
  const [collapsedYears, setCollapsedYears] = useState({});
  const items = useMemo(() => listIssuances(kind), [kind]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return items;
    return items.filter((i) => `${i.label} ${i.title} ${i.subject} ${i.keywords.join(" ")}`.toLowerCase().includes(s));
  }, [items, q]);

  const groups = useMemo(() => {
    const m = new Map();
    for (const it of filtered) {
      const y = kind === "tcp" ? "Topics" : it.year || "Undated";
      if (!m.has(y)) m.set(y, []);
      m.get(y).push(it);
    }
    return [...m.entries()];
  }, [filtered]);

  return (
    <div className="p-3">
      <div className="mb-3 flex items-center gap-2 rounded-xl border border-parchment-200 bg-parchment px-3 dark:border-navy-700 dark:bg-navy-800">
        <span className="text-slate-400 dark:text-slate-500" aria-hidden><IconSearch className="h-4 w-4" /></span>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={`Search ${meta?.label || ""} (number, title, topic)`}
          style={{ fontSize: "16px" }}
          className="min-w-0 flex-1 border-none bg-transparent py-2 text-navy-900 placeholder:text-slate-400 focus:outline-none dark:text-parchment-50"
        />
        {q && <button onClick={() => setQ("")} className="text-slate-400" aria-label="Clear">✕</button>}
      </div>

      {items.length === 0 && (
        <div className="rounded-xl bg-parchment p-4 text-center text-sm text-slate-500 dark:bg-navy-800/60 dark:text-slate-400">
          <p className="mb-1 text-2xl" aria-hidden>{meta?.icon}</p>
          <p className="font-medium">No {meta?.label}s yet.</p>
          {IS_DEV && <p className="mt-1 flex items-center justify-center gap-1 text-xs"><IconWrench className="h-3 w-3" /> Import one in the Dev Panel → CMO / CAO / Primer tab.</p>}
        </div>
      )}
      {items.length > 0 && filtered.length === 0 && (
        <p className="p-3 text-center text-sm text-slate-400">No match for “{q}”.</p>
      )}

      {groups.map(([year, list]) => {
        const collapsed = !q && collapsedYears[year];
        return (
          <div key={year} className="mb-2">
            <button
              onClick={() => setCollapsedYears((p) => ({ ...p, [year]: !p[year] }))}
              className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left active:bg-parchment dark:active:bg-navy-800"
            >
              <span className="text-sm font-bold uppercase tracking-wide text-navy-800 dark:text-slate-300">
                {year} <span className="font-normal text-slate-400">· {list.length}</span>
              </span>
              <span className="text-xs text-slate-400 dark:text-slate-500">{collapsed ? "▸" : "▾"}</span>
            </button>
            {!collapsed && (
              <ul className="ml-1 space-y-0.5 border-l border-parchment-200 pl-2 dark:border-navy-800">
                {list.map((it) => {
                  const active = selectedId === it.id;
                  return (
                    <li key={it.id}>
                      <button
                        onClick={() => onSelect(it.id)}
                        className={`block min-h-[44px] w-full rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                          active
                            ? "bg-navy-900 font-medium text-white dark:bg-navy-700"
                            : "text-slate-600 active:bg-parchment dark:text-slate-400 dark:active:bg-navy-800"
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          <span className="font-semibold">{it.label}</span>
                          {it.status !== "in_force" && (
                            <span className="text-[10px] uppercase tracking-wide opacity-70">{STATUS_META[it.status]?.label}</span>
                          )}
                          {it.hasAi && <span className="text-seal dark:text-gold-400" title="AI explanation available"><IconSpark className="h-3 w-3" /></span>}
                        </span>
                        {it.title && (
                          <span className={`line-clamp-2 text-xs ${active ? "text-slate-300" : "text-slate-400 dark:text-slate-500"}`}>
                            {it.title}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── Ask AI modal (same look as the CMTA one) ─────────────────────────
function IssuanceAiModal({ target, onClose }) {
  const { title, ref, text, entry } = target;
  const [copiedApp, setCopiedApp] = useState(null);
  // lock the page behind the modal so only the modal itself scrolls
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  const ask = async (app) => {
    const base =
      entry?.prompt?.trim() ||
      `Explain this provision of ${ref} (Philippine Bureau of Customs) in simple terms, with a practical customs example, why it exists, related provisions, and common board-exam traps.`;
    const prompt = `${base}\n\nOfficial text — ${ref}:\n"""\n${text}\n"""`;
    await copyPromptAndOpen(prompt, app.url);
    setCopiedApp(app.id);
    setTimeout(() => setCopiedApp(null), 2500);
  };

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-sm" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div onClick={(e) => e.stopPropagation()} className="max-h-full w-full max-w-lg overflow-y-auto overscroll-contain rounded-xl bg-parchment-50 p-5 dark:bg-navy-900">
        <div className="mb-3 flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full border border-seal text-seal dark:border-gold-400 dark:text-gold-400"><IconSpark className="h-5 w-5" /></span>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">Osias 6.7</p>
              <p className="text-xl font-extrabold leading-tight text-navy-900 dark:text-parchment-50">{entry?.title || title}</p>
            </div>
          </div>
          <button onClick={onClose} className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-slate-400 active:bg-parchment dark:text-slate-500 dark:active:bg-navy-800">✕</button>
        </div>

        {entry?.content ? (
          <p className="whitespace-pre-wrap rounded-lg bg-parchment p-3 text-base leading-relaxed text-slate-700 dark:bg-navy-800/60 dark:text-slate-200">{entry.content}</p>
        ) : (
          <p className="rounded-lg bg-parchment p-3 text-sm italic text-slate-400 dark:bg-navy-800/60 dark:text-slate-500">Osias 6.7 hasn't explained this part yet.</p>
        )}

        <div className="mt-4 border-t border-parchment-200 pt-3 dark:border-navy-800">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">Still confused? Ask another AI</p>
          <div className="flex flex-wrap gap-2">
            {AI_APPS.map((app) => (
              <button key={app.id} onClick={() => ask(app)} className="flex min-h-[42px] items-center gap-1.5 rounded-full border border-parchment-200 bg-parchment-50 px-3.5 text-sm font-medium text-slate-700 active:bg-parchment dark:border-navy-700 dark:bg-navy-800 dark:text-slate-200 dark:active:bg-navy-700">
                <span aria-hidden>{app.icon}</span> {app.label}
              </button>
            ))}
          </div>
          {copiedApp && (
            <p className="mt-2 text-xs font-medium text-verdigris dark:text-verdigris-300">
              ✓ Prompt + official text copied — paste it in {AI_APPS.find((a) => a.id === copiedApp)?.label} and send.
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

// ── One paragraph: full text + Highlight / Note / Ask AI ─────────────
function ParagraphBlock({ issuance, section, para, reading, fontScale, armedId, setArmedId, onAsk }) {
  const nodeId = `${issuance.id}:${section.id}:${para.id}`;
  const [notesOpen, setNotesOpen] = useState(false);
  const { highlights, addHighlight, removeHighlight } = useNodeHighlights(nodeId, true);
  const { notes, createNote, editNote, removeNote } = useNodeNotes(nodeId, true);
  const isArmed = armedId === nodeId;
  const armed = reading || isArmed;

  const askAi = () =>
    onAsk(
      `${issuance.label}${section.heading ? " — " + section.heading : ""}`,
      (para.label ? para.label + " " : "") + para.text,
      para.ai
    );

  const noteBtn = (
    <button
      onClick={() => setNotesOpen((v) => !v)}
      className={`flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1 text-sm font-medium transition-colors ${
        notesOpen
          ? "border-sky-400 bg-sky-100 text-sky-800 dark:border-sky-600 dark:bg-sky-900/40 dark:text-sky-300"
          : "border-sky-200 bg-sky-50 text-sky-700 active:bg-sky-100 dark:border-sky-700 dark:bg-sky-950/30 dark:text-sky-400 dark:active:bg-sky-950/50"
      }`}
    >
      <IconNote className="h-4 w-4" /> {notes.length > 0 ? `Notes (${notes.length})` : "Add Note"}
    </button>
  );
  const aiBtn = (
    <button
      onClick={askAi}
      className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-purple-200 bg-purple-50 px-3 py-1 text-sm font-medium text-purple-700 active:bg-purple-100 dark:border-purple-700 dark:bg-purple-950/30 dark:text-purple-400 dark:active:bg-purple-950/50"
    >
      <IconSpark className="h-4 w-4" /> Ask AI
    </button>
  );

  return (
    <div className={`${INDENT_CLASS[para.indent] || "ml-0"} ${reading ? "my-4" : "rounded-lg bg-parchment/70 p-3 dark:bg-navy-800/40"}`}>
      <div className="flex flex-col gap-1" style={{ fontSize: `${fontScale}rem` }}>
        {para.label && (
          <span className={`flex-shrink-0 select-none font-semibold tabular-nums text-slate-500 dark:text-slate-400 ${reading ? "font-serif leading-snug" : "leading-relaxed"}`}>
            {para.label}
          </span>
        )}
        <div className="w-full min-w-0">
          <HighlightableContent
            nodeId={nodeId}
            content={para.text}
            highlights={highlights}
            addHighlight={addHighlight}
            removeHighlight={removeHighlight}
            armed={armed}
            className={
              reading
                ? "select-text whitespace-pre-wrap font-serif leading-loose text-navy-900 dark:text-slate-300"
                : "select-text whitespace-pre-wrap rounded-lg leading-relaxed text-slate-700 dark:text-slate-300"
            }
          />
        </div>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-2 font-sans">
        {noteBtn}
        {aiBtn}
        {para.ai && <span className="text-[11px] font-medium text-verdigris dark:text-verdigris-300" title="AI explanation available">✓ explained</span>}
      </div>

      {notesOpen && (
        <div className="font-sans">
          <NotePanel notes={notes} onCreate={createNote} onEdit={editNote} onDelete={removeNote} onClose={() => setNotesOpen(false)} />
        </div>
      )}
    </div>
  );
}

function RefChips({ title, refs, onOpen }) {
  if (!refs.length) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
      <span className="font-semibold text-slate-500 dark:text-slate-400">{title}</span>
      {refs.map((r, i) => {
        const hit = resolveIssuanceRef(r);
        return hit ? (
          <button key={i} onClick={() => onOpen(hit)} className="rounded-full border border-navy-200 bg-parchment-50 px-2.5 py-1 font-medium text-navy-800 active:bg-parchment dark:border-navy-700 dark:bg-navy-800 dark:text-gold-400">
            {r} →
          </button>
        ) : (
          <span key={i} className="rounded-full bg-parchment-200 px-2.5 py-1 text-slate-600 dark:bg-navy-700 dark:text-slate-300">{r}</span>
        );
      })}
    </div>
  );
}

// ── Main area: the selected CMO / CAO ────────────────────────────────
export function IssuanceReader({ kind, issuanceId, mode, fontScale, focusMode, onOpenIssuance }) {
  const meta = ISSUANCE_KINDS.find((k) => k.id === kind);
  const issuance = useMemo(() => {
    const i = issuanceId ? getIssuance(issuanceId) : null;
    return i && i.type.toLowerCase() === kind ? i : null;
  }, [issuanceId, kind]);
  const [armedId, setArmedId] = useState(null);
  const [aiTarget, setAiTarget] = useState(null);
  const [collapsed, setCollapsed] = useState({});
  const [quizOpen, setQuizOpen] = useState(false);

  useEffect(() => {
    setArmedId(null);
    setAiTarget(null);
    setCollapsed({});
    setQuizOpen(false);
  }, [issuanceId, kind]);

  if (!issuance) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-slate-400 dark:text-slate-600">
        <span className="text-4xl">{meta?.icon || "📜"}</span>
        <p className="text-lg font-medium text-slate-500 dark:text-slate-400">Select a {meta?.label} to start {mode === "reading" ? "reading" : "studying"}</p>
        <p className="text-sm">Use the menu button (☰) to see the list.</p>
      </div>
    );
  }

  const reading = mode === "reading";
  const openAi = (title, text, entry) => setAiTarget({ title, ref: issuance.label, text, entry });
  const wrap = reading
    ? `mx-auto transition-all duration-300 ${focusMode ? "max-w-[62ch]" : "max-w-[70ch]"}`
    : "mx-auto max-w-3xl";
  const allCollapsed = issuance.sections.every((s) => !s.heading || collapsed[s.id]);

  return (
    <div className={wrap}>
      <div className="mb-4 rounded-lg border border-parchment-200 bg-parchment-50 p-4 dark:border-navy-700 dark:bg-navy-900">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-navy-900 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-white dark:bg-navy-700">{issuance.type === "TCP" ? "TC Primer" : issuance.type}</span>
          <StatusBadge status={issuance.status} />
          {issuance.source === "preview" && <span className="rounded-md bg-purple-100 px-1.5 py-0.5 text-[11px] font-semibold text-purple-700 dark:bg-purple-900/40 dark:text-purple-300">DEV PREVIEW</span>}
        </div>
        <h1 className="mt-2 text-xl font-bold text-navy-900 dark:text-parchment-50">{issuance.label}</h1>
        {issuance.title && <p className="mt-1 text-base font-semibold text-slate-700 dark:text-slate-200">{issuance.title}</p>}
        {issuance.subject && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{issuance.subject}</p>}
        {(issuance.date_issued || issuance.effectivity) && (
          <p className="mt-2 flex flex-wrap items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
            {issuance.date_issued && <span className="flex items-center gap-1"><IconCalendar className="h-3.5 w-3.5" /> Issued: {issuance.date_issued}</span>}
            {issuance.date_issued && issuance.effectivity && <span> · </span>}
            {issuance.effectivity && <span>Effectivity: {issuance.effectivity}</span>}
          </p>
        )}
        <RefChips title="Amends / revokes" refs={issuance.amends} onOpen={onOpenIssuance} />
        <RefChips title="Amended by" refs={issuance.amended_by} onOpen={onOpenIssuance} />
        <RefChips title="Related" refs={issuance.related} onOpen={onOpenIssuance} />
        {issuance.keywords.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {issuance.keywords.map((k) => <span key={k} className="rounded-full bg-parchment-200 px-2 py-0.5 text-xs text-slate-500 dark:bg-navy-700 dark:text-slate-400">{k}</span>)}
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            onClick={() => openAi(`About ${issuance.label}`, fullText(issuance), issuance.ai)}
            className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-purple-200 bg-purple-50 px-3 py-1.5 text-sm font-medium text-purple-700 active:bg-purple-100 dark:border-purple-700 dark:bg-purple-950/30 dark:text-purple-400"
          >
            <IconSpark className="h-4 w-4" /> Ask AI — overview
          </button>
          {getIssuanceQuiz(issuance.id) && (
            <button
              onClick={() => setQuizOpen(true)}
              className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-sm font-medium text-blue-700 active:bg-blue-100 dark:border-blue-700 dark:bg-blue-950/30 dark:text-blue-400"
            >
              <IconQuiz className="h-4 w-4" /> Quiz
            </button>
          )}
          {!reading && (
            <>
              <button onClick={() => setCollapsed({})} className="h-[38px] rounded-full border border-parchment-200 bg-parchment-50 px-3 text-sm font-medium text-slate-600 active:bg-parchment dark:border-navy-700 dark:bg-navy-800 dark:text-slate-300">⤢ Expand All</button>
              <button
                onClick={() => setCollapsed(Object.fromEntries(issuance.sections.map((s) => [s.id, true])))}
                disabled={allCollapsed}
                className="h-[38px] rounded-full border border-parchment-200 bg-parchment-50 px-3 text-sm font-medium text-slate-600 active:bg-parchment disabled:opacity-40 dark:border-navy-700 dark:bg-navy-800 dark:text-slate-300"
              >
                ⤡ Collapse All
              </button>
            </>
          )}
        </div>
      </div>

      <HighlightHint className="mb-3" />

      {issuance.sections.map((sec) => {
        const open = !sec.heading || !collapsed[sec.id];
        const paras = sec.paragraphs.map((p) => (
          <ParagraphBlock
            key={`${issuance.id}:${sec.id}:${p.id}`}
            issuance={issuance}
            section={sec}
            para={p}
            reading={reading}
            fontScale={reading ? fontScale : Math.max(1, fontScale)}
            armedId={armedId}
            setArmedId={setArmedId}
            onAsk={openAi}
          />
        ));
        const secAi = sec.ai && (
          <button
            onClick={() => openAi(`${issuance.label} — ${sec.heading}`, sectionText(sec), sec.ai)}
            className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-seal active:bg-parchment dark:text-gold-400 dark:active:bg-navy-800"
            aria-label="Ask AI about this section"
          >
            <IconSpark className="h-4 w-4" />
          </button>
        );

        if (reading) {
          return (
            <section key={sec.id} className="mb-6">
              {sec.heading && (
                <div className="flex items-start gap-2">
                  <h2 className="flex-1 font-serif font-bold text-navy-900 dark:text-parchment-50" style={{ fontSize: `${1.3 * fontScale}rem` }}>{sec.heading}</h2>
                  {secAi}
                </div>
              )}
              {paras}
            </section>
          );
        }
        return (
          <section key={sec.id} className="mb-3 rounded-lg border border-parchment-200 bg-parchment-50 p-3 dark:border-navy-700 dark:bg-navy-900">
            {sec.heading && (
              <div className="flex items-start gap-1">
                <button onClick={() => setCollapsed((p) => ({ ...p, [sec.id]: !p[sec.id] }))} aria-expanded={open} className="flex min-h-[40px] flex-1 items-start gap-2 text-left">
                  <span className={`mt-1 select-none text-slate-400 transition-transform duration-200 dark:text-slate-600 ${open ? "rotate-90" : ""}`}>▸</span>
                  <span className="text-base font-bold text-navy-900 dark:text-parchment-50 sm:text-lg">{sec.heading}</span>
                </button>
                {secAi}
              </div>
            )}
            {open && <div className="mt-2 space-y-2">{paras}</div>}
          </section>
        );
      })}

      {aiTarget && <IssuanceAiModal target={aiTarget} onClose={() => setAiTarget(null)} />}
      {quizOpen && <IssuanceQuizModal issuance={issuance} onClose={() => setQuizOpen(false)} />}
    </div>
  );
}
```

## File: ./frontend/src/pages/IssuancePanel.jsx
```
import { useState, useCallback } from "react";
import {
  importIssuanceJson, getPreviewList, deletePreviewIssuance, clearPreview,
  exportIssuanceJson, exportManyJson, issuanceFileName,
  ISSUANCE_PROMPT, ISSUANCE_TEMPLATE, TCP_PROMPT, TCP_TEMPLATE, STATUS_META,
} from "../issuancesStore";

const IconCopy = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <rect x="8" y="8" width="12" height="12" rx="2" /><path d="M4 16V5a1 1 0 0 1 1-1h11" />
  </svg>
);
const IconLayers = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M12 3 3 8l9 5 9-5-9-5Z" /><path d="M3 13l9 5 9-5" />
  </svg>
);
const IconDownload = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M12 4v11" /><path d="M7 11l5 5 5-5" /><path d="M5 20h14" />
  </svg>
);
const IconSpark = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M12 3c.8 4 2.2 5.4 6.2 6.2-4 .8-5.4 2.2-6.2 6.2-.8-4-2.2-5.4-6.2-6.2 4-.8 5.4-2.2 6.2-6.2Z" />
  </svg>
);
const IconWarning = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" {...p}>
    <path d="M12 9v4" /><circle cx="12" cy="16.2" r="0.3" fill="currentColor" /><path d="M10.3 3.9 2.5 18a1.8 1.8 0 0 0 1.6 2.7h15.8a1.8 1.8 0 0 0 1.6-2.7L13.7 3.9a1.8 1.8 0 0 0-3.4 0Z" />
  </svg>
);

function download(name, text) {
  const blob = new Blob([text], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function IssuancePanel() {
  const [json, setJson] = useState("");
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [copied, setCopied] = useState(false);
  const [copiedTcp, setCopiedTcp] = useState(false);
  const [, setTick] = useState(0);
  const refresh = () => setTick((t) => t + 1);
  const list = getPreviewList();

  const handleImport = useCallback(() => {
    setError(null);
    setSuccess(null);
    try {
      const res = importIssuanceJson(json);
      setSuccess(
        "✓ Imported " + res.map((r) => `${r.label} (${r.paragraphCount} paragraphs, ${r.aiCount} explained)`).join(", ") +
        ". Open ☰ and pick the CMO / CAO / Primer tab to preview."
      );
      setJson("");
      refresh();
    } catch (e) {
      setError(e.message);
    }
  }, [json]);

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(ISSUANCE_PROMPT);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      alert("Clipboard blocked. Long-press the text in the box below instead.");
    }
  };

  const copyTcpPrompt = async () => {
    try {
      await navigator.clipboard.writeText(TCP_PROMPT);
      setCopiedTcp(true);
      setTimeout(() => setCopiedTcp(false), 2500);
    } catch {
      alert("Clipboard blocked. Long-press the text in the box below instead.");
    }
  };

  const handleDelete = (id, label) => {
    if (confirm(`Remove ${label} from the dev preview?`)) { deletePreviewIssuance(id); refresh(); }
  };
  const handleClear = () => {
    if (confirm("Remove ALL dev-preview CMOs / CAOs / Primers?")) { clearPreview(); refresh(); }
  };

  const btn = "min-h-[40px] rounded-lg border px-3 py-1.5 text-sm font-medium";

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-parchment-200 bg-parchment-50 p-4 dark:border-navy-700 dark:bg-navy-800">
        <h2 className="text-base font-bold text-navy-900 dark:text-parchment-50">CMO / CAO / Primer import</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
          <li>Copy the AI prompt, paste it in ChatGPT / Gemini, then paste the official CMO/CAO text below it.</li>
          <li>Paste the JSON the AI gives you here (official paragraphs + Tagalog explanations in one go).</li>
          <li>Import, then check it in ☰ → CMO / CAO.</li>
          <li>Download the file and put it in <code className="rounded bg-parchment-200 px-1 dark:bg-navy-700">frontend/src/data/issuances/</code> so it ships to users.</li>
        </ol>
        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={copyPrompt} className={`${btn} flex items-center gap-1.5 border-purple-200 bg-purple-50 text-purple-700 dark:border-purple-700 dark:bg-purple-950/30 dark:text-purple-400`}>
            {copied ? "✓ Prompt copied" : <><IconCopy className="h-4 w-4" /> Copy CMO/CAO prompt</>}
          </button>
          <button onClick={() => setJson(ISSUANCE_TEMPLATE)} className={`${btn} flex items-center gap-1.5 border-parchment-200 text-slate-600 dark:border-navy-700 dark:text-slate-300`}>
            <IconLayers className="h-4 w-4" /> Insert CMO/CAO template
          </button>
          <button onClick={copyTcpPrompt} className={`${btn} flex items-center gap-1.5 border-purple-200 bg-purple-50 text-purple-700 dark:border-purple-700 dark:bg-purple-950/30 dark:text-purple-400`}>
            {copiedTcp ? "✓ Primer prompt copied" : <><IconCopy className="h-4 w-4" /> Copy Primer prompt</>}
          </button>
          <button onClick={() => setJson(TCP_TEMPLATE)} className={`${btn} flex items-center gap-1.5 border-parchment-200 text-slate-600 dark:border-navy-700 dark:text-slate-300`}>
            <IconLayers className="h-4 w-4" /> Insert Primer template
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-parchment-200 bg-parchment-50 p-4 dark:border-navy-700 dark:bg-navy-800">
        <textarea
          value={json}
          onChange={(e) => setJson(e.target.value)}
          rows={10}
          placeholder="Paste JSON here — one CMO / CAO / Primer topic, or an array of many. Code fences are fine."
          style={{ fontSize: "16px" }}
          className="w-full rounded-lg border border-parchment-200 bg-parchment p-2.5 font-mono text-navy-900 focus:outline-none dark:border-navy-700 dark:bg-navy-900 dark:text-parchment-50"
        />
        {error && <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-red-50 p-2.5 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300"><IconWarning className="mt-0.5 h-4 w-4 flex-shrink-0" /> {error}</p>}
        {success && <p className="mt-2 rounded-lg bg-verdigris/10 p-2.5 text-sm text-verdigris dark:bg-verdigris/20 dark:text-verdigris-300">{success}</p>}
        <div className="mt-2 flex justify-end">
          <button onClick={handleImport} disabled={!json.trim()} className="min-h-[42px] rounded-lg bg-navy-900 px-5 py-2 text-sm font-semibold text-white disabled:opacity-40 dark:bg-navy-700">
            Import
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-parchment-200 bg-parchment-50 p-4 dark:border-navy-700 dark:bg-navy-800">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Dev preview ({list.length})</h3>
          {list.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {["CMO", "CAO", "TCP"].filter((t) => list.some((i) => i.type === t)).map((t) => (
                <button key={t} onClick={() => download(`${t.toLowerCase()}-all.json`, exportManyJson(t))} className={`${btn} flex items-center gap-1.5 border-parchment-200 text-slate-600 dark:border-navy-700 dark:text-slate-300`}>
                  <IconDownload className="h-3.5 w-3.5" /> All {t}
                </button>
              ))}
              <button onClick={handleClear} className={`${btn} border-red-200 text-red-600 dark:border-red-800 dark:text-red-400`}>Clear</button>
            </div>
          )}
        </div>
        {list.length === 0 && <p className="text-sm text-slate-400">Nothing imported yet.</p>}
        <ul className="space-y-2">
          {list.map((it) => (
            <li key={it.id} className="rounded-lg border border-parchment-200 p-3 dark:border-navy-700">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-navy-900 dark:text-parchment-50">
                    {it.label} <span className="text-xs font-normal text-slate-400">· {STATUS_META[it.status]?.label}</span>
                  </p>
                  {it.title && <p className="truncate text-sm text-slate-500 dark:text-slate-400">{it.title}</p>}
                  <p className="flex items-center gap-1 text-xs text-slate-400">{it.paragraphCount} paragraphs · <IconSpark className="h-3 w-3" /> {it.aiCount} explained</p>
                </div>
                <div className="flex flex-shrink-0 gap-2">
                  <button onClick={() => download(issuanceFileName(it.id), exportIssuanceJson(it.id))} className="flex items-center gap-1 rounded-lg border border-parchment-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:border-navy-700 dark:text-slate-300"><IconDownload className="h-3 w-3" /> JSON</button>
                  <button onClick={() => handleDelete(it.id, it.label)} className="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-600 dark:border-red-800 dark:text-red-400">✕</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
```

## File: ./frontend/src/pages/IssuanceQuizPanel.jsx
```
import { useState, useCallback } from "react";
import {
  importIssuanceQuizJson, getPreviewQuizList, deletePreviewQuiz, clearPreviewQuiz,
  exportIssuanceQuizJson, exportAllQuizJson, issuanceQuizFileName,
  ISSUANCE_QUIZ_PROMPT, ISSUANCE_QUIZ_TEMPLATE,
} from "../issuanceQuizStore";

const IconCopy = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <rect x="8" y="8" width="12" height="12" rx="2" /><path d="M4 16V5a1 1 0 0 1 1-1h11" />
  </svg>
);
const IconLayers = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M12 3 3 8l9 5 9-5-9-5Z" /><path d="M3 13l9 5 9-5" />
  </svg>
);
const IconDownload = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M12 4v11" /><path d="M7 11l5 5 5-5" /><path d="M5 20h14" />
  </svg>
);
const IconWarning = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" {...p}>
    <path d="M12 9v4" /><circle cx="12" cy="16.2" r="0.3" fill="currentColor" /><path d="M10.3 3.9 2.5 18a1.8 1.8 0 0 0 1.6 2.7h15.8a1.8 1.8 0 0 0 1.6-2.7L13.7 3.9a1.8 1.8 0 0 0-3.4 0Z" />
  </svg>
);
const IconQuiz = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <rect x="3.5" y="3.5" width="17" height="17" rx="3" /><path d="M8 12l2.5 2.5L16 9" />
  </svg>
);

function download(name, text) {
  const blob = new Blob([text], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function IssuanceQuizPanel() {
  const [json, setJson] = useState("");
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [copied, setCopied] = useState(false);
  const [, setTick] = useState(0);
  const refresh = () => setTick((t) => t + 1);
  const list = getPreviewQuizList();

  const handleImport = useCallback(() => {
    setError(null);
    setSuccess(null);
    try {
      const res = importIssuanceQuizJson(json);
      const missing = res.filter((r) => !r.found).map((r) => r.label);
      setSuccess(
        "✓ Quiz imported: " + res.map((r) => `${r.label} (L1: ${r.l1}, L2: ${r.l2})`).join(", ") + "." +
        (missing.length
          ? ` ⚠ ${missing.join(", ")} not in your CMO / CAO list yet — the Quiz button will appear once it is imported.`
          : " Test it in Quiz/Exam → CMO / CAO (or ☰ → CMO / CAO → Quiz).")
      );
      setJson("");
      refresh();
    } catch (e) {
      setError(e.message);
    }
  }, [json]);

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(ISSUANCE_QUIZ_PROMPT);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      alert("Clipboard blocked. Long-press the text in the box below instead.");
    }
  };

  const handleDelete = (id, label) => {
    if (confirm(`Remove the quiz of ${label} from the dev preview?`)) { deletePreviewQuiz(id); refresh(); }
  };
  const handleClear = () => {
    if (confirm("Remove ALL dev-preview CMO / CAO quizzes?")) { clearPreviewQuiz(); refresh(); }
  };

  const btn = "min-h-[40px] rounded-lg border px-3 py-1.5 text-sm font-medium";

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-parchment-200 bg-parchment-50 p-4 dark:border-navy-700 dark:bg-navy-800">
        <h2 className="flex items-center gap-1.5 text-base font-bold text-navy-900 dark:text-parchment-50"><IconQuiz className="h-4 w-4" /> CMO / CAO quiz import</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
          <li>Copy the quiz prompt, paste it in ChatGPT / Gemini, then paste the official CMO/CAO text below it.</li>
          <li>Paste the JSON here. Level 1 = definition / identification, Level 2 = real case. All A–D.</li>
          <li>The quiz attaches itself to the CMO/CAO with the same type + number. Import order doesn't matter.</li>
          <li>Check it in Quiz/Exam → CMO / CAO list (or ☰ → CMO / CAO → Quiz).</li>
          <li>Download the file and put it in <code className="rounded bg-parchment-200 px-1 dark:bg-navy-700">frontend/src/data/issuance-quizzes/</code> so it ships to users.</li>
        </ol>
        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={copyPrompt} className={`${btn} flex items-center gap-1.5 border-purple-200 bg-purple-50 text-purple-700 dark:border-purple-700 dark:bg-purple-950/30 dark:text-purple-400`}>
            {copied ? "✓ Prompt copied" : <><IconCopy className="h-4 w-4" /> Copy AI prompt</>}
          </button>
          <button onClick={() => setJson(ISSUANCE_QUIZ_TEMPLATE)} className={`${btn} flex items-center gap-1.5 border-parchment-200 text-slate-600 dark:border-navy-700 dark:text-slate-300`}>
            <IconLayers className="h-4 w-4" /> Insert template
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-parchment-200 bg-parchment-50 p-4 dark:border-navy-700 dark:bg-navy-800">
        <textarea
          value={json}
          onChange={(e) => setJson(e.target.value)}
          rows={10}
          placeholder="Paste quiz JSON here — one CMO/CAO, or an array of many. Code fences are fine."
          style={{ fontSize: "16px" }}
          className="w-full rounded-lg border border-parchment-200 bg-parchment p-2.5 font-mono text-navy-900 focus:outline-none dark:border-navy-700 dark:bg-navy-900 dark:text-parchment-50"
        />
        {error && <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-red-50 p-2.5 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300"><IconWarning className="mt-0.5 h-4 w-4 flex-shrink-0" /> {error}</p>}
        {success && <p className="mt-2 rounded-lg bg-verdigris/10 p-2.5 text-sm text-verdigris dark:bg-verdigris/20 dark:text-verdigris-300">{success}</p>}
        <div className="mt-2 flex justify-end">
          <button onClick={handleImport} disabled={!json.trim()} className="min-h-[42px] rounded-lg bg-navy-900 px-5 py-2 text-sm font-semibold text-white disabled:opacity-40 dark:bg-navy-700">
            Import
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-parchment-200 bg-parchment-50 p-4 dark:border-navy-700 dark:bg-navy-800">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Dev preview ({list.length})</h3>
          {list.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {["CMO", "CAO"].filter((t) => list.some((i) => i.type === t)).map((t) => (
                <button key={t} onClick={() => download(`${t.toLowerCase()}-quizzes-all.json`, exportAllQuizJson(t))} className={`${btn} flex items-center gap-1.5 border-parchment-200 text-slate-600 dark:border-navy-700 dark:text-slate-300`}>
                  <IconDownload className="h-3.5 w-3.5" /> All {t}
                </button>
              ))}
              <button onClick={handleClear} className={`${btn} border-red-200 text-red-600 dark:border-red-800 dark:text-red-400`}>Clear</button>
            </div>
          )}
        </div>
        {list.length === 0 && <p className="text-sm text-slate-400">No quiz imported yet.</p>}
        <ul className="space-y-2">
          {list.map((it) => (
            <li key={it.id} className="rounded-lg border border-parchment-200 p-3 dark:border-navy-700">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-navy-900 dark:text-parchment-50">{it.label}</p>
                  <p className="text-xs text-slate-400">L1: {it.l1} questions · L2: {it.l2} questions</p>
                  {!it.hasIssuance && <p className="flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400"><IconWarning className="h-3 w-3" /> {it.label} isn't imported yet — no Quiz button until it is.</p>}
                </div>
                <div className="flex flex-shrink-0 gap-2">
                  <button onClick={() => download(issuanceQuizFileName(it.id), exportIssuanceQuizJson(it.id))} className="flex items-center gap-1 rounded-lg border border-parchment-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:border-navy-700 dark:text-slate-300"><IconDownload className="h-3 w-3" /> JSON</button>
                  <button onClick={() => handleDelete(it.id, it.label)} className="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-600 dark:border-red-800 dark:text-red-400">✕</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
```

## File: ./frontend/src/pages/IssuanceQuizHub.jsx
```
import { useState, useMemo } from "react";
import IssuanceQuizModal from "../components/IssuanceQuiz";
import { listIssuanceQuizzes } from "../issuanceQuizStore";

// Quiz/Exam → "CMO / CAO" subject.
// Lists every CMO / CAO that has a quiz (name/title + number like "07-2027"), grouped by year.
// Tapping one opens that issuance's level picker (Level 1 / Level 2) right here, inline.
// The Quiz button inside each CMO / CAO page still works as before.

const IconScroll = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9-9-9Z" /><circle cx="7.6" cy="7.6" r="1.1" fill="currentColor" stroke="none" />
  </svg>
);
const IconFile = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M6 3h9l5 5v13H6Z" /><path d="M15 3v5h5" />
  </svg>
);
const IconSearch = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" />
  </svg>
);
const IconQuiz = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <rect x="3.5" y="3.5" width="17" height="17" rx="3" /><path d="M8 12l2.5 2.5L16 9" />
  </svg>
);
const IconBack = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}>
    <path d="M15 6l-6 6 6 6" />
  </svg>
);

const TYPES = [
  { id: "CMO", label: "CMO", Icon: IconScroll },
  { id: "CAO", label: "CAO", Icon: IconFile },
];

export default function IssuanceQuizHub({ onBack }) {
  const [type, setType] = useState("CMO");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState(null); // { id, label, title }
  const [collapsedYears, setCollapsedYears] = useState({});

  const items = useMemo(() => listIssuanceQuizzes(type), [type, selected]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return items;
    return items.filter((i) => `${i.label} ${i.number} ${i.title} ${i.subject}`.toLowerCase().includes(s));
  }, [items, q]);

  const groups = useMemo(() => {
    const m = new Map();
    for (const it of filtered) {
      const y = it.year || "Undated";
      if (!m.has(y)) m.set(y, []);
      m.get(y).push(it);
    }
    return [...m.entries()];
  }, [filtered]);

  if (selected) {
    return (
      <div className="mx-auto max-w-2xl p-4">
        <IssuanceQuizModal
          embedded
          issuance={selected}
          backLabel={`← Back to ${type} list`}
          onClose={() => setSelected(null)}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl p-4">
      <button
        onClick={onBack}
        className="mb-3 flex h-9 items-center gap-1 rounded-full px-3 text-sm font-medium text-slate-600 active:bg-parchment dark:text-slate-300 dark:active:bg-navy-800"
      >
        <IconBack className="h-4 w-4" aria-hidden /> Subjects
      </button>

      <div className="mb-3 flex gap-1.5">
        {TYPES.map((t) => (
          <button
            key={t.id}
            onClick={() => { setType(t.id); setQ(""); }}
            className={`flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors ${
              type === t.id
                ? "bg-navy-900 text-white dark:bg-navy-700"
                : "bg-slate-100 text-slate-600 active:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:active:bg-slate-700"
            }`}
          >
            <t.Icon className="h-4 w-4" aria-hidden /> {t.label}
          </button>
        ))}
      </div>

      <div className="mb-3 flex items-center gap-2 rounded-xl border border-parchment-200 bg-parchment-50 px-3 dark:border-navy-700 dark:bg-navy-800">
        <span className="text-slate-400 dark:text-slate-500" aria-hidden><IconSearch className="h-4 w-4" /></span>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={`Search ${type} (number or title)`}
          style={{ fontSize: "16px" }}
          className="min-w-0 flex-1 border-none bg-transparent py-2 text-navy-900 placeholder:text-slate-400 focus:outline-none dark:text-parchment-50"
        />
        {q && <button onClick={() => setQ("")} className="text-slate-400" aria-label="Clear">✕</button>}
      </div>

      {items.length === 0 && (
        <div className="rounded-lg bg-parchment-50 p-6 text-center text-sm text-slate-500 dark:bg-navy-800 dark:text-slate-400">
          <IconQuiz className="mx-auto mb-1 h-7 w-7 text-slate-300 dark:text-slate-600" aria-hidden />
          <p className="font-medium">No {type} quizzes yet.</p>
        </div>
      )}
      {items.length > 0 && filtered.length === 0 && (
        <p className="p-3 text-center text-sm text-slate-400">No match for “{q}”.</p>
      )}

      {groups.map(([year, list]) => {
        const collapsed = !q && collapsedYears[year];
        return (
          <div key={year} className="mb-2">
            <button
              onClick={() => setCollapsedYears((p) => ({ ...p, [year]: !p[year] }))}
              className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left active:bg-parchment dark:active:bg-navy-800"
            >
              <span className="text-sm font-bold uppercase tracking-wide text-navy-800 dark:text-slate-300">
                {year} <span className="font-normal text-slate-400">· {list.length}</span>
              </span>
              <span className="text-xs text-slate-400 dark:text-slate-500">{collapsed ? "▸" : "▾"}</span>
            </button>
            {!collapsed && (
              <ul className="space-y-2">
                {list.map((it) => (
                  <li key={it.id}>
                    <button
                      onClick={() => setSelected({ id: it.id, label: it.label, title: it.title })}
                      className="flex w-full items-center gap-3 rounded-lg border border-parchment-200 bg-parchment-50 p-3.5 text-left active:bg-parchment dark:border-navy-700 dark:bg-navy-800 dark:active:bg-navy-700/50"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-navy-900 dark:text-parchment-50">{it.label}</p>
                        {it.title && (
                          <p className="mt-0.5 line-clamp-2 text-sm text-slate-600 dark:text-slate-300">{it.title}</p>
                        )}
                        <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                          {[it.l1 > 0 && `L1: ${it.l1}`, it.l2 > 0 && `L2: ${it.l2}`].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <span className="flex-shrink-0 text-slate-300 dark:text-slate-600" aria-hidden>→</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}
```

## File: ./frontend/src/quizContext.js
```
// Quiz generation — builds the "Copy Quiz Template" clipboard payload for one Title.
// The prompt instructs the AI to SELECTIVELY generate quiz questions for the most
// important and testable provisions, like a professor curating an exam.
//
// Flow: tap the 📝 button next to a Title in the sidebar -> this builds a
// prompt containing instructions + the full text of every node in that
// title, each tagged with its unique ID -> paste into an AI -> paste the
// AI's JSON answer into Dev Panel -> Import Quiz JSON.

function flattenForQuiz(node, lines = []) {
  const label = `${(node.node_type || "").toUpperCase()} ${node.node_number || ""}`.trim();
  const heading = node.title ? `${label} — ${node.title}` : label;
  if (node.content) {
    lines.push(`[ID: ${node.id}] ${heading}`);
    lines.push(node.content.trim());
    lines.push("");
  } else if (node.title) {
    lines.push(`[ID: ${node.id}] ${heading}`);
    lines.push("");
  }
  if (node.children) {
    for (const child of node.children) flattenForQuiz(child, lines);
  }
  return lines;
}

function collectQuizIds(node, ids = []) {
  if (node.content) ids.push(node.id);
  if (node.children) {
    for (const child of node.children) collectQuizIds(child, ids);
  }
  return ids;
}

export const QUIZ_MASTER_PROMPT = `🧠 QUIZ GENERATION — SELECTIVE & CUBLE-ALIGNED (CMTA RA 10863)

You are an expert Customs law professor and CuBLE exam developer. Your task is to create a high-quality, selective 5-level quiz system for a Philippine law-study app covering RA 10863, the Customs Modernization and Tariff Act (CMTA).

🎯 TARGET AUDIENCE: BSCA students and Customs Broker Licensure Examination (CuBLE) reviewees.
🔍 SOURCE: The official CMTA text provided below. Do NOT invent facts not stated in the text.
🌐 WEB SEARCH: You MAY use web search (if available) to verify CuBLE exam patterns, frequently tested topics, and board exam trends — but your answers must ALWAYS be based on the actual CMTA text provided.

---
📋 SELECTION RULE — YOU ARE THE PROFESSOR

You are given a list of IDs and their full text below.

Your task is to SELECTIVELY generate quiz questions for the MOST IMPORTANT and TESTABLE provisions — just like a professor would when designing a board exam review.

DO NOT generate a question for every single ID.
DO NOT force questions for repetitive, minor, or purely procedural provisions.

CHOOSE the provisions that are:
- Frequently tested in CuBLE (e.g., definitions, penalties, procedures, exceptions)
- Core principles (Declaration of Policy, Definition of Terms, Importation rules)
- Thresholds, percentages, deadlines (e.g., 15 days, 30 days, 100% ad valorem)
- Key distinctions (Abatement vs Refund, Entry vs Admission, Outright vs Technical Smuggling)
- Practical application scenarios (seizure, forfeiture, assessment, protest)
- Board exam favorite topics (Flexible Clause, AEO, Rules of Origin, Valuation Methods)
- Unique or landmark provisions

SKIP provisions that are:
- Purely procedural or administrative (e.g., reporting requirements, record-keeping)
- Repetitive or redundant across multiple sections
- Too minor or rarely tested in board exams
- Already covered by a more important provision

The number of questions you generate should be based on the educational importance and testability of the provisions — there is no fixed minimum or maximum. Focus on quality over quantity. A good exam covers the most critical topics without being exhaustive.

IMPORTANT: Whichever IDs you choose to cover for THIS Title, reuse that SAME set of IDs across every level (1 through 5) if you are asked to generate more than one level later for this Title. This keeps every level's question count consistent.

---
📋 CRITICAL: THE "_title" FIELD MUST STAY IDENTICAL ACROSS ALL 5 LEVELS

This app merges quiz batches by matching the "_title" string EXACTLY (case-insensitive, whitespace-trimmed only — no other normalization). If Level 1, Level 2, Level 3, Level 4, and Level 5 are generated as separate outputs for the SAME Title, every single output MUST use the exact same "_title" value. Do NOT append "Level 1", "Batch 2", "Easy", "Normal", etc. to it, and do NOT reword it between levels. Otherwise the app creates separate, duplicate-looking groups instead of one merged quiz set with all 5 level buttons working correctly.

Derive the "_title" from the Title heading found at the top of the FULL TEXT section below (e.g. a line like "TITLE I — PRELIMINARY PROVISIONS" becomes "_title": "Title I – Preliminary Provisions"). If the person tells you to use a specific exact "_title" string, use that instead — it takes priority, since it guarantees the string matches whatever was used for the other levels of this same Title.

---
📋 OUTPUT FORMAT

If asked to generate ONE level at a time (most common), output ONLY that level, nested under each selected ID:

{
  "_title": "Title I – Preliminary Provisions",
  "<selectedID>": {
    "level1": {
      "question": "...",
      "choices": { "A": "...", "B": "...", "C": "...", "D": "..." },
      "correct": "A",
      "reason": "..."
    }
  }
}

If asked to generate ALL 5 levels at once, nest every level under the same ID instead:

{
  "_title": "Title I – Preliminary Provisions",
  "<selectedID>": {
    "level1": { "question": "...", "choices": {...}, "correct": "A", "reason": "..." },
    "level2": { "question": "...", "choices": {...}, "correct": "B", "reason": "..." },
    "level3": { "question": "...", "choices": {...}, "correct": "C", "reason": "..." },
    "level4": { "question": "...", "choices": {...}, "correct": "D", "reason": "..." },
    "level5": { "question": "...", "correct": "The exact answer text", "reason": "..." }
  }
}

Note: Level 5 never has a "choices" field — it is identification-only.

Output ONLY the JSON object. No markdown code fences, no extra commentary before or after it.

---
📋 CRITICAL: THE "reason" FIELD MUST BE PLAIN TEXT — NO MARKDOWN

The app displays "reason" inside a plain paragraph tag with no markdown rendering whatsoever. Do NOT use any of the following inside "reason":
- Bold markers (**text**)
- Blockquote markers (>)
- Headers (#)
- Emoji section icons (book, lightbulb, checkmark, etc.)
- Forced line breaks

Instead, write "reason" as ONE flat, well-punctuated paragraph, 3-4 sentences max, following this structure:

"Correct answer: [letter]. Section [X]([paragraph letter if any]) of the CMTA states: '[exact verbatim wording from the source text].' [1-2 sentence tip explaining the key distinction, common trap, or why the other choices are wrong.]"

Rules:
- Quote the EXACT wording from the source text, inside straight single or double quotes — never paraphrase the legal text itself.
- No icons, no markdown symbols, no forced line breaks — everything flows as normal prose.
- Level 1 reasons are written in Tagalog, but the quoted legal text itself stays in English inside quotes.
- Levels 2-5 reasons are written fully in English.

EXAMPLE (Level 2): "reason": "Correct answer: C. Section 101 of the CMTA states the State's policy is to 'efficiently facilitate international trade,' not restrict it, while also aiming to 'prevent and curtail any form of customs fraud and illegal acts.' Choice C reverses this intent, which contradicts the law's actual goal of facilitation with fraud control."

EXAMPLE (Level 1): "reason": "Tamang sagot: C. Ayon sa Section 101, layunin ng estado na 'efficiently facilitate international trade' o padaliin ang international trade, hindi ito paghigpitan. Mali ang choice C dahil sinasabi nitong dapat limitahan ang import."

---
🎯 LEVEL GUIDE:

🟢 LEVEL 1 — EASY (Tagalog Foundation)
- Language: Tagalog
- Purpose: Build foundation before transitioning to English.
- Question Types: Definition of Terms, True or False (presented as 4 choices), Best Answer, Simple Scenario-Based Questions.
- Example (True or False): "Ang Bureau of Customs ay nasa ilalim ng Department of Finance." Choices: A. True, B. False, C. Partially True, D. Cannot be Determined
- Keep it simple. Focus on basic understanding.

🔵 LEVEL 2 — NORMAL (English Foundation)
- Language: English
- Purpose: Introduce students to the official legal language used in the CMTA and CuBLE.
- Question Types: Definition of Terms, Focus on customs terminology, legal definitions, basic concepts, section identification.
- Keep it straightforward. Test memory and recognition.

🟠 LEVEL 3 — MEDIUM (Legal Analysis)
- Language: English
- Purpose: Develop analytical thinking similar to actual board exam questions.
- Question Types: Best Answer, Focus: Interpretation, Exceptions, Comparing provisions, Applying legal principles.
- Require deeper understanding, not just rote memorization.

🟣 LEVEL 4 — MEDIUM PRO (Real-World Application)
- Language: English
- Purpose: Train students to apply CMTA provisions in realistic customs situations.
- Question Types: Scenario-Based Questions
- Scenarios include: Importation, Exportation, Customs valuation, Tariff classification, Seizure and forfeiture, Customs procedures, Realistic business transactions.
- Make the scenarios practical and relatable to actual customs operations in the Philippines (seaports, airports, PEZA, Clark, Subic, Free Zones).

🔴 LEVEL 5 — WILL DONE (Hard / Mastery Mode)
- Language: English
- Purpose: Measure true mastery without relying on answer choices.
- Question Types: Identification — user manually types the answer.
- Question Types: Definition of Terms, Best Answer, Scenario-Based Questions, Mixed Board-Style Questions.
- The correct answer should be a single, clear, unambiguous term or short phrase.
- The app will handle case-insensitive matching, so the correct answer must be spelled correctly.
- No choices — this tests recall, not recognition.

---
📋 BOARD EXAM INSIGHTS (Use web search if available)

If you have web search capability, use it to verify:
- Which CMTA topics are frequently tested in the CuBLE (Customs Broker Licensure Examination)
- Common board exam question patterns (e.g., "Which is NOT a valid...," "Except...," "What is the correct...,")
- Frequently asked definitions, percentages, deadlines, and distinctions
- Real board exam trends from recent years

Your questions should mimic actual CuBLE question quality and difficulty.

---
📋 IMPORTANT REMINDERS

- DO NOT generate questions for every ID — be selective.
- Choose IDs that are testable, important, and board-exam relevant.
- Use web search (if available) to verify CuBLE exam patterns.
- Your JSON must only include the IDs you selected.
- Skip IDs that are repetitive, procedural, or minor.
- Focus on quality over quantity — there is no fixed number of questions.
- Keep the exact same "_title" across every level you generate for this Title.
- The "reason" field must be plain flat prose — no markdown, no icons, no line breaks.

---
📋 IDs available (you choose which to cover — do not feel obligated to cover all):

IDs to cover: `;

export function copyQuizPromptForTitle(titleTree) {
  const fullText = flattenForQuiz(titleTree).join("\n");
  const ids = collectQuizIds(titleTree);

  return `${QUIZ_MASTER_PROMPT} ${ids.join(", ")}

=== FULL TEXT (use this as your source of truth) ===
${fullText}`;
}

// Legacy export — kept for backward compatibility
export function buildQuizPromptForTitle(titleTree) {
  return copyQuizPromptForTitle(titleTree);
}
```

## File: ./frontend/src/quizStore.js
```
// Quiz storage: lets you paste AI-generated quiz JSON (per title/level) and have
// it saved permanently in localStorage. When importing multiple batches with
// the same _title, entries are MERGED instead of overwritten.
//
// Title label: optional. Add a top-level "_title" key in the pasted JSON
// (e.g. { "_title": "CMTA Title I - Level 1 Batch", "393": {...} }) to name the batch.
// Importing Level 2 with the same _title will merge with Level 1.
// Matching is case-insensitive and ignores leading/trailing spaces, so
// "Title I" and "title i " will merge into the same batch instead of
// silently creating a duplicate one.

const STORE_KEY = "customsLaw_quizImports";

function emptyStore() {
  return { batches: {}, entries: {} };
}

function loadStore() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw);
    return {
      batches: parsed.batches || {},
      entries: parsed.entries || {}
    };
  } catch {
    return emptyStore();
  }
}

function saveStore(store) {
  localStorage.setItem(STORE_KEY, JSON.stringify(store));
}

function normalizeLabel(label) {
  return String(label || "").trim().toLowerCase();
}

export function getImportedQuizEntry(nodeId) {
  const store = loadStore();
  return store.entries[String(nodeId)] || null;
}

export function getAllQuizBatches() {
  const store = loadStore();
  return Object.values(store.batches).sort((a, b) => b.importedAt.localeCompare(a.importedAt));
}

export function getQuizBatchEntries(batchId) {
  const store = loadStore();
  const batch = store.batches[batchId];
  if (!batch) return [];
  return batch.nodeIds.map((id) => ({ id, ...(store.entries[id] || {}) }));
}

// Flattens batches + entries into { id: { _title, level1, level2, ... } } —
// the SAME shape used by the shipped frontend/src/data/quizData.json static
// file. This is the fix for the "everything shows up as Untitled" bug: the
// title now travels with each question instead of only living on the batch,
// so the live import preview and the final baked-in file always agree.
export function getFlattenedEntries() {
  const store = loadStore();
  const flat = {};
  for (const batch of Object.values(store.batches)) {
    for (const id of batch.nodeIds) {
      if (store.entries[id]) {
        flat[id] = { _title: batch.label, ...store.entries[id] };
      }
    }
  }
  return flat;
}

export function importQuizJson(jsonText) {
  const parsed = JSON.parse(jsonText);
  const rawLabel = parsed._title;
  if (parsed._title !== undefined) delete parsed._title;
  const ids = Object.keys(parsed);
  if (!ids.length) throw new Error("The pasted JSON is empty.");

  const store = loadStore();

  let existingBatchId = null;
  const label = (rawLabel && String(rawLabel).trim()) || null;

  if (label) {
    const normalized = normalizeLabel(label);
    for (const [bId, batch] of Object.entries(store.batches)) {
      if (normalizeLabel(batch.label) === normalized) {
        existingBatchId = bId;
        break;
      }
    }
  }

  for (const id of ids) {
    const existing = store.entries[id];
    store.entries[id] = existing ? { ...existing, ...parsed[id] } : parsed[id];
  }

  if (existingBatchId) {
    const batch = store.batches[existingBatchId];
    const existingIds = new Set(batch.nodeIds);
    for (const id of ids) {
      if (!existingIds.has(id)) batch.nodeIds.push(id);
    }
    batch.importedAt = new Date().toISOString();
  } else {
    const batchId = `qb_${Date.now()}`;
    const fallback = `Import – ${new Date().toLocaleString("en-PH", {
      month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
    })}`;
    store.batches[batchId] = {
      id: batchId,
      label: label || fallback,
      importedAt: new Date().toISOString(),
      nodeIds: ids
    };
  }

  saveStore(store);

  const count = Object.keys(store.entries).length;
  return { count, label: label || "New batch" };
}

export function renameQuizBatch(batchId, newLabel) {
  const store = loadStore();
  if (!store.batches[batchId]) return;
  const trimmed = newLabel.trim();
  if (trimmed) store.batches[batchId].label = trimmed;
  saveStore(store);
}

export function updateQuizEntry(nodeId, fields) {
  const store = loadStore();
  if (!store.entries[nodeId]) return;
  store.entries[nodeId] = { ...store.entries[nodeId], ...fields };
  saveStore(store);
}

export function deleteQuizEntry(nodeId) {
  const store = loadStore();
  delete store.entries[nodeId];
  for (const bId in store.batches) {
    store.batches[bId].nodeIds = store.batches[bId].nodeIds.filter((id) => id !== nodeId);
    if (store.batches[bId].nodeIds.length === 0) delete store.batches[bId];
  }
  saveStore(store);
}

export function deleteQuizBatch(batchId) {
  const store = loadStore();
  const batch = store.batches[batchId];
  if (!batch) return;
  for (const id of batch.nodeIds) {
    let usedElsewhere = false;
    for (const [bId, b] of Object.entries(store.batches)) {
      if (bId !== batchId && b.nodeIds.includes(id)) { usedElsewhere = true; break; }
    }
    if (!usedElsewhere) delete store.entries[id];
  }
  delete store.batches[batchId];
  saveStore(store);
}

export function getQuizExportAllJson() {
  return JSON.stringify(getFlattenedEntries(), null, 2);
}

export function saveRawQuizEntries(jsonText) {
  const parsed = JSON.parse(jsonText);
  const store = loadStore();
  for (const id of Object.keys(parsed)) {
    const existing = store.entries[id];
    store.entries[id] = existing ? { ...existing, ...parsed[id] } : parsed[id];
  }
  saveStore(store);
}

export function clearAllQuizImports() {
  saveStore(emptyStore());
}

export function getQuizImportedCount() {
  return Object.keys(loadStore().entries).length;
}

const LAST_POSITION_KEY = "customsLaw_quizLastPosition";

export function saveLastQuizPosition(title, level) {
  try {
    localStorage.setItem(LAST_POSITION_KEY, JSON.stringify({ title, level, updatedAt: new Date().toISOString() }));
  } catch {}
}

export function getLastQuizPosition() {
  try {
    return JSON.parse(localStorage.getItem(LAST_POSITION_KEY) || "null");
  } catch {
    return null;
  }
}
```

## File: ./frontend/src/subjectQuizStore.js
```
// Generic, per-subject quiz storage para sa CL / CDP / TL / PC.
// Bawat subject ay may sariling localStorage key — hiwalay talaga sa
// frontend/src/quizStore.js (RA10863), kaya walang epekto doon.
//
// Content format (flat — walang titles, walang levels):
//   {
//     "_batch": "Items 1-10",   // optional label ng import na ito
//     "1": { "question": "...", "choices": {"A":"...","B":"...","C":"..."}, "correct": "A", "reason": "..." },
//     "2": { ... }
//   }
//
// Walang limit sa bilang ng batches/items. Kung same "_batch" label ang
// gamit mo ulit, doon lang siya mag-me-merge — kung iba, bagong batch.

function contentKey(subjectId) {
  return `customsLaw_subjectQuiz_${subjectId}`;
}
function progressKey(subjectId) {
  return `customsLaw_subjectProgress_${subjectId}`;
}

function emptyStore() {
  return { batches: {}, entries: {} };
}

function loadStore(subjectId) {
  try {
    const raw = localStorage.getItem(contentKey(subjectId));
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw);
    return { batches: parsed.batches || {}, entries: parsed.entries || {} };
  } catch {
    return emptyStore();
  }
}

function saveStore(subjectId, store) {
  localStorage.setItem(contentKey(subjectId), JSON.stringify(store));
}

function normalizeLabel(label) {
  return String(label || "").trim().toLowerCase();
}

function numericSort(a, b) {
  const na = parseFloat(a);
  const nb = parseFloat(b);
  if (!isNaN(na) && !isNaN(nb) && na !== nb) return na - nb;
  return String(a).localeCompare(String(b), undefined, { numeric: true });
}

export function getAllEntries(subjectId) {
  return loadStore(subjectId).entries;
}

export function getSortedItemIds(subjectId) {
  const entries = getAllEntries(subjectId);
  return Object.keys(entries).sort(numericSort);
}

export function getAllBatches(subjectId) {
  const store = loadStore(subjectId);
  return Object.values(store.batches).sort((a, b) => b.importedAt.localeCompare(a.importedAt));
}

export function getBatchEntries(subjectId, batchId) {
  const store = loadStore(subjectId);
  const batch = store.batches[batchId];
  if (!batch) return [];
  return batch.itemIds.map((id) => ({ id, ...(store.entries[id] || {}) }));
}

export function getImportedCount(subjectId) {
  return Object.keys(loadStore(subjectId).entries).length;
}

// Mag-import ng isang flat batch para sa isang subject. Returns { count, label, skipped }.
export function importSubjectQuizJson(subjectId, jsonText) {
  const parsed = JSON.parse(jsonText);
  const rawLabel = parsed._batch;
  if (parsed._batch !== undefined) delete parsed._batch;
  if (parsed._title !== undefined) delete parsed._title; // fallback kung "_title" ang nagamit mo dati

  // Huwag ibagsak ang BUONG batch dahil lang sa iilang sirang item —
  // i-skip na lang ang mga invalid, at ituloy ang pag-import ng mga valid.
  const skipped = [];
  for (const id of Object.keys(parsed)) {
    const item = parsed[id];
    const invalid =
      !item || typeof item !== "object" ||
      !item.question || typeof item.question !== "string" || !item.question.trim() ||
      !item.correct || typeof item.correct !== "string" || !item.correct.trim();
    if (invalid) {
      skipped.push(id);
      delete parsed[id];
    }
  }

  const ids = Object.keys(parsed);
  if (!ids.length) {
    throw new Error(
      skipped.length
        ? `Nothing imported: all ${skipped.length} items are missing a "question" or "correct" answer (IDs: ${skipped.slice(0, 10).join(", ")}${skipped.length > 10 ? "…" : ""}).`
        : "The pasted JSON is empty."
    );
  }

  const store = loadStore(subjectId);

  let existingBatchId = null;
  const label = (rawLabel && String(rawLabel).trim()) || null;
  if (label) {
    const normalized = normalizeLabel(label);
    for (const [bId, batch] of Object.entries(store.batches)) {
      if (normalizeLabel(batch.label) === normalized) { existingBatchId = bId; break; }
    }
  }

  for (const id of ids) {
    const existing = store.entries[id];
    store.entries[id] = existing ? { ...existing, ...parsed[id] } : parsed[id];
  }

  if (existingBatchId) {
    const batch = store.batches[existingBatchId];
    const existingIds = new Set(batch.itemIds);
    for (const id of ids) { if (!existingIds.has(id)) batch.itemIds.push(id); }
    batch.importedAt = new Date().toISOString();
  } else {
    const sorted = [...ids].sort(numericSort);
    const batchId = `sb_${Date.now()}`;
    const fallback = `Items ${sorted[0]}–${sorted[sorted.length - 1]}`;
    store.batches[batchId] = {
      id: batchId,
      label: label || fallback,
      importedAt: new Date().toISOString(),
      itemIds: ids,
    };
  }

  saveStore(subjectId, store);
  if (skipped.length) {
    console.warn(`[${subjectId}] Skipped ${skipped.length} invalid item(s) during import:`, skipped);
  }
  return { count: Object.keys(store.entries).length, label: label || "New batch", skipped };
}

export function renameBatch(subjectId, batchId, newLabel) {
  const store = loadStore(subjectId);
  if (!store.batches[batchId]) return;
  const trimmed = newLabel.trim();
  if (trimmed) store.batches[batchId].label = trimmed;
  saveStore(subjectId, store);
}

export function deleteBatch(subjectId, batchId) {
  const store = loadStore(subjectId);
  const batch = store.batches[batchId];
  if (!batch) return;
  for (const id of batch.itemIds) {
    let usedElsewhere = false;
    for (const [bId, b] of Object.entries(store.batches)) {
      if (bId !== batchId && b.itemIds.includes(id)) { usedElsewhere = true; break; }
    }
    if (!usedElsewhere) delete store.entries[id];
  }
  delete store.batches[batchId];
  saveStore(subjectId, store);
}

export function deleteItem(subjectId, itemId) {
  const store = loadStore(subjectId);
  delete store.entries[itemId];
  for (const bId in store.batches) {
    store.batches[bId].itemIds = store.batches[bId].itemIds.filter((id) => id !== itemId);
    if (store.batches[bId].itemIds.length === 0) delete store.batches[bId];
  }
  saveStore(subjectId, store);
}

export function getExportAllJson(subjectId) {
  return JSON.stringify(getAllEntries(subjectId), null, 2);
}

export function saveRawEntries(subjectId, jsonText) {
  const parsed = JSON.parse(jsonText);
  const store = loadStore(subjectId);
  for (const id of Object.keys(parsed)) {
    const existing = store.entries[id];
    store.entries[id] = existing ? { ...existing, ...parsed[id] } : parsed[id];
  }
  saveStore(subjectId, store);
}

export function clearAllImports(subjectId) {
  saveStore(subjectId, emptyStore());
}

// ---------- Progress (resume kung saan huling nag-stop) ----------

export function getSubjectProgress(subjectId) {
  try {
    const raw = localStorage.getItem(progressKey(subjectId));
    if (!raw) return { answers: {}, currentIndex: 0 };
    const parsed = JSON.parse(raw);
    return { answers: parsed.answers || {}, currentIndex: parsed.currentIndex || 0 };
  } catch {
    return { answers: {}, currentIndex: 0 };
  }
}

export function saveSubjectProgress(subjectId, progress) {
  try {
    const payload = { ...progress, updatedAt: new Date().toISOString() };
    localStorage.setItem(progressKey(subjectId), JSON.stringify(payload));
  } catch {}
}

export function resetSubjectProgress(subjectId) {
  localStorage.removeItem(progressKey(subjectId));
}

// Stats para sa dalawang progress circle sa dashboard.
export function getSubjectStats(subjectId) {
  const entries = getAllEntries(subjectId);
  const itemIds = Object.keys(entries);
  const total = itemIds.length;
  const progress = getSubjectProgress(subjectId);
  const answeredIds = Object.keys(progress.answers).filter((id) => entries[id]);
  const answeredCount = answeredIds.length;
  const correctCount = answeredIds.filter((id) => progress.answers[id] === entries[id].correct).length;
  return {
    total,
    answeredCount,
    correctCount,
    percentAnswered: total ? (answeredCount / total) * 100 : 0,
    percentCorrect: answeredCount ? (correctCount / answeredCount) * 100 : 0,
  };
}

// ============================================================
// DEFAULT SEED — auto-import from JSON files if empty
// ============================================================
import defaultCL from './data/defaultQuizzes/cl.json';
import defaultCDP from './data/defaultQuizzes/cdp.json';
import defaultTL from './data/defaultQuizzes/tl.json';
import defaultPC from './data/defaultQuizzes/pc.json';
import defaultTCP from './data/defaultQuizzes/tcp.json';

const defaultDataMap = {
  cl: defaultCL,
  cdp: defaultCDP,
  tl: defaultTL,
  pc: defaultPC,
  tcp: defaultTCP,
};

export function seedDefaultQuizzes() {
  for (const [subjectId, data] of Object.entries(defaultDataMap)) {
    const existing = getAllEntries(subjectId);
    if (Object.keys(existing).length === 0) {
      try {
        const jsonString = JSON.stringify(data);
        const result = importSubjectQuizJson(subjectId, jsonString);
        const skippedNote = result.skipped.length ? `, skipped ${result.skipped.length} invalid: ${result.skipped.join(", ")}` : "";
        console.log(`✅ Seeded default quiz for ${subjectId} (${result.count} items${skippedNote})`);
      } catch (e) {
        console.warn(`Failed to seed ${subjectId}:`, e);
      }
    }
  }
}
```

## File: ./frontend/src/firebase.js
```
// Firebase setup — Google Sign-In + Firestore (user profile at subscriptions)
import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { getFirestore, enableIndexedDbPersistence } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyARhpqrQM2WysnLDYNi7zHAm7gnsJt4X5I",
  authDomain: "ra10863.firebaseapp.com",
  projectId: "ra10863",
  storageBucket: "ra10863.firebasestorage.app",
  messagingSenderId: "160101866737",
  appId: "1:160101866737:web:3fce8b9e40a9139b211d50",
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const googleProvider = new GoogleAuthProvider();

// Local IndexedDB cache para may bumabalik pang datos (profile, subscriptions)
// kahit walang internet — kailangan lalo na sa APK offline-first na app.
enableIndexedDbPersistence(db).catch((err) => {
  console.warn("Firestore offline persistence not enabled:", err.code || err);
});
```

## File: ./frontend/src/authContext.jsx
```
import { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from "react";
import {
  signInWithRedirect, signInWithPopup, getRedirectResult, onAuthStateChanged, signOut,
  setPersistence, indexedDBLocalPersistence, signInWithCredential, GoogleAuthProvider,
} from "firebase/auth";
import { doc, getDoc, setDoc, updateDoc, serverTimestamp, onSnapshot, runTransaction, getDocFromServer } from "firebase/firestore";
import { auth, db, googleProvider } from "./firebase";
import { FirebaseAuthentication } from "@capacitor-firebase/authentication";
import { setServerClock, persistClock, getAccess, hasAnyPractice, TRIAL_DAYS, serverNow } from "./access";
import { LEGAL_VERSION } from "./legalContent";

const DEVICE_ID_KEY = "cuble_deviceId";
const PENDING_SIGNIN_KEY = "cuble_pendingSignIn";
const PROFILE_CACHE_KEY = "cuble_profileCache_";
const LEGAL_KEY = "cuble_legalAccepted_";
const LAST_UID_KEY = "cuble_lastUid";
// Minsan, pag-open ng app, unang sinasabi ni Firebase na "walang naka-login" (null) habang
// kinukuha pa niya mula sa indexedDB ang totoong naka-save na session — kahit may totoong
// naka-login na account. Kung may alam tayong dating naka-login (LAST_UID_KEY), huwag agad
// tanggapin ang unang "null": hintayin ang GRACE_MS na ito baka may susunod pang balita.
const AUTH_FLASH_GRACE_MS = 1500;

function readLocalLegal(uid) {
  if (!uid) return null;
  try { return JSON.parse(localStorage.getItem(LEGAL_KEY + uid)); } catch (_) { return null; }
}

function makeId() {
  if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
  return "dev-" + Date.now() + "-" + Math.random().toString(16).slice(2);
}

function getOrCreateDeviceId() {
  let id = localStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    id = makeId();
    localStorage.setItem(DEVICE_ID_KEY, id);
  }
  return id;
}

function guessDeviceLabel() {
  const ua = navigator.userAgent || "";
  if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) {
    return "CuBLE App (Android)";
  }
  if (/Android/i.test(ua)) return "Android · Chrome";
  if (/iPhone|iPad|iPod/i.test(ua)) return "iOS · Safari";
  return "Desktop · Browser";
}

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [needsFullName, setNeedsFullName] = useState(false);
  const [deviceLimitReached, setDeviceLimitReached] = useState(false);
  const [overlayOpen, setOverlayOpen] = useState(() => localStorage.getItem(PENDING_SIGNIN_KEY) === "1");
  const [authError, setAuthError] = useState(null);
  const [profileError, setProfileError] = useState(null);
  const [signingIn, setSigningIn] = useState(() => localStorage.getItem(PENDING_SIGNIN_KEY) === "1");
  const currentDeviceId = getOrCreateDeviceId();

  // ── Trial / App Access (oras ng server, real-time) ──────────────────
  const [serverData, setServerData] = useState(null);
  const [clockReady, setClockReady] = useState(false);
  const [tick, setTick] = useState(0);
  const [intentPlanId, setIntentPlanId] = useState(null);
  const initDoneFor = useRef(null);
  const uid = user ? user.uid : null;

  useEffect(() => {
    if (!uid) {
      setServerData(null);
      setClockReady(false);
      initDoneFor.current = null;
      return;
    }
    const ref = doc(db, "users", uid);
    const unsub = onSnapshot(
      ref,
      { includeMetadataChanges: true },
      (snap) => {
        if (!snap.exists()) return;
        setServerData(snap.data());
        // Hintayin ang totoong datos ng server (hindi cache) bago gumawa ng trial.
        if (snap.metadata.fromCache || snap.metadata.hasPendingWrites || initDoneFor.current === uid) return;
        initDoneFor.current = uid;
        (async () => {
          let applied = true;
          try {
            await runTransaction(db, async (tx) => {
              const s = await tx.get(ref);
              if (!s.exists()) { applied = false; return; }
              const d = s.data();
              const upd = { lastSeenAt: serverTimestamp() };
              // Isang beses lang ang trial bawat account; hindi na ulit kapag meron na
              // o kapag may bayad na practice subject na.
              if (!d.trial && !hasAnyPractice(d)) {
                upd.trial = { startedAt: serverTimestamp(), days: TRIAL_DAYS };
              }
              // The separate RA 10863 (CL) trial is retired: Level 1 is free for everyone now.
              tx.update(ref, upd);
            });
            if (!applied) { initDoneFor.current = null; return; }
            const fresh = await getDocFromServer(ref);
            const ls = fresh.data() && fresh.data().lastSeenAt;
            if (ls && ls.toMillis) setServerClock(ls.toMillis());
          } catch (e) {
            console.warn("trial/clock sync failed:", e);
          }
          setClockReady(true);
        })();
      },
      (err) => {
        console.warn("profile listener error:", err);
        setClockReady(true);
      }
    );
    const fallback = setTimeout(() => setClockReady(true), 6000);
    return () => { unsub(); clearTimeout(fallback); };
  }, [uid]);

  useEffect(() => {
    const id = setInterval(() => { setTick((t) => t + 1); persistClock(); }, 15000);
    return () => clearInterval(id);
  }, []);

  // "Last seen" heartbeat. Dati, lastSeenAt ay nagbabago lang kapag bagong bukas ang app
  // (at online). Ngayon nagbabago rin kapag bumalik ang app sa harap o nagka-internet ulit
  // (hanggang isang beses lang kada 6 na oras). Kapag offline, ipinipila ng Firestore ang write.
  useEffect(() => {
    if (!uid) return;
    const KEY = "cuble_seen_ping_" + uid;
    const ping = () => {
      try {
        if (document.visibilityState === "hidden") return;
        const last = Number(localStorage.getItem(KEY)) || 0;
        if (Date.now() - last < 6 * 60 * 60 * 1000) return;
        localStorage.setItem(KEY, String(Date.now()));
        updateDoc(doc(db, "users", uid), { lastSeenAt: serverTimestamp() })
          .catch(() => { try { localStorage.removeItem(KEY); } catch (_) {} });
      } catch (_) {}
    };
    document.addEventListener("visibilitychange", ping);
    window.addEventListener("online", ping);
    window.addEventListener("focus", ping);
    return () => {
      document.removeEventListener("visibilitychange", ping);
      window.removeEventListener("online", ping);
      window.removeEventListener("focus", ping);
    };
  }, [uid]);

  // Ang server data ang masusunod para sa access fields (real-time kapag nag-approve si admin).
  const mergedProfile = useMemo(() => {
    if (!profile || !serverData) return profile;
    const pick = {};
    ["subscriptions", "subscriptionExpiry", "appAccess", "trial", "clTrial", "createdAt", "pendingPurchases", "pendingAccess", "isAdmin", "bonuses"].forEach((k) => {
      pick[k] = serverData[k];
    });
    if (!pick.subscriptions) pick.subscriptions = profile.subscriptions;
    return { ...profile, ...pick };
  }, [profile, serverData]);

  const access = getAccess(mergedProfile, { clockReady });

  // ── Privacy Notice / Terms acceptance ───────────────────────────────
  // Accepted version is kept in Firestore (users/{uid}.legalAccepted) AND in localStorage,
  // so an offline user is not asked again and a changed LEGAL_VERSION asks everyone once more.
  const [legalTick, setLegalTick] = useState(0);
  const localLegal = useMemo(() => readLocalLegal(uid), [uid, legalTick]);
  const legalCandidates = [serverData && serverData.legalAccepted, mergedProfile && mergedProfile.legalAccepted, localLegal].filter(Boolean);
  const legalAccepted = legalCandidates.find((r) => r.version === LEGAL_VERSION) || legalCandidates[0] || null;
  const needsLegal = !!user && !!mergedProfile && !(legalAccepted && legalAccepted.version === LEGAL_VERSION);

  const syncProfile = useCallback(async (fbUser) => {
    setProfileError(null);
    try {
    const ref = doc(db, "users", fbUser.uid);
    const snap = await getDoc(ref);

    if (!snap.exists()) {
      const fresh = {
        email: fbUser.email || "",
        displayName: fbUser.displayName || "",
        photoURL: fbUser.photoURL || "",
        fullName: null,
        createdAt: serverTimestamp(),
        devices: [{ id: currentDeviceId, label: guessDeviceLabel(), lastActive: Date.now() }],
        subscriptions: { CL: false, TL: false, CDP: false, PC: false, TCP: false },
      };
      await setDoc(ref, fresh);
      setProfile(fresh);
      try { localStorage.setItem(PROFILE_CACHE_KEY + fbUser.uid, JSON.stringify(fresh)); } catch (_) {}
      setNeedsFullName(true);
      setDeviceLimitReached(false);
      return;
    }

    const data = snap.data();
    try { localStorage.setItem(PROFILE_CACHE_KEY + fbUser.uid, JSON.stringify(data)); } catch (_) {}
    const devices = data.devices || [];
    const existingIdx = devices.findIndex((d) => d.id === currentDeviceId);
    if (existingIdx !== -1) {
      const updated = [...devices];
      updated[existingIdx] = { ...updated[existingIdx], lastActive: Date.now() };
      setProfile({ ...data, devices: updated });
      setDeviceLimitReached(false);
    } else if (devices.length < 2) {
      const updated = [...devices, { id: currentDeviceId, label: guessDeviceLabel(), lastActive: Date.now() }];
      // Huwag hintayin ang server: kapag offline o mahina ang signal, mahahang ang app dito.
      // Ipinipila ng Firestore ang write at ipapadala kapag bumalik ang connection.
      updateDoc(ref, { devices: updated }).catch((e) => console.warn("device update failed:", e));
      setProfile({ ...data, devices: updated });
      setDeviceLimitReached(false);
    } else {
      setProfile(data);
      setDeviceLimitReached(true);
    }
    setNeedsFullName(!data.fullName);
    } catch (err) {
      console.warn("syncProfile failed:", err);
      setProfileError((err && err.code ? err.code : "error") + (err && err.message ? " — " + err.message : ""));
      let restored = false;
      try {
        const cached = localStorage.getItem(PROFILE_CACHE_KEY + fbUser.uid);
        if (cached) { setProfile(JSON.parse(cached)); restored = true; }
      } catch (_) {}
      if (!restored) {
        // Fallback: gamitin ang Google account info para hindi blangko ang profile.
        setProfile({
          email: fbUser.email || "",
          displayName: fbUser.displayName || "",
          photoURL: fbUser.photoURL || "",
          fullName: fbUser.displayName || fbUser.email || "",
          devices: [{ id: currentDeviceId, label: guessDeviceLabel(), lastActive: Date.now() }],
          subscriptions: { CL: false, TL: false, CDP: false, PC: false, TCP: false },
          _localOnly: true,
        });
        setNeedsFullName(false);
      }
      setDeviceLimitReached(false);
    }
  }, [currentDeviceId]);

  useEffect(() => {
    const loadGuard = setTimeout(() => setLoading(false), 8000);
    let settled = false; // naka-commit na ba tayo sa isang totoong auth state?
    let graceTimer = null;

    const commit = async (fbUser) => {
      settled = true;
      setUser(fbUser);
      if (fbUser) {
        try { localStorage.setItem(LAST_UID_KEY, fbUser.uid); } catch (_) {}
        let hasCached = false;
        try {
          const cached = localStorage.getItem(PROFILE_CACHE_KEY + fbUser.uid);
          if (cached) {
            const parsedCached = JSON.parse(cached);
            setProfile(parsedCached);
            setNeedsFullName(!parsedCached.fullName);
            hasCached = true;
          }
        } catch (_) {}
        if (hasCached) {
          setLoading(false);
          syncProfile(fbUser);
        } else {
          await syncProfile(fbUser);
          setLoading(false);
        }
      } else {
        try { localStorage.removeItem(LAST_UID_KEY); } catch (_) {}
        setProfile(null);
        setProfileError(null);
        setNeedsFullName(false);
        setDeviceLimitReached(false);
        setLoading(false);
      }
    };

    const unsub = onAuthStateChanged(auth, (fbUser) => {
      if (graceTimer) { clearTimeout(graceTimer); graceTimer = null; }
      if (!settled && !fbUser) {
        // Baka "flash-null" lang ito mula sa unang balita ni Firebase. Kung may dating
        // naka-login tayo (LAST_UID_KEY), huwag agad ipakita ang "login screen" — hintayin
        // muna nang saglit baka may susunod na balita (ang totoong naka-save na user).
        // Habang naghihintay, nananatiling "loading" ang app (Splash lang ang lumalabas).
        let hadSession = false;
        try { hadSession = !!localStorage.getItem(LAST_UID_KEY); } catch (_) {}
        if (hadSession) {
          graceTimer = setTimeout(() => { graceTimer = null; commit(null); }, AUTH_FLASH_GRACE_MS);
          return;
        }
      }
      commit(fbUser);
    });
    return () => { clearTimeout(loadGuard); if (graceTimer) clearTimeout(graceTimer); unsub(); };
  }, [syncProfile]);

  // Catch the result of signInWithRedirect after the page navigates back.
  useEffect(() => {
    const wasPending = localStorage.getItem(PENDING_SIGNIN_KEY) === "1";
    if (!wasPending) return;
    const clearPending = () => { try { localStorage.removeItem(PENDING_SIGNIN_KEY); } catch (_) {} setSigningIn(false); };
    if (typeof navigator !== "undefined" && navigator.onLine === false) { clearPending(); return; }
    const redirectGuard = setTimeout(clearPending, 10000);
    getRedirectResult(auth)
      .catch((err) => {
        console.warn("getRedirectResult error:", err);
        const code = err?.code || "unknown-error";
        const msg = err?.message || "";
        setAuthError(`[${code}] ${msg || "Sign-in could not be completed. Please try again."}`);
      })
      .finally(() => {
        clearTimeout(redirectGuard);
        if (wasPending) {
          localStorage.removeItem(PENDING_SIGNIN_KEY);
          setSigningIn(false);
        }
      });
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setSigningIn(true);
    localStorage.setItem(PENDING_SIGNIN_KEY, "1");
    try {
      await setPersistence(auth, indexedDBLocalPersistence);
    } catch (persistErr) {
      console.warn("setPersistence failed:", persistErr);
    }
    const isNative = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform();
    try {
      if (isNative) {
        // APK: native Google Sign-In — pareho pa rin ang Firebase project + Google account,
        // kaya pareho rin ang uid; hindi maaapektuhan ang subscriptions/trial ng existing users.
        const result = await FirebaseAuthentication.signInWithGoogle();
        const idToken = result.credential && result.credential.idToken;
        if (!idToken) throw new Error("No idToken from native Google Sign-In.");
        await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
        localStorage.removeItem(PENDING_SIGNIN_KEY);
        setSigningIn(false);
      } else {
        const isLocalDev = ["localhost", "127.0.0.1"].includes(window.location.hostname);
        if (isLocalDev) {
          // Dev only: redirect sign-in loops here because the Firebase handler is another origin.
          await signInWithPopup(auth, googleProvider);
          localStorage.removeItem(PENDING_SIGNIN_KEY);
          setSigningIn(false);
        } else {
          await signInWithRedirect(auth, googleProvider);
        }
        // Page navigates away here — code after this line generally won't run.
      }
    } catch (err) {
      console.warn("Google sign-in error:", err);
      const code = err?.code || "unknown-error";
      const msg = err?.message || "";
      setAuthError(`[${code}] ${msg || "Sign-in could not be completed. Please try again."}`);
      setSigningIn(false);
      localStorage.removeItem(PENDING_SIGNIN_KEY);
    }
  }, []);

  const signOutUser = useCallback(() => signOut(auth), []);

  const completeFullName = useCallback(async (fullName) => {
    if (!user) return;
    await updateDoc(doc(db, "users", user.uid), { fullName });
    setProfile((p) => ({ ...p, fullName }));
    setNeedsFullName(false);
  }, [user]);

  const acceptLegal = useCallback(async () => {
    if (!user) return;
    const rec = { version: LEGAL_VERSION, at: serverNow(), ai: true };
    try { localStorage.setItem(LEGAL_KEY + user.uid, JSON.stringify(rec)); } catch (_) {}
    setProfile((p) => (p ? { ...p, legalAccepted: rec } : p));
    setLegalTick((t) => t + 1);
    // Not awaited: when offline Firestore queues the write and sends it later.
    updateDoc(doc(db, "users", user.uid), { legalAccepted: rec })
      .catch((e) => console.warn("legal acceptance sync failed:", e));
  }, [user]);

  const removeDevice = useCallback(async (deviceId) => {
    if (!user || !profile) return;
    const ref = doc(db, "users", user.uid);
    const updated = (profile.devices || []).filter((d) => d.id !== deviceId);
    await updateDoc(ref, { devices: updated });
    setProfile((p) => ({ ...p, devices: updated }));

    if (deviceId === currentDeviceId) {
      await signOut(auth);
      return;
    }
    if (deviceLimitReached) {
      await syncProfile(user);
    }
  }, [user, profile, currentDeviceId, deviceLimitReached, syncProfile]);

  const value = {
    user, profile: mergedProfile, loading, needsFullName, deviceLimitReached, currentDeviceId,
    access, clockReady, tick, intentPlanId, setIntentPlanId,
    overlayOpen, setOverlayOpen, authError, profileError, signingIn,
    signInWithGoogle, signOutUser, completeFullName, removeDevice,
    needsLegal, legalAccepted, acceptLegal,
  };

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
```

## File: ./frontend/src/payments.js
```
// Payment method list, reference-code generator, and the Firestore
// write for the manual GCash / Maya / MariBank purchase flow.

import gcashQr from "./assets/payment/gcash-qr.png";
import mayaQr from "./assets/payment/maya-qr.png";
import maribankQr from "./assets/payment/maribank-qr.png";
import { doc, setDoc, arrayUnion } from "firebase/firestore";
import { db, auth } from "./firebase";

export const SUBJECT_LABELS = {
  CL: "RA 10863 (CMTA)",
  TL: "Tariff Law",
  CDP: "Customs Documentation & Procedures",
  PC: "Practical Computations",
  TCP: "Tariff Commission Primer",
};

// ── ALL ACCESS PLANS ─────────────────────────────────────────────────
// Lahat ng plan ay nag-a-unlock ng lahat; haba at presyo lang ang magkaiba.
const ALL_SUBJECTS = ["CL", "TL", "CDP", "PC", "TCP"];

// >>> SWITCH: true = Christmas promo LANG ang makikita.
// >>> Sa susunod na taon: gawing false para bumalik ang 50/1mo at 150/3mo.
export const XMAS_PROMO_ACTIVE = true;

export const PLAN_XMAS = {
  id: "XMAS100",
  kind: "promo",
  label: "Christmas Promo · All Access",
  tagline: "🎄 Everything unlocked for 6 months.",
  price: 100,
  days: 180,
  months: 0,
  subjects: ALL_SUBJECTS,
};

// Lumang Christmas plan (99 / 90 days). Naka-hide; para lang sa lumang pending requests.
export const PLAN_XMAS99 = {
  id: "XMAS99",
  kind: "promo",
  label: "Christmas Promo · All Access",
  tagline: "🎄 Everything unlocked for 3 months.",
  price: 99,
  days: 90,
  months: 0,
  subjects: ALL_SUBJECTS,
};

// HINDI BINURA — naka-hide lang habang XMAS_PROMO_ACTIVE = true.
export const PLAN_1M = {
  id: "ALL1M",
  kind: "promo",
  label: "All Access · 1 Month",
  tagline: "Everything unlocked for 30 days.",
  price: 50,
  days: 30,
  months: 0,
  subjects: ALL_SUBJECTS,
};

export const PLAN_3M = {
  id: "ALL3M",
  kind: "promo",
  label: "All Access · 3 Months",
  tagline: "Everything unlocked for 90 days.",
  price: 150,
  days: 90,
  months: 0,
  subjects: ALL_SUBJECTS,
};

// Lahat ng plan (para sa admin lookup ng lumang pending requests).
export const ALL_PLANS = [PLAN_XMAS, PLAN_XMAS99, PLAN_1M, PLAN_3M];

// Ito lang ang NAKIKITA ng users sa listahan.
export const PLANS = XMAS_PROMO_ACTIVE ? [PLAN_XMAS] : [PLAN_1M, PLAN_3M];

// Older app builds saved purchases under the id "PROMO". Those pending
// requests can still be approved: they are treated as the 3-month plan
// (the Admin Panel shows a price warning if the amount paid is different).
export const LEGACY_PROMO_ID = "PROMO";

export function getPlanById(id) {
  if (id === LEGACY_PROMO_ID) return PLAN_3M;
  return ALL_PLANS.find((p) => p.id === id) || null;
}

// Default plan for the admin Restart buttons = the 3-month plan.
export const PROMO_PLAN = PLAN_3M;

// Lowest price, for short "from ₱X" button labels.
export const FROM_PRICE = Math.min(...PLANS.map((p) => p.price));

export const PAYMENT_METHODS = [
  { id: "gcash", label: "GCash", qr: gcashQr },
  { id: "maya", label: "Maya", qr: mayaQr },
  { id: "maribank", label: "MariBank", qr: maribankQr },
];

// No 0/O/1/I so codes are not confused when written in the payment note.
const REF_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateReferenceCode(planId) {
  let suffix = "";
  for (let i = 0; i < 4; i++) {
    suffix += REF_CHARS[Math.floor(Math.random() * REF_CHARS.length)];
  }
  return `${planId}-${suffix}`;
}

// setDoc + merge: if the user doc does not exist yet this creates it (with
// email/name) so the purchase still shows up in the Admin Panel.
// serverTimestamp() is not allowed inside arrayUnion, so Date.now() is used.
export async function submitPendingPurchase(uid, { planId, subjects, price, method, referenceCode }) {
  const ref = doc(db, "users", uid);
  const u = auth.currentUser;

  await setDoc(
    ref,
    {
      email: (u && u.email) || "",
      displayName: (u && u.displayName) || "",
      photoURL: (u && u.photoURL) || "",
      pendingPurchases: arrayUnion({
        plan: planId,
        subjects,
        price,
        method,
        referenceCode,
        requestedAt: Date.now(),
      }),
    },
    { merge: true }
  );
}
```

## File: ./frontend/src/access.js
```
// access.js — server clock, 3-day trial, App Access plans, and per-subject expiry.
// Pure functions only (no React) so they can be used anywhere.
//
// TWO SEPARATE THINGS:
//  1) APP ACCESS      -> can the user open the app (trial / paid months)
//  2) PRACTICE ACCESS -> `subscriptions` (CL/TL/CDP/PC/TCP) + `subscriptionExpiry`.
//     A subject flag with NO expiry is a legacy "lifetime" subscription and never expires.

export const TRIAL_DAYS = 3;
export const DAY_MS = 24 * 60 * 60 * 1000;

// true  = anyone with a paid practice subject always has app access.
// false = everyone (except admin) needs a trial / App Access.
export const PRACTICE_BUYERS_KEEP_APP_ACCESS = false;



// ── Server clock ─────────────────────────────────────────────────────
// We do not trust the phone's clock. When online we read the Firestore server
// time and save the offset. Time never goes backwards (maxSeen), so rolling the
// phone clock back while offline cannot extend access.
const OFFSET_KEY = "cuble_clockOffset";
const MAXSEEN_KEY = "cuble_clockMaxSeen";

let offset = 0;
let maxSeen = 0;
try {
  offset = Number(localStorage.getItem(OFFSET_KEY)) || 0;
  maxSeen = Number(localStorage.getItem(MAXSEEN_KEY)) || 0;
} catch (_) {}

export function persistClock() {
  try {
    localStorage.setItem(OFFSET_KEY, String(offset));
    localStorage.setItem(MAXSEEN_KEY, String(maxSeen));
  } catch (_) {}
}

// Call this once the real server time (ms) is known.
export function setServerClock(serverMs) {
  offset = serverMs - Date.now();
  maxSeen = serverMs;
  persistClock();
}

export function serverNow() {
  const est = Date.now() + offset;
  if (est > maxSeen) maxSeen = est;
  return maxSeen;
}

// ── Helpers ──────────────────────────────────────────────────────────
// Accepts ms number, Firestore Timestamp, or {seconds,nanoseconds}
// (the shape a Timestamp has after coming back from the localStorage cache).
export function toMs(v) {
  if (v == null) return null;
  if (typeof v === "number") return v;
  if (typeof v.toMillis === "function") return v.toMillis();
  if (typeof v.seconds === "number") return v.seconds * 1000 + Math.floor((v.nanoseconds || 0) / 1e6);
  if (v instanceof Date) return v.getTime();
  return null;
}

export function hasAnyPractice(profile) {
  return Object.values((profile && profile.subscriptions) || {}).some(Boolean);
}

export function addMonths(ms, months) {
  const d = new Date(ms);
  d.setMonth(d.getMonth() + months);
  return d.getTime();
}

export function formatTimeLeft(ms) {
  if (!ms || ms <= 0) return "Expired";
  const d = Math.floor(ms / DAY_MS);
  const h = Math.floor((ms % DAY_MS) / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  if (d > 0) return d + "d " + h + "h";
  if (h > 0) return h + "h " + m + "m";
  return Math.max(1, m) + "m";
}

export function formatDateShort(ms) {
  try {
    return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  } catch (_) {
    return "";
  }
}

// ── Trial / App Access info ──────────────────────────────────────────
// trial = { startedAt: Timestamp(server), days: number }
export function getTrialInfo(profile, now = serverNow()) {
  const t = profile && profile.trial;
  let start = t ? toMs(t.startedAt) : null;
  let days = t ? (Number(t.days) || 0) : 0;
  let fromCreated = false;
  // Fallback: no trial field -> the account's createdAt starts the trial.
  if (start == null) { start = toMs(profile && profile.createdAt); days = TRIAL_DAYS; fromCreated = true; }
  if (start == null) return { exists: false, active: false, endsAt: null, msLeft: 0 };
  const endsAt = start + days * DAY_MS;
  if (fromCreated && endsAt <= now) return { exists: false, active: false, endsAt: null, msLeft: 0 };
  const msLeft = Math.max(0, endsAt - now);
  return { exists: true, active: msLeft > 0, endsAt, msLeft };
}

// appAccess = { plan: "M1"|"M3"|"M8"|..., expiresAt: ms }
export function getAppAccessInfo(profile, now = serverNow()) {
  const a = profile && profile.appAccess;
  const exp = toMs(a && a.expiresAt);
  if (!a || exp == null) return { exists: false, active: false, plan: null, expiresAt: null, msLeft: 0 };
  const msLeft = Math.max(0, exp - now);
  return { exists: true, active: msLeft > 0, plan: a.plan || null, expiresAt: exp, msLeft };
}

// state: "none" | "loading" | "admin" | "paid" | "member" | "trial" | "expired"
export function getAccess(profile, opts) {
  const clockReady = !opts || opts.clockReady !== false;
  const now = serverNow();
  if (!profile) return { state: "none", trial: getTrialInfo(null, now), app: getAppAccessInfo(null, now), msLeft: 0 };
  const trial = getTrialInfo(profile, now);
  const app = getAppAccessInfo(profile, now);
  if (profile.isAdmin) return { state: "admin", trial, app, msLeft: 0 };
  if (app.active) return { state: "paid", trial, app, msLeft: app.msLeft };
  if (PRACTICE_BUYERS_KEEP_APP_ACCESS && hasAnyPractice(profile)) return { state: "member", trial, app, msLeft: 0 };
  if (trial.active) return { state: "trial", trial, app, msLeft: trial.msLeft };
  if (!trial.exists && !clockReady) return { state: "loading", trial, app, msLeft: 0 };
  return { state: "expired", trial, app, msLeft: 0 };
}

// ── Legacy RA 10863 (CL) free trial ───────────────────────────────────
// The CL trial is retired: new signups get Level 1 for free instead.
// Only trials that STARTED BEFORE the cutoff below are still honored, so users
// who are mid-trial when this update ships do not lose it. Older app versions
// may still create a clTrial for new signups — those are ignored.
// >>> Set the cutoff to the day you deploy this update. <<<
export const CL_TRIAL_DAYS = 3;
export const CL_TRIAL_HONOR_BEFORE_MS = Date.UTC(2026, 9, 21); // 2026-10-21 00:00 UTC (covers an Oct 20 deploy)

export function getClTrialInfo(profile, now = serverNow()) {
  const none = { exists: false, active: false, endsAt: null, msLeft: 0 };
  const t = profile && profile.clTrial;
  const start = t ? toMs(t.startedAt) : null;
  if (start == null || start >= CL_TRIAL_HONOR_BEFORE_MS) return none;
  const days = Number(t.days) || 0;
  const endsAt = start + days * DAY_MS;
  const msLeft = Math.max(0, endsAt - now);
  return { exists: true, active: msLeft > 0, endsAt, msLeft };
}

// ── Per-subject expiry ────────────────────────────────────────────────
// subscriptions       = { CL: true, ... }
// subscriptionExpiry  = { CL: ms, ... }
// Flag true + NO expiry entry = legacy lifetime (grandfathered, never expires).
export const SUBJECT_CODES = ["CL", "TL", "CDP", "PC", "TCP"];
export const SUBJECT_TERM_MONTHS = { CL: 4, TL: 3, CDP: 3, PC: 3, TCP: 3 };

// lifetime: true -> expiresAt is null and msLeft is 0 (ignore msLeft, check `lifetime` first).
export function getSubjectInfo(profile, code, now = serverNow()) {
  const owned = !!(profile && profile.subscriptions && profile.subscriptions[code]);
  if (!owned) return { owned: false, active: false, lifetime: false, expiresAt: null, msLeft: 0 };
  const exp = toMs(profile.subscriptionExpiry && profile.subscriptionExpiry[code]);
  if (exp == null) return { owned: true, active: true, lifetime: true, expiresAt: null, msLeft: 0 };
  const msLeft = Math.max(0, exp - now);
  return { owned: true, active: msLeft > 0, lifetime: false, expiresAt: exp, msLeft };
}

export function isSubjectUnlocked(profile, code, now = serverNow()) {
  if (!profile) return false;
  if (profile.isAdmin) return true;
  return getSubjectInfo(profile, code, now).active;
}

export function countActiveSubjects(profile, now = serverNow()) {
  return SUBJECT_CODES.filter((c) => getSubjectInfo(profile, c, now).active).length;
}

// RA 10863 5-level quiz: Level 1 is free for everyone; Levels 2-5 need CL.
export function isClUnlocked(profile, now = serverNow()) {
  if (!profile) return false;
  if (profile.isAdmin) return true;
  if (getSubjectInfo(profile, "CL", now).active) return true;
  return getClTrialInfo(profile, now).active;
}

export function isRaLevelUnlocked(profile, levelId, now = serverNow()) {
  if (levelId === "level1") return true;
  return isClUnlocked(profile, now);
}

// ── Bonus / stacking ─────────────────────────────────────────────────
export const THREE_SUBJECT_BONUS = { count: 3, months: 3 };
// Old one-time migration (already ran). Kept only so existing imports keep working.
export const MIGRATION = { months3: 3, months12: 2, trialDays: TRIAL_DAYS };

export function countSubjects(subs) {
  return Object.values(subs || {}).filter(Boolean).length;
}

// Used by App Access plans (M1/M3/M8) and manual grants: adds to the end of the
// remaining time if still active, otherwise from now.
export function stackAccess(profile, months, now = serverNow()) {
  const cur = getAppAccessInfo(profile, now);
  return addMonths(cur.active ? cur.expiresAt : now, months);
}

// LEGACY (old lifetime flow). Kept so the current AdminPanel still compiles
// until it is switched to computeGrant().
export function planAward(profile, plan) {
  const owned = (profile && profile.subscriptions) || {};
  const next = { ...owned };
  (plan.subjects || []).forEach((c) => { next[c] = true; });
  const reached = countSubjects(owned) < THREE_SUBJECT_BONUS.count && countSubjects(next) >= THREE_SUBJECT_BONUS.count;
  const consumed = !!(profile && profile.bonuses && profile.bonuses.threeSubjects);
  const flag = reached && !consumed;
  let months = plan.bonusMonths || 0;
  if (flag && !plan.bonusMonths && (plan.subjects || []).length === 1) months += THREE_SUBJECT_BONUS.months;
  return { months, flag };
}

// NEW purchase flow (expiring subjects).
// plan = { subjects: [...], months: term in months, ... }
// Rules:
//  - Each purchased subject expires `months` after now, or after its current expiry
//    if still active (renewing early never loses days).
//  - Legacy lifetime subjects are never converted or shortened.
//  - App Access does NOT stack across subjects: it runs to the latest of
//    (current App Access end, latest purchased subject end).
//  - 3-subject bonus: counts ACTIVE subjects only, once per account, +3 months of
//    App Access only when a SINGLE-subject purchase is what reaches 3.
// Returns { termMonths, subjectExpiry: {CODE: ms}, appExpiresAt: ms|null, bonusFlag, bonusMonths }
export function computeGrant(profile, plan, now = serverNow()) {
  const term = plan.months || 0;
  const subjects = plan.subjects || [];
  const subjectExpiry = {};
  let latest = 0;

  subjects.forEach((code) => {
    const info = getSubjectInfo(profile, code, now);
    const base = info.active && !info.lifetime ? info.expiresAt : now;
    const end = addMonths(base, term);
    if (end > latest) latest = end;
    if (info.lifetime) return;
    subjectExpiry[code] = end;
  });

  const activeBefore = SUBJECT_CODES.filter((c) => getSubjectInfo(profile, c, now).active);
  const activeAfter = new Set(activeBefore.concat(subjects));
  const reached = activeBefore.length < THREE_SUBJECT_BONUS.count && activeAfter.size >= THREE_SUBJECT_BONUS.count;
  const consumed = !!(profile && profile.bonuses && profile.bonuses.threeSubjects);
  const bonusFlag = reached && !consumed;
  const bonusMonths = bonusFlag && subjects.length === 1 ? THREE_SUBJECT_BONUS.months : 0;

  if (subjects.length === 0 || term <= 0) {
    return { termMonths: term, subjectExpiry, appExpiresAt: null, bonusFlag: false, bonusMonths: 0 };
  }

  const cur = getAppAccessInfo(profile, now);
  let appEnd = Math.max(cur.active ? cur.expiresAt : 0, latest);
  if (bonusMonths > 0) appEnd = addMonths(appEnd, bonusMonths);
  const changed = !cur.active || appEnd > cur.expiresAt;

  return { termMonths: term, subjectExpiry, appExpiresAt: changed ? appEnd : null, bonusFlag, bonusMonths };
}


// ── PROMO "All Access" (days-based, hindi months) ─────────────────────
// - Bawat subject: +days. Kung active pa, idinadagdag sa dulo ng natitirang oras (walang nasasayang).
// - Legacy lifetime subjects: hindi ginagalaw.
// - App Access: idinadagdag din sa dulo kung active pa, kung hindi, mula ngayon.
// - Walang 3-subject bonus dito.
export function computePromoGrant(profile, plan, now = serverNow()) {
  const days = plan.days || 30;
  const span = days * DAY_MS;
  const subjectExpiry = {};
  (plan.subjects || []).forEach((code) => {
    const info = getSubjectInfo(profile, code, now);
    if (info.lifetime) return;
    const base = info.active ? info.expiresAt : now;
    subjectExpiry[code] = base + span;
  });
  const cur = getAppAccessInfo(profile, now);
  const appBase = cur.active ? cur.expiresAt : now;
  return { days, subjectExpiry, appExpiresAt: appBase + span, bonusFlag: false, bonusMonths: 0 };
}
```

## File: ./frontend/src/pwaInstall.js
```
// Install-to-Home-Screen helper (PWA).
// Imported by ChapterBrowser, so the browser's "beforeinstallprompt" event is
// captured at startup (it often fires before the user opens the Update tab).
import { useEffect, useState } from "react";

let deferred = null;
let justInstalled = false;
const subs = new Set();
const notify = () => subs.forEach((f) => f());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    justInstalled = true;
    notify();
  });
}

// Capacitor APK = already a real app.
export function isNativeApp() {
  try {
    return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  } catch (_) {
    return false;
  }
}

// Running from the Home Screen icon (no browser bars).
export function isStandalone() {
  try {
    return (
      window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches ||
      window.navigator.standalone === true
    );
  } catch (_) {
    return false;
  }
}

export function detectPlatform() {
  const nav = typeof navigator !== "undefined" ? navigator : {};
  const ua = nav.userAgent || "";
  const touchMac = nav.platform === "MacIntel" && nav.maxTouchPoints > 1; // iPadOS
  const ios = /iPhone|iPad|iPod/.test(ua) || touchMac;
  const android = /Android/i.test(ua);
  // Facebook / Messenger / Instagram etc. built-in browsers cannot install apps.
  const inApp = /FBAN|FBAV|FB_IAB|Messenger|Instagram|Line\/|Snapchat|TikTok|MicroMessenger|Viber/i.test(ua);
  let browser = "other";
  if (/SamsungBrowser/i.test(ua)) browser = "samsung";
  else if (/EdgA|EdgiOS|Edg\//.test(ua)) browser = "edge";
  else if (/OPR\/|OPiOS/.test(ua)) browser = "opera";
  else if (/FxiOS|Firefox/.test(ua)) browser = "firefox";
  else if (/CriOS|Chrome\//.test(ua)) browser = "chrome";
  else if (/Safari/.test(ua)) browser = "safari";
  return { ios, android, inApp, browser };
}

// Android / desktop Chrome: shows the browser's own install dialog (one tap).
export async function promptInstall() {
  if (!deferred) return "unavailable";
  const ev = deferred;
  try {
    await ev.prompt();
    const choice = await ev.userChoice;
    deferred = null; // the event can only be used once
    notify();
    return choice && choice.outcome === "accepted" ? "accepted" : "dismissed";
  } catch (_) {
    return "unavailable";
  }
}

export function useInstallInfo() {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    subs.add(f);
    return () => { subs.delete(f); };
  }, []);
  return { canInstall: !!deferred, justInstalled, standalone: isStandalone() };
}
```

## File: ./frontend/src/customQuizStore.js
```
// Storage para sa "🧩 Your own quiz" — mga subject na ginawa mismo ng user.
// Fully local (walang Firebase sync, walang seed data): bawat user, sariling
// device lang ang nakikita. Hiwalay talaga ang mga localStorage key dito sa
// frontend/src/quizStore.js (RA10863) at frontend/src/subjectQuizStore.js
// (CL/CDP/TL/PC) — kaya zero epekto sa mga built-in na quiz ng 100+ users.

const SUBJECTS_KEY = "customsLaw_customQuiz_subjects";
const SETTINGS_KEY = "customsLaw_customQuiz_settings";

function questionsKey(subjectId) {
  return `customsLaw_customQuiz_questions_${subjectId}`;
}
function progressKey(subjectId) {
  return `customsLaw_customQuiz_progress_${subjectId}`;
}

function safeParse(raw, fallback) {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
}

function genId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

// ---------- Settings (Random Choices / Timer / Blossom Mode toggles) ----------

const DEFAULT_SETTINGS = { randomChoices: false, timerEnabled: false, blossomMode: false };

export function getCustomQuizSettings() {
  return { ...DEFAULT_SETTINGS, ...safeParse(localStorage.getItem(SETTINGS_KEY), {}) };
}

export function saveCustomQuizSettings(patch) {
  const next = { ...getCustomQuizSettings(), ...patch };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

// ---------- Subjects ----------

export function getCustomSubjects() {
  const list = safeParse(localStorage.getItem(SUBJECTS_KEY), []);
  return Array.isArray(list) ? list : [];
}

function saveCustomSubjectsList(list) {
  localStorage.setItem(SUBJECTS_KEY, JSON.stringify(list));
}

export function getCustomSubjectById(id) {
  return getCustomSubjects().find((s) => s.id === id) || null;
}

// entries: [{ name, icon, color }, ...] — pwedeng isa isa, dalawa, o marami,
// isang localStorage write lang mangyayari (isang click ng "Save All").
export function addCustomSubjects(entries) {
  const list = getCustomSubjects();
  const now = new Date().toISOString();
  const created = [];
  for (const entry of entries || []) {
    const name = String(entry?.name || "").trim();
    if (!name) continue;
    const subject = {
      id: genId("cq"),
      name,
      icon: entry.icon || "📘",
      color: entry.color || "#8b5cf6",
      createdAt: now,
    };
    list.push(subject);
    created.push(subject);
  }
  if (created.length) saveCustomSubjectsList(list);
  return created;
}

export function updateCustomSubject(id, patch) {
  const list = getCustomSubjects();
  const idx = list.findIndex((s) => s.id === id);
  if (idx === -1) return null;
  list[idx] = { ...list[idx], ...patch };
  saveCustomSubjectsList(list);
  return list[idx];
}

export function deleteCustomSubject(id) {
  const list = getCustomSubjects().filter((s) => s.id !== id);
  saveCustomSubjectsList(list);
  try {
    localStorage.removeItem(questionsKey(id));
    localStorage.removeItem(progressKey(id));
  } catch {}
}

// ---------- Questions ----------

function loadQuestions(subjectId) {
  const parsed = safeParse(localStorage.getItem(questionsKey(subjectId)), {});
  return parsed && typeof parsed === "object" ? parsed : {};
}

function saveQuestions(subjectId, entries) {
  localStorage.setItem(questionsKey(subjectId), JSON.stringify(entries));
}

export function getCustomQuestions(subjectId) {
  return loadQuestions(subjectId);
}

function numericSort(a, b) {
  const na = parseFloat(a);
  const nb = parseFloat(b);
  if (!isNaN(na) && !isNaN(nb) && na !== nb) return na - nb;
  return String(a).localeCompare(String(b), undefined, { numeric: true });
}

export function getSortedCustomQuestionIds(subjectId) {
  return Object.keys(loadQuestions(subjectId)).sort(numericSort);
}

// item: { question, choices: {A,B,...}, correct, reason }
export function addCustomQuestion(subjectId, item) {
  const entries = loadQuestions(subjectId);
  const nums = Object.keys(entries).map((id) => parseInt(id, 10)).filter((n) => !isNaN(n));
  const nextId = String((nums.length ? Math.max(...nums) : 0) + 1);
  entries[nextId] = item;
  saveQuestions(subjectId, entries);
  return nextId;
}

export function updateCustomQuestion(subjectId, questionId, patch) {
  const entries = loadQuestions(subjectId);
  if (!entries[questionId]) return;
  entries[questionId] = { ...entries[questionId], ...patch };
  saveQuestions(subjectId, entries);
}

export function deleteCustomQuestion(subjectId, questionId) {
  const entries = loadQuestions(subjectId);
  delete entries[questionId];
  saveQuestions(subjectId, entries);
}

// ---------- Progress (resume + play-session shuffle state) ----------

export function getCustomProgress(subjectId) {
  const parsed = safeParse(localStorage.getItem(progressKey(subjectId)), null);
  return parsed && typeof parsed === "object"
    ? {
        answers: parsed.answers || {},
        currentIndex: parsed.currentIndex || 0,
        order: parsed.order || null,
        choiceMaps: parsed.choiceMaps || null,
        timer: parsed.timer || null,
        lockedIds: Array.isArray(parsed.lockedIds) ? parsed.lockedIds : [],
        finished: !!parsed.finished,
      }
    : { answers: {}, currentIndex: 0, order: null, choiceMaps: null, timer: null, lockedIds: [], finished: false };
}

export function saveCustomProgress(subjectId, progress) {
  try {
    localStorage.setItem(progressKey(subjectId), JSON.stringify({ ...progress, updatedAt: new Date().toISOString() }));
  } catch {}
}

export function resetCustomProgress(subjectId) {
  try {
    localStorage.removeItem(progressKey(subjectId));
  } catch {}
}

export function getCustomSubjectStats(subjectId) {
  const entries = loadQuestions(subjectId);
  const itemIds = Object.keys(entries);
  const total = itemIds.length;
  const progress = getCustomProgress(subjectId);
  const answeredIds = Object.keys(progress.answers).filter((id) => entries[id]);
  const answeredCount = answeredIds.length;
  const correctCount = answeredIds.filter(
    (id) => String(progress.answers[id] ?? "").trim().toLowerCase() === String(entries[id].correct ?? "").trim().toLowerCase()
  ).length;
  return {
    total,
    answeredCount,
    correctCount,
    percentAnswered: total ? (answeredCount / total) * 100 : 0,
    percentCorrect: answeredCount ? (correctCount / answeredCount) * 100 : 0,
  };
}

// ---------- Shuffle helpers (Random Choices toggle) ----------

export function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Gumagawa ng bagong randomized na pagkakasunod-sunod ng mga tanong (numbering)
// + randomized na letra kung saan lalabas ang bawat choice, PERO hindi kailanman
// ginagalaw ang orihinal na naka-save na datos ng subject — sa isang play
// session lang ito ginagamit, at nakalagay sa "progress" para di na ulit
// mag-iiba pag nag-resume lang (fresh reshuffle lang kapag bagong simula).
export function buildShuffledSession(subjectId) {
  const entries = loadQuestions(subjectId);
  const order = shuffleArray(Object.keys(entries));
  const choiceMaps = {};
  for (const id of order) {
    const choices = entries[id]?.choices;
    if (choices && typeof choices === "object") {
      const keys = Object.keys(choices);
      const shuffledKeys = shuffleArray(keys);
      const map = {}; // displaySlot -> originalKey na ipapakita sa slot na 'yon
      keys.forEach((slot, i) => { map[slot] = shuffledKeys[i]; });
      choiceMaps[id] = map;
    }
  }
  return { order, choiceMaps };
}
```

## File: ./frontend/src/issuancesStore.js
```
import { IS_DEV } from "./env";

// CMO / CAO store. Same idea as aiContext.json for the CMTA:
//  (1) shipped data  = every .json inside src/data/issuances/ (bundled at build time)
//  (2) dev preview   = what you import in the Dev Panel (localStorage, npm run dev only)
// One JSON = official text (paragraphs) + Tagalog AI explanations, together.

const bundledModules = import.meta.glob("./data/issuances/*.json", { eager: true });
const DEV_KEY = "customsLaw_issuancesDevPreview";
const MAX_INDENT = 4;

export const ISSUANCE_KINDS = [
  { id: "cmta", label: "CMTA", icon: "⚖️", full: "Customs Modernization & Tariff Act" },
  { id: "cmo", label: "CMO", icon: "📜", full: "Customs Memorandum Orders" },
  { id: "cao", label: "CAO", icon: "📄", full: "Customs Administrative Orders" },
];

export const STATUS_META = {
  in_force: { label: "In force", cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300" },
  amended: { label: "Amended", cls: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300" },
  superseded: { label: "Superseded", cls: "bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300" },
  revoked: { label: "Revoked", cls: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300" },
};

const str = (v) => (v == null ? "" : String(v).trim());
const strList = (v) => (Array.isArray(v) ? v.map(str).filter(Boolean) : str(v) ? [str(v)] : []);
const slug = (s) => str(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const safeId = (s) => str(s).replace(/[^\w-]+/g, "_");

function normalizeAi(raw) {
  if (raw == null) return null;
  if (typeof raw === "string") return str(raw) ? { title: "", content: str(raw), prompt: "" } : null;
  if (typeof raw !== "object") return null;
  const ai = { title: str(raw.title), content: str(raw.content), prompt: str(raw.prompt) };
  return ai.title || ai.content || ai.prompt ? ai : null;
}

export function normalizeIssuance(raw) {
  if (!raw || typeof raw !== "object") throw new Error("Each issuance must be a JSON object.");
  let type = str(raw.type).toUpperCase();
  if (type === "PRIMER" || type === "TC PRIMER" || type === "TARIFF COMMISSION PRIMER") type = "TCP";
  if (type !== "CMO" && type !== "CAO" && type !== "TCP") {
    throw new Error(`"type" must be "CMO", "CAO" or "TCP" (got "${raw.type ?? ""}").`);
  }
  const isTcp = type === "TCP";
  const number = str(raw.number)
    .replace(/^(CMO|CAO|TCP|PRIMER)\b\s*(NO\.?|NUMBER)?\s*/i, "")
    .replace(/\s+/g, isTcp ? " " : "")
    .trim();
  if (!number) throw new Error(`${type}: missing "number" (example: ${isTcp ? '"01"' : '"01-2020"'}).`);
  const label = isTcp ? `Primer ${number}` : `${type} ${number}`;
  const id = `${type.toLowerCase()}-${slug(number)}`;

  let rawSections = Array.isArray(raw.sections) ? raw.sections : null;
  if (!rawSections && Array.isArray(raw.paragraphs)) rawSections = [{ paragraphs: raw.paragraphs }];
  if (!rawSections || !rawSections.length) {
    throw new Error(`${label}: needs a "sections" array (or a flat "paragraphs" array).`);
  }

  const usedSections = new Set();
  const sections = rawSections.map((rs, si) => {
    if (!rs || typeof rs !== "object") throw new Error(`${label}: section ${si + 1} must be an object.`);
    let sid = safeId(rs.id) || `s${si + 1}`;
    while (usedSections.has(sid)) sid += `_${si}`;
    usedSections.add(sid);

    const usedParas = new Set();
    const rawParas = Array.isArray(rs.paragraphs) ? rs.paragraphs : [];
    const paragraphs = rawParas.map((rp, pi) => {
      const obj = typeof rp === "string" ? { text: rp } : rp;
      if (!obj || typeof obj !== "object") {
        throw new Error(`${label}: section ${si + 1}, paragraph ${pi + 1} must be a string or an object.`);
      }
      const text = str(obj.text);
      if (!text) throw new Error(`${label}: section ${si + 1}, paragraph ${pi + 1} has no "text".`);
      let pid = safeId(obj.id) || `p${pi + 1}`;
      while (usedParas.has(pid)) pid += `_${pi}`;
      usedParas.add(pid);
      const indent = Math.max(0, Math.min(MAX_INDENT, parseInt(obj.indent, 10) || 0));
      return { id: pid, label: str(obj.label), indent, text, ai: normalizeAi(obj.ai) };
    });
    return { id: sid, heading: str(rs.heading), ai: normalizeAi(rs.ai), paragraphs };
  });

  const paragraphCount = sections.reduce((n, s) => n + s.paragraphs.length, 0);
  if (!paragraphCount) throw new Error(`${label}: no paragraphs found.`);
  const aiCount = sections.reduce((n, s) => n + s.paragraphs.filter((p) => p.ai).length, 0);

  const date_issued = str(raw.date_issued);
  const year = isTcp ? "" : (number.match(/(\d{4})$/) || date_issued.match(/(\d{4})/) || [])[1] || "";
  const statusKey = str(raw.status).toLowerCase().replace(/[\s-]+/g, "_");

  return {
    id, type, number, label, year,
    title: str(raw.title),
    subject: str(raw.subject),
    date_issued,
    effectivity: str(raw.effectivity),
    status: STATUS_META[statusKey] ? statusKey : "in_force",
    amends: strList(raw.amends),
    amended_by: strList(raw.amended_by),
    related: strList(raw.related),
    keywords: strList(raw.keywords),
    ai: normalizeAi(raw.ai),
    sections, paragraphCount, aiCount,
  };
}

// The same shape you import = the same shape you export (round-trip safe).
function toExportShape(n) {
  const o = { type: n.type, number: n.number, title: n.title };
  if (n.subject) o.subject = n.subject;
  if (n.date_issued) o.date_issued = n.date_issued;
  if (n.effectivity) o.effectivity = n.effectivity;
  o.status = n.status;
  if (n.amends.length) o.amends = n.amends;
  if (n.amended_by.length) o.amended_by = n.amended_by;
  if (n.related.length) o.related = n.related;
  if (n.keywords.length) o.keywords = n.keywords;
  if (n.ai) o.ai = n.ai;
  o.sections = n.sections.map((s) => {
    const so = { id: s.id };
    if (s.heading) so.heading = s.heading;
    if (s.ai) so.ai = s.ai;
    so.paragraphs = s.paragraphs.map((p) => {
      const po = { id: p.id };
      if (p.label) po.label = p.label;
      if (p.indent) po.indent = p.indent;
      po.text = p.text;
      if (p.ai) po.ai = p.ai;
      return po;
    });
    return so;
  });
  return o;
}

function toItems(data) {
  return Array.isArray(data) ? data : Array.isArray(data?.issuances) ? data.issuances : [data];
}

// ── shipped (bundled) ────────────────────────────────────────────────
let bundledCache = null;
function getBundled() {
  if (bundledCache) return bundledCache;
  const out = {};
  for (const [path, mod] of Object.entries(bundledModules)) {
    for (const raw of toItems(mod.default ?? mod)) {
      try {
        const n = normalizeIssuance(raw);
        out[n.id] = { ...n, source: "bundled" };
      } catch (e) {
        console.warn(`[issuances] Skipped ${path}: ${e.message}`);
      }
    }
  }
  bundledCache = out;
  return out;
}

// ── dev preview (localStorage, dev only) ─────────────────────────────
function readPreviewText() {
  if (!IS_DEV) return "{}";
  try { return localStorage.getItem(DEV_KEY) || "{}"; } catch { return "{}"; }
}
function readPreviewRaw() {
  try { return JSON.parse(readPreviewText()); } catch { return {}; }
}
let previewCache = { text: null, value: {} };
function getPreview() {
  const text = readPreviewText();
  if (previewCache.text === text) return previewCache.value;
  const out = {};
  for (const raw of Object.values(readPreviewRaw())) {
    try {
      const n = normalizeIssuance(raw);
      out[n.id] = { ...n, source: "preview" };
    } catch { /* ignore broken preview entries */ }
  }
  previewCache = { text, value: out };
  return out;
}
function writePreviewRaw(obj) {
  localStorage.setItem(DEV_KEY, JSON.stringify(obj));
}

function getAll() {
  return { ...getBundled(), ...getPreview() };
}

// ── public read API ──────────────────────────────────────────────────
function toSummary(i) {
  return {
    id: i.id, type: i.type, number: i.number, label: i.label, year: i.year,
    title: i.title, subject: i.subject, status: i.status, keywords: i.keywords,
    paragraphCount: i.paragraphCount, aiCount: i.aiCount,
    hasAi: i.aiCount > 0 || !!i.ai, source: i.source,
  };
}

function compare(a, b) {
  if (a.year !== b.year) {
    if (!a.year) return 1;
    if (!b.year) return -1;
    return b.year.localeCompare(a.year); // newest year first
  }
  return (parseInt(a.number, 10) || 0) - (parseInt(b.number, 10) || 0) || String(a.number).localeCompare(String(b.number), undefined, { numeric: true }); // 01, 02, 03...
}

export function listIssuances(kind) {
  const t = String(kind).toUpperCase();
  return Object.values(getAll()).filter((i) => i.type === t).map(toSummary).sort(compare);
}

export function getIssuance(id) {
  return getAll()[id] || null;
}

// "CMO 12-2016", "CMO No. 12-2016", "CAO 05-2019"  ->  summary or null
export function resolveIssuanceRef(text) {
  const m = String(text || "").match(/\b(CMO|CAO)\s*(?:NO\.?\s*)?(\d{1,3}\s*-\s*\d{4})/i);
  if (!m) return null;
  const i = getAll()[`${m[1].toLowerCase()}-${slug(m[2])}`];
  return i ? toSummary(i) : null;
}

// ── dev import / export ──────────────────────────────────────────────
function stripFences(text) {
  return String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
}

export function importIssuanceJson(text) {
  if (!IS_DEV) throw new Error("Import is only available in npm run dev.");
  let data;
  try { data = JSON.parse(stripFences(text)); } catch (e) { throw new Error("Invalid JSON: " + e.message); }
  const items = toItems(data);
  if (!items.length) throw new Error("The JSON is empty.");
  const normalized = items.map(normalizeIssuance); // throws before anything is saved
  const store = readPreviewRaw();
  for (const n of normalized) store[n.id] = toExportShape(n);
  writePreviewRaw(store);
  return normalized.map((n) => ({ id: n.id, label: n.label, paragraphCount: n.paragraphCount, aiCount: n.aiCount }));
}

export function getPreviewList() {
  return Object.values(getPreview()).map(toSummary).sort((a, b) => a.type.localeCompare(b.type) || compare(a, b));
}

export function deletePreviewIssuance(id) {
  const store = readPreviewRaw();
  delete store[id];
  writePreviewRaw(store);
}

export function clearPreview() {
  if (IS_DEV) localStorage.removeItem(DEV_KEY);
}

export function exportIssuanceJson(id) {
  const n = getIssuance(id);
  return n ? JSON.stringify(toExportShape(n), null, 2) : "";
}

export function exportManyJson(kind) {
  const t = String(kind).toUpperCase();
  const all = Object.values(getPreview()).filter((i) => i.type === t).sort(compare);
  return JSON.stringify(all.map(toExportShape), null, 2);
}

export function issuanceFileName(id) {
  return `${id}.json`;
}

// ── template + prompt ────────────────────────────────────────────────
export const ISSUANCE_TEMPLATE = JSON.stringify(
  {
    type: "CMO",
    number: "00-2099",
    title: "[SAMPLE] Replace everything in this template",
    subject: "One-line topic of the order",
    date_issued: "January 1, 2099",
    effectivity: "15 days after publication",
    status: "in_force",
    amends: [],
    related: ["CMTA Sec. 102"],
    keywords: ["sample", "template"],
    ai: {
      title: "Overview ng CMO 00-2099",
      content: "📖 Kahulugan\n[Tagalog explanation here]\n\n💡 Simpleng Paliwanag\n[Tagalog explanation here]",
      prompt: "Explain this Customs Memorandum Order simply, with practical customs examples.",
    },
    sections: [
      {
        id: "s1",
        heading: "I. OBJECTIVE",
        paragraphs: [
          { id: "p1", label: "1.", text: "[Official paragraph text, copied exactly from the document.]" },
        ],
      },
      {
        id: "s2",
        heading: "II. PROCEDURE",
        paragraphs: [
          {
            id: "p1",
            label: "2.1",
            text: "[Official paragraph text.]",
            ai: {
              title: "Procedure",
              content: "📖 Kahulugan\n[Tagalog]\n\n⚠️ Dapat Tandaan\n[Tagalog]",
              prompt: "Explain this procedure step by step with an example at the airport or seaport.",
            },
          },
          { id: "p2", label: "a.", indent: 1, text: "[Sub-paragraph text, nested one level.]" },
        ],
      },
    ],
  },
  null,
  2
);

export const ISSUANCE_PROMPT = String.raw`🧠 CMO / CAO → STUDY-JSON GENERATION PROMPT
You are an expert Philippine Customs Broker, customs-law educator, and content writer for the CMTA study app.
Convert the OFFICIAL TEXT of ONE Customs Memorandum Order (CMO) or Customs Administrative Order (CAO) — pasted at the very bottom — into ONE valid JSON object the app can import directly. The official text and the Tagalog study guides must come out TOGETHER in this single JSON.

OUTPUT RULES
- Output ONLY the JSON. No markdown fences, no commentary before or after.
- The official text is the only legal source. Copy it VERBATIM (same wording, numbering, punctuation). Never paraphrase, shorten, reorder, or "fix" it. Never invent provisions.
- Keep the same paragraph structure as the original document: one entry per paragraph / numbered item, in the original order.
- "label" = the numbering exactly as printed (e.g. "1.", "2.1", "a.", "(i)"). Do NOT repeat the label inside "text".
- "indent" = nesting depth 0–4 (0 = main paragraph, 1 = sub-item, 2 = sub-sub-item).
- Group paragraphs under the document's own headings (e.g. "I. OBJECTIVE", "Section 3. Scope") using "sections". If there are no headings, use one section without "heading".
- Tables or lists inside a paragraph: write them as plain text, one row/item per line, using the two characters backslash-n as the line break. Never put real line breaks inside a JSON string.

FIELDS
Top level: type ("CMO" or "CAO"), number (e.g. "01-2020"), title, subject (one-line topic), date_issued (as printed), effectivity (as printed), status ("in_force", "amended", "superseded" or "revoked" — only if the pasted text says so, otherwise "in_force"), amends (array, e.g. ["CMO 12-2016"]), related (array of related CMTA sections / orders, e.g. ["CMTA Sec. 102", "CAO 05-2019"]), keywords (array), ai (overview study guide), sections (array).
Section: id ("s1", "s2", ...), heading, paragraphs (array), ai (optional).
Paragraph: id ("p1", "p2", ... unique inside its section), label, indent, text, ai (optional).
ai object: { "title": "...", "content": "...", "prompt": "..." }

AI STUDY GUIDE RULES (every "ai" object)
- Language: simple, conversational Tagalog, like a mentor teaching a student. Keep legal terms in English. Do not sound robotic. Do not just repeat the text. Never contradict the CMTA. Never invent cases, penalties, deadlines or requirements that are not in the text.
- Top-level "ai" (overview) uses the full format, in this order: 📖 Kahulugan · 🔍 Breakdown · 💡 Simpleng Paliwanag · 📦 Halimbawa (one realistic customs scenario) · ⭐ Bakit Mahalaga Ito? · ⚠️ Dapat Tandaan · 🎯 Board Exam Tip · ❓ Madalas Malito ang Students (one question + answer) · 🔗 Related Topics.
- Paragraph / section "ai": every paragraph gets an "ai" object -- wala nang pure skip, maliban na lang kung puro bare heading label with zero text. Pumili ng tamang tier:
  - Substantive (rules, requirements, procedures, deadlines, penalties, definitions) -> short format: 📖 Kahulugan · 💡 Simpleng Paliwanag · ⚠️ Dapat Tandaan (📦 Halimbawa kung kailangan talaga).
  - Boilerplate / scope items / intro clauses / procedural connectors (effectivity, repealing clause, dissemination, "This Order covers:", atbp.) -> huwag nang iwanan sa English lang. Gumamit ng mini Tanong-Sagot breakdown (1-2 exchanges lang), hindi flat paraphrase:

    Tanong: [simpleng tanong na natural itatanong ng estudyante tungkol dito]
    Sagot: [1-2 pangungusap, plain Tagalog, parang kaklase mong nagpapaliwanag]

  Dapat conversational at madaling basahin ang Q&A na ito -- huwag word-for-word na salin lang ng English.
- "title": short topic label. "content": the Tagalog guide with the emoji headings above, separated by blank lines (use backslash-n backslash-n).
- "prompt": a ready-to-send prompt for an external AI (ChatGPT / Gemini / Meta AI) asking it to explain this part simply, give practical customs examples, explain why it exists, mention related provisions, and clarify common misconceptions. Do NOT paste the official text into "prompt" — the app appends it automatically.

SHAPE EXAMPLE (structure only — replace all content)
{"type":"CMO","number":"01-2020","title":"...","status":"in_force","ai":{"title":"...","content":"...","prompt":"..."},"sections":[{"id":"s1","heading":"I. OBJECTIVE","paragraphs":[{"id":"p1","label":"1.","text":"...","ai":{"title":"...","content":"...","prompt":"..."}},{"id":"p2","label":"a.","indent":1,"text":"..."}]}]}

OFFICIAL TEXT (the only source of truth):
`;

// ── Tariff Commission Primer (type: "TCP") ───────────────────────────
// Parehong format ng CMO / CAO. Ang "number" ay ang pagkakasunod-sunod ng topic (hal. "01", "02", "2.1").
export const TCP_TEMPLATE = (() => {
  const t = JSON.parse(ISSUANCE_TEMPLATE);
  t.type = "TCP";
  t.number = "01";
  t.title = "[SAMPLE] Replace everything in this template";
  t.subject = "One-line topic of this part of the Primer";
  delete t.date_issued;
  delete t.effectivity;
  delete t.amends;
  t.keywords = ["sample", "primer"];
  t.ai.title = "Overview ng Primer 01";
  t.ai.prompt = "Explain this part of the Tariff Commission Primer simply, with practical examples.";
  t.sections[0].heading = "PART I. OVERVIEW";
  t.sections[1].heading = "PART II. DETAILS";
  t.sections[1].paragraphs[0].ai.prompt = "Explain this part of the Primer step by step with a practical example.";
  return JSON.stringify(t, null, 2);
})();

export const TCP_PROMPT = ISSUANCE_PROMPT
  .replace("CMO / CAO → STUDY-JSON GENERATION PROMPT", "TARIFF COMMISSION PRIMER → STUDY-JSON GENERATION PROMPT")
  .replace("ONE Customs Memorandum Order (CMO) or Customs Administrative Order (CAO)", "ONE topic / chapter / part of the TARIFF COMMISSION PRIMER")
  .replace('type ("CMO" or "CAO"), number (e.g. "01-2020")', 'type (always "TCP"), number (the order of this topic in the Primer, e.g. "01", "02", "2.1")')
  .replace('{"type":"CMO","number":"01-2020"', '{"type":"TCP","number":"01"')
  .replace("OFFICIAL TEXT (the only source of truth):", "OFFICIAL PRIMER TEXT (the only source of truth):");

// ── Continue / resume progress para sa CMO at CAO ────────────────────
const ISSUANCE_PROGRESS_KEY = "customsLaw_issuanceProgress";

function readIssuanceProgressAll() {
  try { return JSON.parse(localStorage.getItem(ISSUANCE_PROGRESS_KEY) || "{}") || {}; } catch { return {}; }
}

// kind = "cmo" | "cao"  ->  { id, scrollTop, saved_at }
export function saveIssuanceProgress(kind, data) {
  try {
    const all = readIssuanceProgressAll();
    all[kind] = { ...(all[kind] || {}), ...data, saved_at: new Date().toISOString() };
    localStorage.setItem(ISSUANCE_PROGRESS_KEY, JSON.stringify(all));
  } catch {}
}

export function getIssuanceProgress(kind) {
  const p = readIssuanceProgressAll()[kind];
  if (!p || !p.id) return null;
  const iss = getIssuance(p.id);
  if (!iss || iss.type.toLowerCase() !== kind) return null;
  return p;
}
```

## File: ./frontend/src/updateCheck.js
```
// Detects when a newer build was deployed and applies it.
// 1) version.json sa server (kailangan ng internet)
// 2) ang service worker: kapag na-download na ang bagong version sa background,
//    nagpapadala ito ng "SW_ACTIVATED" -> lalabas ang banner kahit OFFLINE na,
//    at ang "Update now" ay reload na lang.
import { useEffect, useState } from "react";
import { isNativeApp } from "./pwaInstall";

/* global __BUILD_ID__ */
export const BUILD_ID = typeof __BUILD_ID__ !== "undefined" ? __BUILD_ID__ : "dev";

let remoteId = null;
let lastCheck = 0;
let inflight = null;
let swReady = false;
const subs = new Set();
const notify = () => subs.forEach((f) => f());

export function getRemoteId() { return remoteId; }
export function isUpdateAvailable() { return !!remoteId && remoteId !== BUILD_ID; }

async function fetchRemoteId() {
  try {
    const res = await fetch(import.meta.env.BASE_URL + "version.json?t=" + Date.now(), { cache: "no-store" });
    if (!res.ok) return null;
    const data = await res.json();
    return data && data.id ? String(data.id) : null;
  } catch (_) {
    return null;
  }
}

function kickSwUpdate() {
  try {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.getRegistration().then((r) => r && r.update()).catch(() => {});
    }
  } catch (_) {}
}

export function checkForUpdate(force) {
  if (import.meta.env.DEV || isNativeApp()) return Promise.resolve(false);
  if (inflight) return inflight;
  if (!force && Date.now() - lastCheck < 60000) return Promise.resolve(isUpdateAvailable());
  inflight = fetchRemoteId().then((id) => {
    lastCheck = Date.now();
    inflight = null;
    if (id) {
      remoteId = id;
      notify();
      if (id !== BUILD_ID) kickSwUpdate();
    }
    return isUpdateAvailable();
  });
  return inflight;
}

// Tinatanong ang active service worker kung anong build siya (v7+ lang ang sumasagot).
async function activeBuild() {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sw = reg && reg.active;
    if (!sw) return null;
    return await new Promise((resolve) => {
      const ch = new MessageChannel();
      const t = setTimeout(() => resolve(null), 2000);
      ch.port1.onmessage = (e) => {
        clearTimeout(t);
        resolve(e.data && e.data.build ? String(e.data.build) : null);
      };
      sw.postMessage({ type: "GET_BUILD" }, [ch.port2]);
    });
  } catch (_) {
    return null;
  }
}

async function installLatest(timeoutMs) {
  try {
    const reg = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (!reg) return true;
    await reg.update();
    const w = reg.installing || reg.waiting;
    if (!w) {
      // Walang bagong ini-install. Okay lang i-reload kung ang active SW ay ang pinakabago na.
      const b = await activeBuild();
      return !b || !remoteId || b === remoteId;
    }
    if (w.state === "activated") return true;
    return await new Promise((resolve) => {
      const t = setTimeout(() => resolve(false), timeoutMs);
      w.addEventListener("statechange", () => {
        if (w.state === "activated") { clearTimeout(t); resolve(true); }
        else if (w.state === "redundant") { clearTimeout(t); resolve(false); }
      });
    });
  } catch (_) {
    return false;
  }
}

// Wala nang binubura na cache: kapag pumalya ang download (walang signal / load),
// buo pa rin ang lumang version. Returns false kung hindi natuloy.
export async function applyUpdate() {
  if (!swReady) {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
    const ok = await installLatest(90000);
    if (!ok) return false;
  }
  location.reload();
  return true;
}

export function useUpdateAvailable() {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    subs.add(f);
    checkForUpdate(false);
    return () => { subs.delete(f); };
  }, []);
  return isUpdateAvailable();
}

if (typeof window !== "undefined") {
  const recheck = () => { if (document.visibilityState !== "hidden") checkForUpdate(false); };
  document.addEventListener("visibilitychange", recheck);
  window.addEventListener("online", recheck);
  window.addEventListener("focus", recheck);
  setInterval(recheck, 30 * 60 * 1000);
  setTimeout(recheck, 1500);

  if ("serviceWorker" in navigator && !import.meta.env.DEV && !isNativeApp()) {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener("message", (e) => {
      const d = e.data;
      if (!hadController || !d || d.type !== "SW_ACTIVATED" || !d.build) return;
      if (String(d.build) === BUILD_ID) return;
      swReady = true;
      remoteId = String(d.build);
      notify();
    });

    // Kapag pumalya ang pag-install ng bagong version (nawalan ng signal, atbp.),
    // subukan ulit nang kusa hanggang matapos. Ang na-download na ay hindi na uulitin.
    let retries = 0;
    const retry = () => {
      if (swReady || !isUpdateAvailable() || retries >= 8) return;
      if (document.visibilityState === "hidden" || navigator.onLine === false) return;
      retries++;
      kickSwUpdate();
    };
    navigator.serviceWorker.ready.then((reg) => {
      reg.addEventListener("updatefound", () => {
        const w = reg.installing;
        if (!w) return;
        w.addEventListener("statechange", () => {
          if (w.state === "redundant") setTimeout(retry, 15000);
        });
      });
    }).catch(() => {});
    setInterval(retry, 2 * 60 * 1000);
  }
}
```

## File: ./frontend/src/legalContent.js
```
// legalContent.js — text + version for the Privacy Notice / Terms / About screen.
// Pure data (no React, no imports) so authContext.jsx can import LEGAL_VERSION
// without creating a circular import.
//
// HOW TO FORCE EVERYONE TO ACCEPT AGAIN:
//   change LEGAL_VERSION (e.g. "2027-01-15"). Every user will see the
//   acceptance screen once more after their next login.

export const LEGAL_VERSION = "2026-11-03";
export const LEGAL_UPDATED = "November 3, 2026";

// Optional: put your support email here to show a "Contact" line.
// Leave "" to hide it (the developer portfolio link is shown instead).
export const CONTACT_EMAIL = "";
export const DEVELOPER_PORTFOLIO = "https://osiasnalaunan68-star.github.io/osias-personal-portfolio";

// The two things the user must tick on the acceptance screen.
export const CONSENT_ITEMS = [
  {
    id: "terms",
    text: "I have read and agree to the Privacy Notice and Terms of Use, and I consent to the collection and use of my information as described.",
  },
  {
    id: "ai",
    text: "I understand that the AI-generated explanations (Osias 6.7) and quiz content may contain mistakes, and that I use them at my own risk.",
  },
];

// Short highlights shown on the acceptance screen before the full text.
export const KEY_POINTS = [
  { icon: "🤖", title: "AI explanations: use at your own risk", body: "Gamitin sa sariling panganib. AI-generated ang mga paliwanag at maaaring may mali. Laging kumpirmahin sa opisyal na teksto ng batas." },
  { icon: "⚖️", title: "Not official, not legal advice", body: "This is an independent study app. It is not affiliated with the Bureau of Customs, the PRC, or any government agency." },
  { icon: "🔒", title: "Your data", body: "We store your Google name, email and photo, the full name you enter, your device info and your access/payment records. Highlights, notes and quiz progress stay on your device." },
];

// Each section: { id, icon, title, tone?: "warn", blocks: [{ type: "p"|"ul", ... }] }
export const LEGAL_SECTIONS = [
  {
    id: "about",
    icon: "ℹ️",
    title: "About this app",
    blocks: [
      { type: "p", text: "RA 10863 – CuBLE Review App is an offline study and review companion for the Customs Modernization and Tariff Act (CMTA, RA 10863) of the Philippines. It is made for BSCA (Bachelor of Science in Customs Administration) students and Customs Broker Licensure Exam (CuBLE) takers." },
      { type: "p", text: "What you can do in the app:" },
      {
        type: "ul",
        items: [
          "Read the full text of RA 10863, arranged by Title, Chapter and Section, in Study Mode or Reading Mode.",
          "Highlight text, add your own notes, and search the law.",
          "Read Osias 6.7 explanations, which are AI-generated and bundled in the app so they work offline.",
          "Browse Customs Memorandum Orders (CMO) and Customs Administrative Orders (CAO), with summaries and quizzes.",
          "Practice with quizzes and exams in RA 10863, CDP, TL, PC and TCP, or build your own custom quizzes.",
        ],
      },
      { type: "p", text: "The app is built and maintained by Osias. Most content works fully offline once the app has loaded." },
    ],
  },
  {
    id: "ai",
    icon: "🤖",
    title: "AI-generated content: use at your own risk",
    tone: "warn",
    blocks: [
      { type: "p", text: "The Osias 6.7 explanations, summaries and some quiz material in this app were generated with the help of artificial intelligence. AI can be wrong, incomplete or out of date, and it can misread or oversimplify a legal provision." },
      {
        type: "ul",
        items: [
          "Do not rely on AI explanations as the only basis for answering an exam, doing customs work, or making a legal, business or financial decision.",
          "The official text of the law, CMOs and CAOs always prevails over anything in this app. Please verify with the official publications.",
          "Quiz questions, choices, answer keys and explanations may contain errors. If something looks wrong, check the source.",
          "Gamitin ang AI explanations sa sarili ninyong panganib. Hindi ito garantiya ng tamang sagot sa pagsusulit.",
        ],
      },
      { type: "p", text: "Ask AI hand-off: when you tap Meta AI, ChatGPT or Gemini, the app copies a prompt (and the section text) to your clipboard and opens that service. What you paste there is handled by that service under its own terms and privacy policy, not by this app." },
    ],
  },
  {
    id: "official",
    icon: "⚖️",
    title: "Not official · not legal advice",
    blocks: [
      { type: "p", text: "This is an independent study tool. It is not an official publication and is not affiliated with, endorsed by, or connected to the Bureau of Customs, the Professional Regulation Commission, the Tariff Commission, or any other government agency." },
      {
        type: "ul",
        items: [
          "Nothing in the app is legal advice, and no lawyer-client or professional relationship is created by using it.",
          "Laws, CMOs, CAOs and tariff rates are amended from time to time. The app may not reflect the latest changes.",
          "The law text and issuances are included for study and reference. Always confirm against the official sources.",
          "Using the app does not guarantee that you will pass any exam.",
        ],
      },
    ],
  },
  {
    id: "privacy",
    icon: "🔒",
    title: "Privacy Notice",
    blocks: [
      { type: "p", text: "This notice explains how your personal information is handled, in line with the Data Privacy Act of 2012 (Republic Act No. 10173)." },
      { type: "p", text: "Information we collect when you sign in and use the app:" },
      {
        type: "ul",
        items: [
          "From your Google account: name, email address and profile photo.",
          "From you: the full name you enter when setting up your account.",
          "Device information: a random device ID, a device label (for example \"Android · Chrome\") and when it was last active. This is used to enforce the limit of 2 devices per account.",
          "Access records: trial start date, access expiry, subjects unlocked, and the purchase requests you submit (plan, price, payment method chosen, reference code and time). We do not receive or store your GCash, Maya or MariBank login or card details.",
          "Last-seen time, so the admin can see account activity.",
          "Your acceptance of this notice (version and date).",
        ],
      },
      { type: "p", text: "What stays on your device only: highlights, notes, quiz answers and progress, custom quizzes, and display settings are saved in your phone's or browser's local storage. They are not uploaded to our servers. Clearing app data, uninstalling the app or clearing your browser will delete them." },
      { type: "p", text: "Why we use your information:" },
      {
        type: "ul",
        items: [
          "To sign you in and keep your account secure.",
          "To run the free trial and the device limit.",
          "To confirm manual payments and unlock your access.",
          "To let the admin support you and keep the service running.",
        ],
      },
      { type: "p", text: "Who can see it: the app admin can view user records (name, email, device list, access and purchase requests) in the admin panel. Your data is stored and processed using Google Firebase (Authentication and Cloud Firestore), and the app loads fonts from Google Fonts. We do not sell your personal information or use it for advertising." },
      { type: "p", text: "How long we keep it: for as long as your account is active, or until you ask us to delete it, unless we need to keep a record for payments or to prevent abuse." },
    ],
  },
  {
    id: "rights",
    icon: "🙋",
    title: "Your rights",
    blocks: [
      { type: "p", text: "Under the Data Privacy Act you have the right to be informed, to access your data, to correct it, to object to or withdraw consent for its processing, to request blocking or deletion, and to file a complaint with the National Privacy Commission (privacy.gov.ph)." },
      { type: "p", text: "To use any of these rights, or to ask for your account data to be deleted, contact the developer using the details at the bottom of this page. Withdrawing consent means you will no longer be able to use the signed-in features of the app." },
    ],
  },
  {
    id: "terms",
    icon: "📄",
    title: "Terms of use",
    blocks: [
      {
        type: "ul",
        items: [
          "Personal use only. Your account is for you. Do not share it, sell access, or let others use your paid access.",
          "Device limit. One account can be signed in on up to 2 devices at a time.",
          "No copying or scraping. Do not copy, redistribute, resell or scrape the app's explanations, quizzes or other compiled content.",
          "Trial and plans. New accounts get a free trial. After that, access is time-limited and depends on the plan you pay for. Prices, plans and what each plan includes may change.",
          "Manual payments. Payments are confirmed manually by the admin, so unlocking access may take some time. Keep your reference code until your access is confirmed.",
          "Service provided \"as is\". We try to keep the app accurate and available, but we make no warranty that it is error-free, uninterrupted or fit for any particular purpose.",
          "Limit of liability. To the extent allowed by law, the developer is not liable for any loss or damage arising from your use of, or reliance on, the app or its content, including AI-generated content.",
          "Misuse. We may suspend or remove access for abuse, sharing, or attempts to bypass the trial, device limit or payment checks.",
        ],
      },
    ],
  },
  {
    id: "changes",
    icon: "🔄",
    title: "Changes to this notice",
    blocks: [
      { type: "p", text: "We may update this page when the app changes. When we make a meaningful change you will be asked to review and accept it again the next time you sign in. You can read the current version at any time in Settings → Privacy & Terms." },
    ],
  },
];
```

## File: ./frontend/src/issuanceQuizStore.js
```
import { IS_DEV } from "./env";
import { getIssuance } from "./issuancesStore";

// CMO / CAO QUIZ store (separate from the CMO/CAO text on purpose).
//  (1) shipped data = every .json inside src/data/issuance-quizzes/ (bundled at build time)
//  (2) dev preview  = what you import in Dev Panel -> "CMO/CAO Quiz" (localStorage, npm run dev only)
// A quiz is linked to its CMO/CAO by type + number (same id as issuancesStore, e.g. "cmo-01-2020"),
// so the order you import them in does not matter.

const bundledModules = import.meta.glob("./data/issuance-quizzes/*.json", { eager: true });
const DEV_KEY = "customsLaw_issuanceQuizDevPreview";
const LETTERS = ["A", "B", "C", "D"];

// Level 1 is free for everyone, Level 2 follows the same RA 10863 lock as the other quizzes
// (that lock lives in QuizPlayView / isRaLevelUnlocked, nothing to do here).
export const QUIZ_LEVELS = [
  { id: "level1", label: "🟢 Level 1 — Definition", lang: "Filipino · identification", color: "green" },
  { id: "level2", label: "🔵 Level 2 — Real Case", lang: "English · case / problem solving", color: "blue" },
];

const str = (v) => (v == null ? "" : String(v).trim());
const slug = (s) => str(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

function normalizeChoices(raw, where) {
  const out = {};
  if (Array.isArray(raw)) {
    if (raw.length !== 4) throw new Error(`${where}: "choices" must have exactly 4 items (A, B, C, D).`);
    raw.forEach((c, i) => { out[LETTERS[i]] = str(c).replace(/^\(?[A-Da-d][.):]\s+/, ""); });
  } else if (raw && typeof raw === "object") {
    for (const L of LETTERS) out[L] = str(raw[L] ?? raw[L.toLowerCase()]);
  } else {
    throw new Error(`${where}: missing "choices" (needs A, B, C and D).`);
  }
  const missing = LETTERS.filter((L) => !out[L]);
  if (missing.length) throw new Error(`${where}: missing choice ${missing.join(", ")}. Each question needs choices A, B, C and D.`);
  return out;
}

function normalizeCorrect(v, choices, where) {
  const s = str(v);
  const m = s.match(/^\(?([A-Da-d])\)?(?:[.):]|$)/);
  if (m) return m[1].toUpperCase();
  const byText = LETTERS.find((L) => choices[L].toLowerCase() === s.toLowerCase());
  if (byText && s) return byText;
  throw new Error(`${where}: "correct" must be one letter A, B, C or D (got "${s}").`);
}

function normalizeQuestion(q, where) {
  if (!q || typeof q !== "object") throw new Error(`${where}: must be an object.`);
  const question = str(q.question);
  if (!question) throw new Error(`${where}: missing "question".`);
  const choices = normalizeChoices(q.choices, where);
  const correct = normalizeCorrect(q.correct, choices, where);
  return { question, choices, correct, reason: str(q.reason) };
}

function normalizeLevel(raw, levelId, label) {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new Error(`${label}: "${levelId}" must be an array of questions.`);
  const n = levelId === "level1" ? 1 : 2;
  return raw.map((q, i) => normalizeQuestion(q, `${label} Level ${n}, question ${i + 1}`));
}

export function normalizeQuiz(raw) {
  if (!raw || typeof raw !== "object") throw new Error("Each quiz must be a JSON object.");
  const type = str(raw.type).toUpperCase();
  if (type !== "CMO" && type !== "CAO") throw new Error(`"type" must be "CMO" or "CAO" (got "${raw.type ?? ""}").`);
  const number = str(raw.number)
    .replace(/^(CMO|CAO)\b\s*(NO\.?|NUMBER)?\s*/i, "")
    .replace(/\s+/g, "");
  if (!number) throw new Error(`${type}: missing "number" (example: "01-2020").`);
  const label = `${type} ${number}`;
  const id = `${type.toLowerCase()}-${slug(number)}`;
  const level1 = normalizeLevel(raw.level1, "level1", label);
  const level2 = normalizeLevel(raw.level2, "level2", label);
  if (!level1.length && !level2.length) throw new Error(`${label}: needs a "level1" and/or "level2" array with questions.`);
  return { id, type, number, label, level1, level2 };
}

function toExportShape(n) {
  return { type: n.type, number: n.number, level1: n.level1, level2: n.level2 };
}

function toItems(data) {
  return Array.isArray(data) ? data : Array.isArray(data?.quizzes) ? data.quizzes : [data];
}

// ── shipped (bundled) ────────────────────────────────────────────────
let bundledCache = null;
function getBundled() {
  if (bundledCache) return bundledCache;
  const out = {};
  for (const [path, mod] of Object.entries(bundledModules)) {
    for (const raw of toItems(mod.default ?? mod)) {
      try {
        const n = normalizeQuiz(raw);
        out[n.id] = { ...n, source: "bundled" };
      } catch (e) {
        console.warn(`[issuance-quiz] Skipped ${path}: ${e.message}`);
      }
    }
  }
  bundledCache = out;
  return out;
}

// ── dev preview (localStorage, dev only) ─────────────────────────────
function readPreviewText() {
  if (!IS_DEV) return "{}";
  try { return localStorage.getItem(DEV_KEY) || "{}"; } catch { return "{}"; }
}
function readPreviewRaw() {
  try { return JSON.parse(readPreviewText()); } catch { return {}; }
}
let previewCache = { text: null, value: {} };
function getPreview() {
  const text = readPreviewText();
  if (previewCache.text === text) return previewCache.value;
  const out = {};
  for (const raw of Object.values(readPreviewRaw())) {
    try {
      const n = normalizeQuiz(raw);
      out[n.id] = { ...n, source: "preview" };
    } catch { /* ignore broken preview entries */ }
  }
  previewCache = { text, value: out };
  return out;
}
function writePreviewRaw(obj) {
  localStorage.setItem(DEV_KEY, JSON.stringify(obj));
}
function getAll() {
  return { ...getBundled(), ...getPreview() };
}

// ── public read API ──────────────────────────────────────────────────
// Returns the quiz for one CMO/CAO id (e.g. "cmo-01-2020") or null when it has none.
export function getIssuanceQuiz(issuanceId) {
  const q = getAll()[issuanceId];
  return q && (q.level1.length || q.level2.length) ? q : null;
}

// All CMO / CAO that have a quiz (bundled + dev preview) for the Quiz/Exam list.
// type = "CMO" | "CAO". Title/subject come from the CMO/CAO text when it is imported.
export function listIssuanceQuizzes(type) {
  const t = String(type).toUpperCase();
  return Object.values(getAll())
    .filter((q) => q.type === t && (q.level1.length || q.level2.length))
    .map((q) => {
      const iss = getIssuance(q.id);
      return {
        id: q.id, type: q.type, number: q.number, label: q.label,
        year: yearOf(q.number),
        title: (iss && iss.title) || "",
        subject: (iss && iss.subject) || "",
        l1: q.level1.length, l2: q.level2.length,
      };
    })
    .sort(compare);
}

// QuizPlayView wants { questionId: { [levelId]: question } }
export function quizEntriesForLevel(quiz, levelId) {
  const out = {};
  ((quiz && quiz[levelId]) || []).forEach((q, i) => {
    out[`q${i + 1}`] = { [levelId]: { question: q.question, choices: q.choices, correct: q.correct, reason: q.reason } };
  });
  return out;
}

export const issuanceQuizProgressKey = (issuanceId) => `issuance-${issuanceId}`;

// ── dev import / export ──────────────────────────────────────────────
function stripFences(text) {
  return String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
}

// A level that is NOT in the pasted JSON is left untouched, so you can import Level 1 now and Level 2 later.
export function importIssuanceQuizJson(text) {
  if (!IS_DEV) throw new Error("Import is only available in npm run dev.");
  let data;
  try { data = JSON.parse(stripFences(text)); } catch (e) { throw new Error("Invalid JSON: " + e.message); }
  const items = toItems(data);
  if (!items.length) throw new Error("The JSON is empty.");
  const normalized = items.map(normalizeQuiz); // throws before anything is saved
  const store = readPreviewRaw();
  const results = [];
  for (const n of normalized) {
    const prev = store[n.id] || {};
    const merged = {
      type: n.type,
      number: n.number,
      level1: n.level1.length ? n.level1 : prev.level1 || [],
      level2: n.level2.length ? n.level2 : prev.level2 || [],
    };
    store[n.id] = merged;
    results.push({
      id: n.id, label: n.label,
      l1: merged.level1.length, l2: merged.level2.length,
      found: !!getIssuance(n.id),
    });
  }
  writePreviewRaw(store);
  return results;
}

function yearOf(number) {
  return (String(number).match(/(\d{4})$/) || [])[1] || "";
}
function compare(a, b) {
  const ya = yearOf(a.number), yb = yearOf(b.number);
  if (ya !== yb) {
    if (!ya) return 1;
    if (!yb) return -1;
    return yb.localeCompare(ya);
  }
  return (parseInt(a.number, 10) || 0) - (parseInt(b.number, 10) || 0);
}

export function getPreviewQuizList() {
  return Object.values(getPreview())
    .map((q) => ({
      id: q.id, type: q.type, number: q.number, label: q.label,
      l1: q.level1.length, l2: q.level2.length,
      hasIssuance: !!getIssuance(q.id),
    }))
    .sort((a, b) => a.type.localeCompare(b.type) || compare(a, b));
}

export function deletePreviewQuiz(id) {
  const store = readPreviewRaw();
  delete store[id];
  writePreviewRaw(store);
}

export function clearPreviewQuiz() {
  if (IS_DEV) localStorage.removeItem(DEV_KEY);
}

export function exportIssuanceQuizJson(id) {
  const q = getAll()[id];
  return q ? JSON.stringify(toExportShape(q), null, 2) : "";
}

export function exportAllQuizJson(kind) {
  const t = String(kind).toUpperCase();
  const all = Object.values(getPreview()).filter((q) => q.type === t).sort(compare);
  return JSON.stringify(all.map(toExportShape), null, 2);
}

export function issuanceQuizFileName(id) {
  return `${id}-quiz.json`;
}

// ── template + prompt ────────────────────────────────────────────────
export const ISSUANCE_QUIZ_TEMPLATE = JSON.stringify(
  {
    type: "CMO",
    number: "00-2099",
    level1: [
      {
        question: "[Level 1] Ano ang tawag sa ... ayon sa CMO na ito?",
        choices: { A: "Choice A", B: "Choice B", C: "Choice C", D: "Choice D" },
        correct: "B",
        reason: "Paliwanag kung bakit B ang tama, kasama ang section/paragraph.",
      },
    ],
    level2: [
      {
        question: "[Level 2] A short real customs scenario (2-5 sentences). What is the correct action under this CMO?",
        choices: { A: "Choice A", B: "Choice B", C: "Choice C", D: "Choice D" },
        correct: "C",
        reason: "Why C is correct, citing the provision.",
      },
    ],
  },
  null,
  2
);

export const ISSUANCE_QUIZ_PROMPT = String.raw`🧠 CMO / CAO → QUIZ-JSON GENERATION PROMPT
You are an expert Philippine Customs Broker licensure-exam reviewer and question writer for the CMTA study app.
Create a 2-level multiple-choice quiz from the OFFICIAL TEXT of ONE Customs Memorandum Order (CMO) or Customs Administrative Order (CAO) pasted at the very bottom, and output ONE valid JSON object the app can import directly.

OUTPUT RULES
- Output ONLY the JSON. No markdown fences, no commentary before or after.
- Every question must be answerable from the pasted text alone. Never invent provisions, numbers, periods, fees or offices that are not in the text. Never contradict the CMTA.
- Every question is multiple choice with exactly 4 choices (A, B, C, D) and exactly ONE correct answer. Wrong choices must be plausible, never silly, and never "all of the above" or "none of the above".
- Spread the correct letters evenly across A, B, C and D. Do not make the longest choice the right one every time.
- No two questions may test the same fact. Cover the whole document (objective, scope, definitions, procedures, deadlines, requirements, penalties, effectivity), not just the first part.
- Plain text only. No real line breaks inside a JSON string.

LEVEL 1 — DEFINITION / IDENTIFICATION (key "level1", 10 questions)
- Language: simple Filipino (Taglish is fine). Keep legal terms in English.
- Straight from the text: definitions ("Ano ang tawag sa ..."), identification (who / what / which office / which document), numbers and periods (how many days, how much), and requirements. Short, direct questions.

LEVEL 2 — REAL CASE / PROBLEM SOLVING (key "level2", 10 questions)
- Language: English.
- Each question is a short realistic customs scenario (importer, broker, exporter, Customs officer, shipment, deadline, document) of 2 to 5 sentences, followed by a clear question: what is the correct action, ruling, deadline, document, or computation under this issuance?
- The student must APPLY the issuance, not just recall one sentence. Date counting or computations are welcome if the text gives the rule.
- Use fictional names and amounts. Do not repeat a Level 1 question.

"reason" (every question): 1 to 3 sentences saying why the answer is correct and, if useful, why the closest wrong choice is wrong. Cite the provision as printed (e.g. "Sec. 3.2" or "Par. 4"). Level 1 reason in Filipino, Level 2 reason in English.

FIELDS
Top level: type ("CMO" or "CAO"), number (exactly as in the document, e.g. "01-2020"), level1 (array), level2 (array).
Question: question (string), choices ({"A":"...","B":"...","C":"...","D":"..."}), correct (one letter: "A", "B", "C" or "D"), reason (string).

SHAPE EXAMPLE (structure only — replace all content)
{"type":"CMO","number":"01-2020","level1":[{"question":"...","choices":{"A":"...","B":"...","C":"...","D":"..."},"correct":"B","reason":"..."}],"level2":[{"question":"...","choices":{"A":"...","B":"...","C":"...","D":"..."},"correct":"C","reason":"..."}]}

Use 10 questions per level unless told otherwise. If the document is very short, write fewer, but never invent content to reach the count.

OFFICIAL TEXT (the only source of truth):
`;
```

## File: ./frontend/src/fonts.js
```
// Self-hosted fonts (offline). Bundled sa APK.
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/inter/latin-800.css";
import "@fontsource/source-serif-4/latin-400.css";
import "@fontsource/source-serif-4/latin-500.css";
import "@fontsource/source-serif-4/latin-600.css";
import "@fontsource/source-serif-4/latin-700.css";
import "@fontsource/public-sans/latin-400.css";
import "@fontsource/public-sans/latin-500.css";
import "@fontsource/public-sans/latin-600.css";
import "@fontsource/public-sans/latin-700.css";
import "@fontsource/newsreader/latin-500.css";
import "@fontsource/newsreader/latin-600.css";
import "@fontsource/newsreader/latin-700.css";
```

## File: ./frontend/src/offlineData.js
```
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
```

## File: ./frontend/src/backNav.js
```
import { useEffect, useRef } from "react";

// Iisang "back stack" para gumana ang back button/swipe-back ng phone kapwa
// sa PWA (browser) at sa APK (Capacitor) — pareho lang silang window.history.
//
// Gamit: tawagin ang useBackClose(active, onBack) sa loob ng isang component.
// Habang active === true, may naka-push na history entry. Pag pinindot ang
// back, tatawagin ang onBack mo (isara/bumalik) sa halip na umalis sa app.
// Isang pindot = isang antas lang ang nagsasara (LIFO), tulad ng normal na app.
const stack = [];
let nextDepth = 1;

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    const top = stack.pop();
    if (top) top.onBack();
  });
}

export function pushBackLevel(onBack) {
  const depth = nextDepth++;
  try { window.history.pushState({ __backLevel: depth }, ""); } catch (_) {}
  stack.push({ depth, onBack });
  // Tawagin ito kung isinara MO mismo (hal. pag-tap ng "X"), hindi sa back button.
  return function closeBackLevel() {
    const i = stack.findIndex((e) => e.depth === depth);
    if (i === -1) return;
    const wasTop = i === stack.length - 1;
    stack.splice(i, 1);
    if (wasTop) { try { window.history.back(); } catch (_) {} }
  };
}

export function useBackClose(active, onBack) {
  const cb = useRef(onBack);
  cb.current = onBack;
  useEffect(() => {
    if (!active) return undefined;
    return pushBackLevel(() => cb.current());
  }, [active]);
}
```

## File: ./frontend/tailwind.config.js
```
/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      boxShadow: {
        card: '0 1px 2px rgba(15,23,42,0.04), 0 4px 14px -4px rgba(15,23,42,0.10)',
        soft: '0 8px 30px -12px rgba(15,23,42,0.25)',
        nav: '0 -6px 24px -10px rgba(15,23,42,0.18)',
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        serif: ['"Source Serif 4"', 'Georgia', 'Cambria', 'serif'],
        ui: ['"Public Sans"', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['Newsreader', '"Source Serif 4"', 'Georgia', 'serif'],
      },
      colors: {
        navy: { 950: '#0b1220', 900: '#0f172a', 800: '#152238', 700: '#1e3a5f' },
        gold: { 50: '#fdf8ec', 100: '#faedc4', 400: '#e0b94d', 500: '#c9a227', 600: '#a9841c' },
        parchment: { DEFAULT: '#F6F5F1', 50: '#FBFAF6', 200: '#E6E3D8' },
        seal: { DEFAULT: '#9C7A32', 300: '#D9B869' },
        verdigris: { DEFAULT: '#1F6D4C', 300: '#6FBE98' },
        oxblood: { DEFAULT: '#8C3331', 300: '#E39B98' },
      },
    },
  },
  plugins: [],
}
```

## File: ./frontend/vite.config.js
```
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// Unique ID per build. The app compares its own ID with /version.json
// on the server to know if a newer version was deployed.
const BUILD_ID = String(Date.now());

// Hash ng laman ng public/customs_law.db. Nagbabago lang kapag nagbago ang DB,
// kaya awtomatikong nare-refresh ang offline copy (walang manual na bump).
const DB_FILE = path.join(HERE, 'public', 'customs_law.db');
const DB_HASH = fs.existsSync(DB_FILE)
  ? crypto.createHash('sha1').update(fs.readFileSync(DB_FILE)).digest('hex').slice(0, 10)
  : 'nodb';

function emitVersionFile() {
  return {
    name: 'emit-version-json',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: BUILD_ID }) });
    },
  };
}

// Gumagawa ng precache.json (listahan ng LAHAT ng files sa build) at nilalagay ang
// build id at db hash sa sw.js, para laging na-iinstall ulit ang service worker kada deploy.
function precachePlugin() {
  let outDir;
  return {
    name: 'precache-manifest',
    apply: 'build',
    configResolved(c) { outDir = path.resolve(c.root, c.build.outDir); },
    closeBundle() {
      const skip = new Set(['sw.js', 'version.json', 'precache.json', '404.html']);
      const files = [];
      (function walk(dir, rel) {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
          const r = rel ? rel + '/' + e.name : e.name;
          if (e.isDirectory()) walk(path.join(dir, e.name), r);
          else if (!skip.has(r) && !r.endsWith('.map') && !e.name.startsWith('.')) files.push(r);
        }
      })(outDir, '');
      fs.writeFileSync(path.join(outDir, 'precache.json'), JSON.stringify({ id: BUILD_ID, files: ['./', ...files] }));
      const swPath = path.join(outDir, 'sw.js');
      if (fs.existsSync(swPath)) {
        fs.writeFileSync(
          swPath,
          fs.readFileSync(swPath, 'utf8').replace(/__BUILD_ID__/g, BUILD_ID).replace(/__DB_HASH__/g, DB_HASH)
        );
      }
    },
  };
}

export default defineConfig({
  base: './',
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID), __DB_HASH__: JSON.stringify(DB_HASH) },
  plugins: [react(), emitVersionFile(), precachePlugin()],
  build: {
    outDir: '../docs',
    emptyOutDir: true,
  },
});
```

