import {
  json, usuarioDe, sbLeerProyecto, sbUpsertProyecto, sbInsertarBitacora
} from "./_lib/util.js";
import { puedeConPaso, etiquetaPermiso, esSuperAdmin } from "../../src/permisos.js";

// Mes AAAAMM en horario de México (UTC-6).
function mesActualMx() {
  const d = new Date(Date.now() - 6 * 3600e3);
  return d.getUTCFullYear() * 100 + (d.getUTCMonth() + 1);
}

// app -> columnas de la tabla
const aDb = p => ({
  id: p.id,
  nombre: p.nombre,
  cliente: p.cliente,
  tipo: p.tipo || "",
  area: p.area || "",
  responsable: p.responsable || "",
  responsable_reporte: p.responsableReporte || "",
  prioridad: p.prioridad,
  monto: p.monto || 0,
  anticipo: p.anticipo || 0,
  anticipo_pagado: Boolean(p.anticipoPagado),
  pagado: Boolean(p.pagado),
  facturado: Boolean(p.facturado),
  facturado_mes: p.facturadoMes || null,
  pagado_mes: p.pagadoMes || null,
  anticipo_mes: p.anticipoMes || null,
  reporte_enviado: Boolean(p.reporteEnviado),
  cobro_mes: p.cobroMes || null,
  diferido: Boolean(p.diferido),
  pagos_num: Math.max(0, Math.floor(+p.pagosNum || 0)),
  pagos_meses: Array.isArray(p.pagosMeses) ? p.pagosMeses.map(m => +m || null) : [],
  pagos_modo: p.pagosModo === "porcentaje" ? "porcentaje" : "iguales",
  pagos_porc: Array.isArray(p.pagosPorc) ? p.pagosPorc.map(x => Math.max(0, +x || 0)) : [],
  ot: p.ot || "",
  archivado: Boolean(p.archivado),
  fecha_servicio: p.fechaServicio || null,
  fecha_servicio_fin: p.fechaServicioFin || null,
  responsable_servicio: p.responsableServicio || "",
  responsable_alcance: p.responsableAlcance || "",
  apoyo: Array.isArray(p.apoyo) ? p.apoyo : [],
  estado: p.estado,
  resultado: p.resultado ?? null,
  paso: p.paso,
  creado: p.creado,
  paso_desde: p.pasoDesde,
  cerrado_en: p.cerradoEn ?? null,
  historial: p.historial || [],
  ejemplo: Boolean(p.ejemplo)
});

const CAMPOS = ["nombre", "cliente", "tipo", "area", "responsable", "prioridad", "monto", "anticipo", "pagado", "facturado", "ot", "archivado", "estado", "resultado", "paso"];

