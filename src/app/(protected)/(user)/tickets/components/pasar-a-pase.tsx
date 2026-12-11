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
import { CalendarDays, Hourglass, Minus, Plus } from 'lucide-react';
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

// El mismo selector de cantidad que el alta de un pase, con su etiqueta en los botones.
function Stepper({ label, value, unidad, onChange, disabled }: {
  label: string; value: number; unidad: string; onChange: (value: number) => void; disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex-1 text-sm font-semibold">{label}</span>
      <button type="button" aria-label={`${label}: uno menos`} disabled={disabled || value <= 1} onClick={() => onChange(value - 1)}
        className="grid size-11 place-items-center rounded-xl border-[1.5px] border-gm-line-strong bg-card transition-colors hover:border-gm-yellow/50 disabled:opacity-40">
        <Minus className="size-[18px]" aria-hidden />
      </button>
      <span aria-live="polite" className="min-w-[84px] text-center">
        <span className="gm-mono text-[22px] font-bold">{value}</span>
        <span className="text-[13px] font-semibold text-muted-foreground"> {unidad}</span>
      </span>
      <button type="button" aria-label={`${label}: uno más`} disabled={disabled || value >= 99} onClick={() => onChange(value + 1)}
        className="grid size-11 place-items-center rounded-xl border-[1.5px] border-gm-line-strong bg-card transition-colors hover:border-gm-yellow/50 disabled:opacity-40">
        <Plus className="size-[18px]" aria-hidden />
      </button>
    </div>
  );
}

