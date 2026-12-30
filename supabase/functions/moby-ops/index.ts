// moby-ops : tâches serveur de Moby, appelées par pg_cron (en-tête x-cron-key = tg_settings.cron_key).
//   ?cron=import  toutes les 10 min : rapprochement des dépôts du site (site_deposits) avec Moby, même règles que
//                 l'écran Import (lib/rapprochement.ts) : valide les saisies qui correspondent, ajoute les dépôts manquants.
//                 Actif seulement si le réglage « import automatique » (own/cfg autoImp) est allumé.
//   ?cron=health  toutes les 5 min : AutoMob muet, batterie faible, paiements en attente, recharge du compte maître
//                 détectée (site_master_moves, voir supabase/master-usdt.sql) -> message privé à adem.
//   ?cron=errors  chaque soir : résumé des erreurs de Moby et d'AutoMob du jour (s'il y en a).
//   ?cron=profit  chaque matin : profit de la veille par agent (Profit report du site lu par AutoMob, même calcul que
//                 Moby > Rapports : commission créditée, ma part = commission × taux du caissier, 20 % par défaut).
//                 Une seule fois par jour (tg_flags kind « profit ») ; relancé plus tard si AutoMob n'a pas répondu.
//   ?cron=commission  le 3 de chaque mois : commission du mois précédent par caissier (Profit report du site lu par AutoMob,
//                 même calcul que Moby > Rapports), envoyée dans le groupe Telegram de chaque caissier.
//                 Verrou : tant que tg_settings commission_send ≠ « on », rien ne part aux agents ; adem reçoit seulement
//                 l'aperçu en privé. Une seule fois par mois (tg_flags kind « commission »). &month=YYYY-MM pour un autre mois.
//   ?cron=monthclose  le 1er : photo du mois précédent (dépôts, versements, reste par agent et caissier) dans
//                 month_close (supabase/month-close.sql) ; adem et Salim sont prévenus, Salim confirme dans Moby.
//   &dry=1        calcule sans rien écrire ni envoyer.
// Déploiement : connecteur Supabase (deploy_edge_function, verify_jwt false : la fonction vérifie la clé elle-même).
import { createClient } from "npm:@supabase/supabase-js@2";
// Règles de calcul de l'app (v2/js/core.js), figées sur un commit précis (même version que le bot).
import "https://raw.githubusercontent.com/yuur-i/Mobcash/c39b3e1613052703e14e9341f8f64f8f9e6f7763/v2/js/core.js";

// deno-lint-ignore no-explicit-any
const C: any = (globalThis as any).Core;
const TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const H12 = 12 * 3600_000, DAY = 86400_000;
// Jour Moby en heure d'Alger (UTC+1, sans heure d'été).
const dayKey = (t: number) => new Date(t + 3600_000).toISOString().slice(0, 10);
const hourDz = () => new Date(Date.now() + 3600_000).getUTCHours();
const fmt = (n: number) => Math.round(n).toLocaleString("fr-FR").replace(/[\u202f\u00a0]/g, " ") + " DA";
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

async function tg(method: string, body: unknown) {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  return r.json();
}
async function ownerIds(): Promise<number[]> {
  const { data } = await sb.from("tg_confirmers").select("tg_user_id").eq("label", "Yury (adem)");
  return (data || []).map((o: any) => Number(o.tg_user_id)).filter(Boolean);
}
async function toOwner(text: string, dry: boolean) {
  if (dry || !TOKEN) return;
  for (const id of await ownerIds()) await tg("sendMessage", { chat_id: id, text });
}
async function setting(key: string) {
  const { data } = await sb.from("tg_settings").select("value").eq("key", key).maybeSingle();
  return data?.value ?? null;
}
async function logError(src: string, msg: string, info?: unknown) {
  try { await sb.rpc("_log_error", { p_src: src, p_msg: msg, p_info: info ?? null, p_uid: null }); } catch (_) { /* journal indisponible */ }
}

// ---------- Import automatique ----------
const norm = (s: string) => String(s || "").replace(/^.*? - /, "").toLowerCase().replace(/[^a-z0-9]/g, "");

async function docs(colls: string[]) {
  const { data, error } = await sb.from("docs").select("coll, id, data").in("coll", colls);
  if (error) throw error;
  const out: Record<string, Record<string, any>> = {};
  for (const d of data || []) (out[d.coll] = out[d.coll] || {})[d.id] = d.data;
  return out;
}