export default async function handler(req) {
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  const sesion = usuarioDe(req);
  if (!sesion) return json({ error: "Sesión no válida o expirada" }, 401);

  let cuerpo;
  try {
    cuerpo = await req.json();
  } catch {
    return json({ error: "Petición inválida" }, 400);
  }

  const p = cuerpo.proyecto;
  const accion = String(cuerpo.accion || "editar");
  if (!p || !p.id || !p.nombre) return json({ error: "Proyecto incompleto" }, 400);

  // Fila previa (para calcular el cambio y para firmar el autor del avance en el servidor).
  let previo = null;
  try {
    const r = await sbLeerProyecto(p.id);
    if (r) {
      previo = { ...r, historial: r.historial || [], pasoDesde: r.paso_desde, responsableReporte: r.responsable_reporte || "" };
    }
  } catch (e) {
    return json({ error: "No se pudo leer el proyecto (" + e.message + ")" }, 502);
  }

  // Editar datos del proyecto: solo el admin y quien lo creó.
  if (accion === "editar" && previo) {
    const creador = String(previo.creado_por || "").toLowerCase();
    const esAdmin = sesion.rol === "admin" || String(sesion.usuario || "").toLowerCase() === "leonardo";
    const esCreador = creador && creador === String(sesion.usuario || "").toLowerCase();
    if (!esAdmin && !esCreador) {
      return json(
        { error: "Solo el administrador y quien creó el proyecto pueden editar sus datos." },
        403
      );
    }
  }

  // Permiso por paso: solo ciertas personas pueden avanzar o deshacer cada paso.
  if ((accion === "avanzar" || accion === "deshacer") && previo) {
    const pasoAccion = previo.paso;
    if (!puedeConPaso(sesion.usuario, sesion.rol, pasoAccion, previo)) {
      return json(
        { error: `No tienes permiso para completar el paso ${pasoAccion}. Solo pueden: ${etiquetaPermiso(pasoAccion, previo)}.` },
        403
      );
    }
  }

  // "Pagado por adelantado" solo lo puede marcar/quitar Yuli o el admin.
  // Si cualquier otro intenta cambiarlo, se ignora (se conserva el valor previo / false al crear).
  const usuarioLower = String(sesion.usuario || "").toLowerCase();
  const esYuliOAdmin = sesion.rol === "admin" || usuarioLower === "yuli" || usuarioLower === "leonardo";
  if (!esYuliOAdmin) {
    p.pagado = accion === "crear" ? false : Boolean(previo?.pagado);
    // "Anticipo pagado" (que el anticipo realmente entró) solo lo cambia Yuli/admin/Leonardo.
    p.anticipoPagado = accion === "crear" ? false : Boolean(previo?.anticipo_pagado);
  }

  // El MES del cobro solo lo fija/cambia el SÚPER ADMIN (puede backdatar).
  // Para cualquier otro: si ya hay un mes fijado (override del súper admin) se
  // CONSERVA; si no, un prepago cae en el mes en curso.
  if (!esSuperAdmin(sesion.usuario)) {
    const prev = +previo?.pagado_mes || 0;
    p.pagadoMes = prev ? prev : (p.pagado ? mesActualMx() : null);
  }

  // La programación del servicio (fechas, responsable, apoyo) solo la cambia Leonardo o el admin.
  const esLeonardoOAdmin = sesion.rol === "admin" || String(sesion.usuario || "").toLowerCase() === "leonardo";
  if (!esLeonardoOAdmin) {
    if (accion === "crear") {
      p.fechaServicio = null; p.fechaServicioFin = null; p.responsableServicio = ""; p.apoyo = [];
    } else {
      p.fechaServicio = previo?.fecha_servicio || null;
      p.fechaServicioFin = previo?.fecha_servicio_fin || null;
      p.responsableServicio = previo?.responsable_servicio || "";
      p.apoyo = Array.isArray(previo?.apoyo) ? previo.apoyo : [];
    }
  }

  // El responsable del alcance lo asignan Leonardo, German o el admin.
  const esAlcanceEditor = sesion.rol === "admin" || ["leonardo", "german"].includes(usuarioLower);
  if (!esAlcanceEditor) {
    p.responsableAlcance = accion === "crear" ? "" : (previo?.responsable_alcance || "");
  }

  const historial = Array.isArray(p.historial) ? [...p.historial] : [];
  let detalle = {};

  if (accion === "avanzar") {
    // El servidor marca quién hizo el último avance (no se confía en el cliente).
    const i = historial.length - 1;
    if (i >= 0) {
      historial[i] = { ...historial[i], u: sesion.usuario, nombre: sesion.nombre };
      detalle = {
        paso_antes: previo ? previo.paso : null,
        paso_despues: p.paso,
        decision: historial[i].d || null,
        nota: historial[i].n || null,
        imagen: historial[i].img || null,
        estado: p.estado
      };
    }
  } else if (accion === "deshacer") {
    detalle = { paso_antes: previo ? previo.paso : null, paso_despues: p.paso };
  } else if (accion === "crear") {
    detalle = { nombre: p.nombre, cliente: p.cliente, tipo: p.tipo || "", area: p.area || "", responsable: p.responsable || "", prioridad: p.prioridad, monto: p.monto || 0, anticipo: p.anticipo || 0 };
  } else {
    // editar: cambios campo por campo respecto a lo que había.
    const cambios = {};
    const base = previo || {};
    for (const c of CAMPOS) {
      const antes = base[c] ?? null;
      const ahora = p[c] ?? null;
      if (String(antes) !== String(ahora)) cambios[c] = { antes, ahora };
    }
    // "Reporte enviado": la columna es reporte_enviado y en la app es reporteEnviado.
    if (Boolean(base.reporte_enviado) !== Boolean(p.reporteEnviado)) {
      cambios.reporte_enviado = {
        antes: base.reporte_enviado ? "Sí" : "No",
        ahora: p.reporteEnviado ? "Sí" : "No"
      };
    }
    detalle = { cambios };
  }

  const fila = aDb({ ...p, historial });
  // Al crear, el servidor marca quién fue el autor (no se confía en el cliente).
  if (accion === "crear") fila.creado_por = sesion.usuario;

  try {
    await sbUpsertProyecto(fila);
  } catch (e) {
    return json({ error: "No se pudo guardar (" + e.message + ")" }, 502);
  }

  try {
    await sbInsertarBitacora({
      usuario: sesion.usuario,
      nombre: sesion.nombre,
      accion,
      proyecto_id: p.id,
      proyecto_nombre: p.nombre,
      detalle,
      creado: new Date().toISOString()
    });
  } catch (e) {
    console.error("bitacora guardar:", e.message);
  }

  return json({ ok: true, historial });
}