// `destacado`: el auto lleva más de 4 h (HORAS_ESTADIA_LARGA). Es cuando más probable es que se haya
// cargado «Por hora» un cliente que contrató el día, así que en vez de la pastilla chica se pregunta
// arriba de las acciones, con el violeta del aviso de 4 h.
export function PasarAPase({ summary, onPasada, destacado = false }: {
  summary: Pick<ResumenSalida, 'registration'> & { totalCollectedSoFar?: number };
  onPasada: (pase: TicketRegistrationForDay) => void;
  destacado?: boolean;
}) {
  const r = summary.registration;
  const [abierto, setAbierto] = useState(false);
  const [unidad, setUnidad] = useState<Unidad>('DIA');
  const [cantidad, setCantidad] = useState(1);
  // Semanas o meses más días sueltos, como en el alta de un pase (SEMANA_Y_DIA, MES_Y_DIA).
  const [conDias, setConDias] = useState(false);
  const [diasExtra, setDiasExtra] = useState(1);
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
  const tarifaDe = (t: Unidad) => precios?.find((p) => p.ticketTimeType === t && p.vehicleType === tipo) ?? null;
  const tarifa = tarifaDe(unidad);
  const sueltos = unidad !== 'DIA' && conDias ? diasExtra : 0;
  const tarifaDia = sueltos ? tarifaDe('DIA') : null;
  const total = tarifa && (!sueltos || tarifaDia) ? tarifa.ticketTimePrice * cantidad + (tarifaDia?.ticketTimePrice ?? 0) * sueltos : null;
  const u = UNIDADES.find((x) => x.id === unidad)!;
  // La unidad que falta en Tarifas: la elegida o, con días sueltos, la del día.
  const sinPrecio = precios === null ? null : !tarifa ? u.singular : sueltos && !tarifaDia ? 'día' : null;
  const entrada = r.entryDay && r.entryTime ? dayjs.tz(`${r.entryDay} ${r.entryTime}`, 'YYYY-MM-DD HH:mm:ss', TZ) : null;
  // Como el vencimiento de un pase: los meses primero y después los días (estadia-larga.ts).
  const hasta = entrada ? (unidad === 'MES' ? entrada.add(cantidad, 'month') : entrada.add(unidad === 'SEMANA' ? cantidad * 7 : cantidad, 'day')).add(sueltos, 'day') : null;
  const listo = total !== null && !enviando;

  const pasar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!listo) return;
    setEnviando(true);
    setError('');
    try {
      const result = await pasarAPaseAction(r.id, unidad === 'DIA' ? { ticketTimeType: 'DIA', days: cantidad }
        : unidad === 'SEMANA' ? { ticketTimeType: sueltos ? 'SEMANA_Y_DIA' : 'SEMANA', weeks: cantidad, ...(sueltos ? { days: sueltos } : {}) }
        : { ticketTimeType: sueltos ? 'MES_Y_DIA' : 'MES', months: cantidad, ...(sueltos ? { days: sueltos } : {}) });
      if (result.error || !result.pase) { setError(result.error || 'No se pudo pasar a estadía por día.'); return; }
      setAbierto(false);
      onPasada(result.pase);
    } catch {
      setError('No se pudo pasar a estadía por día. Revisá la conexión e intentá de nuevo.');
    } finally {
      setEnviando(false);
    }
  };

  const abrir = () => { setError(''); setAbierto(true); };
  if (!abierto && destacado) {
    // order-first y w-full: arriba de las pastillas de la fila, en su propia línea.
    return (
      <div className="order-first mb-1 flex w-full min-w-0 items-center gap-2.5 rounded-xl border border-violet-400/30 bg-violet-400/[0.06] py-1.5 pl-3 pr-1.5">
        <Hourglass className="size-4 shrink-0 text-violet-300" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold text-foreground">¿Era por día?</span>
          <span className="block text-[12px] leading-snug text-muted-foreground">Si contrató el día, cobrá el día y no las horas.</span>
        </span>
        <button type="button" onClick={abrir} aria-label="Era por día: pasar a estadía por día, semana o mes"
          className="min-h-11 shrink-0 rounded-xl bg-gm-yellow/[0.12] px-3 text-[13px] font-bold text-gm-yellow transition-colors hover:bg-gm-yellow/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gm-yellow">
          Pasar a día
        </button>
      </div>
    );
  }
  if (!abierto) {
    return (
      <button type="button" onClick={abrir} aria-label="Era por día: pasar a estadía por día, semana o mes"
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
            onClick={() => { setUnidad(opcion.id); setCantidad(1); if (opcion.id === 'DIA') setConDias(false); }}
            className={cn('h-10 rounded-[10px] text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gm-yellow',
              unidad === opcion.id ? 'bg-gm-yellow text-gm-ink' : 'text-muted-foreground hover:text-foreground')}>
            {opcion.label}
          </button>
        ))}
      </div>
      <Stepper label="Cantidad" value={cantidad} unidad={cantidad === 1 ? u.singular : u.plural} onChange={setCantidad} disabled={enviando} />
      {unidad !== 'DIA' && (conDias ? (
        <div className="space-y-1">
          <Stepper label="Días sueltos" value={diasExtra} unidad={diasExtra === 1 ? 'día' : 'días'} onChange={setDiasExtra} disabled={enviando} />
          <button type="button" onClick={() => setConDias(false)} disabled={enviando} className="min-h-9 text-[13px] font-semibold text-muted-foreground hover:text-foreground">Quitar días sueltos</button>
        </div>
      ) : (
        <button type="button" onClick={() => { setDiasExtra(1); setConDias(true); }} disabled={enviando} className="flex min-h-9 items-center gap-2 text-[13px] font-semibold text-gm-yellow">
          <Plus className="size-4" aria-hidden />Sumar días sueltos
        </button>
      ))}
      <dl className="space-y-1 border-t border-dashed border-gm-line-strong pt-2.5 text-[13px]">
        {hasta && <div className="flex items-baseline justify-between gap-3"><dt className="text-muted-foreground">Puede quedarse hasta</dt><dd className="font-semibold">{DIAS_SEMANA[hasta.day()]} {hasta.format('DD/MM')} · {hasta.format('HH:mm')}</dd></div>}
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted-foreground">Total</dt>
          <dd className="gm-mono text-[16px] font-bold">{precios === null ? '…' : total !== null ? formatImporte(total) : '—'}</dd>
        </div>
      </dl>
      {sinPrecio && (
        <p className="text-xs text-gm-orange">No hay precio por {sinPrecio} para este vehículo. Cargalo en Tarifas → Día, semana o mes.</p>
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
