/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { writeFileSync } from 'node:fs';
import { CloseTicketPanel } from './close-ticket-panel';
import { consultarSalidaAction, getCloseSummaryAction } from '@/actions/tickets/get-close-summary.action';
import { toast } from '@/lib/toast';
import { discountRegistrationAction } from '@/actions/tickets/discount-registration.action';
import { closeRegistrationAction } from '@/actions/tickets/close-registration.action';
import { searchActiveRegistrationsAction } from '@/actions/tickets/search-active-registrations.action';
import { marcarOrigenSalidaAction } from '@/actions/tickets/origen-salida.action';
import { pagoParcialEfectivoAction } from '@/actions/tickets/pago-parcial.action';
import { crearCobroMercadoPagoAction } from '@/actions/mercadopago/mercadopago.action';
import { getCashContextAction } from '@/actions/turnos/cash-context.action';
import type { CloseSummary } from '@/services/tickets.service';
import type { TicketRegistration } from '@/types/ticket-registration.type';
// useTenant vive junto a la acción de contexto (next-auth): se simula con una playa con cobro.
const mockTenant = { cobroHabilitado: true, shiftsEnabled: false, playaId: 'playa-1' };
jest.mock('@/components/tenant-provider', () => ({ useTenant: () => mockTenant }));
jest.mock('@/actions/turnos/cash-context.action', () => ({ getCashContextAction: jest.fn() }));
jest.mock('./turno-bar', () => ({ TurnoBar: () => <button type="button">Abrir mi turno</button> }));
const mockRol = { actual: 'USER' as string | undefined };
jest.mock('@/hooks/auth/use-current-role', () => ({ useCurrentRole: () => mockRol.actual }));
jest.mock('@/components/parking-receipt-delivery', () => ({ ParkingReceiptDelivery: () => null }));
jest.mock('@/actions/tickets/search-active-registrations.action', () => ({ searchActiveRegistrationsAction: jest.fn() }));
jest.mock('@/actions/tickets/get-close-summary.action', () => ({ getCloseSummaryAction: jest.fn(), consultarSalidaAction: jest.fn() }));
jest.mock('@/actions/tickets/discount-registration.action', () => ({ discountRegistrationAction: jest.fn() }));
jest.mock('@/actions/tickets/corregir-entrada.action', () => ({ corregirEntradaAction: jest.fn() }));
jest.mock('@/actions/tickets/corregir-datos.action', () => ({ corregirDatosEstadiaAction: jest.fn() }));
jest.mock('@/actions/tickets/vehicle-types.action', () => {
  // La interfaz usa cargarTiposDeVehiculoAction ({ tipos } o { error, fallo }); se arma sobre el mock de siempre.
  const getVehicleTypesAction = jest.fn().mockResolvedValue([]);
  return { getVehicleTypesAction, cargarTiposDeVehiculoAction: () => getVehicleTypesAction().then((tipos: unknown) => ({ tipos }), () => ({ error: 'No pudimos cargar los tipos de vehículo.', fallo: { categoria: 'servidor', transitorio: true, reintentarEnMs: null } })) };
});
jest.mock('@/actions/tickets/close-registration.action', () => ({ closeRegistrationAction: jest.fn() }));
jest.mock('@/actions/tickets/registrar-salida-gratuita.action', () => ({ registrarSalidaGratuitaAction: jest.fn() }));
jest.mock('@/actions/tickets/origen-salida.action', () => ({ marcarOrigenSalidaAction: jest.fn() }));
jest.mock('@/actions/mercadopago/mercadopago.action', () => ({ crearCobroMercadoPagoAction: jest.fn() }));
jest.mock('@/actions/tickets/pago-parcial.action', () => ({ pagoParcialEfectivoAction: jest.fn() }));
jest.mock('@/actions/tickets/salida-anterior.action', () => ({ registrarSalidaAnteriorAction: jest.fn() }));
jest.mock('@/actions/mercadopago/verificacion-alias.action', () => ({ disponibilidadAliasAction: async () => ({ datos: null }), cobroAliasDeEstadiaAction: async () => ({ cobro: null }), iniciarCobroAliasAction: jest.fn() }));
jest.mock('./cobro-qr-mercadopago', () => ({ CobroQrMercadoPago: () => null }));
jest.mock('./cobro-alias', () => ({ CobroAliasPanel: () => null, soltarCobroAlias: jest.fn() }));
jest.mock('./eliminar-estadia', () => ({ EliminarEstadia: () => null }));
jest.mock('@/actions/tickets/corregir-pase.action', () => ({ pasarAPaseAction: jest.fn() }));
jest.mock('@/actions/tickets/precios-pases.action', () => ({ preciosPasesAction: jest.fn().mockResolvedValue([]) }));
jest.mock('./plate-camera-scan-button', () => ({ PlateCameraScanButton: ({ onRecognized }: { onRecognized: (plate: string) => void }) => <button type="button" onClick={() => onRecognized('SO128AA')}>Escanear patente</button> }));
jest.mock('@/lib/toast', () => ({ toast: { success: jest.fn(), error: jest.fn(), warning: jest.fn() } }));
const summary = (price = 1000, collected = 0) => ({ registration: { id: 'reg', vehicleType: 'AUTO', entryMode: 'PLATE', licensePlateOriginal: 'AB123CD', entryDay: '2026-10-10', entryTime: '10:00:00' }, elapsedMinutes: 30, previewBracket: { price }, saldoACobrar: price - collected, cambioARetornar: 0, totalCollectedSoFar: collected, pricingDayTypeBasis: 'ENTRY' } as CloseSummary);
beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  mockTenant.shiftsEnabled = false;
  mockRol.actual = 'USER';
  jest.mocked(getCloseSummaryAction).mockResolvedValue(summary());
  jest.mocked(closeRegistrationAction).mockResolvedValue({ success: 'OK', registrationId: 'reg', cobroEfectivo: null });
});
const ultimoCobro = () => JSON.parse(sessionStorage.getItem('ultimo-cobro:playa-1') ?? 'null');
async function openDiscount() {
  render(<CloseTicketPanel open initialRegistrationId="reg" onOpenChange={jest.fn()} />);
  const button = await screen.findByRole('button', { name: 'Descuento' });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  expect(screen.queryByText(/Cortesía/)).not.toBeInTheDocument();
  fireEvent.change(await screen.findByLabelText('Motivo del descuento'), { target: { value: 'Cliente frecuente' } });
}
test('operador sin turno con turnos activos: no ve medios ni puede registrar la salida hasta abrirlo', async () => {
  mockTenant.shiftsEnabled = true;
  jest.mocked(getCashContextAction).mockResolvedValue({ context: { active: null, pending: null, efectivoDisponible: 0, openTurnos: [] } });
  render(<CloseTicketPanel open initialRegistrationId="reg" onOpenChange={jest.fn()} />);
  expect(await screen.findByText('No tenés un turno abierto')).toBeInTheDocument();
  expect(screen.getByText('Abrí tu turno para registrar salidas y cobros.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Abrir mi turno' })).toBeInTheDocument();
  // Ningún medio de pago, descuento ni «Se fue antes»; el botón principal queda deshabilitado.
  expect(screen.queryByRole('button', { name: /^Efectivo Contalo/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Descuento' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Se fue antes/ })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Cobrar y registrar salida/ })).toBeDisabled();
  expect(closeRegistrationAction).not.toHaveBeenCalled();
  // TurnoBar avisa con este evento al abrir el turno: vuelven los medios.
  jest.mocked(getCashContextAction).mockResolvedValue({ context: { active: { id: 't' } as never, pending: null, efectivoDisponible: 0, openTurnos: [] } });
  window.dispatchEvent(new Event('parking-shift-changed'));
  await waitFor(() => expect(screen.queryByText('No tenés un turno abierto')).not.toBeInTheDocument());
  expect(await screen.findByRole('button', { name: /^Efectivo Contalo/ })).toBeInTheDocument();
});
test.each(['ADMIN', 'SUPER_ADMIN'])('%s sin turno ve el aviso pero puede registrar la salida', async (rol) => {
  mockTenant.shiftsEnabled = true;
  mockRol.actual = rol;
  jest.mocked(getCashContextAction).mockResolvedValue({ context: { active: null, pending: null, efectivoDisponible: 0, openTurnos: [] } });
  render(<CloseTicketPanel open initialRegistrationId="reg" onOpenChange={jest.fn()} />);
  expect(await screen.findByText(/Como administrador podés registrar la salida sin turno/)).toBeInTheDocument();
  const transferencia = await screen.findByRole('button', { name: /^Transferencia/ });
  await waitFor(() => expect(transferencia).toBeEnabled());
  fireEvent.click(transferencia);
  fireEvent.click(screen.getByRole('button', { name: /Cobrar y registrar salida/ }));
  await waitFor(() => expect(closeRegistrationAction).toHaveBeenCalledWith('reg', expect.objectContaining({ closeType: 'PAYMENT', metodo: 'TRANSFER' })));
});
test('sin saldo explica por qué no hay nada para cobrar', async () => {
  jest.mocked(getCloseSummaryAction).mockResolvedValue({ ...summary(0), elapsedMinutes: 0 });
  render(<CloseTicketPanel open initialRegistrationId="reg" onOpenChange={jest.fn()} />);
  expect(await screen.findByText('No hay nada para cobrar')).toBeInTheDocument();
  expect(screen.getByText(/entró hace instantes/)).toBeInTheDocument();
});
test('sin turnos activos no consulta la caja ni avisa', async () => {
  render(<CloseTicketPanel open initialRegistrationId="reg" onOpenChange={jest.fn()} />);
  await screen.findByRole('button', { name: /^Efectivo Contalo/ });
  expect(getCashContextAction).not.toHaveBeenCalled();
  expect(screen.queryByText('No tenés un turno abierto')).not.toBeInTheDocument();
});
test('el cálculo se despliega sin ocultar los medios de pago', async () => {
  const datos = summary();
  datos.previewBracket.breakdown = [];
  jest.mocked(getCloseSummaryAction).mockResolvedValue(datos);
  render(<CloseTicketPanel open initialRegistrationId="reg" onOpenChange={jest.fn()} />);
  const detalle = await screen.findByRole('button', { name: /Ver cálculo/ });
  await waitFor(() => expect(screen.getByRole('button', { name: /^Efectivo Contalo/ })).toBeEnabled());
  expect(detalle).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByText(/Se usa el precio de la hora/)).not.toBeInTheDocument();
  if (process.env.TURNOS_VISUAL_QA) writeFileSync('../estacionamiento-back-demo/.tmp/cobro-mobile-inicial.html', document.body.innerHTML);
  fireEvent.click(detalle);
  expect(detalle).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText(/Se usa el precio de la hora/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Efectivo Contalo/ })).toBeVisible();
  fireEvent.click(detalle);
  expect(screen.queryByText(/Se usa el precio de la hora/)).not.toBeInTheDocument();
});
test('descuento parcial: exige un importe válido y cobra el resto con el medio elegido', async () => {
  jest.mocked(discountRegistrationAction).mockResolvedValue({ summary: summary(700) });
  await openDiscount();
  const amount = screen.getByLabelText('Importe del descuento');
  fireEvent.change(amount, { target: { value: '1001' } });
  expect(screen.getByRole('button', { name: /Aplicar descuento/ })).toBeDisabled();
  fireEvent.change(amount, { target: { value: '300' } });
  if (process.env.TURNOS_VISUAL_QA) writeFileSync('../estacionamiento-back-demo/.tmp/salida-descuento.html', document.body.innerHTML);
  fireEvent.click(screen.getByRole('button', { name: /Aplicar descuento/ }));
  await waitFor(() => expect(discountRegistrationAction).toHaveBeenCalledWith('reg', { monto: 300, total: true, motivo: 'Cliente frecuente', expectedPrice: 1000, expectedCollected: 0 }));
  const cash = await screen.findByRole('button', { name: /^Efectivo Contalo/ });
  await waitFor(() => expect(cash).toBeEnabled());
  fireEvent.click(cash);
  fireEvent.click(screen.getByRole('button', { name: /Cobrar y registrar salida/ }));
  await waitFor(() => expect(closeRegistrationAction).toHaveBeenCalledWith('reg', expect.objectContaining({ closeType: 'PAYMENT', metodo: 'CASH', expectedPrice: 700 })));
});

