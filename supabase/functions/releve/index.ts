// Relevé public d'un agent, en lecture seule, par jeton (?k=...).
// Déployée sans vérification JWT : le jeton secret de l'agent sert de clé.
// Appelle la fonction SQL releve_public avec la clé service (jamais envoyée au navigateur).
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
};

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
  const r = await fetch(url + "/rest/v1/rpc/releve_public", {
    method: "POST",
    headers: { apikey: key, Authorization: "Bearer " + key, "content-type": "application/json" },
    body: JSON.stringify({ p_tok: k }),
  });
  if (!r.ok) return json({ error: "indisponible" }, 502);
  const data = await r.json();
  if (!data) return json({ error: "lien inconnu ou retiré" }, 404);
  return json(data);
});
