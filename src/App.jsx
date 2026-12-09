import { useEffect, useMemo, useState } from "react";
import { useProyectos } from "./useProyectos.js";
import { filtrar } from "./reglas.js";
import { sesion as leerSesion, salir, esDemo } from "./auth.js";
import { esSuperAdmin } from "./permisos.js";
import { leerMarcasSuper, guardarMarcaSuper, borrarMarcaSuper, leerCierres, asegurarCierres, recalcularCierre, leerMensajes } from "./db.js";
import Kpis from "./components/Kpis.jsx";
import Filtros from "./components/Filtros.jsx";
import Tablero from "./components/Tablero.jsx";
import Lista from "./components/Lista.jsx";
import Flujo from "./components/Flujo.jsx";
import Proyeccion from "./components/Proyeccion.jsx";
import Analitica from "./components/Analitica.jsx";
import Calendario from "./components/Calendario.jsx";
import KpiFases from "./components/KpiFases.jsx";
import Indicadores from "./components/Indicadores.jsx";
import Panel from "./components/Panel.jsx";
import PanelNuevo from "./components/PanelNuevo.jsx";
import Login from "./components/Login.jsx";
import Bitacora from "./components/Bitacora.jsx";
import Notificaciones, { misAtrasos } from "./components/Notificaciones.jsx";
import Mensajes from "./components/Mensajes.jsx";
import Analisis from "./components/Analisis.jsx";
import AvatarUsuario from "./components/AvatarUsuario.jsx";

const VISTAS = [
  ["tablero", "Tablero"],
  ["lista", "Lista"],
  ["flujo", "Flujo"],
  ["proyeccion", "Proyección"],
  ["graficas", "Gráficas"],
  ["kpi", "KPI"],
  ["indicadores", "Indicadores"],
  ["calendario", "Calendario"],
];
const IDS_VISTA = VISTAS.map((v) => v[0]);

const leer = (k, def) => {
  try {
    return localStorage.getItem("tpo:" + k) || def;
  } catch {
    return def;
  }
};

const escribir = (k, v) => {
  try {
    localStorage.setItem("tpo:" + k, v);
  } catch {
    /* sin almacenamiento local */
  }
};

