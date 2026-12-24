// Radar Energético · servidor de la app.
// - Equipo (con sesión): pedir un análisis e invitar usuarios.
// - Con link de acceso: elegir mail y contraseña.
// - Clientes: registrarse y mandar a analizar sus facturas.
// - n8n (con un pase de un solo uso por análisis): tomar las facturas y entregar el resultado.
import { createClient } from "npm:@supabase/supabase-js@2";

const N8N = "https://fedeandino.app.n8n.cloud/webhook/radar-energetico-app";
const APP = "https://radar.ai-q.fit/";
const POR_RONDA = 20;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

class Aviso extends Error {
  constructor(mensaje: string, public estado = 400) { super(mensaje); }
}
const responder = (cuerpo: unknown, estado = 200) =>
  new Response(JSON.stringify(cuerpo), { status: estado, headers: { ...CORS, "Content-Type": "application/json" } });
const claveNueva = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
async function hash(t: unknown) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(t ?? "")));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
async function correr(nombre: string, args: Record<string, unknown>) {
  const { data, error } = await db.rpc(nombre, args);
  if (error) {
    if (error.code === "P0001") throw new Aviso(error.message);
    throw error;
  }
  return data;
}

async function usuario(req: Request, soloAdmin = false) {
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
  const { data } = await db.auth.getUser(jwt);
  if (!data?.user) throw new Aviso("Iniciá sesión de nuevo", 401);
  const { data: p } = await db.from("perfiles").select("id, rol, activo").eq("id", data.user.id).maybeSingle();
  if (!p?.activo || (soloAdmin && p.rol !== "admin")) throw new Aviso("Sin permiso", 403);
  return p;
}

async function avisarN8n(analisis_id: string, pase: string) {
  try {
    const { data: a } = await db.from("analisis").select("clientes(nombre)").eq("id", analisis_id).single();
    // deno-lint-ignore no-explicit-any
    const cliente = (a as any).clientes.nombre;
    const r = await fetch(N8N, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ analisis_id, pase, cliente }), signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) throw new Error("n8n respondió " + r.status);
  } catch (e) {
    console.error("n8n", e);
    await correr("srv_fallar", { p_analisis: analisis_id, p_motivo: "No se pudo iniciar el análisis. Probá de nuevo en unos minutos." });
    throw new Aviso("No se pudo iniciar el análisis. Probá de nuevo en unos minutos.", 502);
  }
}

const pesos = (n: unknown) => "$ " + Math.round(Number(n) || 0).toLocaleString("es-AR");
const esc = (t: unknown) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Mensaje para el equipo cuando un cliente que se registró solo ya tiene su plan. */
async function armarAviso(analisis_id: string) {
  const a = await correr("srv_aviso", { p_analisis: analisis_id });
  if (!a) return null;
  const r = a.resumen ?? {};
  const partes = [[r.ahorro_mejoras_anual, "en sus facturas"], [r.ahorro_solar_anual, "con paneles (requiere inversión)"], [r.ahorro_pool_anual, "con el pool (a cotizar)"]]
    .filter(([n]) => n > 0).map(([n, t]) => `${pesos(n)} ${t}`);
  const vio = [a.ahorro_desde && `"más de ${pesos(a.ahorro_desde)}"`, a.ahorro_hasta && `"hasta ${pesos(a.ahorro_hasta)}"`].filter(Boolean);
  return [
    `<b>${esc(a.empresa)} ya tiene su plan: hay que llamar</b>`,
    [a.contacto, a.telefono, a.email].filter(Boolean).map(esc).join(" · "),
    r.ahorro_ofrecido_anual > 0
      ? `Ahorro para ofrecerle: ${pesos(r.ahorro_ofrecido_anual)} por año (${String(r.pct_ofrecido).replace(".", ",")}% del gasto)${partes.length ? ": " + partes.join(", ") : ""}`
      : "No se pudo calcular un ahorro: mirá qué oferta le corresponde en el informe.",
    vio.length ? `En la app vio: ${vio.join(" y ")} de ahorro por año` : "En la app no vio ningún monto.",
    `Facturas analizadas: ${r.facturas_analizadas ?? 0} de ${r.facturas_recibidas ?? 0}`,
    `Informe: ${APP}#/informe/${analisis_id}`,
  ].join("\n");
}

async function cuentaConLink(token: unknown) {
  const { data } = await db.from("cuentas_cliente").select("id, nombre, email").eq("link_hash", await hash(token))
    .gt("link_vence", new Date().toISOString()).maybeSingle();
  return data;
}

