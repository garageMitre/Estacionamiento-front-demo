/** @jest-environment jsdom */
// El super admin elige a qué modalidad pasa la playa: cada destino trae sus propios pendientes.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ModalidadPlayaDialog } from './modalidad-playa-dialog';
import { cambiarModalidadAction, previsualizarModalidadAction } from '@/actions/tenancy/tenancy.action';

jest.mock('@/actions/tenancy/tenancy.action', () => ({ previsualizarModalidadAction: jest.fn(), cambiarModalidadAction: jest.fn() }));

const previa = (destino: string, bloqueos: { code: string; cantidad: number; mensaje: string }[] = []) =>
  ({ datos: { modalidad: 'CON_COBRO', destino, bloqueos, avisos: [] } }) as Awaited<ReturnType<typeof previsualizarModalidadAction>>;

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(previsualizarModalidadAction).mockImplementation(async (_id, destino) =>
    destino === 'SOLO_INQUILINOS'
      ? previa('SOLO_INQUILINOS', [{ code: 'INQUILINOS_DESACTIVADOS', cantidad: 1, mensaje: 'La playa no tiene Inquilinos activado.' }])
      : previa('GRATUITO'));
});

test('ofrece las otras dos modalidades, consulta los pendientes del destino elegido y no confirma con bloqueos', async () => {
  render(<ModalidadPlayaDialog cambio={{ playaId: 'p1', nombre: 'Centro' }} cerrar={jest.fn()} hecho={jest.fn()} />);
  expect(await screen.findByRole('radio', { name: /Gratuito/ })).toBeChecked();
  expect(screen.getByRole('radio', { name: /Solo cocheras mensuales/ })).not.toBeChecked();
  expect(screen.queryByRole('radio', { name: /Con cobro/ })).not.toBeInTheDocument();
  // La primera consulta ya trae el destino propuesto: no se repite.
  expect(previsualizarModalidadAction).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Pasar a Gratuito' })).toBeEnabled();

  fireEvent.click(screen.getByRole('radio', { name: /Solo cocheras mensuales/ }));
  await waitFor(() => expect(previsualizarModalidadAction).toHaveBeenLastCalledWith('p1', 'SOLO_INQUILINOS'));
  expect(await screen.findByText('La playa no tiene Inquilinos activado.')).toBeInTheDocument();
  expect(screen.getByText(/Entradas y salidas, tarjetas físicas/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Pasar a Solo cocheras mensuales' })).toBeDisabled();
  expect(cambiarModalidadAction).not.toHaveBeenCalled();
});

test('sin bloqueos confirma el destino elegido', async () => {
  jest.mocked(previsualizarModalidadAction).mockImplementation(async (_id, destino) => previa(destino ?? 'GRATUITO'));
  jest.mocked(cambiarModalidadAction).mockResolvedValue({ modalidad: 'SOLO_INQUILINOS', avisos: [] });
  const hecho = jest.fn();
  render(<ModalidadPlayaDialog cambio={{ playaId: 'p1', nombre: 'Centro' }} cerrar={jest.fn()} hecho={hecho} />);
  fireEvent.click(await screen.findByRole('radio', { name: /Solo cocheras mensuales/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Pasar a Solo cocheras mensuales' }));
  await waitFor(() => expect(hecho).toHaveBeenCalledWith('SOLO_INQUILINOS'));
  expect(cambiarModalidadAction).toHaveBeenCalledWith('p1', 'SOLO_INQUILINOS');
});
