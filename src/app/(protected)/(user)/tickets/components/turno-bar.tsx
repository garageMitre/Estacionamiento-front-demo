'use client';
import { useForegroundPoll } from '@/hooks/use-foreground-poll';
import { ReactNode, useEffect, useId, useRef, useState, useTransition } from 'react';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, ArrowDownLeft, ArrowUpRight, Check, ChevronRight, Coins, History, PenLine, Plus, RotateCcw, Scale, ShieldCheck, Wallet, Car } from 'lucide-react';
import { TurnoResumenPanel } from '@/components/turno-resumen';
import { Etiqueta, Iniciales, Pill } from '@/components/turno-ui';
import { cn } from '@/lib/utils';
import { CashAmountField } from '@/components/cash-amount-field';
import { ConteoBilletes } from '@/components/conteo-billetes';
import { conteoConErrores, desgloseDe, totalDesglose, type Cantidades, type ConteoBillete } from '@/utils/conteo-billetes';
import { ConciliacionCajaPanel } from '@/components/conciliacion-caja';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { ActionDialog, ActionDialogBody, ActionDialogContent, ActionDialogFooter, ActionDialogHeader, ActionDialogPrimaryButton } from '@/components/ui/action-dialog';
import { TurnoCargando } from './cargando';
import { CashContext, ComparacionConteo, ConciliacionCaja, EstadiaAbiertaTurno } from '@/types/turno.type';
import { compararConteoAction } from '@/actions/turnos/comparar-conteo.action';
import { getEstadiasAbiertasTurnoAction } from '@/actions/turnos/estadias-abiertas.action';
import { getConciliacionAction } from '@/actions/turnos/conciliacion.action';
import { paraRepasar, RepasoEstadias } from './repaso-estadias';
import { useConfirmadas } from './estadias-largas';
import { getCashContextAction } from '@/actions/turnos/cash-context.action';
import { openTurnoAction } from '@/actions/turnos/open-turno.action';
import { closeTurnoAction } from '@/actions/turnos/close-turno.action';
import { addCashMovementAction } from '@/actions/turnos/cajas.action';
import { SUELDOS_ACTIVOS } from '@/lib/sueldos';

const money = (n: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);
const date = (s: string) => new Date(s).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' });
const amountValid = (s: string) => s !== '' && Number.isInteger(Number(s)) && Number(s) >= 0;
const opcionConteo = 'flex min-h-14 w-full items-center gap-3 rounded-2xl border border-gm-line-strong bg-gm-surface-2/40 px-4 py-2.5 text-left transition-colors hover:border-gm-yellow/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gm-yellow disabled:opacity-50';

const horaApertura = (s: string) => new Date(s).toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