test('efectivo sin calcular el vuelto: se confirma directo y queda sin informar, sin asumir que pagó justo', async () => {
  jest.mocked(closeRegistrationAction).mockResolvedValue({ success: 'OK', registrationId: 'reg', cobroEfectivo: { importe: 1000, efectivoRecibido: null, vuelto: null } });
  const onOpenChange = jest.fn();
  render(<CloseTicketPanel open initialRegistrationId="reg" onOpenChange={onOpenChange} />);
  const cash = await screen.findByRole('button', { name: /^Efectivo Contalo/ });
  await waitFor(() => expect(cash).toBeEnabled());
  fireEvent.click(cash);
  // Nada elegido y nada que falte: «Calcular vuelto» es una ayuda, cerrada.
  expect(screen.queryByRole('button', { name: 'Justo' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Calcular vuelto/ })).toBeInTheDocument();
  const cobrar = screen.getByRole('button', { name: /Cobrar y registrar salida/ });
  expect(cobrar).toBeEnabled();
  expect(cobrar).not.toHaveTextContent(/vuelto/);
  fireEvent.click(cobrar);
  await waitFor(() => expect(closeRegistrationAction).toHaveBeenCalled());
  expect(jest.mocked(closeRegistrationAction).mock.calls[0][1]).toEqual(expect.objectContaining({ closeType: 'PAYMENT', metodo: 'CASH', efectivoRecibido: undefined }));
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  // La franja del último cobro aparece igual, sin recibido ni vuelto.
  expect(ultimoCobro()).toEqual(expect.objectContaining({ total: 1000, efectivo: 1000, recibido: null, vuelto: null }));
});

