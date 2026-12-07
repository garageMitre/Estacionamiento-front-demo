import { tenantFetch as fetch } from '@/lib/tenant-fetch';
import { getAuthHeaders } from "@/lib/auth";
import { OpenTurnoSchemaType, CloseTurnoSchemaType } from "@/schemas/turno.schema";
import { CashContext, CobrosEfectivoTurno, ComparacionConteo, ConciliacionCaja, EstadiaAbiertaTurno, ResumenHistorialTurnos, Turno } from "@/types/turno.type";
import type { ConteoBillete } from '@/utils/conteo-billetes';

const BASE_URL = process.env.NEXT_PUBLIC_API_URL;

export const getMyOpenTurno = async (authToken?: string) => {
  try {
    const response = await fetch(`${BASE_URL}/turnos/mine/open`, {
      headers: await getAuthHeaders(authToken),
      cache: 'no-store',
    });
    const data = await response.json();

    if (response.ok) {
      return (data as Turno) ?? null;
    } else {
      console.error(data);
      return null;
    }
  } catch (error) {
    console.error(error);
    return null;
  }
};

export const openTurno = async (payload: OpenTurnoSchemaType, authToken?: string) => {
  try {
    const response = await fetch(`${BASE_URL}/turnos/open`, {
      method: 'POST',
      headers: await getAuthHeaders(authToken),
      body: JSON.stringify(payload),
    });
    const data = await response.json();

    if (response.ok) {
      return data as Turno;
    } else {
      console.error(data);
      return { error: { code: data.code || 'UNKNOWN_ERROR', message: data.message || 'Error desconocido' } };
    }
  } catch (error) {
    console.error(error);
    return null;
  }
};

export const closeTurno = async (id: string, payload: CloseTurnoSchemaType, authToken?: string) => {
  try {
    const response = await fetch(`${BASE_URL}/turnos/${id}/close`, {
      method: 'PATCH',
      headers: await getAuthHeaders(authToken),
      body: JSON.stringify(payload),
    });
    const data = await response.json();

    if (response.ok) {
      return data as Turno;
    } else {
      console.error(data);
      return { error: { code: data.code || 'UNKNOWN_ERROR', message: data.message || 'Error desconocido' } };
    }
  } catch (error) {
    console.error(error);
    return null;
  }
};

// «Comparar con lo esperado»: el servidor resta con el saldo de ese momento. El cierre manda el
// esperado que vuelve acá; si entró algo mientras se contaba, pide comparar de nuevo.
export async function compararConteo(id: string, payload: { efectivoContado?: number; desglose?: ConteoBillete[] }): Promise<ComparacionConteo | { error: { code: string; message: string } }> {
  try {
    const response = await fetch(`${BASE_URL}/turnos/${id}/comparar`, { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify(payload) });
    const data = await response.json();
    if (response.ok) return data as ComparacionConteo;
    return { error: { code: data.code || 'UNKNOWN_ERROR', message: data.message || 'No se pudo comparar el conteo.' } };
  } catch {
    return { error: { code: 'SIN_CONEXION', message: 'No se pudo comparar: revisá la conexión y volvé a tocar «Comparar».' } };
  }
}

export async function getCashContext(): Promise<CashContext> {
  const response = await fetch(`${BASE_URL}/turnos/caja`, { headers: await getAuthHeaders(), cache: 'no-store' });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'No se pudo consultar la caja.');
  return data;
}
export async function getTurnos(filtros: { desde?: string; hasta?: string; usuarioId?: string; estado?: 'ABIERTO' | 'CERRADO'; fechaPor?: 'APERTURA' | 'CIERRE'; page?: number; limit?: number; soloDiferencias?: boolean } = {}): Promise<{ data: Turno[]; meta: { totalItems: number }; summary: ResumenHistorialTurnos }> {
  const params = new URLSearchParams({ page: String(filtros.page ?? 1), limit: String(filtros.limit ?? 5), soloDiferencias: String(filtros.soloDiferencias ?? false) });
  if (filtros.estado) params.set('estado', filtros.estado);
  if (filtros.fechaPor) params.set('fechaPor', filtros.fechaPor);
  if (filtros.desde) params.set('desde', filtros.desde);
  if (filtros.hasta) params.set('hasta', filtros.hasta);
  if (filtros.usuarioId) params.set('usuarioId', filtros.usuarioId);
  const query = params.toString();
  const response = await fetch(`${BASE_URL}/turnos${query ? `?${query}` : ''}`, { headers: await getAuthHeaders(), cache: 'no-store' });
  if (!response.ok) throw new Error('No se pudo consultar el historial de turnos.');
  return response.json();
}

