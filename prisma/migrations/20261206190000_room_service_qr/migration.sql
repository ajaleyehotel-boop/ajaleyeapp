ALTER TABLE "Room" ADD COLUMN "roomServiceQrToken" TEXT;
CREATE UNIQUE INDEX "Room_roomServiceQrToken_key" ON "Room"("roomServiceQrToken");