test('efectivo con «Calcular vuelto»: lo que no alcanza frena y el vuelto confirmado queda a la vista', async () => {
  jest.mocked(closeRegistrationAction).mockResolvedValue({ success: 'OK', registrationId: 'reg', cobroEfectivo: { importe: 1000, efectivoRecibido: 2000, vuelto: 1000 } });
  const onOpenChange = jest.fn();
  render(<CloseTicketPanel open initialRegistrationId="reg" onOpenChange={onOpenChange} />);
  const cash = await screen.findByRole('button', { name: /^Efectivo Contalo/ });
  await waitFor(() => expect(cash).toBeEnabled());
  fireEvent.click(cash);
  const cobrar = screen.getByRole('button', { name: /Cobrar y registrar salida/ });
  fireEvent.click(screen.getByRole('button', { name: /^Calcular vuelto/ }));
  // Abrirla no obliga a nada: sin indicar con cuánto paga se puede cobrar igual.
  expect(cobrar).toBeEnabled();
  // Entrega menos: no se puede cobrar todo en efectivo.
  fireEvent.click(screen.getByRole('button', { name: 'Otro' }));
  fireEvent.change(screen.getByLabelText('Importe que entrega'), { target: { value: '600' } });
  expect(screen.getByRole('alert')).toHaveTextContent('Le falta entregar');
  expect(cobrar).toBeDisabled();
  expect(cobrar).toHaveTextContent('Le falta entregar');
  fireEvent.change(screen.getByLabelText('Importe que entrega'), { target: { value: '2000' } });
  expect(screen.getByRole('status')).toHaveTextContent(/Vuelto\s*\$\s?1\.000/);
  expect(cobrar).toBeEnabled();
  fireEvent.click(cobrar);
  await waitFor(() => expect(closeRegistrationAction).toHaveBeenCalledWith('reg', expect.objectContaining({ metodo: 'CASH', efectivoRecibido: 2000 })));
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  // El último cobro: lo que confirmó el servidor, no la cuenta de la pantalla.
  expect(ultimoCobro()).toEqual(expect.objectContaining({ tipo: 'ESTADIA', registroId: 'reg', identificacion: 'AB123CD', total: 1000, efectivo: 1000, recibido: 2000, vuelto: 1000, medio: 'en efectivo' }));
});

