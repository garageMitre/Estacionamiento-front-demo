'use client';
import { TurnoResumenPanel } from '@/components/turno-resumen';
import { CobrosSinVerificarHistorial } from '@/components/cobros-sin-verificar-historial';
import { CobrosEfectivoHistorial } from '@/components/cobros-efectivo-historial';
import { BilletesContados } from '@/components/billetes-contados';
import { Skeleton } from '@/components/ui/skeleton';

import { Fragment, useEffect, useState, type ReactNode } from 'react';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { ArrowRight, ChevronDown, Scale, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CompactPagination } from '@/components/compact-pagination';
import { Iniciales, money, Pill } from '@/components/turno-ui';
import { cn } from '@/lib/utils';
import { ResumenHistorialTurnos, TotalesRecaudacion, Turno } from '@/types/turno.type';
import { getTurnosAction, getOperadoresAction } from '@/actions/turnos/cash-context.action';
import { analizarRecaudacionAction, type AnalisisRecaudacion } from '@/actions/assistant/recaudacion.action';

dayjs.extend(utc);
dayjs.extend(timezone);
const TZ = 'America/Argentina/Buenos_Aires';
const PAGE_SIZE = 10;
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const date = (s: string) => dayjs(s).tz(TZ).format('DD/MM/YY · HH:mm');
const hora = (s: string) => dayjs(s).tz(TZ).format('HH:mm');

function CorteDiario({ turno }: { turno: Turno }) {
  const r = turno.recaudacion;
  return <details className="group rounded-xl border border-dashed border-gm-line">
    <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-4 py-2.5 text-xs text-muted-foreground transition-colors hover:bg-gm-surface-3/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gm-yellow [&::-webkit-details-marker]:hidden">
      <span className="font-semibold text-foreground">{operator(turno.usuarioApertura)}</span>
      <span>Corte de jornada · {turno.caja?.nombre ?? 'Caja del esquema anterior'} · <span className="gm-mono">{rango(turno.fechaApertura, turno.fechaCierre)}</span></span>
      {/* Con la continuación apagada, el corte cierra la caja sin contar: lo recaudado es lo que registró el sistema. */}
      {r?.sinContar ? <Pill>Sin contar · cifra del sistema</Pill> : <span>{turno.cierreCaja ? 'Caja cerrada a las 00:00 sin contar' : 'Sigue en la próxima planilla'}</span>}
      <span className="ml-auto inline-flex items-center gap-2">
        {r ? <>Recaudó <span className="text-sm font-semibold tabular-nums text-foreground">{money(r.recaudado)}</span></>
          : turno.resumen && <>Cobró <span className="font-semibold tabular-nums text-foreground">{money(turno.resumen.efectivoCobrado ?? 0)}</span> en efectivo</>}
        <ChevronDown className="size-3.5 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
      </span>
    </summary>
    <div className="space-y-3 border-t border-dashed border-gm-line px-4 py-3 text-sm"><TurnoResumenPanel turno={turno} /><div className="flex flex-wrap items-start gap-2"><CobrosEfectivoHistorial turnoId={turno.id} resumen={turno.resumen} /></div></div>
  </details>;
}
// Mientras carga, filas con la forma de los turnos en vez del ícono grande: junto con el de las
// cajas eran dos animaciones con brillo a la vez y la página saltaba al llegar los datos.
export function TurnosCargando() {
  return <div role="status" className="space-y-2">
    <span className="sr-only">Cargando turnos…</span>
    <Skeleton aria-hidden className="mx-1 h-3 w-14" />
    {[0, 1, 2].map(i => <div key={i} aria-hidden className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-gm-line px-4 py-3">
      <Skeleton className="h-3.5 w-24" />
      <Skeleton className="h-3 w-56 max-w-full" />
      <Skeleton className="ml-auto h-3 w-28" />
    </div>)}
  </div>;
}

