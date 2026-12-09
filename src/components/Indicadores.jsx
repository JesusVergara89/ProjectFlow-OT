import { useEffect, useState } from "react";
import { estadoIndicador, subirIndicador } from "../db.js";
import { sesion } from "../auth.js";
import { esSuperAdmin } from "../permisos.js";

// Muestra un PowerPoint de indicadores con el visor gratuito de Office Online.
// Solo el súper admin puede subir/reemplazar el archivo.
export default function Indicadores() {
  const esSuper = esSuperAdmin((sesion() || {}).usuario);
  const [est, setEst] = useState({ url: null, actualizado: null });
  const [cache, setCache] = useState("");
  const [cargando, setCargando] = useState(true);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState("");

  const refrescar = () => {
    setCargando(true);
    estadoIndicador().then(e => { setEst(e); setCargando(false); });
  };
  useEffect(refrescar, []);

  const onArchivo = async e => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (!/\.pptx?$/i.test(f.name)) { setError("Debe ser un archivo PowerPoint (.pptx o .ppt)."); e.target.value = ""; return; }
    setError("");
    setSubiendo(true);
    try {
      const r = await subirIndicador(f);
      setEst(r);
      setCache(String(Date.now())); // fuerza al visor a recargar el nuevo contenido
    } catch (err) {
      setError("No se pudo subir: " + (err?.message || err));
    }
    setSubiendo(false);
    e.target.value = "";
  };

  const ver = est.url
    ? "https://view.officeapps.live.com/op/embed.aspx?src=" +
      encodeURIComponent(est.url + "?v=" + (cache || (est.actualizado ? Date.parse(est.actualizado) : "0")))
    : null;

  return (
    <div className="indicadores">
      <div className="ind-barra">
        <div>
          <h3>Indicadores</h3>
          {est.actualizado && (
            <span className="ind-fecha">
              Última actualización: {new Date(est.actualizado).toLocaleString("es-MX")}
            </span>
          )}
        </div>
        {esSuper && (
          <label className={"btn ind-subir" + (subiendo ? " cargando" : "")}>
            {subiendo ? "Subiendo…" : (est.url ? "Reemplazar PowerPoint" : "Subir PowerPoint")}
            <input
              type="file"
              accept=".pptx,.ppt,application/vnd.openxmlformats-officedocument.presentationml.presentation"
              hidden
              disabled={subiendo}
              onChange={onArchivo}
            />
          </label>
        )}
      </div>

      {error && <p className="ind-error">{error}</p>}

      {cargando ? (
        <p className="ind-vacio">Cargando…</p>
      ) : ver ? (
        <iframe
          className="ind-visor"
          src={ver}
          title="Indicadores"
          allowFullScreen
        />
      ) : (
        <p className="ind-vacio">
          Aún no hay un PowerPoint cargado.{esSuper ? " Sube uno con el botón de arriba." : " Pídele al administrador que lo suba."}
        </p>
      )}
    </div>
  );
}
