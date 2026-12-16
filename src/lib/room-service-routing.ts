export const guestOrderSource = "guest-room-service";

export const pendingGuestOrder = {
 originDevice:guestOrderSource,
 status:"OPEN",
 productionTickets:{none:{}},
} as const;
