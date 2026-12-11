/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PasarAPase } from './pasar-a-pase';
import { pasarAPaseAction } from '@/actions/tickets/corregir-pase.action';
import { preciosPasesAction } from '@/actions/tickets/precios-pases.action';
import type { ResumenSalida } from '@/services/tickets.service';
import type { TicketRegistrationForDay } from '@/types/ticket-registration-for-day.type';

jest.mock('@/actions/tickets/corregir-pase.action', () => ({ pasarAPaseAction: jest.fn() }));
jest.mock('@/actions/tickets/precios-pases.action', () => ({ preciosPasesAction: jest.fn() }));

const registration = {
  id: 'hora', licensePlateOriginal: 'AB123CD', vehicleType: 'AUTO', entryMode: 'PLATE', noPlate: false,
  entryDay: '2026-12-10', entryTime: '14:35:00',
} as unknown as ResumenSalida['registration'];

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(preciosPasesAction).mockResolvedValue([{ ticketTimeType: 'DIA', vehicleType: 'AUTO', ticketTimePrice: 5000 }]);
});

test('pasa a un pase por día con la cantidad elegida, el total y hasta cuándo puede quedarse', async () => {
  const pase = { id: 'pase' } as TicketRegistrationForDay;
  jest.mocked(pasarAPaseAction).mockResolvedValue({ pase });
  const onPasada = jest.fn();
  render(<PasarAPase summary={{ registration, totalCollectedSoFar: 0 }} onPasada={onPasada} />);
  fireEvent.click(screen.getByRole('button', { name: /Era por día/ }));
  expect(await screen.findByText('$ 5.000')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Cantidad: uno más' }));
  expect(screen.getByText('$ 10.000')).toBeInTheDocument();
  expect(screen.getByText(/12\/12 · 14:35/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Pasar a Día/Sem/Mes' }));
  await waitFor(() => expect(onPasada).toHaveBeenCalledWith(pase));
  expect(pasarAPaseAction).toHaveBeenCalledWith('hora', { ticketTimeType: 'DIA', days: 2 });
});

test('semanas con días sueltos, como en el alta de un pase: suma la tarifa por día y el vencimiento', async () => {
  jest.mocked(preciosPasesAction).mockResolvedValue([
    { ticketTimeType: 'DIA', vehicleType: 'AUTO', ticketTimePrice: 5000 },
    { ticketTimeType: 'SEMANA', vehicleType: 'AUTO', ticketTimePrice: 30000 },
  ]);
  jest.mocked(pasarAPaseAction).mockResolvedValue({ pase: { id: 'pase' } as TicketRegistrationForDay });
  render(<PasarAPase summary={{ registration, totalCollectedSoFar: 0 }} onPasada={jest.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /Era por día/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Semanas' }));
  expect(await screen.findByText('$ 30.000')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Sumar días sueltos/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Días sueltos: uno más' }));
  // 1 semana + 2 días desde el 10/12 14:35.
  expect(screen.getByText('$ 40.000')).toBeInTheDocument();
  expect(screen.getByText(/19\/12 · 14:35/)).toBeInTheDocument();
  // Quitarlos vuelve a la semana sola; al sumarlos de nuevo arrancan en uno.
  fireEvent.click(screen.getByRole('button', { name: 'Quitar días sueltos' }));
  expect(screen.getByText('$ 30.000')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Sumar días sueltos/ }));
  expect(screen.getByText('$ 35.000')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Pasar a Día/Sem/Mes' }));
  await waitFor(() => expect(pasarAPaseAction).toHaveBeenCalledWith('hora', { ticketTimeType: 'SEMANA_Y_DIA', weeks: 1, days: 1 }));
});

test('con más de 4 h se pregunta «¿Era por día?» arriba de las acciones y abre el mismo formulario', async () => {
  render(<PasarAPase summary={{ registration, totalCollectedSoFar: 0 }} onPasada={jest.fn()} destacado />);
  expect(screen.getByText('¿Era por día?')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Era por día: pasar/ }));
  expect(await screen.findByText('$ 5.000')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Pasar a Día/Sem/Mes' })).toBeEnabled();
});

test('sin precio para esa unidad avisa y no deja pasar; con cobros no se ofrece', async () => {
  const { unmount } = render(<PasarAPase summary={{ registration, totalCollectedSoFar: 0 }} onPasada={jest.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /Era por día/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Semanas' }));
  expect(await screen.findByText(/No hay precio por semana/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Pasar a Día/Sem/Mes' })).toBeDisabled();
  unmount();
  render(<PasarAPase summary={{ registration, totalCollectedSoFar: 500 }} onPasada={jest.fn()} />);
  expect(screen.queryByRole('button', { name: /Era por día/ })).not.toBeInTheDocument();
});

test('muestra el error del servidor y no avisa que pasó', async () => {
  jest.mocked(pasarAPaseAction).mockResolvedValue({ error: 'Esta estadía tiene cobros o anticipos: no se puede eliminar.' });
  const onPasada = jest.fn();
  render(<PasarAPase summary={{ registration, totalCollectedSoFar: 0 }} onPasada={onPasada} />);
  fireEvent.click(screen.getByRole('button', { name: /Era por día/ }));
  await screen.findByText('$ 5.000');
  fireEvent.click(screen.getByRole('button', { name: 'Pasar a Día/Sem/Mes' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/cobros o anticipos/);
  expect(onPasada).not.toHaveBeenCalled();
});