// Même correspondance que Moby (site.svelte.ts relier) : liaisons tg_site_map, noms de caissiers, puis lignes hintsTxt.
function relier(nom: string, epos: any[], carte: any[], agents: any[], hints: Record<string, [string, string]>) {
  const e = epos.find((x) => x.n === nom);
  const noms = new Set([norm(nom)]);
  if (e) carte.forEach((m) => { if (+m.id === +e.id) noms.add(norm(m.cashier)); });
  const ailleurs = new Set(carte.filter((m) => !e || +m.id !== +e.id).map((m) => norm(m.cashier)));
  for (const a of agents) {
    if (a.del) continue;
    const c = (a.cash || []).find((n: string) => noms.has(norm(n)) &&
      !(ailleurs.has(norm(n)) && !carte.some((m) => e && +m.id === +e.id && norm(m.cashier) === norm(n))));
    if (c) return { a: a.id, c };
  }
  const h = hints[C.eposKey(nom)];
  if (h) { const a = agents.find((x) => !x.del && C.eposKey(x.n) === C.eposKey(h[0])); if (a && h[1]) return { a: a.id, c: h[1] }; }
  return null;
}

export async function autoImport(dry: boolean) {
  const D = await docs(["agents", "dep", "own"]);
  const cfg = D.own?.cfg || {};
  if (!cfg.autoImp) return { skipped: "import automatique éteint (Moby > Plus > Import)" };
  const ag = D.agents || {};
  const agents = Object.keys(ag).map((id) => ({ ...ag[id], id }));
  const supprime = (id: string) => !!(ag[id] && ag[id].del);
  const tous = C.flat(D.dep || {});
  const depots = tous.filter((d: any) => !supprime(d.a));
  // Lignes du site déjà enregistrées, même annulées ou sur une fiche supprimée : jamais ajoutées une 2e fois.
  const dejaLa = new Set(tous.map((d: any) => d.mg).filter(Boolean));

  const lastLinked = depots.reduce((m: number, d: any) => (d.mg && d.t > m ? d.t : m), 0);
  const today0 = Date.parse(dayKey(Date.now()) + "T00:00:00+01:00");
  const de = Math.max(lastLinked + 1, Number(cfg.autoImpDe) || 0, today0 - 2 * DAY);

  const { data: rows, error } = await sb.from("site_deposits").select("k, at_local, cashdesk_id, epos_name, amount")
    .gte("day", dayKey(de - DAY)).gt("amount", 0).order("at_local").limit(5000);
  if (error) throw error;
  const lignes = (rows || []).map((h: any) => {
    const at = String(h.at_local), key = C.eposKey(h.epos_name), m = Math.round(Number(h.amount));
    return { t: Date.parse(at.replace(" ", "T").slice(0, 19) + "+01:00"), epos: C.eposName(h.epos_name), key, m,
      mg: "m" + at.replace(/\D/g, "").slice(0, 14) + key.slice(0, 14) + m };
  }).sort((a: any, b: any) => a.t - b.t);

  const { data: ep } = await sb.from("site_epos").select("cashdesk_id, name, is_master");
  const epos = (ep || []).filter((e: any) => !e.is_master).map((e: any) => ({ n: e.name, id: Number(e.cashdesk_id) }));
  const { data: sm } = await sb.from("tg_site_map").select("cashier, cashdesk_id");
  const carte = (sm || []).map((m: any) => ({ cashier: m.cashier, id: Number(m.cashdesk_id) }));
  const hints: Record<string, [string, string]> = {};
  String(cfg.hintsTxt || "").split(/\r?\n/).forEach((l) => {
    const i = l.indexOf("="); if (i < 0) return;
    const k = C.eposKey(l.slice(0, i)), r = l.slice(i + 1).split("/"), a = (r[0] || "").trim(), c = (r.slice(1).join("/") || "").trim();
    if (k && a) hints[k] = [a, c];
  });

  // Carte compte du site -> agent/caissier (lib/rapprochement.ts carte()). Une fiche supprimée peut garder ses
  // anciennes liaisons : elle ne doit pas prendre le compte du vrai agent.
  const map: Record<string, { a: string; c: string } | null> = {};
  for (const a of agents) if (!a.del) for (const k in (a.ep || {})) map[k] = { a: a.id, c: a.ep[k] || "" };
  const ign = cfg.ign || {};
  for (const l of lignes) {
    if (l.key in map) continue;
    if (ign[l.key]) { map[l.key] = null; continue; }
    const e = epos.find((x: any) => C.eposKey(x.n) === l.key);
    map[l.key] = relier(e ? e.n : l.epos, epos, carte, agents, hints);
  }

  const r = C.reconcile(lignes, depots, map, de);
  // Manquant avec une saisie proche (même agent, même montant, < 12 h, autre caissier) : jamais ajouté tout seul.
  const pris = new Set(r.match.map((x: any) => x.dep.id));
  const miss: any[] = [], douteux: any[] = [];
  for (const x of r.miss) {
    if (dejaLa.has(x.row.mg)) continue;
    const proche = depots.find((d: any) => !d.x && !d.mg && !pris.has(d.id) && d.a === x.a && d.m === x.row.m && Math.abs(d.t - x.row.t) < H12);
    if (proche) { pris.add(proche.id); douteux.push(x); } else miss.push(x);
  }
  // Demande non payée par AutoMob (ex. solde master insuffisant) puis payée à la main sur le site, souvent en
  // plusieurs fois (15 000 + 85 000 pour 100 000) : les lignes du site remplacent la demande, qui est annulée,
  // pour ne pas compter deux fois. Tant que la somme n'est pas atteinte (< 12 h), les morceaux attendent.
  const remplaces: { d: any; parts: any[] }[] = [], tenus = new Set<any>();
  const { data: echecs } = await sb.from("tg_deposit_lines").select("dep_id").eq("site_status", "error").is("cancelled_at", null)
    .gte("created_at", new Date(Date.now() - 2 * DAY).toISOString());
  const enEchec = new Set((echecs || []).map((l: any) => l.dep_id).filter(Boolean));
  const ouverts = depots.filter((d: any) => enEchec.has(d.id) && !d.x && !d.mg && !pris.has(d.id))
    .sort((p: any, q: any) => p.t - q.t);
  for (const d of ouverts) {
    const parts = miss.filter((x) => !tenus.has(x) && x.a === d.a && x.row.m < d.m && x.row.t >= d.t - 10 * 60000 && x.row.t - d.t < H12 &&
      (!d.c || !x.c || norm(d.c) === norm(x.c))).sort((p, q) => p.row.t - q.row.t).slice(0, 12);
    const sub = sousSomme(parts, d.m);
    if (sub) { sub.forEach((x) => tenus.add(x)); remplaces.push({ d, parts: sub }); continue; }
    if (Date.now() - d.t < H12) {
      let s = 0;
      for (const x of parts) if (s + x.row.m < d.m) { s += x.row.m; tenus.add(x); douteux.push(x); }
    }
  }
  const attente = new Set(douteux);
  for (let i = miss.length - 1; i >= 0; i--) if (attente.has(miss[i])) miss.splice(i, 1);
  if (!r.match.length && !miss.length) return { checked: r.n, valides: 0, ajoutes: 0, douteux: douteux.length, ignores: r.ign };

  const dep: Record<string, any> = {}, ver: Record<string, any> = {};
  for (const x of r.match) {
    (dep[x.dep.day] = dep[x.dep.day] || {})[x.dep.id] = { mg: x.row.mg };
    (ver[x.dep.day] = ver[x.dep.day] || {})[x.dep.id] = 1;
  }
  for (const x of miss) {
    const j = dayKey(x.row.t);
    (dep[j] = dep[j] || {})[uid()] = { a: x.a, c: x.c, m: x.row.m, t: x.row.t, by: "o", mg: x.row.mg, n: "Site management (auto)" };
  }
  const now = Date.now();
  for (const { d, parts } of remplaces) {
    const detail = parts.map((x) => fmt(x.row.m)).join(" + ");
    (dep[d.day] = dep[d.day] || {})[d.id] = { x: 1, xt: now, xb: "o",
      xr: `Payé à la main sur le site (${detail}) : remplacé par les lignes importées, pour ne pas compter deux fois` };
  }
  if (!dry) {
    for (const { d, parts } of remplaces) {
      const detail = parts.map((x) => fmt(x.row.m)).join(" + ");
      await sb.from("tg_deposit_lines").update({ cancelled_at: new Date(now).toISOString(), site_error: `Payé à la main (${detail}), remplacé par l'import du site` })
        .eq("dep_id", d.id).is("cancelled_at", null);
      await toOwner(`🔁 ${fmt(d.m)} – ${d.c || "?"} : demande non payée par AutoMob, payée à la main (${detail}). Comptée une seule fois.`, dry);
    }
    for (const j in dep) { const { error: e } = await sb.rpc("srv_merge", { p_coll: "dep", p_doc: j, p_o: dep[j] }); if (e) throw e; }
    for (const j in ver) { const { error: e } = await sb.rpc("srv_merge", { p_coll: "ver", p_doc: j, p_o: ver[j] }); if (e) throw e; }
    if (miss.length) {
      const agN = (id: string) => ag[id]?.n || "?";
      await toOwner(`📥 Import automatique du site : ${miss.length} dépôt(s) ajouté(s)` + (r.match.length ? `, ${r.match.length} saisie(s) validée(s)` : "") + "\n" +
        miss.slice(0, 10).map((x) => `• ${fmt(x.row.m)} – ${x.c || "?"} (${agN(x.a)})`).join("\n") + (miss.length > 10 ? `\n… et ${miss.length - 10} autre(s)` : ""), dry);
    }
  }
  return { checked: r.n, valides: r.match.length, ajoutes: miss.length, douteux: douteux.length, ignores: r.ign, remplaces: remplaces.length };
}