test('efectivo que no alcanza: se pasa al pago mixto con lo entregado, sin descontar la diferencia', async () => {
  render(<CloseTicketPanel open initialRegistrationId="reg" onOpenChange={jest.fn()} />);
  const cash = await screen.findByRole('button', { name: /^Efectivo Contalo/ });
  await waitFor(() => expect(cash).toBeEnabled());
  fireEvent.click(cash);
  fireEvent.click(screen.getByRole('button', { name: /^Calcular vuelto/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Otro' }));
  fireEvent.change(screen.getByLabelText('Importe que entrega'), { target: { value: '700' } });
  fireEvent.click(screen.getByRole('button', { name: /700 en efectivo y \$\s?300 con otro medio/ }));
  expect(screen.getByRole('button', { name: /Efectivo y otro medio/ })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByLabelText('En efectivo')).toHaveValue(700);
  expect(screen.getByText('El resto').parentElement).toHaveTextContent(/300$/);
  fireEvent.click(screen.getByRole('button', { name: /Cobrar y registrar salida/ }));
  await waitFor(() => expect(closeRegistrationAction).toHaveBeenCalledWith('reg', expect.objectContaining({
    pagos: [{ metodo: 'CASH', importe: 700 }, { metodo: 'TRANSFER', importe: 300 }], efectivoRecibido: 700,
  })));
});
test('todo el saldo respeta el anticipo y después permite confirmar la salida sin cobro', async () => {
  jest.mocked(getCloseSummaryAction).mockResolvedValue(summary(1000, 400));
  jest.mocked(discountRegistrationAction).mockResolvedValue({ summary: summary(400, 400) });
  await openDiscount();
  fireEvent.click(screen.getByRole('button', { name: 'Todo el saldo' }));
  expect(screen.queryByLabelText('Importe del descuento')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Aplicar descuento/ }));
  await waitFor(() => expect(discountRegistrationAction).toHaveBeenCalledWith('reg', expect.objectContaining({ monto: 600, expectedCollected: 400 })));
  fireEvent.click(await screen.findByRole('button', { name: /Registrar salida/ }));
  await waitFor(() => expect(closeRegistrationAction).toHaveBeenCalledWith('reg', expect.objectContaining({ closeType: 'NO_CHARGE', expectedPrice: 400, expectedCollected: 400 })));
});

test('sin buscar: primero los de más de 4 h sin confirmar; «Sigue» los pasa a la lista común', async () => {
  const estadia = (id: string, plate: string, entryTime: string, entryDay: string) => ({ id, vehicleType: 'AUTO', entryMode: 'PLATE', licensePlateOriginal: plate, entryDay, entryTime } as unknown as TicketRegistration);
  // Entró hace 10 minutos, con fecha y hora del mismo instante (también cerca de la medianoche).
  const entrada = new Date(Date.now() - 10 * 60_000);
  const dia = entrada.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
  const hora = entrada.toLocaleTimeString('en-GB', { timeZone: 'America/Argentina/Buenos_Aires', hour12: false });
  jest.mocked(searchActiveRegistrationsAction).mockResolvedValue([estadia('vieja', 'AE567YU', '10:00:00', '2026-10-10'), estadia('nueva', 'CD453RT', hora, dia)]);
  render(<CloseTicketPanel open onOpenChange={jest.fn()} />);
  expect(await screen.findByText('Sin confirmar · más de 4 h · 1')).toBeInTheDocument();
  expect(screen.getByText('Los demás · 1')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'AE567YU sigue en la playa' }));
  expect(screen.queryByText(/Sin confirmar/)).not.toBeInTheDocument();
  expect(screen.getByText('Adentro ahora · 2')).toBeInTheDocument();
});

