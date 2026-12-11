import { estadiaLargaVencida, vencimientoEstadiaLarga } from './estadia-larga';
import type { TicketRegistrationForDay } from '@/types/ticket-registration-for-day.type';

const pase = (datos: Partial<TicketRegistrationForDay>) => ({
  id: 'p', vehicleType: 'AUTO', ticketTimeType: 'DIA', days: 1, weeks: 0, months: 0, retired: false, paid: false,
  dateNow: '2026-12-08', createdAt: '2026-12-08T11:47:00.000Z', ...datos,
}) as TicketRegistrationForDay;

afterEach(() => jest.useRealTimers());

test('vence a la hora en que empezó, no a la medianoche UTC del día anterior', () => {
  // Desde el 08/12 a las 08:47 por tres días: vence el 11/12 a las 08:47 de Argentina.
  const r = pase({ days: 3, desde: '2026-12-08T11:47:00.000Z' });
  expect(vencimientoEstadiaLarga(r)?.toISOString()).toBe('2026-12-11T11:47:00.000Z');
  jest.useFakeTimers().setSystemTime(new Date('2026-12-11T11:46:00.000Z'));
  expect(estadiaLargaVencida(r)).toBe(false);
  jest.setSystemTime(new Date('2026-12-11T11:47:00.000Z'));
  expect(estadiaLargaVencida(r)).toBe(true);
});

test('cargada de noche: vence de noche del día que corresponde', () => {
  // 10/12 a las 23:30 de Argentina (11/12 02:30 UTC), un día: hasta el 11/12 a las 23:30.
  expect(vencimientoEstadiaLarga(pase({ createdAt: '2026-12-11T02:30:00.000Z', dateNow: new Date('2026-12-10T00:00:00.000Z') }))?.toISOString()).toBe('2026-12-12T02:30:00.000Z');
});

test('semanas y meses con días sueltos; sin hora cargada, desde las 00:00 de la fecha de alta', () => {
  expect(vencimientoEstadiaLarga(pase({ ticketTimeType: 'SEMANA_Y_DIA', weeks: 1, days: 2 }))?.toISOString()).toBe('2026-12-17T11:47:00.000Z');
  expect(vencimientoEstadiaLarga(pase({ ticketTimeType: 'MES_Y_DIA', months: 1, days: 1 }))?.toISOString()).toBe('2027-01-09T11:47:00.000Z');
  // Un tipo usa solo sus campos: una semana no suma los días que hayan quedado guardados.
  expect(vencimientoEstadiaLarga(pase({ ticketTimeType: 'SEMANA', weeks: 1, days: 5 }))?.toISOString()).toBe('2026-12-15T11:47:00.000Z');
  expect(vencimientoEstadiaLarga(pase({ createdAt: undefined, desde: null }))?.toISOString()).toBe('2026-12-09T03:00:00.000Z');
});

test('retirada no figura vencida', () => {
  jest.useFakeTimers().setSystemTime(new Date('2027-01-01T00:00:00.000Z'));
  expect(estadiaLargaVencida(pase({ retired: true }))).toBe(false);
});
