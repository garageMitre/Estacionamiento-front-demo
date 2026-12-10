"use client";

// Cambiar la modalidad de una playa (Con cobro / Gratuito / Solo cocheras mensuales) no es un
// interruptor más: cambia lo que ven sus usuarios y no puede quedar nada en curso que la modalidad
// nueva no sepa cerrar. Como el borrado, se consultan primero los bloqueos y los avisos del destino
// elegido; recién sin bloqueos se puede confirmar. El backend los vuelve a verificar dentro de la
// misma transacción del cambio.

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Info, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MODALIDADES, NOMBRE_MODALIDAD, type Modalidad } from "@/lib/modalidad";
import type { PendienteModalidad, PrevisualizacionModalidad } from "@/services/tenancy.service";
import { cambiarModalidadAction, previsualizarModalidadAction } from "@/actions/tenancy/tenancy.action";
import { ModalidadCargando } from '@/components/plataforma/cargando';
import { cn } from "@/lib/utils";

export type CambioModalidad = { playaId: string; nombre: string };

// En una línea, para elegir.
const RESUMEN: Record<Modalidad, string> = {
  CON_COBRO: "Entradas y salidas con tarifas, caja y el resto de la operación con dinero.",
  GRATUITO: "Registra y controla vehículos sin tarifas, cobros ni caja.",
  SOLO_INQUILINOS: "Solo inquilinos con cocheras mensuales: sin entradas, salidas ni tarifas por hora.",
};

// Qué cambia al llegar a cada modalidad. Volver a cobrar depende de dónde viene.
function alcance(destino: Modalidad, desde: Modalidad): { oculta: string[]; conserva: string[] } {
  if (destino === "GRATUITO")
    return {
      oculta: [
        "Tarifas, simuladores y estadías por día, semana o mes",
        "Cobros, anticipos, medios de pago, descuentos y devoluciones",
        "Caja, planilla de caja, turnos de caja, arqueos y el historial de cobros",
        "Recaudación, comisiones, Inquilinos, clientes mensuales y cobros con MercadoPago",
        "Comprobantes de entrada y salida y el Centro de aprendizaje",
      ],
      conserva: [
        "Entradas por patente y por tarjeta, tipos de vehículo y controles de patentes repetidas",
        "Modo sin conexión con entradas por patente y salidas sin cobro",
        "Vehículos adentro, búsquedas, historial y la planilla de vehículos con permanencia y operador",
        "Los registros anteriores (cobros, caja, turnos) se guardan sin cambios y vuelven a verse si la playa vuelve a cobrar",
      ],
    };
  if (destino === "SOLO_INQUILINOS")
    return {
      oculta: [
        "Entradas y salidas, tarjetas físicas, escáner de patentes y modo sin conexión",
        "Tarifas por hora, simuladores y estadías por día, semana o mes",
        "Panel, planilla de vehículos, frecuentes y tipos de vehículo",
      ],
      conserva: [
        "Inquilinos: cuentas, cargos, pagos, recibos y deudas",
        "Caja, turnos de caja, gastos e ingresos y cobros con QR o al alias",
        "Comprobantes de pago, usuarios, MercadoPago y Mi plan",
        "Las estadías y cobros anteriores se guardan sin cambios y vuelven a verse si la playa vuelve a recibir vehículos",
      ],
    };
  return {
    oculta: [],
    conserva: desde === "GRATUITO"
      ? [
          "Vuelven Tarifas, cobros, caja, turnos y el resto de la operación con dinero, con la configuración que tenían",
          "Los vehículos que entraron gratis siguen saliendo sin cargo",
        ]
      : [
          "Vuelven Entradas y salidas, Tarifas, estadías por día, semana o mes y el Panel, con la configuración que tenían",
          "Inquilinos, caja y turnos siguen igual",
        ],
  };
}