// Sous-ensemble de lignes (au plus 12) dont la somme fait exactement m, le plus court d'abord.
function sousSomme(parts: any[], m: number): any[] | null {
  const n = parts.length;
  let best: any[] | null = null;
  for (let mask = 1; mask < (1 << n); mask++) {
    let s = 0; const pick: any[] = [];
    for (let i = 0; i < n; i++) if (mask & (1 << i)) { s += parts[i].row.m; pick.push(parts[i]); }
    if (s === m && pick.length >= 2 && (!best || pick.length < best.length)) best = pick;
  }
  return best;
}

// ---------- Santé d'AutoMob ----------
export async function health(dry: boolean) {
  const out: string[] = [];
  const h = hourDz(), day = h >= 8 && h < 23;
  const { data: rows } = await sb.from("automob_health").select("*").gt("beat_at", new Date(Date.now() - 30 * DAY).toISOString());
  for (const r of rows || []) {
    const age = Math.round((Date.now() - Date.parse(r.beat_at)) / 60000);
    const info = r.info || {};
    const problems: string[] = [];
    if (age >= 10) problems.push(`aucun signe depuis ${age} min (téléphone éteint, sans réseau ou AutoMob arrêté)`);
    else {
      if (info.logged_in === false) problems.push("déconnecté du site (code Reddy attendu ?)");
      if (typeof info.battery === "number" && info.battery <= 15 && !info.charging) problems.push(`batterie à ${info.battery} %`);
    }
    const was = !!r.alerted_at;
    if (problems.length && !was && day) {
      out.push(`📵 AutoMob (${r.device}) : ${problems.join(" ; ")}. Les paiements sur le site sont en pause.\nDans Moby : Plus > AutoMob > Relancer.`);
      if (!dry) await sb.from("automob_health").update({ alerted_at: new Date().toISOString() }).eq("device", r.device);
    } else if (!problems.length && was) {
      out.push(`✅ AutoMob (${r.device}) de nouveau actif.`);
      if (!dry) await sb.from("automob_health").update({ alerted_at: null }).eq("device", r.device);
    }
  }
  // Paiements validés qui attendent l'exécutant depuis plus de 5 min (une seule alerte par ligne).
  const { data: stuck } = await sb.from("tg_deposit_lines").select("chat_id, message_id, line, cashier, amount, created_at")
    .eq("site_status", "pending").is("cancelled_at", null).lt("created_at", new Date(Date.now() - 5 * 60_000).toISOString())
    .gt("created_at", new Date(Date.now() - DAY).toISOString()).limit(20);
  const fresh: any[] = [];
  for (const s of stuck || []) {
    const { error } = dry ? { error: null } : await sb.from("tg_flags").insert({ kind: "stuck", chat_id: s.chat_id, message_id: s.message_id * 100 + (s.line || 0) });
    if (!error) fresh.push(s);
  }
  if (fresh.length && day) out.push(`⏳ ${fresh.length} paiement(s) validé(s) en attente sur le site depuis plus de 5 min :\n` +
    fresh.map((s) => `• ${fmt(Number(s.amount))} – ${s.cashier || "?"}`).join("\n") + "\nAutoMob est-il allumé et connecté ?");
  // Recharges du compte maître détectées par site_master_check (supabase/master-usdt.sql) : un message chacune, en journée.
  if (day) {
    const { data: mv } = await sb.from("site_master_moves").select("*").is("notified_at", null).order("at").limit(10);
    for (const m of mv || []) {
      const usdt = Number(m.usdt), buy = Number(m.buy), gain = Number(m.amount) - usdt * buy;
      out.push(m.linked
        ? `₮ Recharge du compte maître : +${fmt(Number(m.amount))}. Reliée à ta saisie de ${usdt} USDT, rien à refaire.`
        : `₮ Recharge du compte maître détectée : +${fmt(Number(m.amount))}.\nEnregistrée dans la caisse : ${usdt} USDT au taux ${m.cr}, achetés ${buy} DA, gain ${fmt(gain)}.\nPour corriger le nombre d'USDT ou le prix : Moby > Plus > Caisse.`);
      if (!dry) await sb.from("site_master_moves").update({ notified_at: new Date().toISOString() }).eq("id", m.id);
    }
  }
  for (const t of out) await toOwner(t, dry);
  return out;
}

