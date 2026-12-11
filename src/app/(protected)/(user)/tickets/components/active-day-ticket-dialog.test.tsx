/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ActiveDayTicketDialog } from './active-day-ticket-dialog';
import { soltarCobroAlias } from './cobro-alias';
import { updateTicketRegistrationForDayStatusAction as updateStatus } from '@/actions/tickets/update-ticket-registration-for-day-status.action';
import { crearCobroMercadoPagoAction as crearQr } from '@/actions/mercadopago/mercadopago.action';
import { cobroAliasDeEstadiaAction, disponibilidadAliasAction, iniciarCobroAliasAction } from '@/actions/mercadopago/verificacion-alias.action';
import type { TicketRegistrationForDay } from '@/types/ticket-registration-for-day.type';
import { corregirPaseAction, eliminarPaseAction } from '@/actions/tickets/corregir-pase.action';
import type { CobroAlias } from '@/types/verificacion-alias.type';
import type { CobroMercadoPago } from '@/types/mercadopago.type';

jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: jest.fn() }) }));
jest.mock('@/components/parking-receipt-delivery', () => ({ ParkingReceiptDelivery: () => null }));
jest.mock('@/lib/toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@/actions/tickets/update-ticket-registration-for-day-status.action', () => ({ updateTicketRegistrationForDayStatusAction: jest.fn() }));
jest.mock('@/actions/mercadopago/mercadopago.action', () => ({ crearCobroMercadoPagoAction: jest.fn() }));
jest.mock('@/actions/mercadopago/verificacion-alias.action', () => ({ disponibilidadAliasAction: jest.fn(), cobroAliasDeEstadiaAction: jest.fn(), iniciarCobroAliasAction: jest.fn() }));
jest.mock('./cobro-qr-mercadopago', () => ({
  CobroQrMercadoPago: ({ cobro, onAcreditado }: { cobro: CobroMercadoPago; onAcreditado: (p: CobroMercadoPago) => void }) => <>
    <button onClick={() => onAcreditado({ ...cobro, estado: 'ACREDITADO' })}>Simular acreditación QR</button>
    <button onClick={() => onAcreditado({ ...cobro, estado: 'ACREDITADO', salidaRegistrada: true })}>Simular QR con salida</button>
  </>,
  PagoQrRecibido: ({ onCerrar }: { onCerrar: () => void }) => <button onClick={onCerrar}>QR recibido: listo</button>,
}));
jest.mock('./cobro-alias', () => ({ soltarCobroAlias: jest.fn(), CobroAliasPanel: () => <p>Esperando transferencia</p>, PagoRecibido: ({ onCerrar }: { onCerrar: () => void }) => <button onClick={onCerrar}>Pago recibido: listo</button> }));
const mockRol = { actual: 'USER' };
jest.mock('@/hooks/auth/use-current-role', () => ({ useCurrentRole: () => mockRol.actual }));
jest.mock('@/actions/tickets/corregir-pase.action', () => ({ corregirPaseAction: jest.fn(), eliminarPaseAction: jest.fn() }));
// CorregirPase usa el formato de hora de «¿Entró antes?».
jest.mock('@/actions/tickets/corregir-entrada.action', () => ({ corregirEntradaAction: jest.fn() }));
jest.mock('@/actions/tickets/vehicle-types.action', () => {
  const getVehicleTypesAction = jest.fn().mockResolvedValue([{ code: 'AUTO', name: 'Auto', enabled: true }, { code: 'CAMIONETA', name: 'Camioneta', enabled: true }]);
  return { getVehicleTypesAction, cargarTiposDeVehiculoAction: () => getVehicleTypesAction().then((tipos: unknown) => ({ tipos })) };
});

