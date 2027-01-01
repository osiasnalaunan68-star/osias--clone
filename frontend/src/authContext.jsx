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
const AUTH_FLASH_GRACE_MS = 5000;

function readSavedSession() {
  try {
    const uid = localStorage.getItem(LAST_UID_KEY);
    const p = uid && JSON.parse(localStorage.getItem(PROFILE_CACHE_KEY + uid));
    if (!p) return null;
    return { user: { uid, email: p.email, displayName: p.displayName, photoURL: p.photoURL, pending: true }, profile: p };
  } catch (_) { return null; }
}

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
  const [saved] = useState(readSavedSession);
  const [user, setUser] = useState(saved ? saved.user : null);
  const [profile, setProfile] = useState(saved ? saved.profile : null);
  const [loading, setLoading] = useState(!saved);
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
  const uid = user && !user.pending ? user.uid : null;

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
        if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) {
          try { localStorage.setItem(PROFILE_CACHE_KEY + uid, JSON.stringify(snap.data())); } catch (_) {}
        }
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

  const rawAccess = getAccess(mergedProfile, { clockReady });
  const unconfirmed = !!user && (user.pending || !clockReady);
  const access = unconfirmed && rawAccess.state === "expired" ? { ...rawAccess, state: "loading" } : rawAccess;

  // ── Privacy Notice / Terms acceptance ───────────────────────────────
  // Accepted version is kept in Firestore (users/{uid}.legalAccepted) AND in localStorage,
  // so an offline user is not asked again and a changed LEGAL_VERSION asks everyone once more.
  const [legalTick, setLegalTick] = useState(0);
  const localLegal = useMemo(() => readLocalLegal(user && user.uid), [user, legalTick]);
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
    const loadGuard = setTimeout(() => { if (!localStorage.getItem(LAST_UID_KEY)) setLoading(false); }, 8000);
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

  const signOutUser = useCallback(() => {
    try { localStorage.removeItem(LAST_UID_KEY); } catch (_) {}
    setUser(null);
    setProfile(null);
    return signOut(auth);
  }, []);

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
      await signOutUser();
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