test('buscar escaneando: además de las que coinciden muestra las patentes parecidas para cobrarlas', async () => {
  const estadia = (id: string, plate: string, parecida?: boolean) => ({ id, vehicleType: 'AUTO', entryMode: 'PLATE', licensePlateOriginal: plate, entryDay: '2026-10-10', entryTime: '10:00:00', parecida } as unknown as TicketRegistration);
  jest.mocked(searchActiveRegistrationsAction).mockImplementation(async (q: string) => (q ? [estadia('par', 'SO123AA', true)] : [estadia('otra', 'ZZ999ZZ')]));
  const onSalidaSinEntrada = jest.fn();
  render(<CloseTicketPanel open onOpenChange={jest.fn()} onSalidaSinEntrada={onSalidaSinEntrada} />);
  // Entró hace días: sin buscar, aparece primero entre los que nadie confirmó.
  expect(await screen.findByText('Sin confirmar · más de 4 h · 1')).toBeInTheDocument();
  // Como en Registrar entrada, lo escrito queda en mayúsculas.
  fireEvent.change(screen.getByRole('textbox', { name: 'Buscar vehículo' }), { target: { value: 'so1' } });
  expect(screen.getByRole('textbox', { name: 'Buscar vehículo' })).toHaveValue('SO1');
  expect(searchActiveRegistrationsAction).toHaveBeenLastCalledWith('SO1');
  fireEvent.click(screen.getByRole('button', { name: 'Escanear patente' }));
  // La parecida es un aviso: revisá si se escribió bien o si la entrada se cargó mal.
  expect(await screen.findByText('Hay una patente parecida')).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Buscar vehículo' })).toHaveValue('SO128AA');
  expect(screen.queryByText(/No encontramos ese vehículo/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Está bien escrita y no entró registrada/ }));
  // Con una sola parecida, viaja para poder borrarla si estaba mal cargada.
  // `true`: la patente la leyó el escáner (métricas de la plataforma).
  expect(onSalidaSinEntrada).toHaveBeenCalledWith('SO128AA', { id: 'par', patente: 'SO123AA' }, true);
  fireEvent.click(screen.getByRole('button', { name: /SO123AA|SO 123 AA/ }));
  await waitFor(() => expect(getCloseSummaryAction).toHaveBeenCalledWith('par'));
  // Cobrar la parecida de lo que leyó el escáner es corregir la lectura.
  expect(marcarOrigenSalidaAction).toHaveBeenCalledWith('par', 'CORREGIDA');
  // Elegirla abre «Corregir» con la patente escrita, para confirmarla antes de cobrar.
  expect(await screen.findByLabelText('Patente')).toHaveValue('SO128AA');
  expect(screen.getByRole('button', { name: 'Corregir' })).toBeEnabled();
});

