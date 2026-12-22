import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return Response.json({ error: "Iniciá sesión." }, { status: 401 });

  const item = await request.json().catch(() => null);
  if (!item || typeof item.id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.id) ||
      !Number.isInteger(item.plu) || item.plu < 1 || item.plu > 999999 ||
      !Number.isFinite(item.peso) || item.peso < 0.2 || item.peso >= 100 ||
      typeof item.internal_code !== "string" || !/^2\d{12}$/.test(item.internal_code) ||
      typeof item.weighedAt !== "string" || !Number.isFinite(Date.parse(item.weighedAt))) {
    return Response.json({ error: "Pesaje inválido." }, { status: 400 });
  }
  const { data, error } = await db.rpc("sync_factory_weighing", {
    p_id: item.id, p_plu: item.plu, p_weight: item.peso,
    p_code: item.internal_code, p_weighed_at: item.weighedAt,
  });
  if (error) {
    const status = error.code === "42501" ? 403 : error.code === "22023" ? 422 : 503;
    return Response.json({ error: status === 422 ? "Revisá el PLU del pesaje." : "Sincronización no disponible." }, { status });
  }
  return Response.json({ id: data });
}
