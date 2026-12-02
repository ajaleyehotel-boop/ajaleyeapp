import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";

const url = process.env.PRODUCTION_TEST_DATABASE_URL;
const enabled = Boolean(url);
let pool: Pool;
const run = randomUUID().slice(0, 8);
const id = (name: string) => `prodtest_${run}_${name}`;

function assertDisposable(value: string) {
  const parsed = new URL(value);
  if (!['127.0.0.1', 'localhost'].includes(parsed.hostname) || !parsed.pathname.slice(1).startsWith('ajaleye_handover_disposable_')) {
    throw Error("Refusing non-disposable production test database");
  }
}

describe.skipIf(!enabled)("authoritative production PostgreSQL integrity", () => {
  beforeAll(async () => {
    assertDisposable(url!);
    pool = new Pool({ connectionString: url, max: 6 });
    await pool.query(
      `INSERT INTO "Property"(id,name,"updatedAt") VALUES($1,'Production test',now()),($2,'Other property',now())`,
      [id("property"), id("other_property")],
    );
    await pool.query(
      `INSERT INTO "Outlet"(id,"propertyId",name,code,type) VALUES($1,$2,'Lounge outlet',$3,'LOUNGE')`,
      [id("outlet"), id("property"), `K${run}`],
    );
    for (const [name, role, property] of [
      ["server", "STAFF", id("property")],
      ["cook", "STAFF", id("property")],
      ["other", "STAFF", id("other_property")],
    ] as const) {
      await pool.query(
        `INSERT INTO "User"(id,"propertyId",email,"staffId",name,role,"updatedAt") VALUES($1,$2,$3,$4,$5,$6,now())`,
        [id(name), property, `${name}-${run}@test.invalid`, `${name}-${run}`, name, role],
      );
    }
    await pool.query(
      `INSERT INTO "User"(id,"propertyId",email,"staffId",name,role,permissions,active,"updatedAt") VALUES($1,$2,$3,$4,'Kitchen station','STAFF',ARRAY['kitchen.station']::TEXT[],TRUE,now())`,
      [id("station"), id("property"), `station-${run}@test.invalid`, `station-${run}`],
    );
    await pool.query(
      `INSERT INTO "User"(id,"propertyId",email,"staffId",name,role,permissions,active,"updatedAt") VALUES($1,$2,$3,'LNG-01','Lounge POS','STAFF',ARRAY['pos.login']::TEXT[],TRUE,now())`,
      [id("lounge_pos"), id("property"), `lounge-pos-${run}@test.invalid`],
    );
    await pool.query(
      `INSERT INTO "UserOutlet"("userId","outletId") VALUES($1,$3),($2,$3)`,
      [id("server"), id("lounge_pos"), id("outlet")],
    );
    await pool.query(
      `INSERT INTO "Shift"(id,"outletId","userId","terminalId",duty) VALUES($1,$2,$3,'KITCHEN-TEST','KITCHEN')`,
      [id("shift"), id("outlet"), id("cook")],
    );
    await pool.query(
      `INSERT INTO "Product"(id,"propertyId",name,sku,category,"priceMinor","productionClass") VALUES($1,$2,'Rice',$3,'Meals',1000,'FOOD'),($4,$2,'Water',$5,'Drinks',500,'DRINK')`,
      [id("product"), id("property"), `SKU-${run}`, id("drink"), `DRINK-${run}`],
    );
    await pool.query(
      `INSERT INTO "Order"(id,reference,"idempotencyKey","outletId","staffId",status,"intendedPaymentPoint","updatedAt") VALUES($1,$2,$3,$4,$5,'SENT_TO_KITCHEN','LOUNGE',now())`,
      [id("order"), `ORD-${run}`, id("order_key"), id("outlet"), id("server")],
    );
    await pool.query(
      `INSERT INTO "OrderItem"(id,"orderId","productId",quantity,"unitPriceMinor","totalMinor",destination) VALUES($1,$2,$3,3,1000,3000,'KITCHEN'),($4,$2,$5,1,500,500,'LOUNGE')`,
      [id("item"), id("order"), id("product"), id("lounge_item"), id("drink")],
    );
    await pool.query(
      `INSERT INTO "ProductionTicket"(id,reference,"propertyId","orderId",department,"updatedAt") VALUES($1,$2,$3,$4,'KITCHEN',now()),($5,$6,$3,$4,'LOUNGE',now())`,
      [id("ticket"), `PRD-K-${run}`, id("property"), id("order"), id("lounge_ticket"), `PRD-L-${run}`],
    );
  });

  afterAll(async () => {
    if (pool) await pool.end();
  });

  it("accepts append-only partial production and rejects duplicate intent", async () => {
    await pool.query(
      `INSERT INTO "ProductionEvent"(id,"propertyId","ticketId","orderId","orderItemId","productId",department,type,quantity,"employeeId","shiftId","idempotencyKey","payloadHash") VALUES($1,$2,$3,$4,$5,$6,'KITCHEN','PREPARED',1,$7,$8,$9,'hash')`,
      [id("event1"), id("property"), id("ticket"), id("order"), id("item"), id("product"), id("cook"), id("shift"), id("intent")],
    );
    await expect(pool.query(
      `INSERT INTO "ProductionEvent"(id,"propertyId","ticketId","orderId","orderItemId","productId",department,type,quantity,"employeeId","shiftId","idempotencyKey","payloadHash") VALUES($1,$2,$3,$4,$5,$6,'KITCHEN','PREPARED',1,$7,$8,$9,'hash')`,
      [id("event2"), id("property"), id("ticket"), id("order"), id("item"), id("product"), id("cook"), id("shift"), id("intent")],
    )).rejects.toMatchObject({ code: "23505" });
    expect((await pool.query(
      `SELECT sum(quantity)::int total FROM "ProductionEvent" WHERE "ticketId"=$1 AND type='PREPARED'`,
      [id("ticket")],
    )).rows[0].total).toBe(1);
  });

  it("accepts a no-shift Kitchen station event with separate worker and device attribution", async () => {
    await pool.query(
      `INSERT INTO "ProductionEvent"(id,"propertyId","ticketId","orderId","orderItemId","productId",department,type,quantity,"employeeId","stationAccountId","deviceId",reason,"idempotencyKey","payloadHash") VALUES($1,$2,$3,$4,$5,$6,'KITCHEN','ISSUED',0,$7,$8,'kitchen-device-1','Nothing issued',$9,'hash')`,
      [id("station_event"), id("property"), id("ticket"), id("order"), id("item"), id("product"), id("cook"), id("station"), id("station_intent")],
    );
    expect((await pool.query(
      `SELECT "employeeId","shiftId","stationAccountId","deviceId",quantity::int FROM "ProductionEvent" WHERE id=$1`,
      [id("station_event")],
    )).rows[0]).toMatchObject({
      employeeId: id("cook"),
      shiftId: null,
      stationAccountId: id("station"),
      deviceId: "kitchen-device-1",
      quantity: 0,
    });
  });

  it("accepts a no-shift Lounge POS event attributed to the original server", async () => {
    await pool.query(
      `INSERT INTO "ProductionEvent"(id,"propertyId","ticketId","orderId","orderItemId","productId",department,type,quantity,"employeeId","stationAccountId","deviceId","idempotencyKey","payloadHash") VALUES($1,$2,$3,$4,$5,$6,'LOUNGE','PREPARED',1,$7,$8,'lounge-device-1',$9,'hash')`,
      [id("lounge_pos_event"), id("property"), id("lounge_ticket"), id("order"), id("lounge_item"), id("drink"), id("server"), id("lounge_pos"), id("lounge_pos_intent")],
    );
    expect((await pool.query(
      `SELECT "employeeId","shiftId","stationAccountId","deviceId" FROM "ProductionEvent" WHERE id=$1`,
      [id("lounge_pos_event")],
    )).rows[0]).toMatchObject({
      employeeId: id("server"),
      shiftId: null,
      stationAccountId: id("lounge_pos"),
      deviceId: "lounge-device-1",
    });
  });

  it("rejects invalid station provenance and non-Kitchen station use", async () => {
    await expect(pool.query(
      `INSERT INTO "ProductionEvent"(id,"propertyId","ticketId","orderId","orderItemId","productId",department,type,quantity,"employeeId","shiftId","stationAccountId","deviceId","idempotencyKey","payloadHash") VALUES($1,$2,$3,$4,$5,$6,'KITCHEN','ISSUED',1,$7,$8,$9,'kitchen-device-1',$10,'hash')`,
      [id("both_sources"), id("property"), id("ticket"), id("order"), id("item"), id("product"), id("cook"), id("shift"), id("station"), id("both_sources_intent")],
    )).rejects.toMatchObject({ code: "23514" });
    await expect(pool.query(
      `INSERT INTO "ProductionEvent"(id,"propertyId","ticketId","orderId","orderItemId","productId",department,type,quantity,"employeeId","stationAccountId","idempotencyKey","payloadHash") VALUES($1,$2,$3,$4,$5,$6,'KITCHEN','ISSUED',1,$7,$8,$9,'hash')`,
      [id("missing_device"), id("property"), id("ticket"), id("order"), id("item"), id("product"), id("cook"), id("station"), id("missing_device_intent")],
    )).rejects.toMatchObject({ code: "23514" });
    await expect(pool.query(
      `INSERT INTO "ProductionEvent"(id,"propertyId","ticketId","orderId","orderItemId","productId",department,type,quantity,"employeeId","stationAccountId","deviceId","idempotencyKey","payloadHash") VALUES($1,$2,$3,$4,$5,$6,'LOUNGE','ISSUED',1,$7,$8,'kitchen-device-1',$9,'hash')`,
      [id("station_lounge"), id("property"), id("lounge_ticket"), id("order"), id("lounge_item"), id("drink"), id("cook"), id("station"), id("station_lounge_intent")],
    )).rejects.toMatchObject({ code: "23514" });
    await pool.query(`UPDATE "User" SET active=FALSE,"updatedAt"=now() WHERE id=$1`, [id("station")]);
    await expect(pool.query(
      `INSERT INTO "ProductionEvent"(id,"propertyId","ticketId","orderId","orderItemId","productId",department,type,quantity,"employeeId","stationAccountId","deviceId","idempotencyKey","payloadHash") VALUES($1,$2,$3,$4,$5,$6,'KITCHEN','ISSUED',1,$7,$8,'kitchen-device-1',$9,'hash')`,
      [id("inactive_station"), id("property"), id("ticket"), id("order"), id("item"), id("product"), id("cook"), id("station"), id("inactive_station_intent")],
    )).rejects.toMatchObject({ code: "23514" });
  });

  it("rejects cross-property or wrong-employee evidence", async () => {
    await expect(pool.query(
      `INSERT INTO "ProductionEvent"(id,"propertyId","ticketId","orderId","orderItemId","productId",department,type,quantity,"employeeId","shiftId","idempotencyKey","payloadHash") VALUES($1,$2,$3,$4,$5,$6,'KITCHEN','WASTE',1,$7,$8,$9,'hash')`,
      [id("bad"), id("property"), id("ticket"), id("order"), id("item"), id("product"), id("other"), id("shift"), id("badintent")],
    )).rejects.toMatchObject({ code: "23514" });
  });

  it("preserves evidence, original staff, ordered quantity and routing snapshots", async () => {
    await expect(pool.query(`UPDATE "ProductionEvent" SET quantity=2 WHERE id=$1`, [id("event1")])).rejects.toMatchObject({ code: "23514" });
    await expect(pool.query(`UPDATE "Order" SET "staffId"=$1 WHERE id=$2`, [id("cook"), id("order")])).rejects.toMatchObject({ code: "23514" });
    await expect(pool.query(`UPDATE "OrderItem" SET quantity=4 WHERE id=$1`, [id("item")])).rejects.toMatchObject({ code: "23514" });
    await expect(pool.query(`UPDATE "OrderItem" SET destination='LOUNGE' WHERE id=$1`, [id("item")])).rejects.toMatchObject({ code: "23514" });
    await expect(pool.query(`UPDATE "OrderItem" SET "productId"=$1 WHERE id=$2`, [id("other_product"), id("item")])).rejects.toMatchObject({ code: "23514" });
  });

  it("allows only one concurrent version claim", async () => {
    const a = await pool.connect();
    const b = await pool.connect();
    try {
      await Promise.all([a.query("BEGIN"), b.query("BEGIN")]);
      const first = a.query(`UPDATE "ProductionTicket" SET status='ACCEPTED',version=version+1 WHERE id=$1 AND version=0`, [id("ticket")]);
      const second = b.query(`UPDATE "ProductionTicket" SET status='ACCEPTED',version=version+1 WHERE id=$1 AND version=0`, [id("ticket")]);
      const resultA = await first;
      await a.query("COMMIT");
      const resultB = await second;
      await b.query("COMMIT");
      expect([resultA.rowCount, resultB.rowCount].sort()).toEqual([0, 1]);
    } finally {
      a.release();
      b.release();
    }
  });
});
