// Server-enforced storage ceilings.
//
// These are operator limits, not tenant settings. A project manager can lower
// a project's own quota in Project settings, but nothing typed in the UI can
// raise the ceilings below: they come from the deployment environment:
//
//   MITIGO_STORAGE_PROJECT_MB  one project            (default 50)
//   MITIGO_STORAGE_OWNER_MB    one project owner,     (default 100)
//                              summed over the projects that owner owns
//   MITIGO_STORAGE_TOTAL_MB    the whole deployment   (default 900; 9000 while
//                              the Backblaze B2 driver is active, 5120 while
//                              the Tigris driver is active, 10000 while the
//                              IDrive e2 driver is active)
//
// Values are read on every call, so changing the environment and redeploying
// takes effect without a database change. A missing, unparseable or
// non-positive value falls back to its default: a typo can never remove a
// ceiling. Over a ceiling, existing files stay downloadable and nothing is
// deleted - only new uploads are refused.

export const STORAGE_MB = 1024 * 1024;

// Per-project upload defaults. They are project settings (a project manager can
// change them in Project settings) with these built-in values, written once
// here and imported by the API, guest mode and the project settings UI so a
// change lands everywhere.
export const PROJECT_FILE_DEFAULTS = {
  maxFileSizeMb: 25,
  maxFilesPerReport: 10,
  storageQuotaMb: 0,
};

export const STORAGE_CAP_DEFAULTS = {
  projectMb: 50,
  ownerMb: 100,
  totalMb: 900,
  b2TotalMb: 9000,
  // Tigris free tier: 5 GiB of storage, no egress charge.
  tigrisTotalMb: 5120,
  // IDrive e2 free tier: 10 GB of storage.
  idriveTotalMb: 10000,
};

const positiveMb = (raw, fallback) => {
  const n = Number(String(raw ?? "").trim());
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/**
 * The storage ceilings for this deployment, in MB and in bytes.
 * `driver` names the active object-store driver, which lifts only the default
 * deployment total to that provider's allowance: 'b2' (9000 MB), 'tigris'
 * (5120 MB) or 'idrive' (10000 MB). Any other value keeps the Supabase-era
 * 900 MB default.
 */
export function storageCaps(env = process.env, driver = "supabase") {
  const totalDefault =
    driver === "b2"
      ? STORAGE_CAP_DEFAULTS.b2TotalMb
      : driver === "tigris"
        ? STORAGE_CAP_DEFAULTS.tigrisTotalMb
        : driver === "idrive"
          ? STORAGE_CAP_DEFAULTS.idriveTotalMb
          : STORAGE_CAP_DEFAULTS.totalMb;
  const projectMb = positiveMb(env["MITIGO_STORAGE_PROJECT_MB"], STORAGE_CAP_DEFAULTS.projectMb);
  const ownerMb = positiveMb(env["MITIGO_STORAGE_OWNER_MB"], STORAGE_CAP_DEFAULTS.ownerMb);
  const totalMb = positiveMb(env["MITIGO_STORAGE_TOTAL_MB"], totalDefault);
  return {
    projectMb,
    ownerMb,
    totalMb,
    projectBytes: Math.round(projectMb * STORAGE_MB),
    ownerBytes: Math.round(ownerMb * STORAGE_MB),
    totalBytes: Math.round(totalMb * STORAGE_MB),
  };
}

/** The ceilings in MB, the shape /api/state reports for the Storage card. */
export const storageCapsSummary = (env = process.env, driver = "supabase") => {
  const c = storageCaps(env, driver);
  return { projectMb: c.projectMb, ownerMb: c.ownerMb, totalMb: c.totalMb };
};
