/**
 * Phone model + storage: ONE shared source of app sizes.
 * Play Store (download size) and Settings > Storage must both read
 * PHONE_APP_SIZES_MB from here so they can never disagree.
 */
export const PHONE_MODEL = 'Indore Mobile X1 Pro';
export const PHONE_OS = 'IndoreOS 15 (Android 15)';
export const PHONE_RAM = '8 GB RAM';
export const PHONE_BUILD = 'IX1P.2026.12.09';
export const PHONE_STORAGE_TOTAL_MB = 64 * 1024; // 64 GB
/** Fixed, non-app usage (MB). Apps are added on top of this. */
export const PHONE_SYSTEM_MB = 13_824; // system + OS
export const PHONE_MEDIA_MB = 2_458; // photos & media
export const PHONE_OTHER_MB = 914; // cache & other files

/** Size of every phone app in MB, core + downloadable + gang.
 * Downloadable sizes are realistic and distinct: lightweight utilities
 * 8-16 MB, standard apps 24-48 MB, heavy media/social/map apps 65-115 MB.
 * This is the single source of truth — Play Store card, download duration
 * and storage consumed/freed all read the same number. */
export const PHONE_APP_SIZES_MB: Record<string, number> = {
  // Core / preinstalled (count toward storage, cannot be deleted)
  chats: 96, contacts: 54, map: 412, playstore: 128, settings: 68,
  // Lightweight utilities
  bills: 9, aid: 11, election: 12, inventory: 14, police: 15,
  // Standard apps
  mail: 24, news: 28, bank: 32, work: 36, pets: 38,
  wardrobe: 42, food: 45, shops: 48,
  // Heavy media / social / map apps
  house: 65, travel: 72, car: 78, nightlife: 84, underworld: 88,
  dating: 96, indoregram: 110,
  // Gang apps (server-installed)
  gangapp: 88, malwa_app: 88, sarafa_app: 88,
};
export const phoneAppSizeMB = (app: string): number => PHONE_APP_SIZES_MB[app] ?? 100;
/** Canonical size lookup (sizeMb) for Play Store + download engine. */
export const getAppSizeMb = phoneAppSizeMB;

export interface PhoneStorageBreakdown {
  totalMB: number; usedMB: number; freeMB: number;
  appsMB: number; systemMB: number; mediaMB: number; otherMB: number;
  /** Installed apps, largest first. */
  perApp: { app: string; sizeMB: number }[];
}

/**
 * Storage for a set of installed app ids. Unknown/old-save app ids still
 * count (default size), duplicates count once, used never exceeds total.
 */
export function phoneStorage(installed: Iterable<string>, totalMB = PHONE_STORAGE_TOTAL_MB): PhoneStorageBreakdown {
  const perApp = [...new Set(installed)]
    .map(app => ({ app, sizeMB: phoneAppSizeMB(app) }))
    .sort((a, b) => b.sizeMB - a.sizeMB || a.app.localeCompare(b.app));
  const appsMB = perApp.reduce((sum, x) => sum + x.sizeMB, 0);
  const usedMB = Math.min(totalMB, PHONE_SYSTEM_MB + PHONE_MEDIA_MB + PHONE_OTHER_MB + appsMB);
  return {
    totalMB, usedMB, freeMB: Math.max(0, totalMB - usedMB),
    appsMB, systemMB: PHONE_SYSTEM_MB, mediaMB: PHONE_MEDIA_MB, otherMB: PHONE_OTHER_MB,
    perApp,
  };
}

/** Can this app be downloaded? If not, how much must be freed (MB). */
export function storageCheck(installed: Iterable<string>, app: string, totalMB = PHONE_STORAGE_TOTAL_MB):
  { ok: true } | { ok: false; freeMB: number; needMB: number; shortMB: number } {
  const set = new Set(installed);
  if (set.has(app)) return { ok: true };
  const { freeMB } = phoneStorage(set, totalMB);
  const needMB = phoneAppSizeMB(app);
  return freeMB >= needMB ? { ok: true } : { ok: false, freeMB, needMB, shortMB: needMB - freeMB };
}

export const formatStorage = (mb: number): string =>
  mb >= 1024 ? `${(mb / 1024).toFixed(mb % 1024 === 0 ? 0 : 1)} GB` : `${Math.round(mb)} MB`;