// Si el turno cruza de día se muestran las fechas: un corte diario se leía «00:00 – 00:00», como si
// hubiera durado cero.
const rango = (desde: string, hasta?: string | null) => {
  if (!hasta) return hora(desde) + ' – s/f';
  const mismoDia = dayjs(desde).tz(TZ).format('YYYY-MM-DD') === dayjs(hasta).tz(TZ).format('YYYY-MM-DD');
  return mismoDia ? `${hora(desde)} – ${hora(hasta)}` : `${dayjs(desde).tz(TZ).format('DD/MM HH:mm')} → ${dayjs(hasta).tz(TZ).format('DD/MM HH:mm')}`;
};
const operator = (user: Turno['usuarioCierre']) => user ? `${user.firstName} ${user.lastName}`.trim() : 'Operador no disponible';
type Period = 'today' | 'week' | 'month' | 'all';
const periods: { value: Period; label: string }[] = [
  { value: 'today', label: 'Hoy' },
  { value: 'week', label: '7 días' },
  { value: 'month', label: '30 días' },
  { value: 'all', label: 'Todos' },
];
const TITULO_PERIODO: Record<Period, string> = { today: 'Recaudado hoy', week: 'Recaudado en 7 días', month: 'Recaudado en 30 días', all: 'Recaudado en total' };

// Las fechas de cierre del período, en hora de Argentina. Las usan la lista y el análisis con IA,
// que tienen que hablar de los mismos cierres.
function rangoDePeriodo(period: Period) {
  const today = dayjs().tz(TZ);
  const from = period === 'today' ? today : period === 'week' ? today.subtract(6, 'day') : period === 'month' ? today.subtract(29, 'day') : null;
  return { desde: from?.format('YYYY-MM-DD'), hasta: from ? today.format('YYYY-MM-DD') : undefined };
}

// Los cierres se agrupan por el día en que cerraron: «Hoy», «Ayer» o «sábado 10/10». La clave es la
// fecha con la que el backend suma lo recaudado de cada día.
function diaDe(turno: Turno) {
  if (!turno.fechaCierre) return { clave: '', dia: 'Sin fecha de cierre' };
  const d = dayjs(turno.fechaCierre).tz(TZ);
  const hoy = dayjs().tz(TZ);
  const clave = d.format('YYYY-MM-DD');
  if (d.isSame(hoy, 'day')) return { clave, dia: 'Hoy' };
  if (d.isSame(hoy.subtract(1, 'day'), 'day')) return { clave, dia: 'Ayer' };
  return { clave, dia: `${DIAS[d.day()]} ${d.format('DD/MM')}` };
}

type EstadoAnalisis = { filtro: string; pending: boolean; result?: AnalisisRecaudacion; error?: string };