// ---------- Profit de la veille par agent ----------
const ddmmyyyy = (j: string) => j.slice(8, 10) + "." + j.slice(5, 7) + "." + j.slice(0, 4);
async function lireSite(action: string, params: unknown, maxMs = 50000) {
  const { data, error } = await sb.from("site_requests").insert({ action, params }).select("id").single();
  if (error) throw error;
  const fin = Date.now() + maxMs;
  while (Date.now() < fin) {
    await new Promise((r) => setTimeout(r, 2500));
    const { data: q } = await sb.from("site_requests").select("status, result, error").eq("id", data.id).single();
    if (q?.status === "done") return q.result;
    if (q?.status === "error") throw new Error(q.error || "erreur AutoMob");
  }
  return null; // AutoMob n'a pas répondu à temps
}

export async function dailyProfit(dry: boolean, jour?: string) {
  const j = jour || dayKey(Date.now() - DAY);
  const flag = Number(j.replace(/-/g, ""));
  if (!dry && !jour) {
    const { data: deja } = await sb.from("tg_flags").select("kind").eq("kind", "profit").eq("chat_id", 0).eq("message_id", flag).maybeSingle();
    if (deja) return { skipped: "déjà envoyé", jour: j };
  }
  const res: any = await lireSite("read", { path: "/en/admin/report/reportbyprofit", body: { date_from: ddmmyyyy(j), date_to: ddmmyyyy(j), fin_group: [173147], kassa: [], showTotal: false } });
  if (!res) return { skipped: "AutoMob n'a pas répondu, nouvel essai au prochain passage", jour: j };
  const rows = Array.isArray(res?.data) ? res.data : [];

  // Même regroupement que Moby (site.svelte.ts demanderProfit) : une ligne par caissier.
  const par = new Map<string, { n: string; depIn: number; depOut: number; com: number }>();
  for (const r of rows) {
    if (Number(r.rowTypeId) !== 0) continue;
    const n = String(r.name || "").replace(/\s*\([^)]*\)\s*$/, "");
    const o = par.get(n) || { n, depIn: 0, depOut: 0, com: 0 };
    o.depIn += Number(r.sumDepIn) || 0; o.depOut += Number(r.sumDepOut) || 0; o.com += Number(r.itogoNachislAgent) || 0;
    par.set(n, o);
  }

  // Caissier du site -> agent de Moby (mêmes liaisons que l'import automatique).
  const D = await docs(["agents", "own"]);
  const cfg = D.own?.cfg || {}, ag = D.agents || {};
  const agents = Object.keys(ag).map((id) => ({ ...ag[id], id }));
  const { data: ep } = await sb.from("site_epos").select("cashdesk_id, name, is_master");
  const epos = (ep || []).filter((e: any) => !e.is_master).map((e: any) => ({ n: e.name, id: Number(e.cashdesk_id) }));
  const { data: sm } = await sb.from("tg_site_map").select("cashier, cashdesk_id");
  const carte = (sm || []).map((m: any) => ({ cashier: m.cashier, id: Number(m.cashdesk_id) }));
  const hints: Record<string, [string, string]> = {};
  const map: Record<string, string> = {};
  for (const a of agents) if (!a.del) for (const k in (a.ep || {})) map[k] = a.id;
  const taux = cfg.taux || {};
  const groupes = new Map<string, { nom: string; depIn: number; depOut: number; com: number; part: number; n: number }>();
  for (const x of par.values()) {
    if (!x.depIn && !x.depOut && !x.com) continue;
    const key = C.eposKey(x.n);
    let a = map[key];
    if (!a) { const e = epos.find((y: any) => C.eposKey(y.n) === key); a = relier(e ? e.n : x.n, epos, carte, agents, hints)?.a || ""; }
    const court = x.n.replace(/^.*? - /, ""), t = Number(taux[court]);
    const part = Math.round(x.com * (t >= 1 && t <= 100 ? t : 20) / 100);
    const g = groupes.get(a) || { nom: a ? (ag[a]?.n || "?") : "Sans agent dans Moby", depIn: 0, depOut: 0, com: 0, part: 0, n: 0 };
    g.depIn += x.depIn; g.depOut += x.depOut; g.com += x.com; g.part += part; g.n++;
    groupes.set(a, g);
  }
  const liste = [...groupes.values()].sort((a, b) => b.part - a.part);
  const tot = liste.reduce((s, g) => ({ depIn: s.depIn + g.depIn, depOut: s.depOut + g.depOut, com: s.com + g.com, part: s.part + g.part }), { depIn: 0, depOut: 0, com: 0, part: 0 });
  const jj = j.slice(8, 10) + "/" + j.slice(5, 7);
  const text = !liste.length ? `📊 Profit du ${jj} : aucune activité des caissiers ce jour-là.` :
    `📊 Profit du ${jj} par agent\nMa part : ${fmt(tot.part)} · commission ${fmt(tot.com)} · dépôts ${fmt(tot.depIn)} · retraits ${fmt(tot.depOut)}\n\n` +
    liste.slice(0, 25).map((g) => `• ${g.nom} : ma part ${fmt(g.part)} (commission ${fmt(g.com)}, dépôts ${fmt(g.depIn)}, retraits ${fmt(g.depOut)}, ${g.n} caissier${g.n > 1 ? "s" : ""})`).join("\n") +
    (liste.length > 25 ? `\n… et ${liste.length - 25} autre(s)` : "") + "\n\nDétail par caissier : Moby > Plus > Rapports.";
  if (!dry) {
    if (!jour) {
      const { error } = await sb.from("tg_flags").insert({ kind: "profit", chat_id: 0, message_id: flag });
      if (error) return { skipped: "déjà envoyé", jour: j };
    }
    await toOwner(text, false);
  }
  return { jour: j, agents: liste.length, text };
}

