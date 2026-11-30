import { useState } from "react";
import { money, plural, partesDiferido } from "../format.js";
import { nombreServicio } from "../servicios.js";
import { mesActual, mesesDesdeHoy, nombreMes, nombreMesCorto } from "../meses.js";
import { faseDinero, mesCobrado, saldoDe, montoCobrado } from "../dinero.js";

/*
  Reporte financiero por etapa + proyección por mes (como la hoja).
  - Cada proyecto cae en UNA etapa según el paso en que va.
  - El dinero de cada proyecto (su MONTO) se coloca en la columna del mes
    tentativo de cobro (campo cobroMes, AAAAMM).
  - Si no tiene mes pero ya está cobrado (pagado o cerrado), cae en el MES EN CURSO.
  - Si no tiene mes y no está cobrado, va a "Sin fecha".
  - Se excluyen los descartados (no-viable / archivado).

  Rangos de etapa (por el paso):
    FACTURADO ................ 39–42 (Se realiza factura)
    EJECUTADO NO FACTURADO ... 30–38 (Cierre parcial de la OT)
    EN PROCESO ............... 23–29 (Se realiza programación)
    AUTORIZADO NO PROGRAMADO . 17–22 (Se entrega a planeación)
    PROYECCIÓN / CON CERTIDUMBRE . 1–16 (antes de autorizar)
*/
// Etapas alineadas a las fases de dinero acordadas:
//   Cobrado ...... 41–42 (o cerrado)   Facturado .... 39–40
//   Por facturar . 23–38               Autorizado ... 17–22
//   Proyección ... 1–16
const GRUPOS = [
  { id: "cobrado",     titulo: "Cobrado",                                      min: 41, max: 42 },
  { id: "facturado",   titulo: "Facturado",                                    min: 39, max: 40 },
  { id: "porfacturar", titulo: "Por facturar",                                 min: 23, max: 38 },
  { id: "autorizado",  titulo: "Autorizado no programado",                     min: 17, max: 22 },
  { id: "proyeccion",  titulo: "Proyección / con certidumbre de autorización", min: 1,  max: 16 }
];

// Etapa de dinero igual que en los KPIs: se usa faseDinero() (que respeta las
// banderas "facturado/pagado por adelantado"), no el paso crudo. Las etapas
// tempranas (faseDinero = null) se separan por paso en Autorizado / Proyección.
const esCobrado = p => faseDinero(p) === "cobrado";

const grupoDe = p => {
  const f = faseDinero(p);
  if (f === "cobrado") return GRUPOS[0];
  if (f === "facturado") return GRUPOS[1];
  if (f === "porfacturar") return GRUPOS[2];
  const n = +(p && p.paso) || 1;
  return n >= 17 ? GRUPOS[3] : GRUPOS[4]; // autorizado (17-22) / proyección (1-16)
};

// Dinero del proyecto, MISMO criterio que los KPIs:
//   cobrado  -> montoCobrado (saldo que ya entró)
//   el resto -> saldoDe (monto menos anticipo ya pagado)
const dineroDe = p => (esCobrado(p) ? montoCobrado(p) : saldoDe(p));

// Mes en que cae el dinero del proyecto (AAAAMM) o null (sin fecha).
const mesDe = p => {
  if (esCobrado(p)) return mesCobrado(p) || p.cobroMes || mesActual();
  if (p.cobroMes) return p.cobroMes;
  return null;
};

// Pagos (cobros) de un proyecto: lista de { mes, monto }.
// - Normal: un solo cobro con el saldo completo en su mes tentativo.
// - Diferido: el saldo se divide (iguales o por %) y cae en cada mes elegido.
const cobrosDe = p => {
  const monto = dineroDe(p);
  if (p.diferido && (p.pagosMeses || []).some(Boolean)) return partesDiferido(p, monto);
  return [{ mes: mesDe(p), monto }];
};

