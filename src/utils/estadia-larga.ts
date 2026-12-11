import type { TicketRegistrationForDay, TicketTimeType } from '@/types/ticket-registration-for-day.type';

const TZ = 'America/Argentina/Buenos_Aires';
const diaAR = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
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

// El día en que empieza («YYYY-MM-DD»): el de `desde` si se corrigió; si no, la fecha de alta.
function diaInicio(r: TicketRegistrationForDay): string | null {
  if (r.desde) return diaAR(new Date(r.desde));
  if (!r.dateNow) return null;
  return typeof r.dateNow === 'string' ? String(r.dateNow).slice(0, 10) : new Date(r.dateNow).toISOString().slice(0, 10);
}

// Fecha estimada de vencimiento: día de inicio + la duración comprada. Cada tipo usa SOLO los
// campos que le corresponden — mezclar semanas/días de un tipo que no los usa da una fecha mal.
export function vencimientoEstadiaLarga(r: TicketRegistrationForDay): Date | null {
  const inicio = diaInicio(r);
  if (!inicio) return null;
  const dueDate = new Date(inicio);
  if (r.ticketTimeType === 'MES' || r.ticketTimeType === 'MES_Y_DIA') {
    dueDate.setMonth(dueDate.getMonth() + (r.months ?? 0));
    if (r.ticketTimeType === 'MES_Y_DIA') {
      dueDate.setDate(dueDate.getDate() + (r.days ?? 0));
    }
  } else {
    const totalDays =
      r.ticketTimeType === 'SEMANA'
        ? (r.weeks ?? 0) * 7
        : r.ticketTimeType === 'SEMANA_Y_DIA'
          ? (r.weeks ?? 0) * 7 + (r.days ?? 0)
          : r.days ?? 0; // DIA
    dueDate.setDate(dueDate.getDate() + totalDays);
  }
  return dueDate;
}

// Un abono por día/semana/mes sigue "en el playón" mientras no se haya registrado su salida —
// pasar la fecha comprada NO lo saca de la lista ni cambia lo que se cobra (este flujo no tiene
// ninguna conexión con la escalera de tarifas por hora): solo queda marcado como vencido.
export function estadiaLargaActiva(r: TicketRegistrationForDay) {
  return !r.retired;
}

export function estadiaLargaVencida(r: TicketRegistrationForDay) {
  if (r.retired) return false;
  const dueDate = vencimientoEstadiaLarga(r);
  if (!dueDate) return false;
  return dueDate.getTime() < new Date().setHours(0, 0, 0, 0);
}

export const UNIDAD_ESTADIA_LARGA: Record<TicketTimeType, string> = {
  DIA: 'Día',
  SEMANA: 'Semana',
  SEMANA_Y_DIA: 'Semana y días',
  MES: 'Mes',
  MES_Y_DIA: 'Mes y días',
};