const registration: TicketRegistrationForDay = {
  id: 'abono', description: 'Estadía semanal', price: 18000, vehiclePlateCustomer: 'AB123CD',
  vehicleType: 'AUTO', ticketTimeType: 'SEMANA', weeks: 1, days: 0, months: 0,
  dateNow: new Date('2026-10-08T12:00:00-03:00'), firstNameCustomer: '', lastNameCustomer: '',
  paid: false, retired: false, paymentMetodo: null, boxList: {} as TicketRegistrationForDay['boxList'],
};
beforeEach(() => {
  jest.clearAllMocks();
  mockRol.actual = 'USER';
  jest.mocked(disponibilidadAliasAction).mockResolvedValue({ datos: { disponible: true, alias: 'alias.test' } });
  jest.mocked(cobroAliasDeEstadiaAction).mockResolvedValue({ datos: null });
  jest.mocked(updateStatus).mockResolvedValue({} as Awaited<ReturnType<typeof updateStatus>>);
});
async function abrir(paid = false) {
  const close = jest.fn();
  render(<ActiveDayTicketDialog registration={{ ...registration, paid }} open onOpenChange={close} />);
  if (!paid) await screen.findByRole('button', { name: /Al alias/ });
  return close;
}
test('muestra los cuatro medios y cobra efectivo solamente al confirmar', async () => {
  const close = await abrir();
  expect(screen.getByRole('button', { name: /Elegí cómo paga/ })).toBeDisabled();
  for (const medio of ['Efectivo', 'QR / celular', 'Al alias', 'Transferencia']) expect(screen.getByRole('button', { name: new RegExp(medio) })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Efectivo/ }));
  expect(updateStatus).not.toHaveBeenCalled();
  // Se puede confirmar directo; acá se usa «Calcular vuelto» y viaja lo que entregó.
  expect(screen.getByRole('button', { name: /Cobrar y registrar salida/ })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: /^Calcular vuelto/ }));
  fireEvent.click(screen.getByRole('button', { name: '20.000' }));
  fireEvent.click(screen.getByRole('button', { name: /Cobrar y registrar salida/ }));
  await waitFor(() => expect(updateStatus).toHaveBeenCalledWith('abono', { paid: true, paymentMetodo: 'CASH', retired: true, efectivoRecibido: 20000 }));
  expect(close).toHaveBeenCalledWith(false);
});
test('QR usa ABONO y espera acreditación antes de permitir la salida', async () => {
  jest.mocked(crearQr).mockResolvedValue({ cobro: { id: 'qr', estado: 'PENDIENTE' } as CobroMercadoPago });
  await abrir();
  fireEvent.click(screen.getByRole('button', { name: /QR \/ celular/ }));
  fireEvent.click(screen.getByRole('button', { name: /Generar QR/ }));
  await screen.findByRole('button', { name: /Simular acreditación/ });
  expect(crearQr).toHaveBeenCalledWith('abono', 'ABONO');
  expect(updateStatus).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: /^Registrar salida/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Simular acreditación/ }));
  fireEvent.click(await screen.findByRole('button', { name: /^Registrar salida/ }));
  await waitFor(() => expect(updateStatus).toHaveBeenCalledWith('abono', { retired: true }));
});
test('QR acreditado con la salida ya registrada en el servidor: confirma y cierra sin registrar de nuevo', async () => {
  jest.mocked(crearQr).mockResolvedValue({ cobro: { id: 'qr', estado: 'PENDIENTE' } as CobroMercadoPago });
  const close = await abrir();
  fireEvent.click(screen.getByRole('button', { name: /QR \/ celular/ }));
  fireEvent.click(screen.getByRole('button', { name: /Generar QR/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Simular QR con salida/ }));
  expect(screen.queryByRole('button', { name: /^Registrar salida/ })).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: /QR recibido: listo/ }));
  expect(updateStatus).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledWith(false);
});
test('alias confirmado ya cobra y sale en el servidor, no vuelve a cobrar en el front', async () => {
  jest.mocked(iniciarCobroAliasAction).mockResolvedValue({ datos: { id: 'alias', registrationId: 'abono', estado: 'CONFIRMADO', salidaRegistrada: true } as CobroAlias });
  const close = await abrir();
  fireEvent.click(screen.getByRole('button', { name: /Al alias/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Esperar transferencia/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Pago recibido: listo/ }));
  expect(iniciarCobroAliasAction).toHaveBeenCalledWith('abono', 'ABONO');
  expect(updateStatus).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledWith(false);
});
test('un abono pagado registra solo la salida y no ofrece medios de pago', async () => {
  await abrir(true);
  expect(screen.queryByRole('button', { name: /Efectivo/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /^Registrar salida/ }));
  await waitFor(() => expect(updateStatus).toHaveBeenCalledWith('abono', { retired: true }));
});
test('recupera una espera existente con el tipo ABONO', async () => {
  jest.mocked(cobroAliasDeEstadiaAction).mockResolvedValue({ datos: { id: 'alias', estado: 'REVISION' } as CobroAlias });
  render(<ActiveDayTicketDialog registration={registration} open onOpenChange={jest.fn()} />);
  await screen.findByText('Esperando transferencia');
  expect(cobroAliasDeEstadiaAction).toHaveBeenCalledWith('abono', 'ABONO');
  expect(screen.queryByRole('button', { name: /Efectivo/ })).not.toBeInTheDocument();
  expect(updateStatus).not.toHaveBeenCalled();
});
test('cerrar con la X mientras espera la transferencia la suelta: no queda buscando', async () => {
  const cobro = { id: 'alias', estado: 'ESPERANDO' } as CobroAlias;
  jest.mocked(cobroAliasDeEstadiaAction).mockResolvedValue({ datos: cobro });
  const close = jest.fn();
  render(<ActiveDayTicketDialog registration={registration} open onOpenChange={close} />);
  await screen.findByText('Esperando transferencia');
  expect(soltarCobroAlias).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
  expect(soltarCobroAlias).toHaveBeenCalledWith(cobro, expect.any(Function));
  expect(close).toHaveBeenCalledWith(false);
});