async function invitacionVigente(token: unknown) {
  const { data } = await db.from("invitaciones").select("*").eq("token_hash", await hash(token))
    .is("usada", null).gt("vence", new Date().toISOString()).maybeSingle();
  if (!data) throw new Aviso("Este link ya se usó o venció. Pedí uno nuevo.", 404);
  return data;
}

// deno-lint-ignore no-explicit-any
const acciones: Record<string, (b: any, req: Request) => Promise<unknown>> = {
  async analizar(b, req) {
    const u = await usuario(req);
    const pase = claveNueva();
    const id = await correr("srv_abrir_analisis", { p_cliente: b.cliente_id, p_usuario: u.id, p_hash: await hash(pase) });
    await avisarN8n(id, pase);
    return { analisis_id: id };
  },

  async registrar(b, req) {
    if (b.web) throw new Aviso("No se pudo crear la cuenta"); // campo oculto: solo lo completan los robots
    const t = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
    const empresa = t(b.empresa, 120), nombre = t(b.nombre, 120), telefono = t(b.telefono, 40), email = t(b.email, 200).toLowerCase();
    const clave = String(b.clave ?? "");
    if (!empresa || !nombre) throw new Aviso("Completá la empresa y tu nombre");
    if (telefono.replace(/\D/g, "").length < 8) throw new Aviso("Revisá el teléfono: poné el código de área");
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new Aviso("Revisá el mail");
    if (clave.length < 10) throw new Aviso("La contraseña tiene que tener al menos 10 caracteres");
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
    if (!await correr("srv_permitir_registro", { p_ip: await hash("radar" + ip) })) {
      throw new Aviso("Recibimos muchos registros seguidos. Probá de nuevo más tarde.", 429);
    }
    const { data, error } = await db.auth.admin.createUser({ email, password: clave, email_confirm: true });
    if (error) throw new Aviso(error.code === "email_exists" ? "Ya hay una cuenta con ese mail. Entrá con tu contraseña." : "No se pudo crear la cuenta: " + error.message);
    try {
      await correr("srv_crear_cuenta", {
        p_usuario: data.user.id, p_empresa: empresa, p_cuit: t(b.cuit, 20) || null, p_nombre: nombre, p_telefono: telefono, p_email: email,
      });
    } catch (e) { await db.auth.admin.deleteUser(data.user.id); throw e; }
    return { email };
  },

  async enviar(_b, req) {
    const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
    const { data } = await db.auth.getUser(jwt);
    if (!data?.user) throw new Aviso("Iniciá sesión de nuevo", 401);
    const pase = claveNueva();
    const id = await correr("srv_abrir_analisis_cliente", { p_cuenta: data.user.id, p_hash: await hash(pase) });
    await avisarN8n(id, pase);
    return { ok: true };
  },

  async link_cliente(b, req) {
    await usuario(req);
    const token = claveNueva();
    const { data, error } = await db.from("cuentas_cliente")
      .update({ link_hash: await hash(token), link_vence: new Date(Date.now() + 7 * 864e5).toISOString() }).eq("id", b.cuenta_id).select("id");
    if (error) throw error;
    if (!data.length) throw new Aviso("No existe esa cuenta", 404);
    return { token };
  },

  async invitar(b, req) {
    await usuario(req, true);
    let fila: Record<string, unknown> = { nombre: String(b.nombre ?? "").trim(), rol: b.rol };
    if (b.usuario_id) {
      const { data: p } = await db.from("perfiles").select("id, nombre, rol").eq("id", b.usuario_id).maybeSingle();
      if (!p) throw new Aviso("No existe ese usuario", 404);
      fila = { nombre: p.nombre, rol: p.rol, usuario_id: p.id };
    }
    if (!fila.nombre || !["admin", "asesor"].includes(String(fila.rol))) throw new Aviso("Falta el nombre o el rol");
    const token = claveNueva();
    const { error } = await db.from("invitaciones").insert({ ...fila, token_hash: await hash(token) });
    if (error) throw error;
    return { token };
  },

  async cambiar_acceso(b, req) {
    const yo = await usuario(req, true);
    if (b.usuario_id === yo.id) throw new Aviso("No podés cambiar tu propio acceso");
    const { error } = await db.from("perfiles").update({ activo: !!b.activo }).eq("id", b.usuario_id);
    if (error) throw error;
    return { ok: true };
  },

  async ver_invitacion(b) {
    const c = await cuentaConLink(b.token);
    if (c) return { nombre: c.nombre, email: c.email };
    const i = await invitacionVigente(b.token);
    let email = null;
    if (i.usuario_id) email = (await db.from("perfiles").select("email").eq("id", i.usuario_id).single()).data?.email;
    return { nombre: i.nombre, email };
  },

  async activar(b) {
    const clave = String(b.clave ?? "");
    const email = String(b.email ?? "").trim().toLowerCase();
    if (clave.length < 10) throw new Aviso("La contraseña tiene que tener al menos 10 caracteres");
    const c = await cuentaConLink(b.token);
    if (c) {
      const { error } = await db.auth.admin.updateUserById(c.id, { password: clave });
      if (error) throw new Aviso("No se pudo guardar la contraseña: " + error.message);
      await db.from("cuentas_cliente").update({ link_hash: null, link_vence: null }).eq("id", c.id);
      return { email: c.email };
    }
    const i = await invitacionVigente(b.token);
    if (!i.usuario_id && !/^\S+@\S+\.\S+$/.test(email)) throw new Aviso("Revisá el mail");
    // Se marca como usada antes de crear la cuenta: dos pedidos a la vez no pueden usar el mismo link.
    const { data: tomada } = await db.from("invitaciones").update({ usada: new Date().toISOString() })
      .eq("id", i.id).is("usada", null).select("id");
    if (!tomada?.length) throw new Aviso("Este link ya se usó. Pedí uno nuevo.", 404);
    const devolver = () => db.from("invitaciones").update({ usada: null }).eq("id", i.id);
    if (i.usuario_id) {
      const { data, error } = await db.auth.admin.updateUserById(i.usuario_id, { password: clave });
      if (error) { await devolver(); throw new Aviso("No se pudo guardar la contraseña: " + error.message); }
      return { email: data.user.email };
    }
    const { data, error } = await db.auth.admin.createUser({ email, password: clave, email_confirm: true });
    if (error) {
      await devolver();
      throw new Aviso(error.code === "email_exists" ? "Ya hay una cuenta con ese mail" : "No se pudo crear la cuenta: " + error.message);
    }
    const { error: e2 } = await db.from("perfiles").insert({ id: data.user.id, nombre: i.nombre, email, rol: i.rol });
    if (e2) { await db.auth.admin.deleteUser(data.user.id); await devolver(); throw e2; }
    return { email };
  },

  async tomar(b) {
    const cliente = await correr("srv_usar_pase", { p_analisis: b.analisis_id, p_hash: await hash(b.pase), desde: "en_cola", hacia: "leyendo" });
    if (!cliente) throw new Aviso("Pase inválido", 403);
    const { data: c } = await db.from("clientes").select("nombre").eq("id", cliente).single();
    const { data: as, error } = await db.from("archivos").select("id, nombre, ruta, mime, estado, lecturas(orden, datos, correcciones)")
      .eq("cliente_id", cliente).neq("estado", "error").order("creado").order("id");
    if (error) throw error;
    const nuevos = [];
    for (const a of as.filter((x) => x.estado === "pendiente").slice(0, POR_RONDA)) {
      const { data: s } = await db.storage.from("facturas").createSignedUrl(a.ruta, 900);
      nuevos.push({ archivo_id: a.id, name: a.nombre, mimeType: a.mime, url: s?.signedUrl ?? "" });
    }
    const leidos = as.filter((x) => x.estado === "leida").map((a) => ({
      archivo_id: a.id, name: a.nombre,
      facturas: a.lecturas.sort((x, y) => x.orden - y.orden).map((l) => ({ ...l.datos, ...l.correcciones })),
    }));
    return { cliente: c!.nombre, nuevos, leidos };
  },

  async entregar(b) {
    const pase = claveNueva();
    const r = await correr("srv_entregar", {
      p_analisis: b.analisis_id, p_hash: await hash(b.pase), nuevas: b.lecturas ?? [], res: b.resultado, html: b.html, pase_nuevo: await hash(pase),
    });
    if (!r) throw new Aviso("Pase inválido", 403);
    if (r === "sigue") await avisarN8n(b.analisis_id, pase);
    // El aviso lo manda n8n. Si no se puede armar, el informe ya quedó guardado.
    const aviso = r === "listo" ? await armarAviso(b.analisis_id).catch((e) => (console.error("aviso", e), null)) : null;
    return { estado: r, aviso };
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  try {
    const b = await req.json().catch(() => ({}));
    if (!Object.hasOwn(acciones, b.accion)) throw new Aviso("Acción desconocida", 404);
    return responder(await acciones[b.accion](b, req));
  } catch (e) {
    if (e instanceof Aviso) return responder({ error: e.message }, e.estado);
    console.error(e);
    return responder({ error: "Error del servidor" }, 500);
  }
});
