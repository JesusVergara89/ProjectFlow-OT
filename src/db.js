import { createClient } from "@supabase/supabase-js";
import { api, esDemo } from "./auth.js";
import { PROYECTOS_DEMO, PERFILES_DEMO, CIERRES_DEMO, MARCAS_DEMO, ANALISIS_DEMO } from "./demo.js";

const clona = x => (typeof structuredClone === "function" ? structuredClone(x) : JSON.parse(JSON.stringify(x)));

// La llave anon está PENSADA para ser pública: solo permite LEER (ver schema.sql).
// Toda escritura pasa por las Netlify Functions, que usan la llave secreta service_role.
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const configurado = Boolean(url && key);
export const supabase = configurado ? createClient(url, key) : null;

const aApp = r => ({
  id: r.id,
  nombre: r.nombre,
  cliente: r.cliente,
  tipo: r.tipo || "",
  area: r.area || "",
  responsable: r.responsable || "",
  responsableReporte: r.responsable_reporte || "",
  prioridad: r.prioridad,
  monto: Number(r.monto) || 0,
  anticipo: Number(r.anticipo) || 0,
  anticipoPagado: Boolean(r.anticipo_pagado),
  pagado: Boolean(r.pagado),
  facturado: Boolean(r.facturado),
  facturadoMes: Number(r.facturado_mes) || null,
  pagadoMes: Number(r.pagado_mes) || null,
  anticipoMes: Number(r.anticipo_mes) || null,
  reporteEnviado: Boolean(r.reporte_enviado),
  cobroMes: Number(r.cobro_mes) || null,
  diferido: Boolean(r.diferido),
  pagosNum: Number(r.pagos_num) || 0,
  pagosMeses: Array.isArray(r.pagos_meses) ? r.pagos_meses.map(m => Number(m) || null) : [],
  pagosModo: r.pagos_modo === "porcentaje" ? "porcentaje" : "iguales",
  pagosPorc: Array.isArray(r.pagos_porc) ? r.pagos_porc.map(x => Number(x) || 0) : [],
  ot: r.ot || "",
  archivado: Boolean(r.archivado),
  fechaServicio: r.fecha_servicio || "",
  fechaServicioFin: r.fecha_servicio_fin || "",
  responsableServicio: r.responsable_servicio || "",
  responsableAlcance: r.responsable_alcance || "",
  apoyo: Array.isArray(r.apoyo) ? r.apoyo : [],
  estado: r.estado,
  resultado: r.resultado || undefined,
  paso: Number(r.paso),
  creado: r.creado,
  pasoDesde: r.paso_desde,
  cerradoEn: r.cerrado_en || undefined,
  historial: r.historial || [],
  ejemplo: Boolean(r.ejemplo),
  creadoPor: r.creado_por || ""
});

export async function listar() {
  if (esDemo()) return clona(PROYECTOS_DEMO);
  const { data, error } = await supabase
    .from("proyectos")
    .select("*")
    .order("creado", { ascending: true });
  if (error) throw error;
  return data.map(aApp);
}

// Escritura por el servidor. Devuelve el historial ya sellado con el autor.
export async function guardar(p, accion = "editar") {
  if (esDemo()) return p.historial || []; // demo: no persiste, solo vive en memoria
  const r = await api("guardar", { proyecto: p, accion });
  return r.historial;
}

export async function borrar(id, nombre) {
  if (esDemo()) return;
  await api("borrar", { id, nombre });
}

// Sube una imagen (evidencia) al Storage por el servidor y devuelve { url, path }.
export async function subirImagen({ proyectoId, tipo, base64 }) {
  if (esDemo()) return { url: base64 || "", path: "demo" }; // muestra la imagen local, no sube nada
  return api("subir", { proyectoId, tipo, base64 });
}