// ---------- Commission du mois par caissier (le 3) ----------
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
// Un seul groupe par conversation réelle (même titre : ancien groupe devenu supergroupe, doublons) : on garde celui aux
// rappels allumés, sinon le plus actif. Si l'un des doublons n'a pas de caissier fixe, le groupe couvre tous les caissiers
// de l'agent. Un groupe où le bot n'a jamais vu de message est laissé de côté (le bot n'y est sans doute pas).
export async function groupesActifs() {
  const { data: gs } = await sb.from("tg_groups").select("chat_id, title, agent_id, cashier, remind").eq("active", true).not("agent_id", "is", null);
  const out = new Map<string, any>();
  for (const g of gs || []) {
    const { data: m } = await sb.from("tg_messages").select("sent_at").eq("chat_id", g.chat_id).order("sent_at", { ascending: false }).limit(1);
    const last = m && m[0] ? Date.parse(m[0].sent_at) : 0;
    const k = String(g.title || g.chat_id).trim().toLowerCase();
    const prev = out.get(k);
    const libre = !g.cashier || !!prev?.libre;
    if (!last && (!prev || !prev.last)) { out.set(k, { ...(prev || g), last: 0, libre, muet: true }); continue; }
    if (!last) { prev.libre = libre; continue; }
    if (!prev || prev.muet || (g.remind && !prev.remind) || (!!g.remind === !!prev.remind && last > prev.last)) out.set(k, { ...g, last, libre });
    else prev.libre = libre;
  }
  return [...out.values()].map((g) => ({ ...g, cashier: g.libre ? null : g.cashier }));
}

