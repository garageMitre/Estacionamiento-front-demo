'use server';
import { corregirPase, eliminarPase, pasarAPase, type PaseElegido } from '@/services/tickets.service';
import type { TicketRegistrationForDay } from '@/types/ticket-registration-for-day.type';

type Resultado = { pase?: TicketRegistrationForDay; error?: string; code?: string };

export async function corregirPaseAction(id: string, cambios: { licensePlate?: string; vehicleType?: string; desde?: string }): Promise<Resultado> {
  try { return await corregirPase(id, cambios); }
  catch { return { error: 'No se pudo corregir la estadía. Revisá la conexión e intentá de nuevo.' }; }
}

export async function pasarAPaseAction(id: string, pase: PaseElegido): Promise<Resultado> {
  try { return await pasarAPase(id, pase); }
  catch { return { error: 'No se pudo pasar a estadía por día. Revisá la conexión e intentá de nuevo.' }; }
}

export async function eliminarPaseAction(id: string): Promise<{ ok?: true; error?: string }> {
  try { return await eliminarPase(id); }
  catch { return { error: 'No se pudo eliminar la estadía. Revisá la conexión e intentá de nuevo.' }; }
}