test('anota cómo se abrió el cobro: el que lo abre lo indica; si no, es a mano', async () => {
  const { unmount } = render(<CloseTicketPanel open initialRegistrationId="reg" origen="TARJETA" onOpenChange={jest.fn()} />);
  await waitFor(() => expect(marcarOrigenSalidaAction).toHaveBeenCalledWith('reg', 'TARJETA'));
  unmount();
  jest.mocked(marcarOrigenSalidaAction).mockClear();
  render(<CloseTicketPanel open initialRegistrationId="reg" onOpenChange={jest.fn()} />);
  await waitFor(() => expect(marcarOrigenSalidaAction).toHaveBeenCalledWith('reg', 'MANUAL'));
});

test('efectivo y transferencia: se escribe el efectivo, el resto va por transferencia y se mandan las dos partes', async () => {
  render(<CloseTicketPanel open initialRegistrationId="reg" onOpenChange={jest.fn()} />);
  const hibrido = await screen.findByRole('button', { name: /Efectivo y otro medio/ });
  await waitFor(() => expect(hibrido).toBeEnabled());
  fireEvent.click(hibrido);
  const cobrar = screen.getByRole('button', { name: /Cobrar y registrar salida/ });
  expect(cobrar).toBeDisabled();
  const efectivo = screen.getByLabelText('En efectivo');
  fireEvent.change(efectivo, { target: { value: '1000' } });
  expect(screen.getByRole('alert')).toHaveTextContent('El efectivo cubre todo');
  expect(cobrar).toBeDisabled();
  fireEvent.change(efectivo, { target: { value: '400' } });
  if (process.env.TURNOS_VISUAL_QA) writeFileSync('../estacionamiento-back-demo/.tmp/cobro-mobile-mixto.html', document.body.innerHTML);
  expect(screen.getByText('El resto').parentElement).toHaveTextContent(/600$/);
  // Sin alias habilitado, el resto se elige entre transferencia (por defecto) y QR.
  expect(screen.getByRole('button', { name: 'Transferencia' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('button', { name: 'Al alias' })).not.toBeInTheDocument();
  // Ya se puede cobrar; si se calcula el vuelto, es contra los $ 400, no contra el total.
  expect(cobrar).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: /^Calcular vuelto/ }));
  fireEvent.click(screen.getByRole('button', { name: '1.000' }));
  expect(screen.getByRole('status')).toHaveTextContent(/Vuelto\s*\$\s?600/);
  expect(cobrar).toBeEnabled();
  fireEvent.click(cobrar);
  await waitFor(() => expect(closeRegistrationAction).toHaveBeenCalledWith('reg', expect.objectContaining({
    closeType: 'PAYMENT', metodo: undefined, expectedPrice: 1000,
    pagos: [{ metodo: 'CASH', importe: 400 }, { metodo: 'TRANSFER', importe: 600 }], efectivoRecibido: 1000,
  })));
  expect(pagoParcialEfectivoAction).not.toHaveBeenCalled();
});