export function TurnosHistorialPanel({ revision = 0 }: { revision?: number } = {}) {
  const [usuarioId, setUsuarioId] = useState('');
  const [operadores, setOperadores] = useState<{ id: string; firstName: string; lastName: string }[]>([]);
  useEffect(() => { let current = true; getOperadoresAction().then(result => { if (current) setOperadores(result.operadores ?? []); }); return () => { current = false; }; }, [revision]);
  const [period, setPeriod] = useState<Period>('week');
  const [page, setPage] = useState(0);
  const [turnos, setTurnos] = useState<Turno[]>([]);
  const [total, setTotal] = useState(0);
  const [resumen, setResumen] = useState<ResumenHistorialTurnos | null>(null);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [analisis, setAnalisis] = useState<EstadoAnalisis | null>(null);
  const filtroActual = `${period}:${usuarioId}`;

  useEffect(() => {
    let current = true;
    setPending(true);
    getTurnosAction({ usuarioId: usuarioId || undefined, ...rangoDePeriodo(period), estado: 'CERRADO', fechaPor: 'CIERRE', page: page + 1, limit: PAGE_SIZE }).then(result => {
      if (!current) return;
      setTurnos(result.result?.data ?? []);
      setTotal(result.result?.meta.totalItems ?? 0);
      setResumen(result.result?.summary ?? null);
      setError(result.error ?? '');
    }).finally(() => { if (current) setPending(false); });
    return () => { current = false; };
  }, [period, page, revision, retry, usuarioId]);

  // El análisis es del filtro con que se pidió: al cambiar de período o de usuario deja de mostrarse.
  async function analizar() {
    const filtro = filtroActual;
    setAnalisis({ filtro, pending: true });
    const respuesta = await analizarRecaudacionAction({ usuarioId: usuarioId || undefined, ...rangoDePeriodo(period) });
    setAnalisis(actual => actual?.filtro === filtro ? { filtro, pending: false, result: respuesta.result, error: respuesta.error ?? (respuesta.result ? undefined : 'No se pudo analizar la caja.') } : actual);
  }
  const analisisVisible = analisis?.filtro === filtroActual ? analisis : null;
  const totales = resumen?.recaudacion;

  const grupos = turnos.reduce<{ clave: string; dia: string; turnos: Turno[] }[]>((acc, turno) => {
    const { clave, dia } = diaDe(turno);
    const ultimo = acc[acc.length - 1];
    if (ultimo?.dia === dia) ultimo.turnos.push(turno); else acc.push({ clave, dia, turnos: [turno] });
    return acc;
  }, []);

  return <section className="min-w-0 space-y-5">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-xl font-bold tracking-tight">Historial de turnos</h2>
        <p className="mt-1 text-sm text-muted-foreground">Lo recaudado en cada turno, según lo que contó el operador.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {!pending && !error && <span className="text-xs text-muted-foreground">{total} {total === 1 ? 'cierre' : 'cierres'}</span>}
        <Button type="button" variant="outline" onClick={() => void analizar()} disabled={pending || !!error || total === 0 || !!analisisVisible?.pending} className="h-10 gap-2 rounded-xl">
          <Sparkles className="size-4 text-gm-yellow" aria-hidden />{analisisVisible?.result ? 'Volver a analizar' : 'Analizar con IA'}
        </Button>
      </div>
    </div>
    <div data-tour="caja-rangos" className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label="Período" className="inline-flex rounded-xl border border-gm-line bg-gm-surface-2/60 p-1">
        {periods.map(item => <button key={item.value} type="button" aria-pressed={period === item.value} onClick={() => { setPeriod(item.value); setPage(0); }} className={cn('h-8 rounded-lg px-3.5 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gm-yellow', period === item.value ? 'bg-gm-yellow text-gm-ink shadow-sm' : 'text-muted-foreground hover:text-foreground')}>{item.label}</button>)}
      </div>
      <div className="w-full sm:w-60"><Select value={usuarioId || 'all'} onValueChange={value => { setUsuarioId(value === 'all' ? '' : value); setPage(0); }}><SelectTrigger aria-label="Filtrar por usuario" className="h-10 rounded-xl"><SelectValue placeholder="Todos los usuarios" /></SelectTrigger><SelectContent><SelectItem value="all">Todos los usuarios</SelectItem>{operadores.map(user => <SelectItem key={user.id} value={user.id}>{user.firstName} {user.lastName}</SelectItem>)}</SelectContent></Select></div>
    </div>
    {!pending && !error && totales && totales.cierres > 0 && <ResumenRecaudado totales={totales} titulo={TITULO_PERIODO[period]} />}
    {analisisVisible && <AnalisisPanel estado={analisisVisible} cierres={total} onCerrar={() => setAnalisis(null)} onReintentar={() => void analizar()} />}
    <div aria-live="polite" aria-busy={pending} data-tour="caja-tabla">
      {pending ? <TurnosCargando />
        : error ? <div role="alert" className="space-y-2 rounded-2xl border border-destructive/50 bg-destructive/5 p-4 text-sm"><p>{error}</p><Button variant="outline" size="sm" onClick={() => setRetry(value => value + 1)}>Reintentar</Button></div>
          : turnos.length === 0 ? <p className="rounded-2xl border border-dashed border-gm-line-strong p-8 text-center text-sm text-muted-foreground">No hay turnos cerrados en este período.</p>
            : <div className="space-y-6">
              {grupos.map(grupo => {
                // El subtotal es del día entero, aunque parte de sus cierres esté en otra página.
                const delDia = resumen?.porDia?.[grupo.clave];
                return <div key={grupo.dia} className="space-y-2">
                  <div className="flex items-baseline justify-between gap-3 px-1">
                    <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground first-letter:uppercase">{grupo.dia}</h3>
                    {delDia && <p className="text-xs text-muted-foreground">{delDia.cierres} {delDia.cierres === 1 ? 'cierre' : 'cierres'} · <span className="font-bold tabular-nums text-foreground">{money(delDia.recaudado)}</span></p>}
                  </div>
                  <div className="space-y-2">{grupo.turnos.map(turno => <ShiftCard key={turno.id} turno={turno} />)}</div>
                </div>;
              })}
              <CompactPagination page={page} total={total} pageSize={PAGE_SIZE} onChange={setPage} />
            </div>}
    </div>
  </section>;
}