test('muestra desde cuándo está con la hora en que se cargó y vence a la misma hora', async () => {
  render(<ActiveDayTicketDialog registration={{ ...registration, paid: true, createdAt: '2026-10-08T17:35:00.000Z' }} open onOpenChange={jest.fn()} />);
  expect(screen.getByText(/08\/10 · 14:35/)).toBeInTheDocument();
  expect(screen.getByText('15/10/2026')).toBeInTheDocument();
});
test('vencida esta mañana dice «Venció hoy» con la hora, no «ayer»', async () => {
  // Desde hace 3 días y 2 horas, por 3 días: venció hoy hace 2 horas (salvo pasada la medianoche).
  const desde = new Date(Date.now() - (3 * 24 + 2) * 60 * 60 * 1000);
  const vence = new Date(desde.getTime() + 3 * 24 * 60 * 60 * 1000);
  const hora = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hour12: false }).format(vence);
  const mismoDia = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(d);
  render(<ActiveDayTicketDialog registration={{ ...registration, ticketTimeType: 'DIA', days: 3, desde: desde.toISOString(), createdAt: new Date().toISOString() }} open onOpenChange={jest.fn()} />);
  const esperado = mismoDia(vence) === mismoDia(new Date()) ? `Venció hoy a las ${hora}` : `Venció ayer a las ${hora}`;
  expect(screen.getByText(new RegExp(esperado))).toBeInTheDocument();
});
test('Corregir pone desde cuándo está (ayer) y se ve enseguida, con la carga original', async () => {
  const ayer = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const cargada = new Date().toISOString();
  jest.mocked(corregirPaseAction).mockImplementation(async (_id, cambios) => ({ pase: { ...registration, createdAt: cargada, desde: cambios.desde ?? null } }));
  render(<ActiveDayTicketDialog registration={{ ...registration, createdAt: cargada }} open onOpenChange={jest.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: /Corregir patente, tipo o desde cuándo está/ }));
  // El día se elige en el calendario (si ayer fue el mes pasado, se va al mes anterior).
  const calendario = screen.getByRole('grid');
  const mesAnterior = ayer.getMonth() !== new Date().getMonth();
  if (mesAnterior) fireEvent.click(screen.getByRole('button', { name: /previous month|mes anterior/i }));
  const grilla = mesAnterior ? screen.getByRole('grid') : calendario;
  fireEvent.click(within(grilla).getByRole('gridcell', { name: String(ayer.getDate()) }));
  fireEvent.change(screen.getByLabelText('Hora en que entró'), { target: { value: '0930' } });
  fireEvent.click(screen.getByRole('button', { name: /^Guardar/ }));
  await waitFor(() => expect(corregirPaseAction).toHaveBeenCalled());
  const enviado = jest.mocked(corregirPaseAction).mock.calls[0][1];
  expect(Object.keys(enviado)).toEqual(['desde']);
  const desde = new Date(enviado.desde!);
  expect(new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hour12: false }).format(desde)).toBe('09:30');
  expect(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(desde)).toBe(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(ayer));
  expect(await screen.findByText(/Se cargó el/)).toBeInTheDocument();
});
test('Corregir deja poner un inicio del mes anterior (hasta 90 días atrás)', async () => {
  const cargada = new Date().toISOString();
  jest.mocked(corregirPaseAction).mockImplementation(async (_id, cambios) => ({ pase: { ...registration, createdAt: cargada, desde: cambios.desde ?? null } }));
  render(<ActiveDayTicketDialog registration={{ ...registration, createdAt: cargada }} open onOpenChange={jest.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: /Corregir patente, tipo o desde cuándo está/ }));
  fireEvent.click(screen.getByRole('button', { name: /previous month|mes anterior/i }));
  // El 15 del mes anterior siempre queda dentro de los 90 días.
  fireEvent.click(within(screen.getByRole('grid')).getByRole('gridcell', { name: '15' }));
  fireEvent.click(screen.getByRole('button', { name: /^Guardar/ }));
  await waitFor(() => expect(corregirPaseAction).toHaveBeenCalled());
  const hoy = new Date();
  const esperado = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 15);
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(jest.mocked(corregirPaseAction).mock.calls[0][1].desde!));
  expect(dia).toBe(`${esperado.getFullYear()}-${String(esperado.getMonth() + 1).padStart(2, '0')}-15`);
});
test('Corregir no deja poner un inicio posterior a la carga ni cambiar el tipo de una cobrada', async () => {
  const cargada = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  render(<ActiveDayTicketDialog registration={{ ...registration, paid: true, createdAt: cargada }} open onOpenChange={jest.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /Corregir patente, tipo o desde cuándo está/ }));
  expect(screen.getByText(/Ya está cobrada: el tipo cambia el precio/)).toBeInTheDocument();
  // Días posteriores a la carga no se pueden elegir; queda el de hoy y una hora después de la carga.
  fireEvent.change(screen.getByLabelText('Hora en que entró'), { target: { value: '2359' } });
  expect(screen.getByRole('button', { name: /Guardar/ })).toBeDisabled();
  expect(screen.getByText('Tiene que ser antes de que se cargara')).toBeInTheDocument();
});
test('borrar un pase sin cobrar es solo de administración', async () => {
  await abrir();
  expect(screen.queryByText(/Mantené para borrar/)).not.toBeInTheDocument();
  mockRol.actual = 'ADMIN';
  jest.mocked(eliminarPaseAction).mockResolvedValue({ ok: true });
  render(<ActiveDayTicketDialog registration={{ ...registration, id: 'otro' }} open onOpenChange={jest.fn()} />);
  expect(await screen.findAllByText(/Mantené para borrar/)).not.toHaveLength(0);
});