test('efectivo y QR: primero se cobra el efectivo sin la salida y después el QR pide el resto', async () => {
  jest.mocked(pagoParcialEfectivoAction).mockResolvedValue({ summary: summary(1000, 400), cobroEfectivo: { importe: 400, efectivoRecibido: 400, vuelto: 0 } });
  jest.mocked(crearCobroMercadoPagoAction).mockResolvedValue({ cobro: { id: 'qr', estado: 'PENDIENTE', monto: 600 } } as unknown as Awaited<ReturnType<typeof crearCobroMercadoPagoAction>>);
  render(<CloseTicketPanel open initialRegistrationId="reg" onOpenChange={jest.fn()} />);
  const hibrido = await screen.findByRole('button', { name: /Efectivo y otro medio/ });
  await waitFor(() => expect(hibrido).toBeEnabled());
  fireEvent.click(hibrido);
  fireEvent.change(screen.getByLabelText('En efectivo'), { target: { value: '400' } });
  fireEvent.click(screen.getByRole('button', { name: 'QR' }));
  fireEvent.click(screen.getByRole('button', { name: /Cobrar efectivo y mostrar el QR/ }));
  await waitFor(() => expect(crearCobroMercadoPagoAction).toHaveBeenCalledWith('reg'));
  // Sin calcular el vuelto, lo recibido va sin informar.
  expect(pagoParcialEfectivoAction).toHaveBeenCalledWith('reg', { importe: 400, expectedPrice: 1000, expectedCollected: 0, efectivoRecibido: undefined });
  // La parte en efectivo ya quedó cobrada: su vuelto queda a la vista aunque el resto se pague después.
  expect(ultimoCobro()).toEqual(expect.objectContaining({ total: 400, efectivo: 400, recibido: 400, vuelto: 0, medio: 'en efectivo · resto por QR' }));
  expect(jest.mocked(pagoParcialEfectivoAction).mock.invocationCallOrder[0]).toBeLessThan(jest.mocked(crearCobroMercadoPagoAction).mock.invocationCallOrder[0]);
  expect(closeRegistrationAction).not.toHaveBeenCalled();
});

test('con un descuento hecho, la estadía lo muestra y el nuevo lo reemplaza en vez de sumarse', async () => {
  jest.mocked(getCloseSummaryAction).mockResolvedValue({ ...summary(700), descuento: { monto: 300, motivo: 'Cliente frecuente' } });
  jest.mocked(discountRegistrationAction).mockResolvedValue({ summary: { ...summary(800), descuento: { monto: 200, motivo: 'Lo corrigió el encargado' } } });
  render(<CloseTicketPanel open initialRegistrationId="reg" onOpenChange={jest.fn()} />);
  expect(await screen.findByText(/Con descuento de \$\s?300 · Cliente frecuente/)).toBeInTheDocument();
  const button = await screen.findByRole('button', { name: 'Cambiar descuento' });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  // Se abre el que tiene, para corregirlo.
  const total = await screen.findByLabelText('Descuento total');
  expect(total).toHaveValue(300);
  expect(screen.getByLabelText('Motivo del descuento')).toHaveValue('Cliente frecuente');
  expect(screen.getByText(/lo reemplaza: no se suma/)).toBeInTheDocument();
  // Sin cambiar nada no hay qué guardar.
  expect(screen.getByRole('button', { name: /Cambiar descuento/ })).toBeDisabled();
  fireEvent.change(total, { target: { value: '200' } });
  fireEvent.change(screen.getByLabelText('Motivo del descuento'), { target: { value: 'Lo corrigió el encargado' } });
  expect(screen.getByText(/Quedan por cobrar: \$\s?800/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Cambiar descuento/ }));
  await waitFor(() => expect(discountRegistrationAction).toHaveBeenCalledWith('reg', { monto: 200, total: true, motivo: 'Lo corrigió el encargado', expectedPrice: 700, expectedCollected: 0 }));
});

