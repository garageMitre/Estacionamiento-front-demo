import { tenantFetch as fetch } from '@/lib/tenant-fetch';
import { getAuthHeaders } from '@/lib/auth';
import { leerRespuesta } from '@/lib/fallos-backend';
import {
  AdicionalEmpresa,
  CobroAlias,
  ConfiguracionAlias,
  DisponibilidadAlias,
} from '@/types/verificacion-alias.type';

const BASE_URL = process.env.NEXT_PUBLIC_API_URL;

// El backend contesta { code, message } en los rechazos de negocio (transferencia ya usada,
// adicional no habilitado): se muestra el mensaje real. Un 429 o un 502 del proxy (texto o HTML)
// lanza un FalloBackend transitorio, con su categoría, en vez de un error de JSON.
async function pedir<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: await getAuthHeaders(),
    cache: 'no-store',
  });
  return leerRespuesta<T>(response, `${init?.method ?? 'GET'} ${path}`, 'No se pudo completar el pedido.');
}

const enviar = (body?: unknown): RequestInit => ({
  method: 'POST',
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

// ─── Mostrador ─────────────────────────────────────────────────────────────

export const disponibilidadAlias = () => pedir<DisponibilidadAlias>('/mercadopago/alias/disponibilidad');

export const iniciarCobroAlias = (registrationId: string, tipo: 'HORA' | 'ABONO' | 'INQUILINO' = 'HORA', datos?: { monto?: number; receiptIds?: string[]; nota?: string; alIngresar?: boolean; anticipoMinutos?: number; anticipoEtiqueta?: string }) =>
  pedir<CobroAlias>('/mercadopago/alias/cobros', enviar({ ...datos, registrationId, tipo }));

// null si la estadía nunca esperó una transferencia.
export const cobroAliasDeEstadia = (registrationId: string, tipo: 'HORA' | 'ABONO' | 'INQUILINO' = 'HORA') =>
  pedir<CobroAlias | null>(`/mercadopago/alias/cobros/estadia/${registrationId}?tipo=${tipo}`);

export const consultarCobroAlias = (id: string) => pedir<CobroAlias>(`/mercadopago/alias/cobros/${id}`);

export const asignarTransferenciaAlias = (id: string, operacionId: string) =>
  pedir<CobroAlias>(`/mercadopago/alias/cobros/${id}/asignar`, enviar({ operacionId }));

export const ampliarCobroAlias = (id: string) => pedir<CobroAlias>(`/mercadopago/alias/cobros/${id}/ampliar`, enviar());

export const cancelarCobroAlias = (id: string) => pedir<CobroAlias>(`/mercadopago/alias/cobros/${id}/cancelar`, enviar());

// Cerrar la pantalla con la X: el backend mira una última vez y cancela solo si sigue esperando.
export const soltarCobroAlias = (id: string) =>
  pedir<CobroAlias>(`/mercadopago/alias/cobros/${id}/cancelar`, enviar({ soloSiEspera: true }));

// ─── Administrador de la empresa ───────────────────────────────────────────

export const configuracionAlias = () => pedir<ConfiguracionAlias>('/mercadopago/verificacion-alias');

export const configurarAlias = (cambios: { activa: boolean; alias?: string }) =>
  pedir<ConfiguracionAlias>('/mercadopago/verificacion-alias', {
    method: 'PATCH',
    body: JSON.stringify(cambios),
  });

// ─── Super admin ───────────────────────────────────────────────────────────

export const adicionalesDeEmpresa = (empresaId: string) =>
  pedir<AdicionalEmpresa[]>(`/tenancy/empresas/${empresaId}/adicionales`);

export const editarAdicionalDeEmpresa = (
  empresaId: string,
  codigo: string,
  cambios: { habilitado?: boolean; precioMensual?: number },
) =>
  pedir<AdicionalEmpresa[]>(`/tenancy/empresas/${empresaId}/adicionales/${codigo}`, {
    method: 'PUT',
    body: JSON.stringify(cambios),
  });