export async function commission(dry: boolean, mois?: string) {
  const now = new Date(Date.now() + 3600_000);
  const m = mois || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
  const [y, mo] = m.split("-").map(Number);
  const fin = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
  const flag = y * 100 + mo, nomMois = MOIS[mo - 1] + " " + y;
  const envoi = (await setting("commission_send")) === "on";
  if (!dry) {
    const { data: deja } = await sb.from("tg_flags").select("kind").eq("kind", envoi ? "commission" : "commission_apercu").eq("chat_id", 0).eq("message_id", flag).maybeSingle();
    if (deja) return { skipped: envoi ? "déjà envoyé" : "aperçu déjà envoyé à adem", mois: m };
  }
  // Rapport du mois : lecture récente déjà faite par Moby (< 12 h), sinon AutoMob ; si AutoMob ne répond pas,
  // dernière lecture faite après la fin du mois (le mois est clos, les chiffres ne bougent plus).
  const params = { path: "/en/admin/report/reportbyprofit", body: { date_from: ddmmyyyy(m + "-01"), date_to: ddmmyyyy(fin), fin_group: [173147], kassa: [], showTotal: false } };
  const dejaLu = async (depuis: number) => {
    const { data } = await sb.from("site_requests").select("result").eq("status", "done").eq("params->>path", params.path)
      .eq("params->body->>date_from", params.body.date_from).eq("params->body->>date_to", params.body.date_to)
      .gt("created_at", new Date(depuis).toISOString()).order("created_at", { ascending: false }).limit(1);
    return data && data[0] ? data[0].result : null;
  };
  const apresMois = Date.parse(fin + "T23:59:59+01:00") + 3600_000;
  let res: any = await dejaLu(Math.max(apresMois, Date.now() - H12));
  if (!res) res = await lireSite("read", params);
  if (!res) res = await dejaLu(apresMois);
  if (!res) return { skipped: "AutoMob n'a pas répondu, nouvel essai au prochain passage", mois: m };
  const rows = Array.isArray(res?.data) ? res.data : [];

  // Une ligne par caissier du site (les lignes du rapport sont par jour).
  const par = new Map<string, { n: string; depIn: number; depOut: number; com: number }>();
  for (const r of rows) {
    if (Number(r.rowTypeId) !== 0) continue;
    const n = String(r.name || "").replace(/\s*\([^)]*\)\s*$/, "");
    const o = par.get(n) || { n, depIn: 0, depOut: 0, com: 0 };
    o.depIn += Number(r.sumDepIn) || 0; o.depOut += Number(r.sumDepOut) || 0; o.com += Number(r.itogoNachislAgent) || 0;
    par.set(n, o);
  }
  const D = await docs(["agents", "own"]);
  const cfg = D.own?.cfg || {}, ag = D.agents || {};
  const agents = Object.keys(ag).map((id) => ({ ...ag[id], id }));
  const { data: ep } = await sb.from("site_epos").select("cashdesk_id, name, is_master");
  const epos = (ep || []).filter((e: any) => !e.is_master).map((e: any) => ({ n: e.name, id: Number(e.cashdesk_id) }));
  const { data: sm } = await sb.from("tg_site_map").select("cashier, cashdesk_id");
  const carte = (sm || []).map((x: any) => ({ cashier: x.cashier, id: Number(x.cashdesk_id) }));
  const map: Record<string, { a: string; c: string }> = {};
  for (const a of agents) if (!a.del) for (const k in (a.ep || {})) map[k] = { a: a.id, c: a.ep[k] || "" };
  const taux = cfg.taux || {};
  type Ligne = { site: string; a: string; c: string; depIn: number; depOut: number; com: number; t: number; part: number };
  const lignes: Ligne[] = [];
  for (const x of par.values()) {
    if (!x.com && !x.depIn && !x.depOut) continue;
    const key = C.eposKey(x.n);
    let r = map[key];
    if (!r || !r.c) { const e = epos.find((y: any) => C.eposKey(y.n) === key); r = relier(e ? e.n : x.n, epos, carte, agents, {}) || r || { a: "", c: "" }; }
    const court = x.n.replace(/^.*? - /, ""), tt = Number(taux[court]), t = tt >= 1 && tt <= 100 ? tt : 20;
    lignes.push({ site: court, a: r.a, c: r.c || court, depIn: x.depIn, depOut: x.depOut, com: x.com, t, part: Math.round(x.com * t / 100) });
  }

  // Groupe de chaque caissier : groupe au caissier fixe, sinon le groupe sans caissier de son agent (tous ses caissiers).
  const groupes = await groupesActifs();
  const same = (a: string, b: string) => norm(a) === norm(b);
  const envois: { chat_id: number; title: string; text: string }[] = [];
  const servis = new Set<Ligne>();
  const muets: string[] = [];
  for (const g of groupes) {
    if (g.muet) { muets.push(g.title); continue; }
    const ls = lignes.filter((l) => l.a === g.agent_id && (g.cashier ? same(l.c, g.cashier) || same(l.site, g.cashier) : true));
    if (!ls.length) continue;
    ls.forEach((l) => servis.add(l));
    const bloc = ls.map((l) => (ls.length > 1 || !g.cashier ? `${l.c}\n` : "") +
      `Dépôts : ${fmt(l.depIn)} · Retraits : ${fmt(l.depOut)}\nCommission du site : ${fmt(l.com)}\nPart Moby (${l.t} %) : ${fmt(l.part)}\nTa commission : ${fmt(l.com - l.part)}`).join("\n\n");
    const tot = ls.length > 1 ? `\n\nTotal ta commission : ${fmt(ls.reduce((s, l) => s + l.com - l.part, 0))}` : "";
    envois.push({ chat_id: g.chat_id, title: g.title, text: `💰 Commission de ${nomMois}${g.cashier ? " – " + g.cashier : ""}\n\n${bloc}${tot}` });
  }
  const sansGroupe = lignes.filter((l) => !servis.has(l) && l.com > 0);

  const apercu = `💰 Commissions de ${nomMois} : ${envois.length} groupe(s)` +
    (envoi ? "" : "\n🔒 Envoi aux agents pas encore activé : rien n'est parti. Dis « oui » à Claude dans le projet Moby pour activer.") +
    `\n\n` + envois.map((e) => `➡️ ${e.title}\n${e.text}`).join("\n\n— — —\n\n") +
    (sansGroupe.length ? `\n\nSans groupe Telegram (non envoyé) :\n` + sansGroupe.map((l) => `• ${l.site} : commission ${fmt(l.com)}, part Moby ${fmt(l.part)}`).join("\n") : "") +
    (muets.length ? `\n\nGroupes où le bot n'a jamais vu de message (non envoyé) : ${muets.join(", ")}` : "");
  if (dry) return { mois: m, envoi, groupes: envois.map((e) => e.title), sansGroupe: sansGroupe.map((l) => l.site), muets, apercu };

  const { error } = await sb.from("tg_flags").insert({ kind: envoi ? "commission" : "commission_apercu", chat_id: 0, message_id: flag });
  if (error) return { skipped: "déjà fait", mois: m };
  const ok: string[] = [], ko: string[] = [];
  if (envoi && TOKEN) {
    for (const e of envois) {
      const r = await tg("sendMessage", { chat_id: e.chat_id, text: e.text });
      (r?.ok ? ok : ko).push(e.title);
    }
  }
  // Aperçu (ou compte rendu de l'envoi) à adem en privé, en morceaux de 3 500 caractères au plus.
  const rapport = envoi ? `✅ Commissions de ${nomMois} envoyées dans ${ok.length} groupe(s)` + (ko.length ? `\n⚠️ Échec : ${ko.join(", ")}` : "") + "\n\n" + apercu : apercu;
  for (let i = 0; i < rapport.length; i += 3500) await toOwner(rapport.slice(i, i + 3500), false);
  return { mois: m, envoi, envoyes: ok, echecs: ko, groupes: envois.length };
}

