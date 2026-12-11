'use client';

import { useEffect, useState, useTransition } from 'react';
import { ParkingReceiptDelivery } from '@/components/parking-receipt-delivery';
import { useRouter } from 'next/navigation';
import { useMediaQuery } from '@/hooks/use-media-query';
import { Check, Landmark, ReceiptText, Trash2 } from 'lucide-react';
import {
  ActionDialog,
  ActionDialogBody,
  ActionDialogContent,
  ActionDialogFooter,
  ActionDialogHeader,
  ActionDialogPrimaryButton,
  ActionDialogSecondaryButton,
} from '@/components/ui/action-dialog';
import { PlateChip } from '@/components/plate-chip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { toast } from '@/lib/toast';
import { TicketRegistrationForDay } from '@/types/ticket-registration-for-day.type';
import { updateTicketRegistrationForDayStatusAction } from '@/actions/tickets/update-ticket-registration-for-day-status.action';
import { PaymentMethodChoices, MedioCobro } from './payment-method-choices';
import { CobroQrMercadoPago, PagoQrRecibido } from './cobro-qr-mercadopago';
import { CobroAliasPanel, PagoRecibido, soltarCobroAlias } from './cobro-alias';
import { CobroMercadoPago } from '@/types/mercadopago.type';
import { CobroAlias, DisponibilidadAlias, transferenciaManualPermitida } from '@/types/verificacion-alias.type';
import { cobroAliasDeEstadiaAction, disponibilidadAliasAction, iniciarCobroAliasAction } from '@/actions/mercadopago/verificacion-alias.action';
import { crearCobroMercadoPagoAction } from '@/actions/mercadopago/mercadopago.action';
import { EfectivoRecibido, faltaDelEfectivo } from './efectivo-recibido';
import { publicarUltimoCobro } from '@/lib/ultimo-cobro';
import { BotonMantener } from '@/components/ui/boton-mantener';
import { useCurrentRole } from '@/hooks/auth/use-current-role';
import { eliminarPaseAction } from '@/actions/tickets/corregir-pase.action';
import { estadiaLargaVencida, horaInicioEstadiaLarga, inicioEstadiaLarga, vencimientoEstadiaLarga } from '@/utils/estadia-larga';
import { CorregirPase } from './corregir-pase';


const ars = (n: number) =>
  new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(n);

const metodoLabel: Record<string, string> = { CASH: 'Efectivo', TRANSFER: 'Transferencia', MERCADOPAGO: 'MercadoPago' };

const ticketTimeTypeLabel: Record<string, string> = {
  DIA: 'Día/s',
  SEMANA: 'Semana/s',
  MES: 'Mes/es',
  SEMANA_Y_DIA: 'Semana/s y día/s',
  MES_Y_DIA: 'Mes/es y día/s',
};