function Tablas({ usuario, onSalir }) {
  const { items, listo, error, setError, guardar, quitar } = useProyectos(true);

  // Súper admin: marcas privadas de "proyecto atrasado" (solo las ve él).
  const soySuper = esSuperAdmin(usuario?.usuario);
  const [marcas, setMarcas] = useState({});
  useEffect(() => {
    if (!soySuper) return;
    let vivo = true;
    leerMarcasSuper().then(m => vivo && setMarcas(m || {})).catch(() => {});
    return () => { vivo = false; };
  }, [soySuper]);

  // Cierres mensuales (foto de meses anteriores). Al entrar, congela los meses
  // ya terminados que falten y trae todas las fotos.
  const [cierres, setCierres] = useState([]);
  useEffect(() => {
    let vivo = true;
    leerCierres().then(c => vivo && setCierres(c || [])).catch(() => {});
    asegurarCierres().then(c => { if (vivo && c && c.length) setCierres(c); }).catch(() => {});
    return () => { vivo = false; };
  }, []);

  // Alta en serie de "servicios adicionales" (paso 34): registrar N proyectos uno tras otro.
  const [adic, setAdic] = useState({ pend: 0, total: 0 });
  const abrirAdicionales = (n) => {
    const total = Math.max(1, Math.min(10, Math.floor(+n || 1)));
    setAdic({ pend: total, total });
    setPanel({ tipo: "nuevo" });
  };

  const marcarAtrasado = async (id, mensaje) => {
    setMarcas(m => ({ ...m, [id]: { atrasado: true, mensaje } })); // optimista
    try { await guardarMarcaSuper(id, mensaje); }
    catch (e) { setError(e.message || "No se pudo guardar la marca."); }
  };
  const quitarAtrasado = async (id) => {
    setMarcas(m => { const n = { ...m }; delete n[id]; return n; });
    try { await borrarMarcaSuper(id); }
    catch (e) { setError(e.message || "No se pudo quitar la marca."); }
  };
  const [verBitacora, setVerBitacora] = useState(false);
  const [verNotis, setVerNotis] = useState(false);
  const [notisAuto, setNotisAuto] = useState(false);
  const [verMensajes, setVerMensajes] = useState(false);
  const [noLeidos, setNoLeidos] = useState(0);
  const [verAnalisis, setVerAnalisis] = useState(false);
  const esPoderTotal = usuario?.rol === "admin" || String(usuario?.usuario || "").toLowerCase() === "leonardo";

  // Mis atrasos (para la campana y para abrir la bandeja al entrar).
  const nMisAtrasos = useMemo(() => misAtrasos(items, usuario).length, [items, usuario]);
  useEffect(() => {
    if (!notisAuto && listo && nMisAtrasos > 0) { setVerNotis(true); setNotisAuto(true); }
  }, [listo, nMisAtrasos, notisAuto]);

  // Mensajes no leídos (sondeo cada 30 s).
  useEffect(() => {
    if (!usuario || usuario.demo) return;
    let vivo = true;
    const u = String(usuario.usuario || "").toLowerCase();
    const chk = async () => {
      try {
        const ms = await leerMensajes();
        if (vivo) setNoLeidos(ms.filter(m => String(m.para).toLowerCase() === u && !m.leido).length);
      } catch {}
    };
    chk();
    const id = setInterval(chk, 30000);
    return () => { vivo = false; clearInterval(id); };
  }, [usuario, verMensajes]);

  const [vista, setVista] = useState(() =>
    IDS_VISTA.includes(leer("vista")) ? leer("vista") : "tablero",
  );

  const FILTROS_INICIALES = {
    q: "",
    resp: "",
    area: "",
    tipo: "",
    cliente: "",
    prio: "",
    dinero: "",
    reporte: "",
    estado: "activos",
    paso: null,
    detenidos: false,
    anticipo: false,
    cobradoMes: null,
    anticipoFiltro: "",
  };
  const [filtros, setFiltros] = useState(FILTROS_INICIALES);

  // Restablece todos los filtros (conserva el estado de la vista Lista).
  const limpiarFiltros = () =>
    setFiltros((f) => ({ ...FILTROS_INICIALES, estado: f.estado }));

  const [orden, setOrden] = useState({
    k: "dias",
    dir: -1,
  });

  const [panel, setPanel] = useState(null);

  const setFiltro = (cambio) =>
    setFiltros((f) => ({
      ...f,
      ...cambio,
    }));

  const cerrarPanel = useMemo(() => () => setPanel(null), []);

  useEffect(() => {
    escribir("vista", vista);
  }, [vista]);

  const responsables = useMemo(
    () =>
      [...new Set(items.map((p) => p.responsable).filter(Boolean))].sort(
        (a, b) => a.localeCompare(b, "es"),
      ),
    [items],
  );

  const clientes = useMemo(
    () =>
      [...new Set(items.map((p) => p.cliente).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "es"),
      ),
    [items],
  );

  const visibles = useMemo(() => {
    const base = items.filter((p) => {
      // Filtro "con anticipo": muestra TODOS los que tienen anticipo (pagado o no,
      // activos, cerrados o archivados). filtrar() luego los acota a anticipo > 0.
      if (filtros.anticipo) return true;
      if (filtros.cobradoMes) return true;
      if (filtros.anticipoFiltro) return true;
      if (vista === "lista") {
        if (filtros.estado === "archivados") return p.archivado;
        if (p.archivado) return false;
        if (filtros.estado === "todos") return true;
        return filtros.estado === "activos"
          ? p.estado === "activo"
          : p.estado === "cerrado";
      }
      // Tablero y demás vistas: solo activos y no archivados.
      return p.estado === "activo" && !p.archivado;
    });

    return filtrar(base, filtros);
  }, [items, filtros, vista]);

  const alOrdenar = (k) =>
    setOrden((o) =>
      o.k === k
        ? { k, dir: -o.dir }
        : {
            k,
            dir: k === "nombre" || k === "paso" ? 1 : -1,
          },
    );

  const verPaso = (n) => {
    setFiltros((f) => ({
      ...f,
      paso: n,
      estado: "activos",
    }));

    setVista("lista");
    window.scrollTo(0, 0);
  };

  // Ver los proyectos que tienen anticipo (desde el KPI "Anticipos").
  const verAnticipos = () => {
    setFiltros({ ...FILTROS_INICIALES, estado: "todos", anticipo: true });
    setVista("lista");
    window.scrollTo(0, 0);
  };

  const proyectoAbierto =
    panel?.tipo === "detalle" ? items.find((p) => p.id === panel.id) : null;

  const hayEjemplos = items.some((p) => p.ejemplo);

  return (
    <div className="wrap">
      {esDemo() && (
        <div className="demo-banner">
          🧪 MODO DEMO · datos ficticios · los cambios no se guardan y no afectan la base real · se reinicia al recargar
        </div>
      )}
      <header className="top">
        <div className="top-titulo">
          <h1>Tablero de Proyectos y OT</h1>

          <p className="sub">
            De la solicitud del cliente al pago de la factura: 42 pasos en 8
            fases.
          </p>
        </div>

        <div className="top-acciones">
          <div className="usuario-bitacora">
            <AvatarUsuario usuario={usuario} />

            <button
              type="button"
              className="btn notis-btn"
              onClick={() => setVerNotis(true)}
              title="Mis atrasos"
              aria-label={"Notificaciones" + (nMisAtrasos ? ` (${nMisAtrasos})` : "")}
            >
              🔔
              {nMisAtrasos > 0 && <span className="notis-badge">{nMisAtrasos}</span>}
            </button>
            <button
              type="button"
              className="btn notis-btn"
              onClick={() => { setNoLeidos(0); setVerMensajes(true); }}
              title="Mensajes"
              aria-label={"Mensajes" + (noLeidos ? ` (${noLeidos})` : "")}
            >
              ✉️
              {noLeidos > 0 && <span className="notis-badge">{noLeidos}</span>}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setVerBitacora(true)}
            >
              Bitácora
            </button>
            {esPoderTotal && (
              <button
                type="button"
                className="btn"
                onClick={() => setVerAnalisis(true)}
              >
                ✨ Análisis IA
              </button>
            )}
          </div>
          <button
            type="button"
            className="btn primary"
            onClick={() => setPanel({ tipo: "nuevo" })}
          >
            Nuevo proyecto
          </button>
          <span
            className="usuario-chip"
            title={"Rol: " + (usuario?.rol || "usuario")}
          >
            {usuario?.nombre || usuario?.usuario}
          </span>
          <button type="button" className="btn ghost" onClick={onSalir}>
            Salir
          </button>
        </div>
      </header>

      <div id="avisos">
        {error && (
          <div className="aviso crit">
            <span>{error}</span>

            <button type="button" className="btn" onClick={() => setError("")}>
              Entendido
            </button>
          </div>
        )}

        {hayEjemplos && (
          <div className="aviso">
            <span>
              Estos proyectos son de ejemplo para que veas cómo se mueve el
              flujo.
            </span>

            <button
              type="button"
              className="btn"
              onClick={() =>
                items
                  .filter((p) => p.ejemplo)
                  .forEach((p) => quitar(p.id, p.nombre))
              }
            >
              Quitar ejemplos
            </button>
          </div>
        )}
      </div>

      <Kpis
        items={items}
        cierres={cierres}
        onVerAnticipos={verAnticipos}
        onRecalcularCierre={async (mes) => {
          try {
            const c = await recalcularCierre(mes);
            if (c && c.length) setCierres(c);
          } catch (e) {
            alert("No se pudo recalcular el cierre: " + (e?.message || e));
          }
        }}
        soloDetenidos={filtros.detenidos}
        onToggleDetenidos={() =>
          setFiltro({
            detenidos: !filtros.detenidos,
          })
        }
      />

      <div className="controles">
        <nav className="tabs" aria-label="Vista">
          {VISTAS.map(([id, texto]) => (
            <button
              key={id}
              type="button"
              className="tab"
              aria-current={vista === id}
              onClick={() => setVista(id)}
            >
              {texto}
            </button>
          ))}
        </nav>

        <Filtros
          filtros={filtros}
          setFiltro={setFiltro}
          limpiar={limpiarFiltros}
          vista={vista}
          responsables={responsables}
          clientes={clientes}
        />
      </div>

      <main id="vista">
        {!listo ? (
          <p className="vacio-g">Cargando proyectos…</p>
        ) : !items.length &&
          vista !== "flujo" &&
          vista !== "proyeccion" &&
          vista !== "graficas" &&
          vista !== "calendario" ? (
          <div className="vacio-g">
            <h2>Aún no hay proyectos</h2>

            <p>
              Registra la primera solicitud de un cliente. Cada proyecto empieza
              en el paso 1 y avanza por las 7 fases según las decisiones que
              tomes en cada paso.
            </p>

            <button
              type="button"
              className="btn primary"
              onClick={() => setPanel({ tipo: "nuevo" })}
            >
              Nuevo proyecto
            </button>
          </div>
        ) : vista === "tablero" ? (
          <Tablero
            items={visibles}
            marcas={soySuper ? marcas : null}
            onAbrir={(id) =>
              setPanel({
                tipo: "detalle",
                id,
              })
            }
          />
        ) : vista === "lista" ? (
          <Lista
            items={visibles}
            orden={orden}
            onOrden={alOrdenar}
            onAbrir={(id) =>
              setPanel({
                tipo: "detalle",
                id,
              })
            }
          />
        ) : vista === "flujo" ? (
          <Flujo items={items} onVerPaso={verPaso} />
        ) : vista === "proyeccion" ? (
          <Proyeccion
            items={items}
            onAbrir={(id) => setPanel({ tipo: "detalle", id })}
          />
        ) : vista === "graficas" ? (
          <Analitica
            items={items}
            onAbrir={(id) => setPanel({ tipo: "detalle", id })}
          />
        ) : vista === "kpi" ? (
          <KpiFases
            items={items}
            onAbrir={(id) => setPanel({ tipo: "detalle", id })}
          />
        ) : vista === "indicadores" ? (
          <Indicadores />
        ) : (
          <Calendario
            items={items}
            onAbrir={(id) => setPanel({ tipo: "detalle", id })}
          />
        )}
      </main>

      {proyectoAbierto && (
        <Panel
          key={proyectoAbierto.id}
          p={proyectoAbierto}
          onGuardar={guardar}
          onEliminar={(id) => {
            setPanel(null);
            quitar(id, proyectoAbierto.nombre);
          }}
          onCerrar={cerrarPanel}
          soySuper={soySuper}
          marca={marcas[proyectoAbierto.id]}
          onMarcar={marcarAtrasado}
          onQuitarMarca={quitarAtrasado}
          onNuevoProyecto={abrirAdicionales}
        />
      )}

      {panel?.tipo === "nuevo" && (
        <PanelNuevo
          key={"nuevo-" + adic.pend}
          clientes={clientes}
          responsables={responsables}
          adicional={adic.pend > 0 ? { idx: adic.total - adic.pend + 1, total: adic.total } : null}
          onCerrar={() => { setAdic({ pend: 0, total: 0 }); cerrarPanel(); }}
          onCrear={(p) => {
            guardar(p, "crear");
            if (adic.pend > 1) {
              setAdic((a) => ({ ...a, pend: a.pend - 1 }));
              setPanel({ tipo: "nuevo" });
            } else {
              setAdic({ pend: 0, total: 0 });
              setPanel({ tipo: "detalle", id: p.id });
            }
          }}
        />
      )}

      {verBitacora && (
        <Bitacora
          onCerrar={() => setVerBitacora(false)}
          onAbrirProyecto={(id) => { setVerBitacora(false); setPanel({ tipo: "detalle", id }); }}
        />
      )}

      {verNotis && (
        <Notificaciones
          items={items}
          usuario={usuario}
          onCerrar={() => setVerNotis(false)}
          onAbrir={(id) => { setVerNotis(false); setPanel({ tipo: "detalle", id }); }}
        />
      )}

      {verMensajes && (
        <Mensajes
          items={items}
          usuario={usuario}
          onCerrar={() => { setVerMensajes(false); }}
          onAbrir={(id) => { setVerMensajes(false); setPanel({ tipo: "detalle", id }); }}
        />
      )}
      {verAnalisis && <Analisis items={items} onCerrar={() => setVerAnalisis(false)} />}
    </div>
  );
}

export default function App() {
  const [usuario, setUsuario] = useState(() => leerSesion());

  useEffect(() => {
    const alExpirar = () => setUsuario(null);
    window.addEventListener("tpo:sesion-expirada", alExpirar);
    return () => window.removeEventListener("tpo:sesion-expirada", alExpirar);
  }, []);

  if (!usuario) return <Login onEntrar={setUsuario} />;

  return (
    <Tablas
      usuario={usuario}
      onSalir={() => {
        salir();
        setUsuario(null);
      }}
    />
  );
}