// ---------- Clôture du mois (le 1er) ----------
export async function monthClose(dry: boolean, mois?: string) {
  const now = new Date(Date.now() + 3600_000);
  const m = mois || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
  const [y, mo] = m.split("-").map(Number);
  const de = Date.UTC(y, mo - 1, 1) - 3600_000, fin = Date.UTC(y, mo, 1) - 3600_000;
  if (!dry) {
    const { data: deja } = await sb.from("month_close").select("mois").eq("mois", m).maybeSingle();
    if (deja) return { skipped: "déjà clôturé", mois: m };
  }
  const D = await docs(["agents", "dep", "pay"]);
  const ag = D.agents || {};
  const gone = (id: string) => !!(ag[id] && ag[id].del);
  const deps = C.flat(D.dep || {}).filter((d: any) => !gone(d.a));
  const pays = C.flat(D.pay || {}).filter((d: any) => !gone(d.a));
  const agents: any[] = [];
  for (const id in ag) {
    if (gone(id)) continue;
    const a = { ...ag[id], id };
    const c = C.calcAgent(a, deps, pays, fin);
    const ls = c.lines.filter((l: any) => !l.x);
    const avant = ls.filter((l: any) => l.t < de).pop(), dans = ls.filter((l: any) => l.t >= de && l.t < fin);
    const debut = avant ? avant.bal : 0;
    const dep = dans.filter((l: any) => l.kind === "dep").reduce((x: number, l: any) => x + l.m, 0);
    const ver = dans.filter((l: any) => l.kind !== "dep" && l.k === "p").reduce((x: number, l: any) => x + l.m, 0);
    const autres = dans.filter((l: any) => l.kind !== "dep" && l.k !== "p").reduce((x: number, l: any) => x + (l.e || 0), 0);
    const cais: Record<string, { c: string; dep: number; ver: number }> = {};
    for (const l of dans) {
      if (!l.c || (l.kind !== "dep" && l.k !== "p")) continue;
      const o = cais[l.c] = cais[l.c] || { c: l.c, dep: 0, ver: 0 };
      if (l.kind === "dep") o.dep += l.m; else o.ver += l.m;
    }
    if (!debut && !dans.length) continue;
    agents.push({ id, n: a.n, debut: Math.round(debut), dep, ver, autres: Math.round(autres), fin: Math.round(debut + dep - ver + autres),
      cais: Object.values(cais).sort((p, q) => q.dep - p.dep) });
  }
  agents.sort((p, q) => q.fin - p.fin);
  const tot = { agents, dep: agents.reduce((x, a) => x + a.dep, 0), ver: agents.reduce((x, a) => x + a.ver, 0), fin: agents.reduce((x, a) => x + a.fin, 0) };
  const MOISN = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"][mo - 1] + " " + y;
  const text = `🗓️ Clôture de ${MOISN} prête\nDépôts ${fmt(tot.dep)} · versements ${fmt(tot.ver)} · reste à la fin ${fmt(tot.fin)}\n` +
    agents.map((a) => `• ${a.n} : reste ${fmt(a.fin)} (dépôts ${fmt(a.dep)}, versements ${fmt(a.ver)})`).join("\n") +
    "\n\nÀ confirmer dans Moby : Plus > Clôture du mois.";
  if (dry) return { mois: m, tot, text };
  const { error } = await sb.from("month_close").insert({ mois: m, tot });
  if (error) return { skipped: "déjà clôturé", mois: m };
  // adem et Salim (les confirmeurs du bot) sont prévenus en privé.
  if (TOKEN) {
    const { data: cf } = await sb.from("tg_confirmers").select("tg_user_id");
    for (const c of cf || []) if (c.tg_user_id) await tg("sendMessage", { chat_id: Number(c.tg_user_id), text });
  }
  return { mois: m, agents: agents.length, dep: tot.dep, ver: tot.ver, fin: tot.fin };
}