// --- Foto de perfil por usuario ---
// Lee el avatar de un usuario (lectura pública con la llave anon).
export async function leerAvatar(usuario) {
  if (esDemo()) return { url: PERFILES_DEMO[String(usuario || "").toLowerCase()] || null, estado: "" };
  if (!configurado || !usuario) return { url: null, estado: "" };
  const { data, error } = await supabase
    .from("perfiles_usuario")
    .select("avatar_url, estado")
    .eq("usuario", String(usuario).toLowerCase())
    .maybeSingle();
  if (error) return { url: null, estado: "" };
  return { url: data?.avatar_url || null, estado: data?.estado || "" };
}

// Lee TODOS los perfiles → mapa { usuario(minúsculas): { url, estado } }.
export async function leerAvatares() {
  if (esDemo()) return {};
  if (!configurado) return {};
  const { data, error } = await supabase
    .from("perfiles_usuario")
    .select("usuario, avatar_url, estado");
  if (error || !Array.isArray(data)) return {};
  const mapa = {};
  for (const r of data) mapa[String(r.usuario).toLowerCase()] = { url: r.avatar_url || null, estado: r.estado || "" };
  return mapa;
}

// Guarda (sube + persiste) la foto del usuario de la sesión. Devuelve { url }.
export async function guardarAvatar({ base64, tipo }) {
  if (esDemo()) return { url: base64 || "" }; // demo: muestra tu foto local, no la sube
  return api("perfil", { base64, tipo });
}

// Guarda el estado (emoji) del usuario de la sesión. "" lo quita.
export async function guardarEstado(estado) {
  if (esDemo()) return { ok: true, estado: estado || "" };
  return api("perfil", { estado: estado || "" });
}

// Presencia en vivo: anuncia a este usuario como "en línea" y avisa quién
// más tiene la página abierta. No toca la base de datos (solo websockets).
export function suscribirPresencia(usuario, nombre, alCambiar) {
  if (esDemo() || !configurado || !usuario) return () => {};
  const clave = String(usuario).toLowerCase();
  const canal = supabase.channel("presencia-tablero", {
    config: { presence: { key: clave } }
  });
  const emitir = () => {
    const estado = canal.presenceState();
    const mapa = new Map();
    for (const k of Object.keys(estado)) {
      const meta = (estado[k] && estado[k][0]) || {};
      mapa.set(k, { usuario: k, nombre: meta.nombre || k });
    }
    alCambiar([...mapa.values()]);
  };
  canal
    .on("presence", { event: "sync" }, emitir)
    .on("presence", { event: "join" }, emitir)
    .on("presence", { event: "leave" }, emitir)
    .subscribe(async st => {
      if (st === "SUBSCRIBED") {
        try { await canal.track({ usuario: clave, nombre, at: Date.now() }); } catch {}
      }
    });
  return () => {
    try { canal.untrack(); } catch {}
    supabase.removeChannel(canal);
  };
}

// Avisa cuando cambie cualquier perfil (p. ej. otro usuario cambia su foto).
// Nombre de canal ÚNICO por suscripción: varios componentes (encabezado,
// bitácora) escuchan a la vez y Supabase no permite reusar el mismo canal.
export function suscribirPerfiles(alCambiar) {
  if (esDemo()) return () => {};
  if (!configurado) return () => {};
  const nombre = "perfiles-cambios-" + Math.random().toString(36).slice(2);
  const canal = supabase
    .channel(nombre)
    .on("postgres_changes", { event: "*", schema: "public", table: "perfiles_usuario" }, alCambiar)
    .subscribe();
  return () => supabase.removeChannel(canal);
}

// --- Mensajería entre usuarios ---
export async function usuariosMensajes() {
  if (esDemo()) return [];
  const r = await api("mensajes", { accion: "usuarios" });
  return r.usuarios || [];
}
export async function leerMensajes() {
  if (esDemo()) return [];
  const r = await api("mensajes", { accion: "listar" });
  return r.mensajes || [];
}
export async function enviarMensaje({ para, texto, proyectoId, proyectoNombre }) {
  if (esDemo()) return { ok: true };
  return api("mensajes", { accion: "enviar", para, texto, proyectoId, proyectoNombre });
}
export async function marcarMensajesLeidos() {
  if (esDemo()) return { ok: true };
  return api("mensajes", { accion: "leidos" });
}

