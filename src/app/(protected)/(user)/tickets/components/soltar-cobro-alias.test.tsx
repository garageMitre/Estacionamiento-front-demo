/** @jest-environment jsdom */
// Cerrar con la X un cobro por alias que espera: no queda buscando. El backend mira una última vez
// y decide; la pantalla solo cuenta lo que pasó (llegó la plata, o hay una para elegir al volver).
import { waitFor } from '@testing-library/react';
import { soltarCobroAlias } from './cobro-alias';
import { soltarCobroAliasAction } from '@/actions/mercadopago/verificacion-alias.action';
import { toast } from '@/lib/toast';
import type { CobroAlias } from '@/types/verificacion-alias.type';

jest.mock('@/actions/mercadopago/verificacion-alias.action', () => ({
  consultarCobroAliasAction: jest.fn(),
  cancelarCobroAliasAction: jest.fn(),
  asignarTransferenciaAliasAction: jest.fn(),
  ampliarCobroAliasAction: jest.fn(),
  soltarCobroAliasAction: jest.fn(),
}));
jest.mock('@/lib/toast', () => ({ toast: { error: jest.fn(), success: jest.fn(), info: jest.fn() } }));

const cobro = (cambios: Partial<CobroAlias> = {}) => ({ id: 'alias-1', registrationId: 'reg', estado: 'ESPERANDO', importe: 1500, ...cambios }) as CobroAlias;

beforeEach(() => jest.clearAllMocks());

test('sin cobro abierto no pide nada', () => {
  soltarCobroAlias(null);
  soltarCobroAlias(cobro({ estado: 'CANCELADO' }));
  soltarCobroAlias(cobro({ estado: 'CONFIRMADO' }));
  expect(soltarCobroAliasAction).not.toHaveBeenCalled();
});

test('esperando y sin transferencia: se suelta en silencio', async () => {
  jest.mocked(soltarCobroAliasAction).mockResolvedValue({ datos: cobro({ estado: 'CANCELADO' }) });
  const alCobrarse = jest.fn();
  soltarCobroAlias(cobro(), alCobrarse);
  await waitFor(() => expect(soltarCobroAliasAction).toHaveBeenCalledWith('alias-1'));
  await Promise.resolve();
  expect(alCobrarse).not.toHaveBeenCalled();
  expect(toast.success).not.toHaveBeenCalled();
  expect(toast.info).not.toHaveBeenCalled();
});

test('la transferencia entró entre dos consultas: se avisa que quedó cobrado', async () => {
  const confirmado = cobro({ estado: 'CONFIRMADO', salidaRegistrada: true });
  jest.mocked(soltarCobroAliasAction).mockResolvedValue({ datos: confirmado });
  const alCobrarse = jest.fn();
  soltarCobroAlias(cobro(), alCobrarse);
  await waitFor(() => expect(alCobrarse).toHaveBeenCalledWith(confirmado));
  expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/^Llegó la transferencia de .*1\.500.*: el cobro quedó registrado\.$/));
});

test('en revisión queda abierto y se avisa que hay una para elegir al volver', async () => {
  jest.mocked(soltarCobroAliasAction).mockResolvedValue({ datos: cobro({ estado: 'REVISION' }) });
  const alCobrarse = jest.fn();
  soltarCobroAlias(cobro({ estado: 'REVISION' }), alCobrarse);
  await waitFor(() => expect(toast.info).toHaveBeenCalledWith(expect.stringMatching(/Al volver a abrir el auto, elegí/)));
  expect(alCobrarse).not.toHaveBeenCalled();
});
