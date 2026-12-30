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

// Katapusan ng exam day 2: Nov 17, 2027, 11:59 PM (PH time)
export const EXAM_END = Date.parse("2027-11-17T23:59:59+08:00");

export const PLAN_EXAM = {
  id: "EXAM2027",
  kind: "promo",
  label: "CuBLE 2027 Early Bird · All Access",
  tagline: "Everything unlocked until exam day.",
  validity: "Valid hanggang Nov 17, 2027 (exam day)",
  price: 149,
  until: EXAM_END,
  get days() { return Math.max(0, Math.ceil((EXAM_END - Date.now()) / 86400000)); },
  months: 0,
  subjects: ALL_SUBJECTS,
};

export const PLAN_1M = {
  id: "ALL1M",
  kind: "promo",
  label: "All Access · 1 Month",
  tagline: "Everything unlocked for 30 days.",
  validity: "Valid for 30 days",
  price: 50,
  days: 30,
  months: 0,
  subjects: ALL_SUBJECTS,
};

// Nakatago: para lang ma-approve pa ang mga lumang pending request.
const oldPlan = (id, price, days) => ({ id, kind: "promo", label: "Old plan", price, days, months: 0, subjects: ALL_SUBJECTS });
export const PLAN_3M = oldPlan("ALL3M", 150, 90);
export const ALL_PLANS = [PLAN_EXAM, PLAN_1M, PLAN_3M, oldPlan("XMAS100", 100, 180), oldPlan("XMAS99", 99, 90)];

// Ito lang ang nakikita ng users.
export const PLANS = Date.now() < EXAM_END ? [PLAN_EXAM, PLAN_1M] : [PLAN_1M];

export const LEGACY_PROMO_ID = "PROMO";
export function getPlanById(id) {
  if (id === LEGACY_PROMO_ID) return PLAN_3M;
  return ALL_PLANS.find((p) => p.id === id) || null;
}
export const PROMO_PLAN = PLAN_1M;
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