test('tarifa anterior: si pagó tarde, el descuento deja el precio del escalón anterior con un toque', async () => {
  jest.mocked(getCloseSummaryAction).mockResolvedValue({ ...summary(7000), tarifaAnterior: { precio: 3500, etiqueta: 'Hasta 1 hora', hastaMinutos: 70, descuento: 3500 } });
  jest.mocked(discountRegistrationAction).mockResolvedValue({ summary: summary(3500) });
  render(<CloseTicketPanel open initialRegistrationId="reg" onOpenChange={jest.fn()} />);
  const button = await screen.findByRole('button', { name: 'Descuento' });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  expect(await screen.findByRole('button', { name: 'Tarifa anterior' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('Se cobra Hasta 1 hora')).toBeInTheDocument();
  expect(screen.getByLabelText('Motivo del descuento')).toHaveValue('Se cobra la tarifa anterior (Hasta 1 hora): demoró en pagar');
  fireEvent.click(screen.getByRole('button', { name: /Aplicar descuento/ }));
  await waitFor(() => expect(discountRegistrationAction).toHaveBeenCalledWith('reg', { monto: 3500, total: true, motivo: 'Se cobra la tarifa anterior (Hasta 1 hora): demoró en pagar', expectedPrice: 7000, expectedCollected: 0 }));
});

// Un cobro cuya respuesta no llegó y el operador lo repite: la salida ya estaba registrada.
async function cobrarPorTransferencia(props: { onOpenChange?: jest.Mock; onSalidaRegistrada?: jest.Mock } = {}) {
  render(<CloseTicketPanel open initialRegistrationId="reg" onOpenChange={props.onOpenChange ?? jest.fn()} onSalidaRegistrada={props.onSalidaRegistrada} />);
  const transferencia = await screen.findByRole('button', { name: /^Transferencia/ });
  await waitFor(() => expect(transferencia).toBeEnabled());
  fireEvent.click(transferencia);
  fireEvent.click(screen.getByRole('button', { name: /Cobrar y registrar salida/ }));
}

test('si el servidor dice que la salida ya estaba registrada, no es un error: cierra y la saca de la lista', async () => {
  jest.mocked(closeRegistrationAction).mockResolvedValue({ error: { code: 'ESTADIA_CERRADA', message: 'Esta estadía ya tiene la salida registrada.' } });
  const onOpenChange = jest.fn();
  const onSalidaRegistrada = jest.fn();
  await cobrarPorTransferencia({ onOpenChange, onSalidaRegistrada });
  await waitFor(() => expect(onSalidaRegistrada).toHaveBeenCalledWith('reg'));
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(toast.success).toHaveBeenCalledWith('Esta salida ya estaba registrada. No se cobró de nuevo.');
  expect(toast.error).not.toHaveBeenCalled();
  expect(closeRegistrationAction).toHaveBeenCalledTimes(1);
});

test('cobro sin respuesta: consulta el estado y, si ya salió, lo da por registrado sin repetirlo', async () => {
  jest.mocked(closeRegistrationAction).mockResolvedValue({ error: { code: 'SERVER_ERROR', message: 'Error inesperado en el servidor.' } });
  jest.mocked(consultarSalidaAction).mockResolvedValue({ estado: 'cerrada' });
  const onSalidaRegistrada = jest.fn();
  await cobrarPorTransferencia({ onSalidaRegistrada });
  await waitFor(() => expect(onSalidaRegistrada).toHaveBeenCalledWith('reg'));
  expect(toast.success).toHaveBeenCalledWith('La salida quedó registrada. No hace falta cobrar de nuevo.');
  expect(toast.error).not.toHaveBeenCalled();
  expect(closeRegistrationAction).toHaveBeenCalledTimes(1);
});

test('cobro con error y la estadía sigue abierta: muestra el error real y el resumen actualizado', async () => {
  jest.mocked(closeRegistrationAction).mockResolvedValue({ error: { code: 'PRECIO_CAMBIO', message: 'Cambió el importe. Revisalo antes de cobrar.' } });
  jest.mocked(consultarSalidaAction).mockResolvedValue({ estado: 'abierta', resumen: summary(1500) });
  const onSalidaRegistrada = jest.fn();
  await cobrarPorTransferencia({ onSalidaRegistrada });
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Cambió el importe. Revisalo antes de cobrar.'));
  expect(onSalidaRegistrada).not.toHaveBeenCalled();
  expect(await screen.findAllByText(/1\.500/)).not.toHaveLength(0);
});

test('si no se puede saber si salió, lo dice sin afirmar que el cobro falló', async () => {
  jest.mocked(closeRegistrationAction).mockResolvedValue({ error: { code: 'SERVER_ERROR', message: 'Error inesperado en el servidor.' } });
  jest.mocked(consultarSalidaAction).mockResolvedValue({ estado: 'desconocido' });
  await cobrarPorTransferencia();
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/^No pudimos confirmar si la salida se registró.*no se cobra dos veces/)));
});

test('cobro exitoso: avisa la salida para sacarla de la lista en el momento', async () => {
  const onSalidaRegistrada = jest.fn();
  await cobrarPorTransferencia({ onSalidaRegistrada });
  await waitFor(() => expect(onSalidaRegistrada).toHaveBeenCalledWith('reg'));
});

test('abrir un vehículo que ya salió: lo informa y lo saca de la lista en vez de «No se pudo cargar»', async () => {
  jest.mocked(getCloseSummaryAction).mockResolvedValue(null);
  jest.mocked(consultarSalidaAction).mockResolvedValue({ estado: 'cerrada' });
  const onOpenChange = jest.fn();
  const onSalidaRegistrada = jest.fn();
  render(<CloseTicketPanel open initialRegistrationId="reg" onOpenChange={onOpenChange} onSalidaRegistrada={onSalidaRegistrada} />);
  await waitFor(() => expect(onSalidaRegistrada).toHaveBeenCalledWith('reg'));
  expect(toast.success).toHaveBeenCalledWith('Este vehículo ya tiene la salida registrada.');
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(toast.error).not.toHaveBeenCalled();
});