const TZ = 'America/Argentina/Buenos_Aires';
// «YYYY-MM-DD» y «HH:mm» de un momento, en Argentina.
const fechaAR = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const horaAR = (d: Date) => new Intl.DateTimeFormat('es-AR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);

function formatDate(date: string | Date | null) {
  if (!date) return '—';
  const value = typeof date === 'string' ? date : date.toISOString().slice(0, 10);
  const [year, month, day] = value.slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
}

interface ActiveDayTicketDialogProps {
  deliveryEnabled?: boolean;
  registration: TicketRegistrationForDay | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ActiveDayTicketDialog({ registration: registrationProp, open, onOpenChange, deliveryEnabled = false }: ActiveDayTicketDialogProps) {
  // Lo corregido desde «Corregir» se ve enseguida, sin esperar que la lista se actualice. Solo los
  // datos que se corrigen: lo cobrado y la salida siguen viniendo de la lista.
  const [corregido, setCorregido] = useState<TicketRegistrationForDay | null>(null);
  const registration = corregido && registrationProp && corregido.id === registrationProp.id
    ? { ...registrationProp, vehiclePlateCustomer: corregido.vehiclePlateCustomer, vehicleType: corregido.vehicleType, price: corregido.price, description: corregido.description, desde: corregido.desde }
    : registrationProp;
  const rol = useCurrentRole()?.toUpperCase();
  const esAdmin = rol === 'ADMIN' || rol === 'SUPER_ADMIN';
  const [isPending, startTransition] = useTransition();
  const [medio, setMedio] = useState<MedioCobro | null>(null);
  // Con efectivo, «Calcular vuelto» (opcional): con cuánto paga. Si se indica, el servidor lo guarda
  // con el vuelto; si no, queda sin informar.
  const [recibido, setRecibido] = useState<number | null>(null);
  const [alias, setAlias] = useState<DisponibilidadAlias | null>(null);
  const [cobroQr, setCobroQr] = useState<CobroMercadoPago | null>(null);
  const [cobroAlias, setCobroAlias] = useState<CobroAlias | null>(null);
  // Transferencia o QR que dejó el abono pagado y retirado: confirmación que se cierra sola.
  const [pagoConSalida, setPagoConSalida] = useState<{ medio: 'ALIAS'; cobro: CobroAlias } | { medio: 'QR'; cobro: CobroMercadoPago } | null>(null);
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const [receiptKind, setReceiptKind] = useState<'ENTRY' | 'EXIT'>('EXIT');
  const router = useRouter();
  const escritorio = useMediaQuery('(min-width: 768px)');

  useEffect(() => {
    let vigente = true;
    if (!open) setCorregido(null);
    setMedio(null); setRecibido(null); setAlias(null); setCobroQr(null); setCobroAlias(null); setPagoConSalida(null);
    if (open && registration && !registration.paid && !registration.retired) {
      void disponibilidadAliasAction().then(r => { if (vigente) setAlias(r.datos ?? null); });
      void cobroAliasDeEstadiaAction(registration.id, 'ABONO').then(r => {
        if (!vigente || !r.datos) return;
        if (['ESPERANDO', 'REVISION'].includes(r.datos.estado)) setCobroAlias(r.datos);
        else if (r.datos.estado === 'CONFIRMADO' && r.datos.salidaRegistrada) setPagoConSalida({ medio: 'ALIAS', cobro: r.datos });
      });
    }
    return () => { vigente = false; };
  }, [open, registration?.id]);

  const pagado = !!registration?.paid || cobroQr?.estado === 'ACREDITADO' || !!pagoConSalida;
  const esperando = cobroQr?.estado === 'PENDIENTE' || !!cobroAlias;
  const terminar = () => {
    if (!registration) return;
    toast.success('Salida registrada exitosamente');
    if (deliveryEnabled) setReceiptId(registration.id);
    setReceiptKind('EXIT');
    onOpenChange(false);
    router.refresh();
  };
  const terminadoAlias = (cobro: CobroAlias) => {
    setCobroAlias(null);
    if (cobro.estado === 'CONFIRMADO' && cobro.salidaRegistrada) setPagoConSalida({ medio: 'ALIAS', cobro });
    else if (cobro.estado === 'PAGADO_OTRO_MEDIO') { onOpenChange(false); router.refresh(); }
  };
  // El QR pagado ya dejó el abono pagado y retirado; si no figura así, queda el tilde de pagado y
  // la salida se registra con el botón, como antes.
  const acreditadoQr = (cobro: CobroMercadoPago) => {
    if (cobro.salidaRegistrada) { setCobroQr(null); setPagoConSalida({ medio: 'QR', cobro }); }
    else setCobroQr(cobro);
  };

  const dueDate = registration ? vencimientoEstadiaLarga(registration) : null;
  const inicio = registration ? inicioEstadiaLarga(registration) : null;
  const horaInicio = registration ? horaInicioEstadiaLarga(registration) : null;
  // Un pase cargado por error: lo borra administración, solo sin cobrar (como una estadía por hora).
  const eliminar = async () => {
    if (!registration) return;
    const r = await eliminarPaseAction(registration.id);
    if (r.error) { toast.error(r.error); return; }
    toast.success('Estadía eliminada');
    onOpenChange(false);
    router.refresh();
  };
  // Vencida desde la hora exacta (estadiaLargaVencida). Los días se cuentan por fecha en Argentina:
  // la que venció esta mañana «venció hoy», no «hace 0 días».
  const isOverdue = !!registration && estadiaLargaVencida(registration);
  const overdueDays = dueDate && isOverdue
    ? Math.round((Date.parse(fechaAR(new Date())) - Date.parse(fechaAR(dueDate))) / (1000 * 60 * 60 * 24))
    : 0;
  const vencioCuando = !dueDate ? '' : overdueDays === 0 ? `Venció hoy a las ${horaAR(dueDate)}`
    : overdueDays === 1 ? `Venció ayer a las ${horaAR(dueDate)}`
    : `Venció hace ${overdueDays} días`;

  const duration =
    registration?.ticketTimeType === 'SEMANA_Y_DIA'
      ? `${registration.weeks ?? 0} semana/s y ${registration.days ?? 0} día/s`
      : registration?.ticketTimeType === 'MES_Y_DIA'
        ? `${registration.months ?? 0} mes/es y ${registration.days ?? 0} día/s`
        : registration?.ticketTimeType === 'SEMANA'
          ? `${registration.weeks ?? 0} semana/s`
          : registration?.ticketTimeType === 'MES'
            ? `${registration.months ?? 0} mes/es`
            : `${registration?.days ?? 0} día/s`;

  const faltaEfectivo = !pagado && medio === 'CASH' && registration ? faltaDelEfectivo(registration.price, recibido) : null;
  const handleRegisterExit = () => {
    if (!registration) return;
    if (!pagado && !medio) return;
    if (faltaEfectivo) return;
    startTransition(async () => {
      if (!pagado && medio === 'QR') {
        const r = await crearCobroMercadoPagoAction(registration.id, 'ABONO');
        if (r.error || !r.cobro) toast.error(r.error ?? 'No se pudo generar el QR.');
        else { setMedio(null); setCobroQr(r.cobro); }
      } else if (!pagado && medio === 'ALIAS') {
        const r = await iniciarCobroAliasAction(registration.id, 'ABONO');
        if (r.error || !r.datos) toast.error(r.error ?? 'No se pudo esperar la transferencia.');
        else {
          setMedio(null);
          if (['CONFIRMADO', 'PAGADO_OTRO_MEDIO'].includes(r.datos.estado)) terminadoAlias(r.datos);
          else setCobroAlias(r.datos);
        }
      } else {
        const efectivo = !pagado && medio === 'CASH';
        const result = await updateTicketRegistrationForDayStatusAction(registration.id, pagado
          ? { retired: true }
          : { paid: true, paymentMetodo: medio as 'CASH' | 'TRANSFER', retired: true, ...(efectivo && recibido !== null ? { efectivoRecibido: recibido } : {}) });
        if ('error' in result && result.error) {
          toast.error(result.error);
        } else {
          // El efectivo confirmado queda a la vista con el vuelto que guardó el servidor.
          if (efectivo && 'success' in result) publicarUltimoCobro({ tipo: 'PASE', registroId: registration.id, identificacion: registration.vehiclePlateCustomer || 'Sin patente',
            total: registration.price, efectivo: registration.price, medio: 'en efectivo', recibido: result.efectivoRecibido ?? null, vuelto: result.vuelto ?? null });
          terminar();
        }
      }
    });
  };

  return (
    <>
      <ActionDialog open={open} onOpenChange={next => {
        if (!next && pagoConSalida) { terminar(); return; }
        if (!next) soltarCobroAlias(cobroAlias, () => router.refresh());
        onOpenChange(next);
      }}>
        <ActionDialogContent className="md:max-w-[920px]">
          <ActionDialogHeader
            title={registration?.retired ? 'Detalle de estadía' : 'Estadía activa'}
            description={`Ticket por ${registration ? ticketTimeTypeLabel[registration.ticketTimeType] : '—'}`}
          />
          {registration && <>
            <ActionDialogBody className="md:grid md:grid-cols-[300px_minmax(0,1fr)] md:items-start md:gap-6">
              <section aria-label="Resumen de la estadía" className="shrink-0 rounded-[18px] border border-border bg-gm-surface-2 p-3.5 short:p-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {registration.vehiclePlateCustomer ? <PlateChip plate={registration.vehiclePlateCustomer} /> : <span className="gm-mono text-base font-semibold">Sin patente</span>}
                  <Badge variant={pagado ? 'green' : 'blue'}>{pagado ? 'Pagado' : 'Pendiente de pago'}</Badge>
                </div>
                <div className="my-3 h-px bg-border short:my-2.5" />
                <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground">{pagado ? 'Importe de la estadía' : 'Falta cobrar'}</p>
                <p className="gm-mono mt-1 text-[38px] font-bold leading-none tracking-tight short:text-[32px]">{ars(registration.price)}</p>
                <p className="mt-2 text-[13px] text-muted-foreground">{duration} · {registration.vehicleType === 'CAMIONETA' ? 'Camioneta' : 'Automóvil'}</p>
                {inicio && <p className="mt-1 text-[13px] text-muted-foreground">Desde <span className="gm-mono font-semibold text-foreground">{formatDate(fechaAR(inicio)).slice(0, 5)} · {horaInicio}</span></p>}
                {registration.paid && registration.paymentMetodo && <p className="mt-1 text-xs text-muted-foreground">Pagó con {metodoLabel[registration.paymentMetodo]}</p>}
                {!registration.retired && !esperando && !pagoConSalida && (
                  <div className="mt-1 flex flex-wrap items-center justify-end gap-x-1 [&:has(>[data-abierto])>:not([data-abierto])]:hidden">
                    <CorregirPase key={registration.id} pase={registration} onCorregido={(p) => { setCorregido(p); toast.success('Estadía corregida'); router.refresh(); }} />
                    {esAdmin && !registration.paid && (
                      <span title="Mantené apretado para eliminar la estadía" className="inline-flex shrink-0">
                        <BotonMantener size="sm" holdTime={1200} icono={<Trash2 className="size-3.5" aria-hidden />}
                          hecho={<span className="inline-flex items-center gap-1.5"><Check className="size-3.5" aria-hidden />Borrada</span>}
                          onHold={() => void eliminar()} className="text-[13px]">
                          Mantené para borrar<span className="sr-only"> la estadía de {registration.vehiclePlateCustomer || 'este vehículo'}</span>
                        </BotonMantener>
                      </span>
                    )}
                  </div>
                )}
              </section>

              <div className="flex min-w-0 flex-col gap-4 short:gap-3">
                {pagoConSalida ? (pagoConSalida.medio === 'QR' ? <PagoQrRecibido cobro={pagoConSalida.cobro} onCerrar={terminar} /> : <PagoRecibido cobro={pagoConSalida.cobro} onCerrar={terminar} />) : cobroAlias ? <CobroAliasPanel key={cobroAlias.id} cobro={cobroAlias} onTerminado={terminadoAlias} onCancelado={() => setCobroAlias(null)} /> : cobroQr ? <CobroQrMercadoPago cobro={cobroQr} onAcreditado={acreditadoQr} onCancelar={() => setCobroQr(null)} /> : !pagado && !registration.retired ? <fieldset className="min-w-0 space-y-2">
                  <legend className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">¿Cómo paga?</legend>
                  <PaymentMethodChoices value={medio} onChange={(m) => { setMedio(m); setRecibido(null); }} disabled={isPending} aliasDisponible={!!alias?.disponible} transferenciaManual={transferenciaManualPermitida(alias)} />
                  {medio === 'TRANSFER' && <p className="text-xs text-muted-foreground">Confirmá solo si ya viste la transferencia acreditada en la cuenta.</p>}
                  {medio === 'CASH' && <EfectivoRecibido className="mt-2" aplicado={registration.price} recibido={recibido} onChange={setRecibido} disabled={isPending} />}
                </fieldset> : null}
                <details open={pagado || registration.retired || escritorio ? true : undefined} className="group">
                  <summary className="cursor-pointer py-1 text-xs text-muted-foreground group-open:mb-2">Datos de la estadía</summary>
                <section aria-label="Datos de la estadía" className="rounded-[18px] border border-border bg-gm-surface-2 p-3.5 short:p-3">
                  <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground">Cliente</p>
                  <p className="mt-1 text-[14px] font-medium">{[registration.firstNameCustomer, registration.lastNameCustomer].filter(Boolean).join(' ') || 'Sin nombre cargado'}</p>
                  <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-border pt-3 text-xs">
                    <div className="min-w-0"><dt className="text-muted-foreground">Desde</dt><dd className="gm-mono mt-1 text-[14px] font-semibold">{formatDate(inicio ? fechaAR(inicio) : registration.dateNow)}{horaInicio && <span className="text-muted-foreground"> · {horaInicio}</span>}</dd></div>
                    <div className="min-w-0"><dt className="text-muted-foreground">Vence (estimado)</dt><dd className={`gm-mono mt-1 text-[14px] font-semibold ${isOverdue ? 'text-destructive' : 'text-foreground'}`}>{formatDate(dueDate ? fechaAR(dueDate) : null)}{dueDate && <span className={isOverdue ? '' : 'text-muted-foreground'}> · {horaAR(dueDate)}</span>}</dd></div>
                  </dl>
                  {registration.createdAt && registration.desde && <p className="mt-2 text-[12px] text-muted-foreground">Se cargó el {formatDate(fechaAR(new Date(registration.createdAt)))} a las {horaAR(new Date(registration.createdAt))}{registration.entryOperatorName ? ` · ${registration.entryOperatorName}` : ''}</p>}
                  {isOverdue && <p className="mt-3 rounded-xl border border-destructive/25 bg-destructive/10 p-2.5 text-xs leading-relaxed text-destructive">{vencioCuando}. No se agrega recargo automático. Cualquier adicional se acuerda y registra aparte.</p>}
                  {registration.description && <details className="mt-3 text-xs text-muted-foreground"><summary className="cursor-pointer py-1 hover:text-foreground">Detalle del ticket</summary><p className="mt-1 break-words leading-relaxed">{registration.description}</p></details>}
                </section>
                </details>

                {registration.paid && registration.boxList && <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5"><Landmark className="size-3.5" aria-hidden />Caja #{registration.boxList.boxNumber}</span>
                  <span className="gm-mono">{formatDate(registration.boxList.date ?? registration.dateNow)}</span>
                </div>}

                {deliveryEnabled && <section aria-label="Comprobantes del ticket" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-1">
                  <span className="mr-auto inline-flex items-center gap-1.5 text-xs text-muted-foreground"><ReceiptText className="size-3.5" aria-hidden />Comprobantes</span>
                  <Button variant="ghost" size="sm" className="min-h-11 px-2 text-xs text-gm-yellow" onClick={() => { setReceiptKind('ENTRY'); setReceiptId(registration.id); onOpenChange(false); }}>Ver entrada</Button>
                  {registration.retired && <Button variant="ghost" size="sm" className="min-h-11 px-2 text-xs text-gm-yellow" onClick={() => { setReceiptKind('EXIT'); setReceiptId(registration.id); onOpenChange(false); }}>Ver salida</Button>}
                </section>}
              </div>
            </ActionDialogBody>
            <ActionDialogFooter>
              {registration.retired ? <>
                <p className="mr-auto text-center text-sm text-muted-foreground">Salida ya registrada.</p>
                <ActionDialogSecondaryButton onClick={() => onOpenChange(false)}>Cerrar</ActionDialogSecondaryButton>
              </> : !esperando && !pagoConSalida ? <ActionDialogPrimaryButton disabled={isPending || (!pagado && !medio) || !!faltaEfectivo} onClick={handleRegisterExit} detail={`${registration.vehiclePlateCustomer || 'Sin patente'} · ${pagado ? 'Ya pagado' : ars(registration.price)}`} falta={isPending ? undefined : faltaEfectivo}>
                {isPending ? 'Procesando…' : pagado ? 'Registrar salida' : medio === 'QR' ? 'Generar QR' : medio === 'ALIAS' ? 'Esperar transferencia' : medio ? 'Cobrar y registrar salida' : 'Elegí cómo paga'}
              </ActionDialogPrimaryButton> : null}
            </ActionDialogFooter>
          </>}
        </ActionDialogContent>
      </ActionDialog>

      {deliveryEnabled && <ParkingReceiptDelivery registrationId={receiptId} kind={receiptKind} showDisabledMessage onDismiss={() => setReceiptId(null)} />}
    </>
  );
}