export async function getOperadores(): Promise<{ id: string; firstName: string; lastName: string }[]> {
  const response = await fetch(`${BASE_URL}/turnos/operadores`, { headers: await getAuthHeaders(), cache: 'no-store' });
  if (!response.ok) throw new Error('No se pudo consultar los operadores.');
  return response.json();
}

export async function getCashConfiguration(): Promise<{ cajas: import('@/types/turno.type').Caja[]; hayTurnosAbiertos: boolean; usuarios?: { id: string; firstName: string; lastName: string; username: string }[] }> {
  const response = await fetch(BASE_URL + '/turnos/configuracion', { headers: await getAuthHeaders(), cache: 'no-store' });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'No se pudo consultar las cajas.');
  return data;
}
export async function saveCaja(payload: { nombre: string; activa?: boolean; fondoObjetivo?: number }, id?: string) {
  const response = await fetch(BASE_URL + '/turnos/cajas' + (id ? '/' + id : ''), { method: id ? 'PATCH' : 'POST', headers: await getAuthHeaders(), body: JSON.stringify(payload) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'No se pudo guardar la caja.');
  return data as import('@/types/turno.type').Caja;
}
export async function addCashMovement(id: string, payload: { tipo: 'APORTE' | 'RETIRO'; importe: number; efectivoEsperado: number; motivo: string }) {
  const response = await fetch(BASE_URL + '/turnos/sesiones/' + id + '/movimientos', { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify(payload) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'No se pudo registrar el movimiento.');
  return data;
}

// Las estadías que el responsable del turno registró desde que lo abrió y siguen abiertas: se
// repasan antes de cerrarlo. null si no se pudieron consultar (el cierre no se traba por eso).
// `todas`: las de toda la playa, para quien cierra la caja al final.
export const getEstadiasAbiertasTurno = async (id: string, todas = false, authToken?: string): Promise<EstadiaAbiertaTurno[] | null> => {
  try {
    const response = await fetch(`${BASE_URL}/turnos/${id}/estadias-abiertas${todas ? "?todas=true" : ""}`, { headers: await getAuthHeaders(authToken), cache: 'no-store' });
    if (!response.ok) return null;
    return (await response.json()) as EstadiaAbiertaTurno[];
  } catch {
    return null;
  }
};

// Cómo se llega al efectivo esperado: la pide el cierre después de cargar el conteo (arqueo ciego).
// El detalle de los cobros en efectivo de un turno (solo administración). null si no se pudo traer.
export const getCobrosEfectivo = async (id: string, authToken?: string): Promise<CobrosEfectivoTurno | null> => {
  try {
    const response = await fetch(`${BASE_URL}/turnos/${encodeURIComponent(id)}/cobros-efectivo`, { headers: await getAuthHeaders(authToken), cache: 'no-store' });
    if (!response.ok) return null;
    return (await response.json()) as CobrosEfectivoTurno;
  } catch {
    return null;
  }
};

export const getConciliacion = async (id: string, authToken?: string): Promise<ConciliacionCaja | null> => {
  try {
    const response = await fetch(`${BASE_URL}/turnos/${encodeURIComponent(id)}/conciliacion`, { headers: await getAuthHeaders(authToken), cache: 'no-store' });
    if (!response.ok) return null;
    return (await response.json()) as ConciliacionCaja | null;
  } catch {
    return null;
  }
};