// ---------- Résumé des erreurs ----------
export async function errorDigest(dry: boolean) {
  const { data } = await sb.from("app_errors").select("src, msg, n, last_at").eq("day", dayKey(Date.now())).order("n", { ascending: false }).limit(15);
  if (!data || !data.length) return [];
  const total = data.reduce((s: number, e: any) => s + e.n, 0);
  const text = `🧯 Erreurs du jour (Moby, AutoMob, bot) : ${total}\n` +
    data.map((e: any) => `• [${e.src}] ${String(e.msg).slice(0, 120)}${e.n > 1 ? ` (×${e.n})` : ""}`).join("\n") +
    "\nDétail : Moby > Plus > Journal des erreurs.";
  await toOwner(text, dry);
  return [text];
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const cron = url.searchParams.get("cron");
  const key = await setting("cron_key");
  if (!cron || !key || req.headers.get("x-cron-key") !== key) return new Response("forbidden", { status: 403 });
  const dry = url.searchParams.get("dry") === "1";
  try {
    const jour = url.searchParams.get("day") || undefined;
    if (jour && !/^\d{4}-\d{2}-\d{2}$/.test(jour)) return new Response("bad day", { status: 400 });
    const mois = url.searchParams.get("month") || undefined;
    if (mois && !/^\d{4}-(0[1-9]|1[0-2])$/.test(mois)) return new Response("bad month", { status: 400 });
    const out = cron === "import" ? await autoImport(dry) : cron === "health" ? await health(dry) : cron === "errors" ? await errorDigest(dry)
      : cron === "profit" ? await dailyProfit(dry, jour) : cron === "commission" ? await commission(dry, mois)
      : cron === "monthclose" ? await monthClose(dry, mois) : null;
    return Response.json({ ok: out !== null, out });
  } catch (e) {
    console.error(e);
    await logError("moby-ops", `${cron} : ${String((e as Error)?.message || e)}`);
    return Response.json({ ok: false, error: String(e) }, { status: 500 });
  }
});