function Fila({ item, tipo }: { item: PendienteModalidad; tipo: "bloqueo" | "aviso" }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-border bg-gm-surface-2 p-3">
      <span className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full ${tipo === "bloqueo" ? "bg-destructive/15 text-destructive" : "bg-gm-yellow/15 text-gm-yellow"}`}>
        {tipo === "bloqueo" ? <X className="size-3.5" /> : <Info className="size-3.5" />}
      </span>
      <div className="min-w-0">
        <p className={`text-sm font-medium ${tipo === "bloqueo" ? "text-destructive" : ""}`}>{item.cantidad.toLocaleString("es-AR")} pendiente(s)</p>
        <p className="mt-0.5 text-sm text-muted-foreground">{item.mensaje}</p>
      </div>
    </div>
  );
}

export function ModalidadPlayaDialog({ cambio, cerrar, hecho }: { cambio: CambioModalidad | null; cerrar: () => void; hecho: (modalidad: Modalidad) => void }) {
  const [datos, setDatos] = useState<PrevisualizacionModalidad | null>(null);
  // El destino elegido; null hasta la primera consulta, que propone el de siempre.
  const [elegido, setElegido] = useState<Modalidad | null>(null);
  const [error, setError] = useState("");
  const [bloqueos, setBloqueos] = useState<PendienteModalidad[] | null>(null);
  const [trabajando, setTrabajando] = useState(false);

  // El destino de la última consulta: la primera ya trae el propuesto y no hace falta repetirla.
  const consultado = useRef<Modalidad | null>(null);

  useEffect(() => {
    setDatos(null); setElegido(null); setError(""); setBloqueos(null);
    consultado.current = null;
  }, [cambio]);

  // Cada destino tiene sus propios pendientes: se consultan al elegirlo.
  useEffect(() => {
    if (!cambio || (elegido && consultado.current === elegido)) return;
    let vivo = true;
    setError(""); setBloqueos(null);
    void previsualizarModalidadAction(cambio.playaId, elegido ?? undefined).then((r) => {
      if (!vivo) return;
      if (r.error || !r.datos) setError(r.error ?? "No se pudo consultar la modalidad.");
      else {
        consultado.current = r.datos.destino;
        setDatos(r.datos);
        if (!elegido) setElegido(r.datos.destino);
      }
    });
    return () => { vivo = false; };
  }, [cambio, elegido]);

  // Mientras llega la consulta del destino recién elegido, no se muestran los pendientes del anterior.
  const vigente = datos && datos.destino === elegido ? datos : null;
  const pendientes = bloqueos ?? vigente?.bloqueos ?? [];
  const bloqueado = pendientes.length > 0;
  const destino = vigente?.destino;
  const opciones = datos ? MODALIDADES.filter((m) => m !== datos.modalidad) : [];
  const detalle = vigente && destino ? alcance(destino, vigente.modalidad) : null;

  async function confirmar() {
    if (!cambio || !destino) return;
    setTrabajando(true);
    const r = await cambiarModalidadAction(cambio.playaId, destino);
    setTrabajando(false);
    if (r.error) {
      // Algo cambió entre la consulta y la confirmación (un turno abierto, un auto que entró).
      if (r.bloqueos?.length) setBloqueos(r.bloqueos);
      setError(r.error);
      return;
    }
    hecho(destino);
  }

  return (
    <Dialog open={!!cambio} onOpenChange={(o) => { if (!o && !trabajando) cerrar(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Modalidad de operación</DialogTitle>
          <DialogDescription>
            {cambio?.nombre}
            {datos ? ` · hoy: ${NOMBRE_MODALIDAD[datos.modalidad]}` : ""}
          </DialogDescription>
        </DialogHeader>

        {!datos && !error ? <ModalidadCargando /> : null}
        {error && <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}

        {datos && (
          <div className="space-y-4">
            <fieldset className="space-y-2" disabled={trabajando}>
              <legend className="mb-2 text-[13px] font-semibold text-muted-foreground">Pasar a</legend>
              {opciones.map((m) => (
                <label
                  key={m}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors focus-within:ring-2 focus-within:ring-gm-yellow",
                    elegido === m ? "border-gm-yellow bg-gm-yellow/10" : "border-border hover:border-gm-yellow/40",
                  )}
                >
                  <input type="radio" name="modalidad-destino" value={m} checked={elegido === m} onChange={() => setElegido(m)} className="mt-1 size-4 shrink-0 accent-yellow-400" />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{NOMBRE_MODALIDAD[m]}</span>
                    <span className="block text-[13px] text-muted-foreground">{RESUMEN[m]}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            {!vigente && !error ? <ModalidadCargando /> : null}

            {vigente && destino && detalle && (
              <>
                <p className="text-sm leading-relaxed">
                  {destino === "GRATUITO"
                    ? "La playa registra y controla vehículos sin tarifas ni dinero."
                    : destino === "SOLO_INQUILINOS"
                      ? "La playa trabaja solo con inquilinos y sus cocheras mensuales: no recibe vehículos por hora, día, semana ni mes."
                      : "La playa vuelve a recibir vehículos y cobrar con sus tarifas y su configuración de caja."}{" "}
                  No cambia el plan ni lo que la empresa paga por el sistema, y no se borra ni se modifica ningún registro anterior.
                </p>
                {detalle.oculta.length > 0 && (
                  <div>
                    <p className="text-[13px] font-semibold text-muted-foreground">Se deja de usar</p>
                    <ul className="mt-2 space-y-1 text-sm">{detalle.oculta.map((t) => <li key={t} className="flex gap-2"><X className="mt-0.5 size-4 shrink-0 text-muted-foreground" />{t}</li>)}</ul>
                  </div>
                )}
                <div>
                  <p className="text-[13px] font-semibold text-muted-foreground">Se mantiene</p>
                  <ul className="mt-2 space-y-1 text-sm">{detalle.conserva.map((t) => <li key={t} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-emerald-400" />{t}</li>)}</ul>
                </div>

                {bloqueado && (
                  <div className="space-y-2">
                    <p className="flex items-center gap-2 text-sm font-semibold text-destructive"><AlertTriangle className="size-4" />No se puede cambiar todavía</p>
                    <p className="text-sm text-muted-foreground">La playa tiene que resolver esto antes. El sistema no cierra turnos ni crea ajustes por su cuenta.</p>
                    {pendientes.map((b) => <Fila key={b.code} item={b} tipo="bloqueo" />)}
                  </div>
                )}
                {vigente.avisos.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-sm font-semibold">Para tener en cuenta</p>
                    {vigente.avisos.map((a) => <Fila key={a.code} item={a} tipo="aviso" />)}
                  </div>
                )}
              </>
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="ghost" disabled={trabajando} onClick={cerrar}>Cancelar</Button>
              <Button type="button" disabled={trabajando || bloqueado || !destino} onClick={() => void confirmar()}>
                {trabajando ? "Cambiando…" : destino ? `Pasar a ${NOMBRE_MODALIDAD[destino]}` : "Pasar"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