export default function Proyeccion({ items, onAbrir }) {
  const [numMeses, setNumMeses] = useState(4); // mes en curso + 3
  const [mesSel, setMesSel] = useState(null);  // columna de mes seleccionada para ver el detalle

  // Solo proyectos vivos o cerrados-pagados; fuera los descartados y los archivados.
  const baseTodo = items.filter(p => !p.archivado && p.resultado !== "no-viable" && p.resultado !== "archivado");

  // Los YA COBRADOS de meses ANTERIORES salen de la proyección activa y se
  // muestran aparte, uno por uno, agrupados por el mes en que se cobraron.
  // Así la etapa "Cobrado" arranca en cero cada mes, esperando los nuevos.
  const MES = mesActual();
  const cobradosHist = baseTodo
    .filter(p => faseDinero(p) === "cobrado" && mesCobrado(p) && mesCobrado(p) < MES)
    .sort((a, b) => (mesCobrado(b) - mesCobrado(a)) || (dineroDe(b) - dineroDe(a)));
  const histIds = new Set(cobradosHist.map(p => p.id));
  const base = baseTodo.filter(p => !histIds.has(p.id));

  // Agrupa los cobrados históricos por mes de cobro (más reciente primero).
  const histPorMes = [];
  {
    const mapa = new Map();
    for (const p of cobradosHist) {
      const mm = mesCobrado(p);
      if (!mapa.has(mm)) mapa.set(mm, []);
      mapa.get(mm).push(p);
    }
    for (const mm of [...mapa.keys()].sort((a, b) => b - a)) {
      histPorMes.push({ mes: mm, proyectos: mapa.get(mm) });
    }
  }

  const cols = mesesDesdeHoy(numMeses);
  const primero = cols[0];
  const ultimo = cols[cols.length - 1];

  // Columna (colKey) donde cae un mes AAAAMM: un mes de la ventana, "post" o "sin".
  const columnaMes = mp => {
    if (!mp) return "sin";
    if (mp <= primero) return primero;     // vencido o del mes en curso
    if (mp > ultimo) return "post";
    return cols.includes(mp) ? mp : "post";
  };

  const sumaMonto = l => l.reduce((a, p) => a + dineroDe(p), 0);
  // Monto de un proyecto que cae en una columna (suma los pagos que caen ahí).
  const montoEnCol = (p, colKey) =>
    cobrosDe(p).reduce((a, c) => a + (columnaMes(c.mes) === colKey ? c.monto : 0), 0);

  // Agrupa por etapa y, dentro, por columna de mes.
  const porGrupo = {};
  GRUPOS.forEach(g => { porGrupo[g.id] = []; });
  base.forEach(p => { porGrupo[grupoDe(p).id].push(p); });

  const hayPost = base.some(p => cobrosDe(p).some(c => columnaMes(c.mes) === "post"));
  const haySin = base.some(p => cobrosDe(p).some(c => columnaMes(c.mes) === "sin"));

  // Columnas de la matriz: meses + (posterior) + (sin fecha).
  const columnas = [
    ...cols.map(ym => ({ key: ym, etiqueta: nombreMesCorto(ym), titulo: nombreMes(ym) })),
    ...(hayPost ? [{ key: "post", etiqueta: "Posterior", titulo: `Después de ${nombreMes(ultimo)}` }] : []),
    ...(haySin ? [{ key: "sin", etiqueta: "Sin fecha", titulo: "Sin mes proyectado" }] : [])
  ];

  const montoEnCelda = (grupoId, colKey) =>
    porGrupo[grupoId].reduce((a, p) => a + montoEnCol(p, colKey), 0);

  const totalColumna = colKey => base.reduce((a, p) => a + montoEnCol(p, colKey), 0);
  const granTotal = sumaMonto(base);

  const toggleMes = colKey => setMesSel(m => (m === colKey ? null : colKey));
  const colSel = mesSel ? columnas.find(c => c.key === mesSel) : null;
  const proyectosSel = colSel
    ? base.filter(p => montoEnCol(p, mesSel) > 0).sort((a, b) => montoEnCol(b, mesSel) - montoEnCol(a, mesSel))
    : [];

  return (
    <div className="proy">
      {/* Matriz: etapas (filas) × meses (columnas) */}
      <section className="proy-grupo">
        <header className="proy-h">
          <h2>Proyección de cobros por mes</h2>
          <span className="proy-cnt">{base.length} {plural(base.length, "proyecto", "proyectos")}</span>
        </header>
        <div className="proy-scroll">
          <table className="proy-tabla proy-matriz">
            <thead>
              <tr>
                <th>Etapa</th>
                {columnas.map(c => (
                  <th key={c.key} className={"num mes-th" + (mesSel === c.key ? " sel" : "")}
                      title={"Ver proyectos de " + c.titulo}
                      onClick={() => toggleMes(c.key)}>
                    {c.etiqueta}
                  </th>
                ))}
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {GRUPOS.map(g => (
                <tr key={g.id}>
                  <td>{g.titulo}</td>
                  {columnas.map(c => {
                    const v = montoEnCelda(g.id, c.key);
                    return (
                      <td key={c.key} className={"num mes-td" + (mesSel === c.key ? " sel" : "")}
                          onClick={() => toggleMes(c.key)}>
                        {v ? money(v) : "—"}
                      </td>
                    );
                  })}
                  <td className="num"><b>{money(sumaMonto(porGrupo[g.id]))}</b></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="proy-sum">
                <td>Total por mes</td>
                {columnas.map(c => (
                  <td key={c.key} className={"num mes-td" + (mesSel === c.key ? " sel" : "")}
                      onClick={() => toggleMes(c.key)}>
                    {money(totalColumna(c.key))}
                  </td>
                ))}
                <td className="num">{money(granTotal)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <div className="fila" style={{ marginTop: 10 }}>
          <button type="button" className="btn" onClick={() => setNumMeses(n => n + 3)}>+ Más meses</button>
          {numMeses > 4 && (
            <button type="button" className="btn ghost" onClick={() => setNumMeses(n => Math.max(4, n - 3))}>− Menos</button>
          )}
        </div>

        {colSel && (
          <div className="proy-detalle-mes">
            <header className="proy-h">
              <h3>Proyectos en {colSel.titulo}</h3>
              <span className="proy-total">{money(totalColumna(mesSel))}</span>
              <span className="proy-cnt">{proyectosSel.length} {plural(proyectosSel.length, "proyecto", "proyectos")}</span>
              <button type="button" className="btn ghost" style={{ marginLeft: "auto" }} onClick={() => setMesSel(null)}>Cerrar</button>
            </header>
            {proyectosSel.length ? (
              <table className="proy-tabla">
                <thead>
                  <tr>
                    <th>Proyecto</th>
                    <th>Cliente</th>
                    <th>Etapa</th>
                    <th className="num">Monto</th>
                  </tr>
                </thead>
                <tbody>
                  {proyectosSel.map(p => (
                    <tr key={p.id} onClick={() => onAbrir(p.id)} tabIndex={0}
                        onKeyDown={e => { if (e.key === "Enter") onAbrir(p.id); }}>
                      <td>
                        {p.nombre}
                        {esCobrado(p) ? <span className="tag pagado">Cobrado</span> : null}
                        {p.diferido && (p.pagosMeses || []).filter(Boolean).length > 1
                          ? <span className="tag">1 de {(p.pagosMeses || []).filter(Boolean).length} pagos</span> : null}
                      </td>
                      <td>{p.cliente}</td>
                      <td>{grupoDe(p).titulo}</td>
                      <td className="num">{montoEnCol(p, mesSel) ? money(montoEnCol(p, mesSel)) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="vacio">Sin proyectos en este mes.</p>
            )}
          </div>
        )}
      </section>

      {/* Detalle por etapa */}
      {GRUPOS.map(g => {
        const l = [...porGrupo[g.id]].sort((a, b) => dineroDe(b) - dineroDe(a));
        return (
          <section className="proy-grupo" key={g.id}>
            <header className="proy-h">
              <h2>{g.titulo}</h2>
              <span className="proy-total">{money(sumaMonto(l))}</span>
              <span className="proy-cnt">{l.length} {plural(l.length, "proyecto", "proyectos")}</span>
            </header>
            {l.length ? (
              <table className="proy-tabla">
                <thead>
                  <tr>
                    <th>Proyecto</th>
                    <th>Cliente</th>
                    <th>Servicio</th>
                    <th>Mes de cobro</th>
                    <th className="num">Monto</th>
                  </tr>
                </thead>
                <tbody>
                  {l.map(p => (
                    <tr key={p.id} onClick={() => onAbrir(p.id)} tabIndex={0}
                        onKeyDown={e => { if (e.key === "Enter") onAbrir(p.id); }}>
                      <td>{p.nombre}{esCobrado(p) ? <span className="tag pagado">Cobrado</span> : null}</td>
                      <td>{p.cliente}</td>
                      <td>{nombreServicio(p.tipo) || "—"}</td>
                      <td>
                        {p.diferido && (p.pagosMeses || []).filter(Boolean).length
                          ? (p.pagosMeses || []).filter(Boolean).map(nombreMes).join(" · ")
                          : nombreMes(mesDe(p))}
                      </td>
                      <td className="num">{dineroDe(p) ? money(dineroDe(p)) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="proy-sum">
                    <td colSpan={4}>Total {g.titulo.toLowerCase()}</td>
                    <td className="num">{money(sumaMonto(l))}</td>
                  </tr>
                </tfoot>
              </table>
            ) : (
              <p className="vacio">Sin proyectos en esta etapa · total {money(0)}</p>
            )}
          </section>
        );
      })}

      {/* Proyectos YA COBRADOS de meses anteriores (uno por uno, por mes) */}
      {histPorMes.map(bloque => (
        <section className="proy-grupo proy-cobrados" key={"hist-" + bloque.mes}>
          <header className="proy-h">
            <h2>Cobrados en {nombreMes(bloque.mes)}</h2>
            <span className="proy-cnt">{bloque.proyectos.length} {plural(bloque.proyectos.length, "proyecto", "proyectos")}</span>
          </header>
          <table className="proy-tabla">
            <thead>
              <tr>
                <th>Proyecto</th>
                <th>Cliente</th>
                <th>Servicio</th>
                <th className="num">Monto</th>
              </tr>
            </thead>
            <tbody>
              {bloque.proyectos.map(p => (
                <tr key={p.id} onClick={() => onAbrir(p.id)} tabIndex={0}
                    onKeyDown={e => { if (e.key === "Enter") onAbrir(p.id); }}>
                  <td>{p.nombre} <span className="tag pagado">Cobrado</span></td>
                  <td>{p.cliente}</td>
                  <td>{nombreServicio(p.tipo) || "—"}</td>
                  <td className="num">{dineroDe(p) ? money(dineroDe(p)) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}
