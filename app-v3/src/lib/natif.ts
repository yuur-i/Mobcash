// Notifications des demandes Telegram dans l'APK Moby (plugin natif MobyNotif, voir app-android).
// Sur le web, rien ne se passe. La clé du bot n'est renvoyée qu'au propriétaire (rpc app_notif_key).
import type { SupabaseClient } from '@supabase/supabase-js';

const cap = () => (window as any).Capacitor;
const plugin = () => (cap()?.isNativePlatform?.() ? cap()?.Plugins?.MobyNotif : null);
export const natif = () => !!plugin();

export async function demarrerNotif(sb: SupabaseClient) {
  const p = plugin(); if (!p) return;
  try { const r = await sb.rpc('app_notif_key'); if (r.data) await p.start({ key: r.data }); } catch (e) { /* plugin absent ou hors ligne */ }
}
export async function arreterNotif() {
  try { await plugin()?.stop(); } catch (e) { /* rien à arrêter */ }
}
export async function etatNotif(): Promise<{ running?: boolean; hasKey?: boolean; lastOk?: number | string; lastError?: string; direct?: boolean } | null> {
  const p = plugin(); if (!p) return null;
  try { return await p.status(); } catch (e) { return null; }
}