// --- Marcas privadas de "proyecto atrasado" (solo súper admin) ---
// Devuelve un mapa { proyecto_id: { atrasado, mensaje } }.
export async function leerMarcasSuper() {
  if (esDemo()) return { ...MARCAS_DEMO };
  const r = await api("marcas", { accion: "listar" });
  return r.marcas || {};
}
export async function guardarMarcaSuper(proyectoId, mensaje) {
  if (esDemo()) return { ok: true };
  return api("marcas", { accion: "guardar", proyectoId, mensaje });
}
export async function borrarMarcaSuper(proyectoId) {
  if (esDemo()) return { ok: true };
  return api("marcas", { accion: "borrar", proyectoId });
}

// --- Cierres mensuales (foto de meses pasados) ---
// Lee las fotos ya congeladas (lectura pública con la llave anon).
export async function leerCierres() {
  if (esDemo()) return clona(CIERRES_DEMO);
  if (!configurado) return [];
  const { data, error } = await supabase
    .from("cierres_mensuales")
    .select("*")
    .order("mes", { ascending: false });
  if (error || !Array.isArray(data)) return [];
  return data;
}

// Pide al servidor congelar cualquier mes ya terminado que aún no tenga foto.
// Devuelve las fotos (idempotente: no recalcula las que ya existen).
export async function asegurarCierres() {
  if (esDemo()) return clona(CIERRES_DEMO);
  try {
    const r = await api("cierres", {});
    return r.cierres || [];
  } catch {
    return [];
  }
}

// Recalcula (sobrescribe) la foto de un mes YA cerrado. Solo súper admin.
// Devuelve la lista actualizada de cierres.
export async function recalcularCierre(mes) {
  if (esDemo()) return clona(CIERRES_DEMO);
  const r = await api("cierres", { recalcular: +mes || 0 });
  return r.cierres || [];
}

// --- Análisis con IA (manda las métricas, regresa el texto) ---
export async function analizarIA(metricas) {
  if (esDemo()) {
    await new Promise(r => setTimeout(r, 600)); // simula el tiempo de la IA
    return { ok: true, analisis: ANALISIS_DEMO, modelo: "demo" };
  }
  return api("analisis", { metricas });
}

export function suscribir(alCambiar) {
  if (esDemo()) return () => {};
  const canal = supabase
    .channel("proyectos-cambios")
    .on("postgres_changes", { event: "*", schema: "public", table: "proyectos" }, alCambiar)
    .subscribe();
  return () => supabase.removeChannel(canal);
}

// ===== Indicadores (PowerPoint mostrado con el visor de Office) =====
const BUCKET_IND = "indicadores";
const ARCHIVO_IND = "actual.pptx";

// URL pública fija del archivo (no cambia aunque se reemplace el contenido).
export function urlIndicadorBase() {
  if (!supabase) return null;
  const { data } = supabase.storage.from(BUCKET_IND).getPublicUrl(ARCHIVO_IND);
  return data?.publicUrl || null;
}

// Estado actual: si hay archivo y cuándo se actualizó.
export async function estadoIndicador() {
  if (!supabase) return { url: null, actualizado: null };
  const base = urlIndicadorBase();
  try {
    const { data, error } = await supabase.storage.from(BUCKET_IND).list("", { search: ARCHIVO_IND });
    if (error) throw error;
    const f = (data || []).find(x => x.name === ARCHIVO_IND);
    return { url: f ? base : null, actualizado: f ? (f.updated_at || f.created_at || null) : null };
  } catch {
    return { url: base, actualizado: null };
  }
}

// Sube/reemplaza el PowerPoint de indicadores.
export async function subirIndicador(file) {
  if (!supabase) throw new Error("Sin conexión a Supabase");
  const { error } = await supabase.storage.from(BUCKET_IND).upload(ARCHIVO_IND, file, {
    upsert: true,
    contentType: file.type || "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  });
  if (error) throw error;
  return estadoIndicador();
}
