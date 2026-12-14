// Relevé public en lecture seule, par jeton (?k=...) : d'un agent, ou d'un de ses caissiers.
// Déployée sans vérification JWT : le jeton secret sert de clé.
// Appelle les fonctions SQL releve_public / releve_caissier avec la clé service (jamais envoyée au navigateur).
// Pour un caissier, le reste est calculé ici avec les mêmes règles que l'application (cashSplit dans core.js),
// et seules les lignes de ce caissier sont renvoyées.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
};
const DAY = 86400000;
const MAIN = "Compte principal", GEN = "Non réparti";

type Line = { kind: string; k?: string; m: number; t: number; c?: string | null; x?: number; id?: string; e?: number; bal?: number };

function effect(op: Line): number {
  if (op.x) return 0;
  if (op.kind === "dep") return +op.m;
  if (op.k === "p" || op.k === "w" || op.k === "c" || op.k === "d") return -op.m;
  if (op.k === "r" || op.k === "o") return +op.m;
  return 0;
}

// Copie de cashSplit (v2/js/core.js) : reste par caissier.
function cashSplit(lines: Line[]): Record<string, number> {
  const deb: { m: number; b: string }[] = [], own: Record<string, number> = {}, owe: Record<string, number> = {};
  let gen = 0;
  lines.forEach((l) => {
    if (l.x) return;
    const e = l.e || 0;
    if (e > 0) deb.push({ m: e, b: l.kind === "dep" ? (l.c || MAIN) : (l.c || GEN) });
    else if (e < 0) {
      if ((l.k === "p" || l.k === "r") && l.c) own[l.c] = (own[l.c] || 0) - e;
      else if (l.k === "d" && l.c) owe[l.c] = (owe[l.c] || 0) - e;
      else gen -= e;
    }
  });
  for (const k in own) owe[k] = (owe[k] || 0) + own[k];
  for (const k in owe) {
    let r = owe[k];
    deb.forEach((d) => { if (r <= 0 || d.b !== k) return; const u = Math.min(r, d.m); d.m -= u; r -= u; });
    owe[k] = r;
  }
  deb.forEach((d) => { if (gen <= 0) return; const u = Math.min(gen, d.m); d.m -= u; gen -= u; });
  const byCash: Record<string, number> = {};
  deb.forEach((d) => { if (d.m > 0) byCash[d.b] = (byCash[d.b] || 0) + d.m; });
  for (const k in owe) if (owe[k] > 0) byCash[k] = (byCash[k] || 0) - owe[k];
  return byCash;
}

function cashierStatement(r: any) {
  const name: string = r.cashier, lines: Line[] = [];
  if (r.open) lines.push({ kind: "open", t: r.openT, m: +r.open });
  (r.lines || []).forEach((l: Line) => lines.push(l));
  lines.sort((a, b) => a.t - b.t || (a.kind === "open" ? -1 : 0));
  lines.forEach((l) => { l.e = l.kind === "open" ? l.m : effect(l); });
  const mine = (l: Line) => l.kind !== "open" && (l.c || (l.kind === "dep" ? MAIN : "")) === name;
  const since = r.at - 90 * DAY, out: Line[] = [];
  let start = 0;
  lines.forEach((l, i) => {
    if (!mine(l)) return;
    const bal = cashSplit(lines.slice(0, i + 1))[name] || 0;
    if (l.t < since) { start = bal; return; }
    out.push({ kind: l.kind, k: l.k, m: l.m, t: l.t, x: l.x, e: l.e, bal: bal });
  });
  const debt = cashSplit(lines)[name] || 0;
  return { n: r.n, cashier: name === MAIN && r.mn ? r.mn : name, at: r.at, since, start, debt, lines: out };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const k = new URL(req.url).searchParams.get("k") || "";
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...CORS, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  if (!/^[A-Za-z0-9_-]{24,64}$/.test(k)) return json({ error: "lien invalide" }, 400);
  const url = Deno.env.get("SUPABASE_URL")!, key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const rpc = async (fn: string) => {
    const r = await fetch(url + "/rest/v1/rpc/" + fn, {
      method: "POST",
      headers: { apikey: key, Authorization: "Bearer " + key, "content-type": "application/json" },
      body: JSON.stringify({ p_tok: k }),
    });
    if (!r.ok) throw new Error(fn);
    return await r.json();
  };
  try {
    const a = await rpc("releve_public");
    if (a) return json(a);
    const c = await rpc("releve_caissier");
    if (c) return json(cashierStatement(c));
    return json({ error: "lien inconnu ou retiré" }, 404);
  } catch (_e) {
    return json({ error: "indisponible" }, 502);
  }
});
