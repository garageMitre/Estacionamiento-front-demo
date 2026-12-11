import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import type { TicketRegistrationForDay, TicketTimeType } from '@/types/ticket-registration-for-day.type';

dayjs.extend(utc);
dayjs.extend(timezone);
const TZ = 'America/Argentina/Buenos_Aires';
const horaAR = (d: Date) => new Intl.DateTimeFormat('es-AR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);

// Desde cuándo está el vehículo: el inicio corregido (`desde`: se olvidaron de cargarlo, o era una
// estadía por hora) o el momento en que se cargó. null en registros viejos sin esos datos.
export function inicioEstadiaLarga(r: Pick<TicketRegistrationForDay, 'desde' | 'createdAt'>): Date | null {
  const valor = r.desde ?? r.createdAt;
  if (!valor) return null;
  const fecha = new Date(valor);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

// La hora de inicio en Argentina («14:35»), para mostrar junto a la fecha.
export function horaInicioEstadiaLarga(r: Pick<TicketRegistrationForDay, 'desde' | 'createdAt'>): string | null {
  const inicio = inicioEstadiaLarga(r);
  return inicio ? horaAR(inicio) : null;
}

// Cuándo empieza, en la hora de Argentina: `desde` o cuando se cargó. Un registro viejo sin esos
// datos empieza a las 00:00 de su fecha de alta.
function momentoInicio(r: TicketRegistrationForDay) {
  const inicio = inicioEstadiaLarga(r);
  if (inicio) return dayjs(inicio).tz(TZ);
  if (!r.dateNow) return null;
  const dia = typeof r.dateNow === 'string' ? String(r.dateNow).slice(0, 10) : new Date(r.dateNow).toISOString().slice(0, 10);
  return dayjs.tz(dia, TZ);
}

// Cuándo vence: el momento en que empezó + lo comprado, con la misma hora («Puede quedarse hasta»
// al cargarlo). Cada tipo usa SOLO los campos que le corresponden: mezclar semanas o días de un
// tipo que no los usa da una fecha mal. Antes se tomaba solo el día («2026-12-11») y el navegador
// lo leía como la medianoche UTC, las 21 h del día anterior en Argentina: figuraba «Venció ayer».
export function vencimientoEstadiaLarga(r: TicketRegistrationForDay): Date | null {
  const inicio = momentoInicio(r);
  if (!inicio) return null;
  const t = r.ticketTimeType;
  const meses = t === 'MES' || t === 'MES_Y_DIA' ? r.months ?? 0 : 0;
  const dias = t === 'SEMANA' ? (r.weeks ?? 0) * 7
    : t === 'SEMANA_Y_DIA' ? (r.weeks ?? 0) * 7 + (r.days ?? 0)
    : t === 'MES_Y_DIA' || t === 'DIA' ? r.days ?? 0
    : 0;
  return inicio.add(meses, 'month').add(dias, 'day').toDate();
}

// Un abono por día/semana/mes sigue "en el playón" mientras no se haya registrado su salida —
// pasar la fecha comprada NO lo saca de la lista ni cambia lo que se cobra (este flujo no tiene
// ninguna conexión con la escalera de tarifas por hora): solo queda marcado como vencido.
export function estadiaLargaActiva(r: TicketRegistrationForDay) {
  return !r.retired;
}

// Vencida desde la hora en que vence, no desde el día siguiente: el que entró el lunes a las 8:47
// por un día tiene hasta el martes a las 8:47. Un solo parámetro a propósito: se usa directo en
// `.filter(...)`, que pasaría el índice como segundo.
export function estadiaLargaVencida(r: TicketRegistrationForDay) {
  if (r.retired) return false;
  const dueDate = vencimientoEstadiaLarga(r);
  if (!dueDate) return false;
  return dueDate.getTime() <= Date.now();
}

export const UNIDAD_ESTADIA_LARGA: Record<TicketTimeType, string> = {
  DIA: 'Día',
  SEMANA: 'Semana',
  SEMANA_Y_DIA: 'Semana y días',
  MES: 'Mes',
  MES_Y_DIA: 'Mes y días',
};
