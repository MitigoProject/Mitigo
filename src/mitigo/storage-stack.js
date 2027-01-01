// The attachment storage stack: which buckets hold files, in which order, and
// how an upload spills over when the primary is full.
//
// MITIGO_STORAGE_DRIVER names the primary bucket ("b2", "tigris" or "idrive";
// anything else keeps the legacy Supabase Storage path). Any other configured
// object store joins the stack as an overflow bucket, so a deployment with
// Backblaze B2, Tigris and IDrive e2 has B2 as the primary and the others
// behind it: new uploads fill B2 first and spill into the next bucket once B2
// has used its own allowance. The combined live budget is the sum of the
// stack's allowances (9000 MB B2 + 5120 MB Tigris + 10000 MB IDrive e2 = 24 GB
// with all three configured).
//
// A file's band is recorded on its row (files.storage_driver, migration 0014),
// so a later read or delete goes to the bucket that actually holds it, even
// after the active driver changes. A row with an empty storage_driver is a
// legacy Supabase Storage row (or an inline base64 row) and falls back there.
//
// Nothing is ever moved between buckets and no ceiling is invented: the
// per-project, per-owner and deployment ceilings still apply as before, with
// the deployment ceiling now summed over the stack.

import { idriveConfig } from "./idrive.server.js";
import { storageCaps, STORAGE_CAP_DEFAULTS } from "./storage-caps.js";
import { b2Config, storageDriver } from "./storage.server.js";
import { tigrisConfig } from "./tigris.server.js";

/** Drivers that can hold objects directly (presigned PUT/GET), in priority order. */
export const OBJECT_DRIVERS = ["b2", "tigris", "idrive"];

/** The free-tier allowance of one object driver, in MB. */
export const DRIVER_ALLOWANCE_MB = {
  b2: STORAGE_CAP_DEFAULTS.b2TotalMb,
  tigris: STORAGE_CAP_DEFAULTS.tigrisTotalMb,
  idrive: STORAGE_CAP_DEFAULTS.idriveTotalMb,
  supabase: STORAGE_CAP_DEFAULTS.totalMb,
};

/**
 * One object driver's settings, or null when it is not configured. The three
 * drivers differ only in the names of their environment variables, so every
 * caller that needs "the settings for driver X" goes through this one table.
 */
export const DRIVER_CONFIG = {
  b2: (env) => b2Config(env),
  tigris: (env) => tigrisConfig(env),
  idrive: (env) => idriveConfig(env),
};

/** Whether one object driver is completely configured, without the master switch. */
export function objectDriverReady(driver, env = process.env) {
  const read = DRIVER_CONFIG[driver];
  return read ? read(env).complete : false;
}

/**
 * The drivers new uploads may use, in order: the primary first, then any other
 * configured object store as overflow. A deployment with nothing configured
 * returns ["supabase"], which is the legacy path.
 */
export function uploadDriverStack(env = process.env) {
  const primary = storageDriver(env);
  if (primary === "supabase") return ["supabase"];
  const out = [primary];
  for (const d of OBJECT_DRIVERS) {
    if (d !== primary && objectDriverReady(d, env)) out.push(d);
  }
  return out;
}

/**
 * The stack's live budget in MB: one allowance per configured bucket, in order.
 * The first entry is the primary's own allowance (where the spill point is) and
 * the sum is the deployment ceiling.
 */
export function stackBudgetMb(env = process.env) {
  const stack = uploadDriverStack(env);
  const perDriver = stack.map((d) => DRIVER_ALLOWANCE_MB[d] || 0);
  const totalMb = perDriver.reduce((n, mb) => n + mb, 0) || STORAGE_CAP_DEFAULTS.totalMb;
  return { stack, primaryMb: perDriver[0] || 0, totalMb };
}

/**
 * The driver to use for a new upload of `incomingBytes` given how much the
 * deployment already holds. Buckets fill in stack order: the primary is chosen
 * unless the used bytes plus the new file exceed the primary's own allowance,
 * in which case the next bucket takes it. When every bucket is full the last
 * one is returned and the caller's ceiling check refuses the upload with the
 * normal storage-full message - the stack never invents a new ceiling.
 */
export function pickUploadDriver(env = process.env, usedTotalBytes = 0, incomingBytes = 0) {
  const stack = uploadDriverStack(env);
  if (stack.length <= 1) return stack[0];
  let filled = 0;
  for (let i = 0; i < stack.length - 1; i++) {
    const allowance = (DRIVER_ALLOWANCE_MB[stack[i]] || 0) * 1024 * 1024;
    if (Number(usedTotalBytes) + Number(incomingBytes) <= filled + allowance) return stack[i];
    filled += allowance;
  }
  return stack[stack.length - 1];
}

/**
 * The deployment ceiling in MB for the whole stack: the operator override
 * (MITIGO_STORAGE_TOTAL_MB) when set, otherwise the sum of the configured
 * buckets' allowances. Falls back to the single-driver cap when nothing is
 * stacked, so one bucket behaves exactly as before.
 */
export function stackTotalMb(env = process.env) {
  const caps = storageCaps(env, storageDriver(env));
  const budgets = stackBudgetMb(env);
  if (String(env["MITIGO_STORAGE_TOTAL_MB"] || "").trim()) return caps.totalMb;
  return Math.max(caps.totalMb, budgets.totalMb);
}