function ShiftCard({ turno }: { turno: Turno }) {
  // El corte de las 00:00 no es un cierre: es la misma jornada que sigue en la planilla de otro día.
  // Como tarjeta completa llenaba el historial y escondía los cierres reales; va como fila compacta.
  if (turno.cierreAutomatico) return <CorteDiario turno={turno} />;
  const individual = !!turno.cashSessionId && !turno.cierreCaja;
  const difference = turno.diferencia;
  const status = turno.cierreAutomatico ? 'Corte de las 00:00' : individual ? 'Turno finalizado · La caja sigue abierta' : difference == null ? 'Efectivo no contado' : difference === 0 ? 'Caja correcta' : difference > 0 ? `Faltaron ${money(difference)}` : `Sobraron ${money(-difference)}`;
  const tono = turno.cierreAutomatico || individual || difference == null ? 'neutro' : difference === 0 ? 'ok' : 'aviso';
  const closedBy = turno.cierreAutomatico ? 'Sistema (corte diario)' : operator(turno.usuarioCierre);
  const openedBy = operator(turno.usuarioApertura);
  const r = turno.recaudacion;
  // Una sola cifra de dinero en la fila: lo recaudado según lo que contó el operador. Lo que registró
  // el sistema va pegado a la diferencia, en su mismo color, solo cuando no coinciden.
  const sistema = r && difference != null && difference !== 0 && !individual ? r.recaudadoSistema : null;
  const estado = (className: string) => sistema == null ? <Pill tono={tono} className={className}>{status}</Pill>
    : <span className={cn('h-6 w-fit shrink-0 items-center overflow-hidden rounded-full border border-gm-atencion/30 bg-gm-atencion/10 text-[12px] text-gm-atencion', className)}>
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap px-2.5 font-bold"><span aria-hidden className="size-1.5 rounded-full bg-gm-atencion" />{status}</span>
      <span aria-hidden className="h-full w-px bg-gm-atencion/30" />
      <span className="whitespace-nowrap px-2.5 font-medium tabular-nums"><span className="sr-only">. El sistema registró </span><span aria-hidden>Sistema </span>{money(sistema)}</span>
    </span>;
  return <details className="group overflow-hidden rounded-2xl border border-gm-line bg-gm-surface-2/50 transition-colors open:border-gm-line-strong">
    {/* En el celular el estado va en su propio renglón: junto al nombre, con «Recaudó» al lado, se cortaba. */}
    <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-2.5 p-4 transition-colors hover:bg-gm-surface-3/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gm-yellow sm:flex-nowrap sm:gap-4 [&::-webkit-details-marker]:hidden">
      <Iniciales nombre={openedBy} className="max-sm:hidden" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <p className="break-words font-semibold">{openedBy}</p>
          {estado('max-sm:hidden inline-flex')}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {turno.caja?.nombre ?? 'Caja del esquema anterior'} · <span className="gm-mono">{rango(turno.fechaApertura, turno.fechaCierre)}</span>
        </p>
        {/* Una jornada que cruzó las 00:00: sus tramos van sumados en esta fila, con el arqueo del último. */}
        {turno.jornada && <p className="mt-1 text-xs text-muted-foreground">Cruzó la medianoche · {turno.jornada.tramos} tramos sumados</p>}
        {individual && <p className="mt-1 text-xs text-muted-foreground">{turno.cierreAutomatico ? 'La jornada continúa en la siguiente planilla.' : 'La caja sigue abierta con otros operadores.'}</p>}
        {!r && !individual && <p className="mt-1 text-xs text-muted-foreground">Contó <span className="font-semibold text-foreground tabular-nums">{turno.efectivoContado == null ? 'sin registro' : money(turno.efectivoContado)}</span> · Dejó <span className="font-semibold text-foreground tabular-nums">{turno.efectivoParaSiguiente == null ? 'sin registro' : money(turno.efectivoParaSiguiente)}</span></p>}
      </div>
      {r && <p className="shrink-0 text-right sm:flex sm:items-baseline sm:gap-2.5">
        <span className="block text-xs text-muted-foreground">Recaudó</span>
        <span className="font-display text-[22px] font-semibold leading-none tabular-nums sm:text-[26px]">{money(r.recaudado)}</span>
      </p>}
      <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      <span className="basis-full sm:hidden">{estado('inline-flex')}</span>
    </summary>
    <div className="space-y-4 border-t border-gm-line px-4 py-4 text-sm">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <span>Abrió <span className="gm-mono text-foreground">{date(turno.fechaApertura)}</span></span>
        <ArrowRight className="size-3.5" aria-hidden />
        <span>{turno.fechaCierre ? <>Cerró <span className="gm-mono text-foreground">{date(turno.fechaCierre)}</span></> : 'Cierre sin fecha'}</span>
        {closedBy !== openedBy && <span>· Cerrado por {closedBy}</span>}
      </div>
      {!individual && <dl className={cn('grid gap-px overflow-hidden rounded-2xl border border-gm-line bg-gm-line', turno.resumen ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-4')}>
        <Amount label="Fondo inicial de la caja" value={turno.cashSession?.fondoInicial ?? turno.fondoInicial} />
        <Amount label="Esperado al cerrar" value={turno.efectivoTeorico} />
        <Amount label="Contado" value={turno.efectivoContado} tono={difference == null || difference === 0 ? undefined : 'text-gm-atencion'} />
        {!turno.resumen && <Amount label="Efectivo retirado" value={turno.efectivoRetirado} />}
      </dl>}
      {!!turno.cashSession?.diferenciaApertura && <p className="rounded-xl border border-gm-atencion/30 bg-gm-atencion/[0.05] p-3 text-xs text-gm-atencion">Diferencia al recibir esta caja: {money(turno.cashSession.diferenciaApertura)} · {turno.cashSession.motivoApertura}</p>}
      <TurnoResumenPanel turno={turno} />
      {/* Los detalles que se piden al tocar, en una fila; el que se abre ocupa todo el ancho. */}
      <div className="flex flex-wrap items-start gap-2">
        <CobrosEfectivoHistorial turnoId={turno.id} resumen={turno.resumen} />
        {turno.estado === 'CERRADO' && <CobrosSinVerificarHistorial turnoId={turno.id} />}
        {!individual && <BilletesContados turno={turno} />}
      </div>
      {turno.observaciones && <p className="whitespace-pre-wrap break-words rounded-xl bg-gm-surface-3/60 p-3 text-xs"><strong>Nota:</strong> {turno.observaciones}</p>}
      {turno.cierreForzado && <p className="break-words rounded-xl border border-gm-atencion/30 bg-gm-atencion/[0.05] p-3 text-xs text-gm-atencion"><strong>Cierre por administrador:</strong> {turno.motivoCierreForzado || 'Sin motivo registrado'}</p>}
    </div>
  </details>;
}

function Amount({ label, value, tono }: { label: string; value: number | null; tono?: string }) {
  return <div className="bg-card p-3"><dt className="text-xs text-muted-foreground">{label}</dt><dd className={cn('mt-1 font-semibold tabular-nums', tono)}>{value == null ? 'No registrado' : money(value)}</dd></div>;
}

// El total del período: primero la cifra según lo que contaron los operadores, después de qué se
// compone y, en un renglón aparte, cómo se compara con lo que registró el sistema.
function ResumenRecaudado({ totales: t, titulo }: { totales: TotalesRecaudacion; titulo: string }) {
  const mercadoPago = t.mercadoPagoAlias + t.mercadoPagoQr;
  const neto = t.recaudado - t.recaudadoSistema;
  const medios = [
    { label: 'Efectivo contado', punto: 'bg-gm-ok', valor: t.efectivo, nota: t.efectivoSinContar > 0 ? `Incluye ${money(t.efectivoSinContar)} de cajas cerradas sin contar` : 'Según lo que contaron' },
    { label: 'Mercado Pago', punto: 'bg-gm-medio-mp', valor: mercadoPago, nota: mercadoPago ? `Alias ${money(t.mercadoPagoAlias)} · QR ${money(t.mercadoPagoQr)}` : null },
    { label: 'Transferencias', punto: 'bg-gm-medio-transfer', valor: t.transferencias, nota: null },
  ];
  const partes = medios.filter(m => m.valor > 0);
  return <section aria-label={titulo} className="overflow-hidden rounded-2xl border border-gm-line bg-gm-surface-2/50">
    <div className="flex flex-wrap">
      <div className="flex flex-[1_1_280px] flex-col justify-center gap-1.5 border-gm-line p-5 sm:p-6 min-[880px]:border-r">
        <h3 className="text-[13px] font-semibold text-gm-texto-2">{titulo}</h3>
        <p className="font-display text-[44px] font-semibold leading-none tabular-nums sm:text-[52px]">{money(t.recaudado)}</p>
        <p className="text-xs text-muted-foreground">Con el efectivo que contaron los operadores</p>
      </div>
      <div className="flex flex-[2_1_480px] flex-col gap-4 border-t border-gm-line p-5 sm:p-6 min-[880px]:border-t-0">
        <dl className="grid gap-x-5 gap-y-3 sm:grid-cols-3">
          {medios.map(m => <div key={m.label} className="flex items-baseline justify-between gap-3 sm:block">
            <dt className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground"><span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', m.punto)} />{m.label}</dt>
            <dd className="text-right sm:text-left">
              <span className="block font-bold tabular-nums sm:mt-1.5 sm:font-display sm:text-[26px] sm:font-semibold sm:leading-tight">{money(m.valor)}</span>
              {m.nota && <span className="mt-0.5 block text-xs text-muted-foreground">{m.nota}</span>}
            </dd>
          </div>)}
        </dl>
        {partes.length > 1 && <div aria-hidden className="flex h-1.5 gap-[3px]">
          {partes.map(m => <span key={m.label} className={cn('min-w-1.5 rounded-full', m.punto)} style={{ flexGrow: m.valor, flexBasis: 0 }} />)}
        </div>}
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 border-t border-gm-line bg-gm-surface/60 px-5 py-3.5 sm:px-6">
      <Scale className="size-4 shrink-0 text-muted-foreground max-sm:hidden" aria-hidden />
      <p className="min-w-0 flex-[1_1_340px] text-[13px] text-gm-texto-2">
        El sistema registró <strong className="tabular-nums text-foreground">{money(t.recaudadoSistema)}</strong>.{' '}
        {neto === 0 ? 'Lo contado coincide con lo registrado.' : <>En efectivo, los operadores contaron <strong className="tabular-nums text-foreground">{money(Math.abs(neto))} {neto < 0 ? 'menos' : 'más'}</strong>.</>}
      </p>
      {(t.faltantes.turnos > 0 || t.sobrantes.turnos > 0) && <div className="flex flex-wrap gap-1.5">
        {t.faltantes.turnos > 0 && <Pill tono="aviso" className="tabular-nums">Faltaron {money(t.faltantes.monto)} en {t.faltantes.turnos} {t.faltantes.turnos === 1 ? 'turno' : 'turnos'}</Pill>}
        {t.sobrantes.turnos > 0 && <Pill tono="aviso" className="tabular-nums">Sobraron {money(t.sobrantes.monto)} en {t.sobrantes.turnos} {t.sobrantes.turnos === 1 ? 'turno' : 'turnos'}</Pill>}
      </div>}
    </div>
  </section>;
}

// Lo que escribió la IA sobre el período. Se lee como una nota de revisión, no como un dato del
// sistema: por eso dice de dónde sale y cuándo se hizo.
function AnalisisPanel({ estado, cierres, onCerrar, onReintentar }: { estado: EstadoAnalisis; cierres: number; onCerrar: () => void; onReintentar: () => void }) {
  const hora = estado.result ? dayjs(estado.result.asOf).tz(TZ).format('HH:mm') : null;
  return <section aria-label="Análisis con IA" aria-busy={estado.pending} className="rounded-2xl border border-gm-yellow/25 bg-gm-yellow/[0.04]">
    <div className="flex items-start gap-3 px-5 pt-4 sm:px-6">
      <Sparkles className="mt-0.5 size-4 shrink-0 text-gm-yellow" aria-hidden />
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-semibold">Análisis con IA</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {estado.pending ? `Revisando ${cierres} ${cierres === 1 ? 'cierre' : 'cierres'}… puede tardar hasta un minuto.`
            : estado.result ? <>Lo escribió la IA con los datos de este período a las {hora}. Revisalo antes de hablar con el operador.{estado.result.cierresAnalizados < estado.result.cierresEnPeriodo && ` Analizó los ${estado.result.cierresAnalizados} cierres más recientes.`}</>
              : 'No se pudo completar el análisis.'}
        </p>
      </div>
      <button type="button" onClick={onCerrar} aria-label="Cerrar el análisis" className="-mr-2 -mt-1 grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-gm-surface-3 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gm-yellow">
        <X className="size-4" aria-hidden />
      </button>
    </div>
    <div aria-live="polite" className="px-5 pb-5 pt-3 sm:px-6">
      {estado.pending ? <div className="space-y-2.5 pt-1" aria-hidden>
        <Skeleton className="h-3 w-full max-w-2xl" /><Skeleton className="h-3 w-11/12 max-w-xl" /><Skeleton className="h-3 w-3/4 max-w-lg" />
      </div>
        : estado.result ? <TextoAnalisis texto={estado.result.analisis} />
          : <div role="alert" className="flex flex-wrap items-center gap-3 text-sm"><p className="text-gm-atencion">{estado.error}</p><Button variant="outline" size="sm" onClick={onReintentar}>Reintentar</Button></div>}
    </div>
  </section>;
}

// El texto llega con **negritas** y viñetas «- »: párrafos, listas y nada más. No se interpreta HTML.
function TextoAnalisis({ texto }: { texto: string }) {
  const bloques: ReactNode[] = [];
  let lista: string[] = [];
  const cerrarLista = () => {
    if (!lista.length) return;
    bloques.push(<ul key={bloques.length} className="space-y-1.5 pl-4 [&>li]:list-disc [&>li]:marker:text-gm-yellow/70">{lista.map((item, i) => <li key={i}><Negritas texto={item} /></li>)}</ul>);
    lista = [];
  };
  for (const linea of texto.split('\n')) {
    const limpia = linea.trim();
    if (/^-\s+/.test(limpia)) { lista.push(limpia.replace(/^-\s+/, '')); continue; }
    cerrarLista();
    if (!limpia) continue;
    // Una línea que es solo negrita («**Qué pasó**») es el título de un bloque.
    const titulo = /^\*\*[^*]+\*\*:?$/.test(limpia);
    bloques.push(titulo ? <p key={bloques.length} className="pt-1 text-[13px] font-semibold text-foreground">{limpia.replace(/\*\*|:$/g, '')}</p>
      : <p key={bloques.length}><Negritas texto={limpia} /></p>);
  }
  cerrarLista();
  return <div className="max-w-[72ch] space-y-2.5 text-sm leading-relaxed text-gm-texto-2">{bloques}</div>;
}

function Negritas({ texto }: { texto: string }) {
  return <>{texto.split(/(\*\*[^*]+\*\*)/g).map((parte, i) => parte.startsWith('**') && parte.endsWith('**') && parte.length > 4
    ? <strong key={i} className="font-semibold text-foreground">{parte.slice(2, -2)}</strong> : <Fragment key={i}>{parte}</Fragment>)}</>;
}
