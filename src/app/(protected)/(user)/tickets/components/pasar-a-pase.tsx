'use client';

// La estadía que se cargó «Por hora» y era por día, semana o mes (el cliente contrató 24 horas):
// pasa a Día/Sem/Mes desde que entró, sin cobrar, y se cobra ahí. Solo sin cobros ni anticipos;
// el servidor lo vuelve a validar y lo deja en la Actividad con lo que hubiera cobrado por hora.
//
// Sin startTransition a propósito, como CorregirEntrada: un error de red iría a la pantalla de
// error de la app.

import { useEffect, useState } from 'react';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { CalendarDays, Minus, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { pasarAPaseAction } from '@/actions/tickets/corregir-pase.action';
import { preciosPasesAction, type PrecioPase } from '@/actions/tickets/precios-pases.action';
import type { ResumenSalida } from '@/services/tickets.service';
import type { TicketRegistrationForDay } from '@/types/ticket-registration-for-day.type';
import { isBarcodeOrigin } from '@/utils/ticket-registration.utils';
import { formatImporte } from '@/components/pricing-breakdown';
import { cuandoEntro } from '@/utils/estadia';

dayjs.extend(utc);
dayjs.extend(timezone);
const TZ = 'America/Argentina/Buenos_Aires';
const DIAS_SEMANA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

type Unidad = 'DIA' | 'SEMANA' | 'MES';
const UNIDADES: { id: Unidad; label: string; singular: string; plural: string }[] = [
  { id: 'DIA', label: 'Días', singular: 'día', plural: 'días' },
  { id: 'SEMANA', label: 'Semanas', singular: 'semana', plural: 'semanas' },
  { id: 'MES', label: 'Meses', singular: 'mes', plural: 'meses' },
];

export function PasarAPase({ summary, onPasada }: {
  summary: Pick<ResumenSalida, 'registration'> & { totalCollectedSoFar?: number };
  onPasada: (pase: TicketRegistrationForDay) => void;
}) {
  const r = summary.registration;
  const [abierto, setAbierto] = useState(false);
  const [unidad, setUnidad] = useState<Unidad>('DIA');
  const [cantidad, setCantidad] = useState(1);
  const [precios, setPrecios] = useState<PrecioPase[] | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!abierto || precios) return;
    let vigente = true;
    void preciosPasesAction().then((p) => { if (vigente) setPrecios(p ?? []); });
    return () => { vigente = false; };
  }, [abierto, precios]);

  // Con plata de por medio no se pasa (se registra la salida y se corrige con un ajuste), ni una
  // estadía de tarjeta o sin patente: el pase se identifica por la patente.
  if ((summary.totalCollectedSoFar ?? 0) > 0 || isBarcodeOrigin(r) || !r.licensePlateOriginal || r.noPlate) return null;

  const tipo = r.vehicleType ?? 'AUTO';
  const tarifa = precios?.find((p) => p.ticketTimeType === unidad && p.vehicleType === tipo) ?? null;
  const total = tarifa ? tarifa.ticketTimePrice * cantidad : null;
  const u = UNIDADES.find((x) => x.id === unidad)!;
  const entrada = r.entryDay && r.entryTime ? dayjs.tz(`${r.entryDay} ${r.entryTime}`, 'YYYY-MM-DD HH:mm:ss', TZ) : null;
  const hasta = entrada ? (unidad === 'MES' ? entrada.add(cantidad, 'month') : entrada.add(unidad === 'SEMANA' ? cantidad * 7 : cantidad, 'day')) : null;
  const listo = !!tarifa && !enviando;

  const pasar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!listo) return;
    setEnviando(true);
    setError('');
    try {
      const result = await pasarAPaseAction(r.id, {
        ticketTimeType: unidad,
        ...(unidad === 'DIA' ? { days: cantidad } : unidad === 'SEMANA' ? { weeks: cantidad } : { months: cantidad }),
      });
      if (result.error || !result.pase) { setError(result.error || 'No se pudo pasar a estadía por día.'); return; }
      setAbierto(false);
      onPasada(result.pase);
    } catch {
      setError('No se pudo pasar a estadía por día. Revisá la conexión e intentá de nuevo.');
    } finally {
      setEnviando(false);
    }
  };

  if (!abierto) {
    return (
      <button type="button" onClick={() => { setError(''); setAbierto(true); }} aria-label="Era por día: pasar a estadía por día, semana o mes"
        className="group inline-flex h-11 shrink-0 items-center rounded-full focus-visible:outline-none">
        <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-gm-line-strong px-3 text-[13px] font-semibold text-gm-texto-2 transition-colors group-hover:border-gm-yellow/40 group-hover:text-foreground group-focus-visible:ring-2 group-focus-visible:ring-gm-yellow">
          <CalendarDays className="size-3.5" aria-hidden />Era por día
        </span>
      </button>
    );
  }

  // data-abierto: la fila de acciones esconde las demás mientras se elige.
  return (
    <form data-abierto onSubmit={pasar} className="w-full min-w-0 space-y-3 rounded-2xl border border-gm-line-strong bg-card p-3">
      <div>
        <p className="text-[13px] font-semibold text-foreground">¿Era por día, semana o mes?</p>
        <p className="mt-0.5 text-[12px] leading-snug text-muted-foreground">
          Pasa a Día/Sem/Mes desde que entró ({entrada ? cuandoEntro(r) : 'sin hora'}), sin cobrar, y se cobra ahí.
        </p>
      </div>
      <div role="group" aria-label="Unidad" className="grid grid-cols-3 gap-1 rounded-[14px] bg-background p-1">
        {UNIDADES.map((opcion) => (
          <button key={opcion.id} type="button" aria-pressed={unidad === opcion.id} disabled={enviando}
            onClick={() => { setUnidad(opcion.id); setCantidad(1); }}
            className={cn('h-10 rounded-[10px] text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gm-yellow',
              unidad === opcion.id ? 'bg-gm-yellow text-gm-ink' : 'text-muted-foreground hover:text-foreground')}>
            {opcion.label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <span className="flex-1 text-sm font-semibold">Cantidad</span>
        <button type="button" aria-label="Uno menos" disabled={enviando || cantidad <= 1} onClick={() => setCantidad((c) => c - 1)}
          className="grid size-11 place-items-center rounded-xl border-[1.5px] border-gm-line-strong bg-card transition-colors hover:border-gm-yellow/50 disabled:opacity-40">
          <Minus className="size-[18px]" aria-hidden />
        </button>
        <span aria-live="polite" className="min-w-[84px] text-center">
          <span className="gm-mono text-[22px] font-bold">{cantidad}</span>
          <span className="text-[13px] font-semibold text-muted-foreground"> {cantidad === 1 ? u.singular : u.plural}</span>
        </span>
        <button type="button" aria-label="Uno más" disabled={enviando || cantidad >= 99} onClick={() => setCantidad((c) => c + 1)}
          className="grid size-11 place-items-center rounded-xl border-[1.5px] border-gm-line-strong bg-card transition-colors hover:border-gm-yellow/50 disabled:opacity-40">
          <Plus className="size-[18px]" aria-hidden />
        </button>
      </div>
      <dl className="space-y-1 border-t border-dashed border-gm-line-strong pt-2.5 text-[13px]">
        {hasta && <div className="flex items-baseline justify-between gap-3"><dt className="text-muted-foreground">Puede quedarse hasta</dt><dd className="font-semibold">{DIAS_SEMANA[hasta.day()]} {hasta.format('DD/MM')} · {hasta.format('HH:mm')}</dd></div>}
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted-foreground">Total</dt>
          <dd className="gm-mono text-[16px] font-bold">{precios === null ? '…' : total !== null ? formatImporte(total) : '—'}</dd>
        </div>
      </dl>
      {precios !== null && !tarifa && (
        <p className="text-xs text-gm-orange">No hay precio por {u.singular} para este vehículo. Cargalo en Tarifas → Día, semana o mes.</p>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setAbierto(false)} disabled={enviando}
          className="min-h-11 rounded-xl border border-gm-line-strong text-[13px] font-semibold transition-colors hover:bg-gm-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gm-yellow">
          Cancelar
        </button>
        <button type="submit" disabled={!listo}
          className={cn('min-h-11 rounded-xl text-[13px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gm-yellow',
            listo ? 'bg-gm-yellow text-gm-ink hover:bg-gm-yellow-deep' : 'bg-gm-surface-3 text-muted-foreground')}>
          {enviando ? 'Pasando…' : 'Pasar a Día/Sem/Mes'}
        </button>
      </div>
    </form>
  );
}
