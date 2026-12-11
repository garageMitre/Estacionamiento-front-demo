'use client';

// Corregir un pase por día, semana o mes que sigue adentro, como «Corregir» y «¿Entró antes?» en
// una estadía por hora: la patente, el tipo de vehículo (solo sin cobrar: cambia el precio) y
// desde cuándo está, si se olvidaron de cargarlo cuando llegó. «Desde» solo va hacia atrás de
// cuando se cargó, hasta 90 días (puede ser de otro mes); el servidor lo vuelve a validar y lo deja en la Actividad.
//
// Sin startTransition a propósito, como CorregirEntrada: un error de red iría a la pantalla de
// error de la app.

import { useState } from 'react';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { Clock3, Pencil } from 'lucide-react';
import { es } from 'date-fns/locale';
import { VehicleTypeButtons } from '@/components/vehicle-type-options';
import { Calendar } from '@/components/ui/calendar';
import { appCalendarClassNames } from '@/components/app-date-picker';
import { cn } from '@/lib/utils';
import { corregirPaseAction } from '@/actions/tickets/corregir-pase.action';
import type { TicketRegistrationForDay } from '@/types/ticket-registration-for-day.type';
import { sanitizePlateInput } from '@/utils/plate.utils';
import { inicioEstadiaLarga } from '@/utils/estadia-larga';
import { formatoHora } from './corregir-entrada';

