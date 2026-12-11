import { BoxList, DetalleComisionPago } from "./box-list.type";
import { TicketType } from "./ticket.type";

export const TICKET_TIME_TYPE = ['DIA', 'SEMANA', 'SEMANA_Y_DIA', 'MES', 'MES_Y_DIA'] as const;
export type TicketTimeType = (typeof TICKET_TIME_TYPE)[number];

export type TicketRegistrationForDay = {
    id: string;
    entryOperatorName?: string | null;
    exitOperatorName?: string | null;
    paymentOperatorName?: string | null;
    description: string;
    price: number;
    weeks: number;
    days: number;
    months: number;
    dateNow: Date | null;
    // Desde cuándo está, si se corrigió o salió de una estadía por hora (null = desde createdAt).
    desde?: string | null;
    createdAt?: string;
    ticketTimeType: TicketTimeType;
    vehicleType: TicketType;
    firstNameCustomer: string;
    lastNameCustomer: string;
    vehiclePlateCustomer: string;
    paid: boolean;
    retired: boolean;
    retiredAt?: string | null;
    paymentMetodo: 'CASH' | 'TRANSFER' | 'MERCADOPAGO' | null;
    // Cobrada en efectivo: lo que se declaró recibir y el vuelto (null si no se guardó).
    efectivoRecibido?: number | null;
    vuelto?: number | null;
    medioPagoDetalle?: string;
    comisionPagoEstimada?: DetalleComisionPago;
    boxList: BoxList;
}