// `pill`: el acceso que va en la tarjeta amarilla del inicio («Turno abierto · 08:02»). `primary`:
// el botón destacado del encabezado de Caja. Los tres abren el mismo diálogo.
// `onCobrarEstadia`: desde el repaso del cierre, abre el cobro de una estadía que ya se fue (solo
// donde existe el panel de cobro; en Caja del administrador no se ofrece).
export function TurnoBar({ onUpdated, turnoId, revision = 0, variant = 'button', onCobrarEstadia }: { onUpdated?: () => void; turnoId?: string; revision?: number; variant?: 'button' | 'pill' | 'primary'; onCobrarEstadia?: (id: string) => void } = {}) {
  const router = useRouter();
  const { data: session } = useSession();
  const [context, setContext] = useState<CashContext | null>(null);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState('');
  const [cajaId, setCajaId] = useState('');
  // El saldo anterior es una referencia, nunca una confirmación del dinero recibido.
  const [received, setReceived] = useState('');
  const [added, setAdded] = useState('0');
  const [openingReason, setOpeningReason] = useState('');
  // Arqueo final: el total contado (incluido el fondo) se escribe directo; contar por billetes es una
  // alternativa que lo suma por denominación (y el servidor lo vuelve a calcular desde el desglose).
  const [modoConteo, setModoConteo] = useState<'total' | 'billetes'>('total');
  const [totalEscrito, setTotalEscrito] = useState('');
  const [cantidades, setCantidades] = useState<Cantidades>({});
  const [sinEfectivo, setSinEfectivo] = useState(false);
  const desglose = desgloseDe(cantidades);
  const errorEnBilletes = conteoConErrores(cantidades);
  const totalBilletes = sinEfectivo ? '0' : desglose.length && !errorEnBilletes ? String(totalDesglose(desglose)) : '';
  const counted = modoConteo === 'total' ? totalEscrito : totalBilletes;
  // El desglose del primer conteo comparado (como primerConteo): si después se corrige, queda.
  const [primerDesglose, setPrimerDesglose] = useState<ConteoBillete[] | null>(null);
  // Sin una elección propia se sugiere el fondo de la caja. Corregir el conteo no pisa lo elegido.
  const [cashForNext, setCashForNext] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  // Conteos ciegos: el esperado y la diferencia aparecen recién al tocar «Comparar». Del arqueo se
  // guarda el primer importe comparado: si después se corrige, queda la diferencia original.
  const [conteoVisto, setConteoVisto] = useState(false);
  const [primerConteo, setPrimerConteo] = useState<number | null>(null);
  const [conciliacion, setConciliacion] = useState<ConciliacionCaja | null | undefined>(undefined);
  // Lo que respondió el servidor al comparar: el esperado y la diferencia de ese momento. El celular
  // no tiene el esperado antes de contar (arqueo ciego) y no resta nada.
  const [comparacion, setComparacion] = useState<ComparacionConteo | null>(null);
  const [comparando, setComparando] = useState(false);
  // Con diferencia, el motivo es un paso propio; «Seguir» lleva a cuánto se deja. Si coincide, no hay
  // paso de motivo: del conteo se pasa directo a cuánto se deja (dos pasos).
  const [motivoListo, setMotivoListo] = useState(false);
  const [recibidoVisto, setRecibidoVisto] = useState(false);
  const [forcedReason, setForcedReason] = useState('');
  // Si el efectivo alcanza, el sueldo se retira salvo que el operador elija dejarlo en la caja.
  const [retirarSueldo, setRetirarSueldo] = useState(true);
  // El resumen del arqueo recién confirmado (se muestra hasta tocar «Listo»).
  const [cierreListo, setCierreListo] = useState<{ contado: number; esperado: number; diferencia: number; sueldo: number; retiro: number; deja: number; alerta: string | null } | null>(null);
  // Las entradas del operador que siguen abiertas: hay que confirmarlas para cerrar el turno.
  const [estadias, setEstadias] = useState<EstadiaAbiertaTurno[] | null>(null);
  const [estadiasConfirmadas, setEstadiasConfirmadas] = useState<string[]>([]);
  // El cierre va por pasos, una cosa por pantalla: autos de más de 4 h → contar → resultado.
  // `autosListos`: ya tocó «Seguir» en el repaso de autos.
  const [autosListos, setAutosListos] = useState(false);
  const { confirmada: confirmadaEnDispositivo, confirmar: confirmarEnDispositivo } = useConfirmadas();
  const esAdmin = session?.user?.role === 'ADMIN' || session?.user?.role === 'SUPER_ADMIN';
  // El super admin no abre turnos de caja (no es de la empresa): registra entradas y salidas sin turno.
  const esSuperAdmin = session?.user?.role === 'SUPER_ADMIN';
  const nombreUsuario = [session?.user?.firstName, session?.user?.lastName].filter(Boolean).join(' ').trim() || session?.user?.username || 'Tu usuario';
  const active = turnoId ? context?.openTurnos.find(t => t.id === turnoId) : context?.active;
  const caja = context?.cajas?.find(c => c.id === (active?.cajaId ?? cajaId));
  // El saldo de la caja abierta solo lo recibe administración (Movimientos de efectivo).
  const saldoAdmin = active?.efectivoDisponible ?? 0;
  const forzando = !!active && active.usuarioApertura?.id !== session?.user?.id;
  const canClose = !!active && (!forzando || esAdmin);
  const openingExpected = caja?.pending?.efectivoParaSiguiente ?? caja?.legacyPending?.efectivoParaSiguiente ?? 0;
  const handover = caja?.traspaso;
  const hasPrior = !!(caja?.pending || caja?.legacyPending);
  const openingDifference = hasPrior ? openingExpected - Number(received) : 0;
  // La diferencia es la que devolvió el servidor al comparar (vale para el importe que se comparó).
  const comparacionVigente = comparacion && comparacion.contado === Number(counted) ? comparacion : null;
  const expected = comparacionVigente?.esperado ?? 0;
  const closingDifference = comparacionVigente?.diferencia ?? 0;
  const reserve = active?.fondoObjetivo ?? caja?.fondoObjetivo ?? 0;
  // Con el sueldo apagado (src/lib/sueldos.ts) no se ofrece retirarlo; el backend tampoco lo prevé.
  const salaryExpected = SUELDOS_ACTIVOS ? active?.sueldoPrevisto ?? 0 : 0;
  const salaryBase = amountValid(counted) ? Number(counted) : 0;
  // Dejar menos que el fondo libera efectivo para el sueldo (el fondo es una referencia); dejar más no
  // lo saca: se compara con el menor de los dos, igual que el backend. Sin elegir todavía, con el fondo.
  const reservaSueldo = cashForNext !== null && amountValid(cashForNext) ? Math.min(Number(cashForNext), reserve) : reserve;
  const salaryAlcanza = salaryExpected > 0 && salaryBase - reservaSueldo >= salaryExpected ? salaryExpected : 0;
  // Cuánto se puede dejar como máximo para que alcance el sueldo (para decírselo al operador).
  const dejarParaSueldo = salaryBase - salaryExpected;
  const salary = retirarSueldo ? salaryAlcanza : 0;
  const afterSalary = Math.max(0, Number(counted) - salary);
  // Cuánto se deja lo elige el operador (con «Usar sugerido», «Dejar todo» o escribiéndolo): no viene
  // preseleccionado. Con un importe propuesto se confirmaba el cierre sin bajar a mirarlo.
  const forNext = cashForNext ?? '';
  const sinElegirDeja = cashForNext === null || cashForNext === '';
  const handoverValid = amountValid(counted) && amountValid(forNext) && Number(forNext) <= afterSalary;
  const withdrawn = handoverValid ? afterSalary - Number(forNext) : null;
  // «Comparar» y «Confirmar cierre» ocupan el mismo lugar del pie: el segundo clic de un doble clic
  // (o un toque doble) caía en «Confirmar» y cerraba la caja sin ver cuánto se deja ni el sueldo.
  const resultadoRef = useRef<HTMLDivElement>(null);
  const comparadoEn = useRef(0);
  // Volver a contar descarta la comparación y el paso del motivo (el importe nuevo se vuelve a comparar).
  const volverAContar = () => { setConteoVisto(false); setMotivoListo(false); };
  const compararConteo = async () => {
    if (!amountValid(counted) || !active || comparando) return;
    setComparando(true);
    const r = await compararConteoAction(active.id, modoConteo === 'billetes' ? { desglose } : { efectivoContado: Number(counted) });
    setComparando(false);
    if ('error' in r) { toast.error(r.error.message); return; }
    comparadoEn.current = Date.now();
    setComparacion(r);
    setConteoVisto(true);
    // El primer conteo comparado queda (con sus billetes, si se contó así): si después se corrige,
    // se ve qué cambió.
    if (primerConteo === null) { setPrimerConteo(r.contado); setPrimerDesglose(modoConteo === 'billetes' ? desglose : null); }
    // El detalle se pide recién ahora: no viaja con el contexto, que llega antes de contar.
    void getConciliacionAction(active.id).then(c => setConciliacion(c ?? null), () => setConciliacion(null));
  };
  const compararRecibido = () => { if (amountValid(received)) setRecibidoVisto(true); };

  const refresh = async (resetOpening = false) => {
    let result: Awaited<ReturnType<typeof getCashContextAction>>;
    // Corre dentro de una transición, y React manda cualquier error de una transición a la pantalla
    // de error. Al desbloquear el celular el reloj de un minuto dispara enseguida, antes de que
    // vuelva la red, y el «Failed to fetch» tiraba la app entera. Sin respuesta se queda lo que
    // estaba en pantalla y se reintenta en el próximo ciclo o al volver la conexión.
    try {
      result = await getCashContextAction();
    } catch {
      return;
    }
    if (result.error || !result.context) { setContext(null); setError(result.error ?? 'No se pudo cargar la caja.'); return; }
    const next = result.context;
    if (turnoId && !next.openTurnos.some(t => t.id === turnoId)) { setContext(null); setError('Este turno ya no está abierto. Actualizá la lista de turnos.'); return; }
    setContext(next); setError('');
    const selected = next.cajas?.find(c => c.id === cajaId) ?? next.cajas?.find(c => !c.session) ?? next.cajas?.[0];
    if (selected) { setCajaId(selected.id); if (resetOpening) { setReceived(''); setAdded('0'); setOpeningReason(''); } }
  };
  useEffect(() => {
    if (turnoId) return;
    const update = () => { if (!document.hidden && navigator.onLine) startTransition(() => refresh()); };
    update();
    window.addEventListener('parking-shift-changed', update);
    return () => { window.removeEventListener('parking-shift-changed', update); };
  }, [turnoId, revision, cajaId]);
  useForegroundPoll(() => startTransition(() => refresh()), 60000, { immediate: false, enabled: !turnoId });
  // Se consultan al entrar al cierre. Si la consulta falla no se traba el cierre.
  const activeId = active?.id;
  useEffect(() => {
    if (!open || !closing || !activeId) return;
    let vigente = true;
    setEstadias(null);
    setEstadiasConfirmadas([]);
    setAutosListos(false);
    // Quien cuenta la caja al final repasa todas las de la playa, no solo las suyas: autos que
    // registró otro turno y se fueron sin registrar la salida no le aparecían a nadie.
    void getEstadiasAbiertasTurnoAction(activeId, true).then(lista => { if (vigente) setEstadias(lista ?? []); });
    return () => { vigente = false; };
  }, [open, closing, activeId]);
  const cobrarEstadia = onCobrarEstadia && ((id: string) => { setOpen(false); setClosing(false); onCobrarEstadia(id); });
  const updated = () => { onUpdated?.(); window.dispatchEvent(new Event('parking-shift-changed')); };
  const submitOpen = () => {
    // Enter en el importe compara primero: nunca se abre sin haber visto la diferencia.
    if (caja && !caja.session && hasPrior && amountValid(received) && !recibidoVisto) { compararRecibido(); return; }
    if (!caja || caja.session || pending || !openingValid) return;
    startTransition(async () => {
    const result = await openTurnoAction({ cajaId: caja.id, fondoInicial: Number(received) + Number(added),
      sesionAnteriorId: caja.pending?.id, turnoAnteriorId: caja.legacyPending?.id,
      cambioAgregado: Number(added), motivoApertura: openingDifference ? openingReason : undefined });
    if (result.error) { toast.error(typeof result.error === 'string' ? result.error : result.error.message); await refresh(); return; }
    toast.success('Caja y turno abiertos.'); setOpen(false); updated(); await refresh();
    });
  };
  const submitClose = () => {
    if (amountValid(counted) && !conteoVisto) { void compararConteo(); return; }
    if (!active || pending || !closingValid || !comparacionVigente) return;
    startTransition(async () => {
      const result = await closeTurnoAction(active.id, { cerrarCaja: true, sueldoEsperado: salary, sinSueldo: salaryAlcanza > 0 && !retirarSueldo,
        efectivoContado: Number(counted), efectivoEsperado: comparacionVigente.esperado, efectivoParaSiguiente: Number(forNext), primerConteo: primerConteo ?? Number(counted),
        // Los billetes viajan solo si se contó así; el primer conteo, si también fue por billetes.
        ...(modoConteo === 'billetes' ? { desglose, ...(primerDesglose ? { primerConteoDesglose: primerDesglose } : {}) } : {}),
        observaciones: notes, motivoCierreForzado: forzando ? forcedReason : undefined });
      if (result.error) {
        const error = typeof result.error === 'string' ? { code: '', message: result.error } : result.error;
        // Entró un cobro mientras contaba: se vuelve a comparar (la diferencia que vio ya no vale).
        if (error.code === 'ESPERADO_CAMBIO') { volverAContar(); setComparacion(null); toast.error('Entró un movimiento mientras contabas. Volvé a tocar «Comparar con lo esperado».'); return; }
        toast.error(error.message); await refresh(); return;
      }
      // El cierre termina en un resumen que queda en pantalla: antes era un aviso de 4 segundos, el
      // mismo de «Descuento aplicado», para el momento de más responsabilidad del turno.
      setCierreListo({ contado: Number(counted), esperado: expected, diferencia: closingDifference, sueldo: salary, retiro: withdrawn ?? 0, deja: Number(forNext), alerta: result.turno?.alertaSueldo ?? null });
      setClosing(false); updated(); await refresh();
    });
  };
  // Solo se preguntan los de más de 4 horas; el turno se cierra cuando están todos revisados. Los que
  // ya se confirmaron en este dispositivo (franja del inicio o Cobrar salida) llegan marcados, y lo
  // que se marca acá queda confirmado también allá.
  const largas = estadias ? paraRepasar(estadias, Date.now()) : [];
  const confirmadas = [...new Set([...estadiasConfirmadas, ...largas.filter(e => confirmadaEnDispositivo(e.id, Date.now())).map(e => e.id)])];
  const confirmar = (ids: string[], sigue: boolean) => {
    setEstadiasConfirmadas(actuales => sigue ? [...new Set([...actuales, ...ids])] : actuales.filter(id => !ids.includes(id)));
    confirmarEnDispositivo(ids, sigue);
  };
  const conDiferencia = conteoVisto && amountValid(counted) && closingDifference !== 0;
  const closingValid = canClose && estadias !== null && largas.every(e => confirmadas.includes(e.id)) && (!forzando || !!forcedReason.trim())
    && conteoVisto && !!comparacionVigente && handoverValid && (closingDifference === 0 || !!notes.trim());
  // Lo primero que falta, en el orden del diálogo: el botón lo dice en vez de quedar gris sin más.
  const faltaParaCerrar = closingValid ? undefined
    : estadias === null ? 'Revisando los vehículos…'
    : !largas.every(e => confirmadas.includes(e.id)) ? 'Confirmá los vehículos de más de 4 h'
    : !amountValid(counted) ? (modoConteo === 'total' ? 'Escribí el total que contaste' : 'Contá los billetes')
    : !conteoVisto || !comparacionVigente ? 'Tocá «Comparar con lo esperado»'
    : conDiferencia && !notes.trim() ? 'Falta el motivo de la diferencia'
    : sinElegirDeja ? 'Elegí cuánto dejás en caja'
    : !handoverValid ? 'Revisá cuánto dejás en caja'
    : forzando && !forcedReason.trim() ? 'Escribí por qué cerrás este turno'
    : undefined;
  // Pasos del cierre, una cosa por pantalla. Los autos de más de 4 h van primero (si hay); después se
  // cuenta y recién después de comparar se ve el resultado, lo que se deja y el sueldo.
  const pendientesAutos = largas.filter(e => !confirmadas.includes(e.id)).length;
  // contar → (si no coincide) motivo de la diferencia → cuánto se deja, el sueldo y cómo queda la caja.
  const comparado = conteoVisto && !!comparacionVigente;
  const etapa = estadias === null ? 'cargando'
    : largas.length > 0 && !autosListos ? 'autos'
    : !comparado ? 'contar'
    : closingDifference !== 0 && !motivoListo ? 'diferencia'
    : 'dejar';
  const etapas = [...(largas.length ? ['autos'] : []), 'contar', ...(comparado && closingDifference !== 0 ? ['diferencia'] : []), 'dejar'];
  const numeroEtapa = etapas.indexOf(etapa) + 1;
  const volverDelCierre = etapa === 'dejar' && closingDifference !== 0 ? () => setMotivoListo(false)
    : etapa === 'dejar' || etapa === 'diferencia' ? volverAContar
    : etapa !== 'autos' && largas.length ? () => setAutosListos(false) : () => setClosing(false);
  const etiquetaVolver = etapa === 'dejar' && closingDifference !== 0 ? 'Volver al motivo'
    : etapa === 'dejar' || etapa === 'diferencia' ? 'Volver al conteo'
    : etapa !== 'autos' && largas.length ? 'Volver a los autos' : 'Volver al turno';
  // Al contar se recuerda el fondo con que arrancó la caja, para sumarlo a lo cobrado. Es lo que se
  // confirmó al abrir, no el esperado: no rompe el conteo ciego.
  const fondoCaja = active?.fondoCaja ?? active?.fondoInicial ?? 0;
  const fondoPropio = active?.abrioLaCaja !== false && !forzando;
  // Contó de más: lo más común es un auto que pagó y se fue sin registrar la salida.
  const sobrante = etapa === 'diferencia' && closingDifference < 0 ? -closingDifference : 0;
  // Al comparar, el foco pasa al resultado: si quedaba en el botón del pie, Enter o espacio cerraban.
  useEffect(() => { if (etapa === 'diferencia' || etapa === 'dejar') resultadoRef.current?.focus(); }, [etapa]);
  const bloqueSueldo = salaryExpected > 0 && (salaryAlcanza > 0
    ? <button type="button" role="switch" aria-checked={retirarSueldo} disabled={pending} onClick={() => setRetirarSueldo(v => !v)}
      className="flex min-h-14 w-full items-center gap-3 rounded-2xl border border-gm-line bg-gm-surface-2/60 px-4 py-2 text-left transition-colors hover:bg-gm-surface-3/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gm-yellow disabled:opacity-50">
      <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold leading-tight">{forzando ? 'Retirar el sueldo' : 'Retirar mi sueldo'}</span><span className="mt-0.5 block text-xs text-muted-foreground">{retirarSueldo ? 'Se saca aparte de la recaudación' : 'Queda en la caja'}</span></span>
      <span className="shrink-0 text-[15px] font-semibold tabular-nums text-muted-foreground">{money(salaryAlcanza)}</span>
      <span aria-hidden className={cn('flex h-[26px] w-11 shrink-0 items-center rounded-full p-[3px] transition-colors', retirarSueldo ? 'justify-end bg-gm-ok' : 'justify-start bg-gm-line-strong')}><span className="size-5 rounded-full bg-foreground" /></span>
    </button>
    : <p role="alert" className="rounded-2xl border border-gm-atencion/30 bg-gm-atencion/[0.06] p-3.5 text-sm leading-relaxed text-gm-atencion">Sueldo de {money(salaryExpected)}: {dejarParaSueldo >= 0
      ? `con lo que dejás en la caja no alcanza. Para retirarlo, dejá ${money(dejarParaSueldo)} o menos; si no, no se descontará el sueldo y quedará una alerta en el historial.`
      : 'el efectivo contado no alcanza. No se descontará el sueldo y quedará una alerta en el historial.'}</p>);
  // La nota y el resumen del turno quedan plegados: casi nunca hacen falta para cerrar.
  const detalleExtra = <div className="space-y-2">
    {!conDiferencia && <details className="group rounded-2xl border border-gm-line text-sm">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-4 font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gm-yellow [&::-webkit-details-marker]:hidden"><span className="inline-flex items-center gap-2"><Plus className="size-4 transition-transform group-open:rotate-45" aria-hidden />Agregar una nota</span></summary>
      <div className="space-y-1.5 border-t border-gm-line p-3"><Label htmlFor="cash-notes">Nota del turno (opcional)</Label><Textarea id="cash-notes" value={notes} onChange={e => setNotes(e.target.value)} disabled={pending} placeholder="Algo que deba saber el próximo turno" className="min-h-20" /><p className="text-xs text-muted-foreground">Se publica automáticamente en Avisos.</p></div>
    </details>}
    {active && <details className="group rounded-2xl border border-gm-line text-xs">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-4 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gm-yellow [&::-webkit-details-marker]:hidden">Ver resumen del turno<ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden /></summary>
      <div className="border-t border-gm-line p-3"><TurnoResumenPanel turno={active} sinCobros /></div>
    </details>}
  </div>;
  // Una caja abierta es de quien la abrió: no se puede abrir otro turno en ella.
  const cajaEnUso = !!caja?.session;
  const quienLaUsa = caja?.operadores?.map(o => o.nombre).join(', ') || 'otro operador';
  const openingValid = !!caja && !esSuperAdmin && !cajaEnUso
    && amountValid(received) && amountValid(added) && (!hasPrior || recibidoVisto) && (openingDifference === 0 || !!openingReason.trim());
  const faltaParaAbrir = openingValid || !caja ? undefined
    : cajaEnUso ? 'Elegí una caja libre'
    : !amountValid(received) ? 'Primero confirmá cuánto efectivo recibiste'
    : hasPrior && !recibidoVisto ? 'Tocá «Comparar con lo que dejó»'
    // Con diferencia al recibir, el motivo es obligatorio: antes el botón quedaba gris sin decirlo.
    : openingDifference !== 0 && !openingReason.trim() ? 'Falta el motivo de la diferencia'
    : !amountValid(added) ? 'Revisá el cambio que agregás'
    : undefined;
  const abrir = () => { setCierreListo(null); setClosing(!!turnoId); setAutosListos(false); setReceived(''); setAdded('0'); setOpeningReason(''); setModoConteo('total'); setTotalEscrito(''); setCantidades({}); setSinEfectivo(false); setPrimerDesglose(null); setCashForNext(null); setNotes(''); setForcedReason(''); setRetirarSueldo(true);
    setConteoVisto(false); setMotivoListo(false); setComparacion(null); setPrimerConteo(null); setConciliacion(undefined); setRecibidoVisto(false); setOpen(true); startTransition(() => refresh(true)); };
  const enlaceHistorial = esAdmin && <Link href="/admin/caja/turnos" onClick={e => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; e.preventDefault(); setOpen(false); setTimeout(() => router.push('/admin/caja/turnos'), 200); }} className="mx-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-gm-yellow/10 hover:text-gm-yellow"><History className="size-3.5" aria-hidden />Ver turnos e historial</Link>;
  return <>
    {variant === 'pill' ? (
      // Sin turno, la píldora dice para qué hace falta: el efectivo no se registra sin turno y el
      // operador se enteraba recién al confirmar un cobro. El ::before lleva el toque a 44 px.
      <button type="button" onClick={abrir} className="relative inline-flex h-[34px] items-center gap-2 rounded-full bg-gm-ink px-3.5 text-[13px] font-bold text-foreground transition-transform before:absolute before:inset-x-0 before:-inset-y-[5px] before:content-[''] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gm-ink focus-visible:ring-offset-2 focus-visible:ring-offset-gm-yellow">
        <span aria-hidden className={'size-[7px] rounded-full ' + (active ? 'bg-gm-ok' : 'bg-gm-orange motion-safe:animate-pulse')} />
        {active ? `Turno abierto · ${horaApertura(active.fechaApertura)}` : 'Abrí tu turno para cobrar'}
      </button>
    ) : (
      <Button variant={variant === 'primary' ? 'default' : 'outline'} size={variant === 'primary' ? 'default' : 'sm'} className={cn(variant === 'primary' && 'h-11 rounded-xl px-5 font-bold')} onClick={abrir}><Wallet className="size-4" />{turnoId ? 'Cerrar turno' : active ? 'Mi turno' : 'Abrir mi turno'}</Button>
    )}
    {/* Como registrar entrada o cobrar salida: en el celular sube desde abajo y el botón que
        confirma queda fijo en el pie, al alcance del pulgar. */}
    <ActionDialog open={open} onOpenChange={value => { if (!pending) { setOpen(value); if (!value) { setClosing(false); setCierreListo(null); } } }}>
      <ActionDialogContent>
        <ActionDialogHeader
          title={cierreListo ? 'Turno y caja cerrados' : active ? closing ? 'Cerrar turno y caja' : 'Mi turno' : 'Abrir mi turno'}
          description={cierreListo ? 'Quedó en el historial de turnos' : active ? closing ? forzando ? `Turno de ${active.nombre}` : numeroEtapa > 0 ? `Paso ${numeroEtapa} de ${etapas.length}` : 'Revisando los vehículos…' : active.caja?.nombre ?? 'Tu caja' : 'Confirmá lo que recibís antes de empezar'}
          onBack={!cierreListo && active && closing ? volverDelCierre : undefined}
          backLabel={etiquetaVolver}
          backDisabled={pending}
        />
        {/* Después de cerrar, solo lo que hay que hacer con la plata. */}
        {cierreListo ? <><ActionDialogBody className="gap-5 [&>*]:shrink-0">
          <div className="flex flex-col items-center gap-3 pt-2 text-center">
            <span aria-hidden className="grid size-16 place-items-center rounded-full bg-gm-ok/15 text-gm-ok"><Check className="size-8" strokeWidth={2.8} /></span>
            <p className="text-[15px] text-muted-foreground">Ahora separá la plata así:</p>
          </div>
          <section aria-label="Resumen del cierre" className="overflow-hidden rounded-2xl border border-gm-line">
            <dl className="space-y-2.5 px-4 py-3.5 text-[15px]">
              <Linea label="Total que contaste, incluido el fondo" value={money(cierreListo.contado)} />
              <Linea label="Sacás: recaudación" value={money(cierreListo.retiro)} />
              {cierreListo.sueldo > 0 && <Linea label="Sacás: sueldo" value={money(cierreListo.sueldo)} />}
            </dl>
            <div className="flex items-center justify-between gap-3 border-t border-gm-line bg-gm-ok/[0.06] px-4 py-3">
              <span className="text-[15px] font-semibold">Queda para el próximo turno</span>
              <strong className="text-[15px] tabular-nums text-gm-ok">{money(cierreListo.deja)}</strong>
            </div>
            <p className="border-t border-gm-line px-4 py-2.5 text-xs text-muted-foreground">Conteo: {cierreListo.diferencia === 0 ? 'Coincide' : cierreListo.diferencia > 0 ? 'faltaron ' + money(cierreListo.diferencia) : 'sobraron ' + money(-cierreListo.diferencia)}</p>
          </section>
          {cierreListo.alerta && <p role="alert" className="rounded-xl border border-gm-atencion/40 bg-gm-atencion/10 p-3 text-sm text-gm-atencion">{cierreListo.alerta}</p>}
        </ActionDialogBody>
          <ActionDialogFooter ocultarConTeclado>
            <ActionDialogPrimaryButton onClick={() => { setCierreListo(null); setOpen(false); }}>Listo</ActionDialogPrimaryButton>
          </ActionDialogFooter>
        </> : !context ? <ActionDialogBody className="[&>*]:shrink-0">
          {error ? <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</p> : <TurnoCargando />}
          {enlaceHistorial}
        </ActionDialogBody> : active ? closing ? <form noValidate onSubmit={e => { e.preventDefault(); submitClose(); }} className="flex min-h-0 flex-auto flex-col"><ActionDialogBody className="gap-6 [&>*]:shrink-0">
          {etapas.length > 1 && numeroEtapa > 0 && <div aria-hidden className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${etapas.length}, minmax(0, 1fr))` }}>
            {etapas.map((p, i) => <span key={p} className={cn('h-[3px] rounded-full transition-colors', i < numeroEtapa ? 'bg-gm-yellow' : 'bg-gm-line')} />)}
          </div>}
          {etapa === 'cargando' && <TurnoCargando />}

          {etapa === 'autos' && <RepasoEstadias estadias={largas} todas confirmadas={confirmadas} onConfirmar={confirmar} onCobrar={cobrarEstadia} disabled={pending} />}

          {/* Contar: la pregunta, lo que recibió al empezar (para que lo cuente) y los billetes. Nada
              más: el esperado aparece recién al comparar (conteo ciego). */}
          {etapa === 'contar' && <>
            <div>
              <h3 className="font-display text-[26px] font-bold leading-tight">¿Cuánto efectivo hay en el cajón?</h3>
              <p className="mt-1 text-sm text-muted-foreground">Contá todo lo que hay ahora, junto y sin separar nada. Lo que ya se retiró no se suma. Lo que dejás para el próximo turno se elige después.</p>
            </div>
            <p role="note" className="flex items-start gap-3 rounded-2xl border border-gm-yellow/25 bg-gm-yellow/[0.07] px-4 py-3.5 text-sm leading-relaxed">
              <Wallet className="mt-0.5 size-5 shrink-0 text-gm-yellow" aria-hidden />
              <span>{fondoCaja > 0
                ? <>Incluí los <strong className="font-bold tabular-nums text-gm-yellow">{money(fondoCaja)}</strong> {fondoPropio ? 'que recibiste al empezar' : 'con que se abrió la caja'}, más todo lo cobrado en efectivo.</>
                : <>{fondoPropio ? 'Empezaste' : 'La caja se abrió'} sin fondo: contá todo lo cobrado en efectivo.</>}</span>
            </p>
            {modoConteo === 'total' ? <div className="space-y-3">
              <CashAmountField id="cash-counted" label="Total que contaste, incluido el fondo" labelClassName="text-[15px] font-semibold normal-case tracking-normal text-foreground" value={totalEscrito} onChange={setTotalEscrito} disabled={pending} placeholder="Escribí el total" />
              <button type="button" disabled={pending} onClick={() => setModoConteo('billetes')} className={opcionConteo}>
                <Coins className="size-[18px] shrink-0 text-gm-yellow" aria-hidden />
                <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">Contar por billetes</span><span className="block text-xs text-muted-foreground">Anotás cuántos hay de cada uno y se suma solo</span></span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </button>
            </div> : <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[15px] font-semibold">Total que contaste, incluido el fondo</p>
                {/* Volver al total lo completa con lo que ya sumaron los billetes. */}
                <button type="button" disabled={pending} onClick={() => { setTotalEscrito(totalBilletes); setModoConteo('total'); }}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-gm-line-strong px-3 text-xs font-semibold text-gm-yellow transition-colors hover:bg-gm-yellow/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gm-yellow disabled:opacity-50">
                  <PenLine className="size-3.5" aria-hidden />Escribir el total
                </button>
              </div>
              <ConteoBilletes cantidades={cantidades} onCantidades={setCantidades} sinEfectivo={sinEfectivo} onSinEfectivo={setSinEfectivo} disabled={pending} />
            </div>}
          </>}

          {/* Si no coincide, un paso solo para la diferencia: cuánto, volver a contar o revisar los
              autos, y el motivo. Lo que se deja va en el paso siguiente. */}
          {etapa === 'diferencia' && <>
            <div ref={resultadoRef} tabIndex={-1} role="status" className="flex items-center gap-3.5 rounded-xl outline-none">
              <span aria-hidden className={cn('grid size-12 shrink-0 place-items-center rounded-full', closingDifference === 0 ? 'bg-gm-ok/15 text-gm-ok' : 'bg-gm-atencion/15 text-gm-atencion')}>
                {closingDifference === 0 ? <Check className="size-6" strokeWidth={3} /> : <AlertCircle className="size-6" strokeWidth={2.4} />}
              </span>
              <div className="min-w-0">
                <p className={cn('font-display text-[28px] font-bold leading-none tabular-nums', closingDifference === 0 ? 'text-gm-ok' : 'text-gm-atencion')}>{closingDifference === 0 ? 'Coincide' : closingDifference > 0 ? 'Faltan ' + money(closingDifference) : 'Sobran ' + money(-closingDifference)}</p>
                <p className="mt-1 text-sm tabular-nums text-muted-foreground">Total que contaste, incluido el fondo: {money(Number(counted))}{closingDifference !== 0 && <> · se esperaba {money(expected)}</>}</p>
              </div>
            </div>
            {closingDifference !== 0 && <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={pending} onClick={volverAContar} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-gm-line-strong px-4 text-sm font-semibold transition-colors hover:border-gm-yellow/50 hover:text-gm-yellow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gm-yellow disabled:opacity-50"><RotateCcw className="size-4" aria-hidden />Volver a contar</button>
                {sobrante > 0 && largas.length > 0 && <button type="button" disabled={pending} onClick={() => setAutosListos(false)} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-gm-line-strong px-4 text-sm font-semibold transition-colors hover:border-gm-yellow/50 hover:text-gm-yellow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gm-yellow disabled:opacity-50"><Car className="size-4" aria-hidden />Revisar los autos</button>}
              </div>
              {sobrante > 0 && <p className="text-sm leading-relaxed text-muted-foreground">Puede ser un auto que pagó y se fue sin registrar la salida.</p>}
            </div>}
            <MotivoDiferencia diferencia={closingDifference} value={notes} onChange={setNotes} disabled={pending} ayuda="Queda en el historial y en Avisos." />
            {/* Cobros digitales sin verificar y casos para revisar, siempre a la vista; el cálculo del
                esperado queda plegado dentro del panel. */}
            <ConciliacionCajaPanel detalle={conciliacion} />
          </>}

          {/* Último paso: cuánto se deja, el sueldo y cómo queda la caja. Si coincidió, el resultado va
              arriba (son dos pasos); si no, una línea con la diferencia y su motivo. */}
          {etapa === 'dejar' && <>
            {closingDifference === 0 ? <div ref={resultadoRef} tabIndex={-1} role="status" className="flex items-center gap-3.5 rounded-xl outline-none">
              <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-full bg-gm-ok/15 text-gm-ok"><Check className="size-6" strokeWidth={3} /></span>
              <div className="min-w-0">
                <p className="font-display text-[28px] font-bold leading-none text-gm-ok">Coincide</p>
                <p className="mt-1 text-sm tabular-nums text-muted-foreground">Total que contaste, incluido el fondo: {money(Number(counted))}</p>
              </div>
            </div> : <p ref={resultadoRef as unknown as React.RefObject<HTMLParagraphElement>} tabIndex={-1} role="status" className="flex flex-wrap items-baseline gap-x-2 gap-y-1 rounded-xl text-sm outline-none">
              <span className="font-semibold tabular-nums text-gm-atencion">{closingDifference > 0 ? 'Faltan ' + money(closingDifference) : 'Sobran ' + money(-closingDifference)}</span>
              <span className="min-w-0 text-muted-foreground">· {notes.trim()}</span>
            </p>}
            {closingDifference === 0 && <ConciliacionCajaPanel detalle={conciliacion} />}
              <div className="space-y-2">
                <CashAmountField id="cash-for-next" label="Cuánto dejás para el próximo turno" labelClassName="min-w-[min(100%,14rem)] text-[15px] font-semibold normal-case tracking-normal text-foreground" value={forNext} onChange={setCashForNext} disabled={pending} max={afterSalary} editLabel="Cambiar importe"
                  shortcuts={[reserve > 0 ? { label: 'Usar sugerido · ' + money(reserve), amount: reserve, disabled: reserve > afterSalary } : { label: 'No dejo nada · ' + money(0), amount: 0 }, { label: 'Cambiar importe', edit: true }, { label: 'Dejar todo · ' + money(afterSalary), amount: afterSalary }]}
                  description={`Sale del total que contaste (${money(Number(counted))}). ` + (reserve > 0 ? `Sugerido ${money(reserve)}: podés dejar más, menos o $0.` : 'Esta caja está configurada sin fondo: dejá lo que necesite el próximo turno, o $0.')} />
                {amountValid(forNext) && Number(forNext) > afterSalary && <p role="alert" className="text-sm text-destructive">No podés dejar más de {money(afterSalary)}: es el efectivo disponible después del sueldo.</p>}
              </div>
              {bloqueSueldo}
              <section aria-label="Cómo queda la caja" className="overflow-hidden rounded-2xl border border-gm-line" aria-live="polite">
                <dl className="space-y-2 px-4 pb-3.5 pt-3.5 text-[15px]">
                  <Linea label="Total que contaste, incluido el fondo" value={money(Number(counted))} />
                  <Linea label="Sacás: recaudación" value={withdrawn === null ? '—' : money(withdrawn)} />
                  {salary > 0 && <Linea label="Sacás: sueldo" value={money(salary)} />}
                </dl>
                <div className={cn('flex items-center justify-between gap-3 border-t border-gm-line px-4 py-3', handoverValid ? 'bg-gm-ok/[0.06]' : sinElegirDeja ? 'bg-gm-surface-2/60' : 'bg-destructive/10')}>
                  <span className="text-[15px] font-semibold">{handoverValid ? 'Queda para el próximo turno' : sinElegirDeja ? 'Falta elegir cuánto dejás' : 'Revisá cuánto dejás en caja'}</span>
                  <strong className={cn('text-[15px] tabular-nums', handoverValid ? 'text-gm-ok' : sinElegirDeja ? 'text-muted-foreground' : 'text-destructive')}>{handoverValid ? money(Number(forNext)) : '—'}</strong>
                </div>
              </section>
              {detalleExtra}
          </>}

          {forzando && etapa === 'dejar' && <div className="space-y-1.5 rounded-2xl border border-gm-atencion/30 bg-gm-atencion/[0.05] p-4"><Label htmlFor="forced-reason">¿Por qué cerrás el turno de otra persona?</Label><Input id="forced-reason" maxLength={255} value={forcedReason} onChange={e => setForcedReason(e.target.value)} disabled={pending} required placeholder="Ej.: se retiró sin cerrar su turno" /><p className="text-xs text-muted-foreground">Queda en el historial junto a tu nombre.</p></div>}
        </ActionDialogBody>
          {/* Mientras se escribe el importe el pie sigue visible: «Comparar» queda justo arriba del teclado. */}
          <ActionDialogFooter ocultarConTeclado={etapa !== 'contar'}>
            {etapa === 'autos'
              ? <ActionDialogPrimaryButton key="autos" disabled={pending || pendientesAutos > 0} falta={pendientesAutos ? (pendientesAutos === 1 ? 'Falta 1 auto' : `Faltan ${pendientesAutos} autos`) : undefined} onClick={() => setAutosListos(true)}>Seguir</ActionDialogPrimaryButton>
              : etapa === 'contar'
                ? <ActionDialogPrimaryButton key="contar" disabled={pending || comparando || !amountValid(counted)} falta={amountValid(counted) || pending ? undefined : modoConteo === 'total' ? 'Escribí el total que contaste' : errorEnBilletes ? 'Revisá las cantidades' : 'Contá los billetes'} onClick={() => void compararConteo()}>{comparando ? 'Comparando…' : 'Comparar con lo esperado'}</ActionDialogPrimaryButton>
                : etapa === 'diferencia'
                  // El doble toque de «Comparar» o «Seguir» no puede caer en el paso siguiente sin verlo.
                  ? <ActionDialogPrimaryButton key="motivo" disabled={pending || !notes.trim()} falta={notes.trim() ? undefined : 'Falta el motivo de la diferencia'} onClick={() => { comparadoEn.current = Date.now(); setMotivoListo(true); }}>Seguir</ActionDialogPrimaryButton>
                  : <ActionDialogPrimaryButton key="cerrar" type="submit" onClick={e => { if (e.detail > 0 && Date.now() - comparadoEn.current < 700) e.preventDefault(); }} disabled={pending || !closingValid} falta={pending ? undefined : faltaParaCerrar}>{pending ? 'Cerrando…' : 'Confirmar cierre de turno y caja'}</ActionDialogPrimaryButton>}
          </ActionDialogFooter>
        </form> : <><ActionDialogBody className="[&>*]:shrink-0">
          <section aria-label="Tu turno en curso" className="relative overflow-hidden rounded-[22px] bg-gm-yellow text-gm-ink shadow-[0_18px_40px_-16px_rgba(0,0,0,0.7)]">
            <div aria-hidden className="h-2" style={{ backgroundImage: 'repeating-linear-gradient(135deg, hsl(var(--gm-ink)) 0 9px, hsl(var(--gm-yellow)) 9px 18px)' }} />
            <Wallet aria-hidden className="pointer-events-none absolute -bottom-8 -right-8 size-[130px] text-gm-ink/[0.06]" strokeWidth={1.5} />
            <div className="relative space-y-4 px-5 pb-5 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex h-7 items-center gap-2 rounded-full bg-gm-ink px-3 text-[12px] font-bold text-foreground"><span aria-hidden className="size-[7px] rounded-full bg-gm-ok" />En curso · desde {horaApertura(active.fechaApertura)}</span>
                <span className="text-[12px] font-bold text-gm-ink/70">{active.caja?.nombre ?? 'Turno anterior'}</span>
              </div>
              <div><p className="text-lg font-bold leading-tight">{active.nombre}</p><p className="mt-0.5 text-xs font-semibold text-gm-ink/65">Abierto el {date(active.fechaApertura)}</p></div>
              {/* Nadie ve el esperado antes de contar (arqueo ciego), tampoco el administrador cuando
                  cierra su propio turno: el saldo de la caja lo sigue viendo en Caja. */}
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-gm-ink/70">Efectivo de la caja</p>
                <p className="mt-1 text-2xl font-bold leading-tight">Lo contás al cerrar</p>
                <p className="mt-2 pr-16 text-xs font-medium text-gm-ink/70">Después de cargar lo que contaste te mostramos si coincide.</p>
              </div>
            </div>
          </section>
          <TurnoResumenPanel turno={active} sinCobros />
          {esAdmin && active.cashSessionId && <CashMovementForm sesionId={active.cashSessionId} expected={saldoAdmin} onUpdated={() => { updated(); startTransition(() => refresh()); }} />}
          <p className="text-center text-xs text-muted-foreground">Al terminar, vas a contar y cerrar esta caja.</p>
          {enlaceHistorial}
        </ActionDialogBody>
          <ActionDialogFooter ocultarConTeclado>
            <ActionDialogPrimaryButton disabled={pending || !canClose} onClick={() => setClosing(true)}>Cerrar mi turno y contar la caja</ActionDialogPrimaryButton>
          </ActionDialogFooter>
        </> : <form noValidate onSubmit={e => { e.preventDefault(); submitOpen(); }} className="flex min-h-0 flex-auto flex-col"><ActionDialogBody className="gap-5 [&>*]:shrink-0">
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-gm-line bg-gm-surface-2/50 p-3">
            <span className="flex min-w-0 items-center gap-3"><Iniciales nombre={nombreUsuario} className="size-8 text-xs" /><span className="min-w-0"><span className="block text-xs text-muted-foreground">Tu turno</span><strong className="block truncate text-sm font-semibold">{nombreUsuario}</strong></span></span>
            {(context.cajas?.length ?? 0) <= 1 && <Pill>{caja?.nombre ?? 'Caja principal'}</Pill>}
          </div>
          {esSuperAdmin && <p role="note" className="rounded-2xl border border-gm-yellow/30 bg-gm-yellow/[0.06] p-4 text-sm leading-relaxed">El super admin no abre turnos de caja: su efectivo no se mezcla con el de la playa. Podés registrar entradas y salidas sin turno; para trabajar la caja, usá una cuenta de la empresa.</p>}
          {(context.cajas?.length ?? 0) > 1 ? <div className="space-y-1.5"><Label htmlFor="cash-register">¿En qué caja vas a trabajar?</Label><Select value={cajaId} disabled={pending} onValueChange={value => { setCajaId(value); setReceived(''); setAdded('0'); setOpeningReason(''); setRecibidoVisto(false); }}><SelectTrigger id="cash-register" className="h-11"><SelectValue placeholder="Elegí tu caja" /></SelectTrigger><SelectContent>{context.cajas?.map(c => <SelectItem key={c.id} value={c.id} disabled={!!c.session}>{c.nombre} · {c.session ? 'En uso por ' + (c.operadores.map(o => o.nombre).join(', ') || 'otro operador') : 'Libre'}</SelectItem>)}</SelectContent></Select></div> : null}
          {/* Una persona por caja: una caja abierta es de quien la abrió. */}
          {cajaEnUso ? <div role="status" className="space-y-3 rounded-2xl border border-gm-yellow/25 bg-gm-yellow/[0.06] p-4 text-sm">
            <div className="flex items-center gap-3"><span className="flex -space-x-2">{caja!.operadores.slice(0, 3).map(o => <Iniciales key={o.turnoId} nombre={o.nombre} className="size-8 border-2 border-card text-xs" />)}</span><p className="font-semibold">{caja!.nombre} la está usando {quienLaUsa}.</p></div>
            <p className="text-muted-foreground">{(context.cajas?.filter(c => !c.session).length ?? 0) > 0 ? 'Elegí otra caja libre o esperá a que cierre su turno.' : 'Esperá a que cierre su turno: cada caja la usa una persona por vez.'}</p>
          </div> : null}
          {cajaEnUso ? null : <>
            <section aria-label="Lo que recibís del turno anterior" className="overflow-hidden rounded-2xl border border-gm-line bg-gm-surface-2/50">
              <div className="flex items-start justify-between gap-3 border-b border-gm-line px-4 py-3">
                <div className="min-w-0">
                  {/* Cerrada por el sistema a las 00:00: nadie la contó, lo que «dejó» es lo esperado. */}
                  <Etiqueta>{!hasPrior ? 'Primera apertura de esta caja' : handover?.cierreAutomatico ? 'Cerrada a las 00:00 sin contar' : 'Último turno · dejó la caja'}</Etiqueta>
                  {hasPrior && <p className="mt-1.5 text-sm font-semibold">{handover?.cierreAutomatico ? (handover.operador ? 'Turno de ' + handover.operador : 'Cierre automático') : handover?.operador ?? 'Responsable no informado'}</p>}
                </div>
                {hasPrior && handover?.fechaCierre && <span className="gm-mono shrink-0 pt-0.5 text-xs text-muted-foreground">{date(handover.fechaCierre)}</span>}
              </div>
              <div className="grid grid-cols-2 divide-x divide-gm-line">
                {/* En la primera apertura no hay cierre anterior: se muestra el fondo configurado para la
                    caja (Configuración › Turnos de caja) en vez de «Efectivo inicial $0». */}
                <div className="p-4"><p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Wallet className="size-3.5 shrink-0" aria-hidden />{hasPrior ? (handover?.cierreAutomatico ? 'Efectivo esperado' : 'Efectivo que dejó') : reserve > 0 ? 'Fondo sugerido' : 'Sin fondo fijo'}</p>{/* Lo que dejó el turno anterior se ve después de comparar: si no, se copiaba sin contar. */}
                  {hasPrior && !recibidoVisto ? <p className="mt-2 text-sm font-semibold text-muted-foreground">Se muestra después de contar</p> : <p className="mt-2 font-display text-[28px] font-bold leading-none tracking-tight tabular-nums">{money(hasPrior ? openingExpected : reserve)}</p>}</div>
                <div className="p-4"><p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Car className="size-3.5 shrink-0" aria-hidden />{handover?.vehiculosDejados != null ? 'Vehículos que dejó dentro' : 'Vehículos dentro ahora'}</p>{(() => { const v = handover?.vehiculosDejados ?? handover?.vehiculosActivos; return v == null ? <p className="mt-2 text-sm font-semibold text-muted-foreground">No informado</p> : <p className="mt-2 font-display text-[28px] font-bold leading-none tabular-nums">{v}</p>; })()}</div>
              </div>
              {handover?.vehiculosDejados != null && handover.vehiculosActivos !== handover.vehiculosDejados && <p className="border-t border-gm-line px-4 py-2 text-xs text-muted-foreground">Ahora hay {handover.vehiculosActivos} vehículos dentro.</p>}
            </section>
            <section aria-labelledby="received-question" className="space-y-3 rounded-2xl border border-gm-yellow/40 bg-gm-yellow/[0.04] p-3 sm:p-4">
              <div className="space-y-1">
                <h3 id="received-question" className="text-base font-bold">¿Cuánto efectivo recibiste?</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">Contá lo que tenés en el cajón y escribí el total. Si retiraron recaudación, cargá solo lo que quedó.</p>
              </div>
              <CashAmountField id="cash-received" label="Efectivo que recibís" value={received} onChange={setReceived} disabled={pending} placeholder="Escribí el importe recibido" shortcuts={[{ label: 'Sin efectivo recibido', amount: 0 }]} description="El saldo anterior es una referencia. Confirmá el dinero que tenés en mano, antes de agregar cambio." />
              {hasPrior && !recibidoVisto && amountValid(received) && <BotonComparar onClick={compararRecibido} disabled={pending}>Comparar con lo que dejó</BotonComparar>}
              {hasPrior && recibidoVisto && amountValid(received) && openingDifference === 0 && <Coincide esperado={openingExpected} texto="Recibiste lo mismo que dejó el turno anterior" />}
              {(!hasPrior || recibidoVisto) && openingDifference !== 0 && amountValid(received) && <MotivoDiferencia id="opening-reason" titulo="Motivo de la diferencia al recibir" motivos={MOTIVOS_APERTURA} diferencia={openingDifference} value={openingReason} onChange={setOpeningReason} disabled={pending} />}
            </section>
            <details className="group rounded-2xl border border-dashed border-gm-line-strong text-xs">
              <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 font-semibold text-muted-foreground rounded-2xl transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gm-yellow [&::-webkit-details-marker]:hidden"><Plus className="size-3.5 transition-transform group-open:rotate-45" aria-hidden />Agregar cambio · opcional</summary>
              <div className="border-t border-dashed border-gm-line-strong p-4"><CashAmountField id="cash-added" label="Cambio que agregás ahora" value={added} onChange={setAdded} disabled={pending} shortcuts={[{ label: 'No agrego cambio', amount: 0 }]} increments description="Solo si agregás dinero de afuera." /></div>
            </details>
          </>}
          {enlaceHistorial}
        </ActionDialogBody>
          <ActionDialogFooter ocultarConTeclado>
            <ActionDialogPrimaryButton type="submit" disabled={pending || !openingValid} falta={esSuperAdmin || pending ? undefined : faltaParaAbrir}>{pending ? 'Abriendo…' : 'Abrir caja y mi turno'}</ActionDialogPrimaryButton>
          </ActionDialogFooter>
        </form>}
      </ActionDialogContent>
    </ActionDialog>
  </>;
}

export function CashMovementForm({ sesionId, expected, onUpdated }: { sesionId: string; expected: number; onUpdated: () => void }) {
  const { data: session } = useSession();
  const formId = useId();
  const [expanded, setExpanded] = useState(false);
  const [type, setType] = useState<'RETIRO' | 'APORTE'>('RETIRO');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [pending, startTransition] = useTransition();
  if (!['ADMIN', 'SUPER_ADMIN'].includes(session?.user?.role ?? '')) return null;
  const withdrawal = type === 'RETIRO';
  const valid = amountValid(amount) && Number(amount) > 0 && (!withdrawal || Number(amount) <= expected) && !!reason.trim();
  const nextCash = expected + (withdrawal ? -Number(amount) : Number(amount));
  return <section aria-label="Movimientos de efectivo" className="overflow-hidden rounded-2xl border border-gm-line bg-gm-surface-2/40">
    <div className="space-y-3.5 p-4">
      <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-sm font-semibold">Movimientos de efectivo</p><p className="mt-1 text-xs leading-relaxed text-muted-foreground">Registrá el dinero que sacás o agregás al cajón durante la jornada.</p></div><span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-gm-yellow/10 px-2 py-0.5 text-xs font-bold text-gm-yellow"><ShieldCheck className="size-3" aria-hidden />Admin</span></div>
      <div className="grid grid-cols-2 gap-2">{(['RETIRO', 'APORTE'] as const).map(option => <Button key={option} type="button" variant="outline" disabled={pending} aria-pressed={expanded && type === option} aria-expanded={expanded && type === option} className="h-11 rounded-xl border-gm-line-strong aria-pressed:border-gm-yellow/50 aria-pressed:bg-gm-yellow/10 aria-pressed:text-gm-yellow" onClick={() => { if (type !== option) { setAmount(''); setReason(''); } setType(option); setExpanded(true); }}>{option === 'RETIRO' ? <ArrowUpRight /> : <ArrowDownLeft />}{option === 'RETIRO' ? 'Retirar efectivo' : 'Agregar efectivo'}</Button>)}</div>
    </div>
    {expanded && <form className="space-y-4 border-t border-gm-line p-4" onSubmit={e => { e.preventDefault(); if (!valid || pending) return; startTransition(async () => { const result = await addCashMovementAction(sesionId, { tipo: type, importe: Number(amount), efectivoEsperado: expected, motivo: reason }); if (result.error) { toast.error(result.error); onUpdated(); return; } toast.success(withdrawal ? 'Retiro registrado' : 'Aporte registrado'); setAmount(''); setReason(''); setExpanded(false); onUpdated(); }); }}>
      <CashAmountField id={'movement-amount-' + formId} label={withdrawal ? '¿Cuánto efectivo retirás?' : '¿Cuánto efectivo agregás?'} value={amount} onChange={setAmount} disabled={pending} max={withdrawal ? Math.max(0, expected) : undefined} shortcuts={withdrawal ? [{ label: 'Retirar todo · ' + money(expected), amount: expected, disabled: expected <= 0 }] : []} increments={!withdrawal} />
      <div className="space-y-2"><Label htmlFor={'movement-reason-' + formId}>Motivo del {withdrawal ? 'retiro' : 'aporte'}</Label><Input id={'movement-reason-' + formId} placeholder={withdrawal ? 'Ej.: entrega al encargado' : 'Ej.: reposición de cambio'} maxLength={255} value={reason} onChange={e => setReason(e.target.value)} disabled={pending} required /></div>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gm-line bg-background/40 px-3.5 py-3 text-xs"><span className="text-muted-foreground">{amountValid(amount) && nextCash >= 0 ? 'Efectivo después del movimiento' : 'Efectivo disponible'}</span><span className={cn('text-sm font-bold tabular-nums', amountValid(amount) && Number(amount) > 0 && nextCash >= 0 && (withdrawal ? 'text-gm-atencion' : 'text-gm-ok'))}>{money(amountValid(amount) && nextCash >= 0 ? nextCash : expected)}</span></div>
      <p className="text-xs leading-relaxed text-muted-foreground">Queda registrado con tu nombre y motivo. No modifica las ventas ni los gastos de la planilla.</p>
      <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="ghost" disabled={pending} onClick={() => { setExpanded(false); setAmount(''); setReason(''); }}>Cancelar</Button><Button className="rounded-xl font-bold" disabled={pending || !valid}>{pending ? 'Registrando…' : withdrawal ? 'Confirmar retiro' : 'Confirmar aporte'}</Button></div>
    </form>}
  </section>;
}

function Linea({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center justify-between gap-3"><dt className="text-muted-foreground">{label}</dt><dd className="font-semibold tabular-nums">{value}</dd></div>;
}

// Motivos rápidos para una diferencia al contar. «No sé el motivo» también vale: el operador no
// queda trabado, y la diferencia y el motivo quedan igual en el historial y en Avisos.
export const MOTIVOS_DIFERENCIA = ['Error en un vuelto', 'Cobro sin registrar', 'Cobro registrado dos veces', 'Pago por transferencia anotado como efectivo', 'Retiro de efectivo sin registrar', 'Gasto sin registrar', 'Error del sistema', 'No sé el motivo'];
// Al recibir la caja: lo que suele explicar que no esté lo que dejó el turno anterior.
export const MOTIVOS_APERTURA = ['Retiro de efectivo sin registrar', 'Error en el conteo anterior', 'Faltante del turno anterior', 'Error del sistema', 'No sé el motivo'];

// Va enseguida del resultado del conteo: antes el motivo estaba al final del diálogo, después del
// sueldo y del resumen, y el operador no lo veía; el botón quedaba gris sin decir por qué.
// `ayuda`: en el cierre la diferencia ya está escrita en grande arriba; no se repite.
function MotivoDiferencia({ diferencia, value, onChange, disabled, id = 'cash-notes', titulo = 'Motivo de la diferencia', motivos = MOTIVOS_DIFERENCIA, ayuda }: { diferencia: number; value: string; onChange: (value: string) => void; disabled?: boolean; id?: string; titulo?: string; motivos?: string[]; ayuda?: string }) {
  const elegido = motivos.find(m => m === value.trim());
  return <div className="mt-3 space-y-2.5 rounded-2xl border border-gm-aviso/30 bg-gm-aviso/[0.05] p-3.5">
    <div>
      <Label htmlFor={id}>{titulo}</Label>
      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{ayuda ?? `${diferencia > 0 ? 'Faltan ' + money(diferencia) : 'Sobran ' + money(-diferencia)}: contá qué pasó. Queda en el historial y en Avisos.`}</p>
    </div>
    <div role="group" aria-label="Motivos rápidos" className="flex flex-wrap gap-2">
      {motivos.map(m => <button key={m} type="button" aria-pressed={elegido === m} disabled={disabled} onClick={() => onChange(elegido === m ? '' : m)}
        className={cn('min-h-10 rounded-full border px-3.5 py-1.5 text-left text-[13px] font-semibold leading-snug transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gm-yellow disabled:opacity-50', elegido === m ? 'border-gm-yellow bg-gm-yellow/10 text-gm-yellow' : 'border-gm-line-strong text-gm-texto-2 hover:bg-gm-surface-3/70')}>{m}</button>)}
    </div>
    {/* Sin `required` nativo: el navegador mostraba «Please fill out this field.» en inglés. Que
        falta el motivo lo dice el botón de confirmar, en rojo. */}
    <Textarea id={id} value={value} onChange={e => onChange(e.target.value)} disabled={disabled} aria-required placeholder="Ej.: di mal un vuelto de $500" className="min-h-20" />
  </div>;
}

// Los conteos son ciegos hasta tocar «Comparar»: antes la diferencia aparecía al escribir el primer
// dígito, y con cualquier número se averiguaba el esperado sin contar.
// Amarillo y a todo el ancho: con el estilo de borde muchos no lo veían y no sabían cómo seguir.
function BotonComparar({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return <div className="mt-3 space-y-1.5">
    <Button type="button" className="h-12 w-full gap-2 rounded-xl bg-gm-yellow text-[15px] font-bold text-gm-ink shadow-[0_8px_24px_-12px_hsl(var(--gm-yellow)/0.8)] hover:bg-gm-yellow/90" disabled={disabled} onClick={onClick}><Scale className="size-5" aria-hidden />{children}</Button>
    <p className="text-center text-xs text-muted-foreground">Tocalo para ver si coincide con el sistema.</p>
  </div>;
}

// Lo contado coincide con lo esperado: se dice claro, no solo con la píldora.
function Coincide({ esperado, texto = 'Lo que contaste es igual a lo que esperaba el sistema' }: { esperado: number; texto?: string }) {
  return <div role="status" className="mt-3 flex items-center gap-3 rounded-2xl border border-gm-ok/40 bg-gm-ok/[0.08] p-3.5">
    <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-gm-ok text-gm-ink"><Check className="size-5" strokeWidth={3} /></span>
    <div className="min-w-0"><p className="font-bold text-gm-ok">Coincide</p><p className="text-xs text-muted-foreground">{texto}: <span className="tabular-nums">{money(esperado)}</span>.</p></div>
  </div>;
}