dayjs.extend(utc);
dayjs.extend(timezone);
const TZ = 'America/Argentina/Buenos_Aires';
// El mismo límite que el servidor (DESDE_MAX_DIAS).
const DIAS_ATRAS = 90;
const horaValida = (hora: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(hora);

export function CorregirPase({ pase, onCorregido }: {
  pase: TicketRegistrationForDay;
  onCorregido: (pase: TicketRegistrationForDay) => void;
}) {
  const inicio = inicioEstadiaLarga(pase);
  const inicioAR = inicio ? dayjs(inicio).tz(TZ) : null;
  // Hasta cuándo puede ir «Desde»: cuando se cargó (registros viejos sin hora: ahora).
  const cargada = dayjs(pase.createdAt ?? undefined).tz(TZ);
  const [abierto, setAbierto] = useState(false);
  const [patente, setPatente] = useState('');
  const [tipo, setTipo] = useState(pase.vehicleType);
  const [tipoValido, setTipoValido] = useState(true);
  const [dia, setDia] = useState('');
  const [hora, setHora] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');

  const abrir = () => {
    setPatente(pase.vehiclePlateCustomer ?? '');
    setTipo(pase.vehicleType);
    setDia(inicioAR?.format('YYYY-MM-DD') ?? cargada.format('YYYY-MM-DD'));
    setHora(inicioAR?.format('HH:mm') ?? cargada.format('HH:mm'));
    setError('');
    setAbierto(true);
  };

  const ahora = dayjs().tz(TZ);
  // Los días que se pueden elegir: de 90 días atrás hasta el día en que se cargó. El calendario
  // abre en el mes del inicio y se pasa a los anteriores con sus flechas.
  const primerDia = ahora.subtract(DIAS_ATRAS, 'day').format('YYYY-MM-DD');
  const ultimoDia = cargada.format('YYYY-MM-DD');
  const desde = horaValida(hora) && dia ? dayjs.tz(`${dia} ${hora}`, 'YYYY-MM-DD HH:mm', TZ) : null;
  const cambioPatente = !!sanitizePlateInput(patente) && sanitizePlateInput(patente) !== sanitizePlateInput(pase.vehiclePlateCustomer ?? '');
  const cambioTipo = tipo !== pase.vehicleType;
  const cambioDesde = !!desde && (!inicioAR || !desde.isSame(inicioAR.second(0).millisecond(0), 'minute'));
  // Lo que falta, en el botón, como en el resto de las correcciones.
  const falta = hora && !horaValida(hora) ? (hora.length < 5 ? 'Completá HH:MM' : 'Esa hora no existe')
    : desde && desde.isAfter(cargada) ? 'Tiene que ser antes de que se cargara'
    : desde && ahora.diff(desde, 'day', true) > DIAS_ATRAS ? `Hasta ${DIAS_ATRAS} días atrás`
    : null;
  const listo = (cambioPatente || cambioTipo || cambioDesde) && (!cambioTipo || tipoValido) && !falta && !enviando;

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!listo) return;
    setEnviando(true);
    setError('');
    try {
      const result = await corregirPaseAction(pase.id, {
        ...(cambioPatente ? { licensePlate: patente.trim() } : {}),
        ...(cambioTipo ? { vehicleType: tipo } : {}),
        ...(cambioDesde && desde ? { desde: desde.toISOString() } : {}),
      });
      if (result.error || !result.pase) { setError(result.error || 'No se pudo corregir la estadía.'); return; }
      setAbierto(false);
      onCorregido(result.pase);
    } catch {
      setError('No se pudo corregir la estadía. Revisá la conexión e intentá de nuevo.');
    } finally {
      setEnviando(false);
    }
  };

  if (!abierto) {
    return (
      <button type="button" onClick={abrir} aria-label="Corregir patente, tipo o desde cuándo está"
        className="group inline-flex h-11 shrink-0 items-center rounded-full focus-visible:outline-none">
        <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-gm-yellow/30 px-3 text-[13px] font-semibold text-gm-yellow transition-colors group-hover:bg-gm-yellow/10 group-focus-visible:ring-2 group-focus-visible:ring-gm-yellow">
          <Pencil className="size-3.5" aria-hidden />Corregir
        </span>
      </button>
    );
  }

  const etiqueta = 'text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground';
  return (
    <form data-abierto onSubmit={guardar} className="w-full min-w-0 space-y-3 rounded-2xl border border-gm-line-strong bg-card p-3">
      <div className="space-y-1.5">
        <label htmlFor="corregir-pase-patente" className={etiqueta}>Patente</label>
        <input id="corregir-pase-patente" value={patente} onChange={(e) => setPatente(e.target.value.toUpperCase())} disabled={enviando} autoComplete="off" maxLength={20}
          className="gm-mono h-11 w-full rounded-xl border-[1.5px] border-gm-line-strong bg-gm-surface-2 px-3 text-base font-bold uppercase outline-none transition-colors focus:border-gm-yellow" />
      </div>
      <div className="space-y-1.5">
        <p className={etiqueta}>Tipo de vehículo</p>
        {pase.paid
          ? <p className="text-xs leading-snug text-muted-foreground">Ya está cobrada: el tipo cambia el precio. Si se cobró mal, usá «Corregir registro» desde Movimientos.</p>
          : <>
            <VehicleTypeButtons compact value={tipo} onChange={setTipo} disabled={enviando} onValidityChange={setTipoValido} />
            {cambioTipo && <p className="text-xs text-muted-foreground">El precio pasa a la tarifa de este tipo.</p>}
          </>}
      </div>
      <fieldset className="min-w-0 space-y-1.5">
        <legend className={cn(etiqueta, 'mb-1.5')}>Desde cuándo está</legend>
        {/* El calendario de la app, abierto acá mismo: solo se habilitan los días posibles. Las fechas
            del calendario son locales; se pasan a «YYYY-MM-DD» sin zona, como el resto de los selectores. */}
        <div className="rounded-xl border border-white/10 bg-background">
          <Calendar mode="single" locale={es} weekStartsOn={1} showOutsideDays={false}
            selected={dia ? dayjs(dia).toDate() : undefined} defaultMonth={dia ? dayjs(dia).toDate() : new Date()}
            fromMonth={dayjs(primerDia).startOf('month').toDate()} toMonth={dayjs(ultimoDia).endOf('month').toDate()}
            disabled={(d) => { const v = dayjs(d).format('YYYY-MM-DD'); return v < primerDia || v > ultimoDia; }}
            onSelect={(d) => { if (d && !enviando) setDia(dayjs(d).format('YYYY-MM-DD')); }}
            // Los días se achican si el formulario es angosto (celular): siete columnas sin salirse.
            className="p-1.5" classNames={{ ...appCalendarClassNames, day: cn(appCalendarClassNames.day, 'h-9 w-full max-w-9') }} />
        </div>
        <div className={cn('flex h-12 items-center gap-3 rounded-xl border bg-background px-3 transition-colors focus-within:border-gm-yellow',
          hora && !horaValida(hora) ? 'border-gm-orange/60' : 'border-white/10')}>
          <Clock3 className="size-[18px] shrink-0 text-muted-foreground" aria-hidden />
          <label htmlFor="corregir-pase-hora" className="sr-only">Hora en que entró</label>
          <input id="corregir-pase-hora" type="text" inputMode="numeric" autoComplete="off" placeholder="HH:MM" maxLength={5} value={hora} disabled={enviando}
            onChange={(e) => setHora(formatoHora(e.target.value))} aria-invalid={!!hora && !horaValida(hora)}
            className="gm-mono min-w-0 flex-1 bg-transparent text-center text-[22px] font-bold tracking-[0.08em] text-foreground outline-none placeholder:text-[18px] placeholder:text-gm-texto-tenue" />
          <span className="w-[18px] shrink-0" aria-hidden />
        </div>
        <p className="text-[12px] leading-snug text-muted-foreground">Si se olvidaron de cargarlo cuando llegó. El vencimiento se cuenta desde acá.</p>
      </fieldset>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setAbierto(false)} disabled={enviando}
          className="min-h-11 rounded-xl border border-gm-line-strong text-[13px] font-semibold transition-colors hover:bg-gm-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gm-yellow">
          Cancelar
        </button>
        <button type="submit" disabled={!listo}
          className={cn('flex min-h-11 flex-col items-center justify-center rounded-xl px-2 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gm-yellow',
            listo ? 'bg-gm-yellow text-gm-ink hover:bg-gm-yellow-deep' : 'bg-gm-surface-3 text-muted-foreground')}>
          <span className="text-[13px] font-bold">{enviando ? 'Guardando…' : 'Guardar'}</span>
          {falta && !enviando && <span className="gm-mono inline-flex items-center gap-1.5 text-[12px] font-bold text-gm-falta"><span aria-hidden className="gm-punto-falta" />{falta}</span>}
        </button>
      </div>
    </form>
  );
}
