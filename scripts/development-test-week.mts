import { PrismaClient, Prisma, LaundryEventType } from "@prisma/client";
import { hash } from "bcryptjs";
import { createHash, createHmac } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

type Action = "create" | "verify" | "summary" | "remove";
const args = new Map(process.argv.slice(2).map((v, i, all) => v.startsWith("--") ? [v.slice(2), all[i + 1]?.startsWith("--") ? "true" : all[i + 1] ?? "true"] : ["", ""]));
const action = (args.get("action") ?? "summary") as Action;
const runId = args.get("run-id") ?? "";
const start = args.get("start") ?? "";
const execute = args.get("execute") === "true";
const confirm = args.get("confirm") === runId;
const url = process.env.AJAL_TEST_WEEK_DATABASE_URL;
const explicit = process.env.AJAL_TEST_WEEK_EXECUTION === "I_UNDERSTAND_THIS_IS_DISPOSABLE";

function refuse(message: string): never { throw new Error(`SAFETY REFUSAL: ${message}`); }
function safeTarget(value: string | undefined) {
  if (!value) refuse("AJAL_TEST_WEEK_DATABASE_URL is required; DATABASE_URL is intentionally ignored.");
  const parsed = new URL(value);
  const db = parsed.pathname.slice(1);
  if (!['127.0.0.1', 'localhost'].includes(parsed.hostname)) refuse("database must be loopback-only.");
  if (!/^ajaleye_test_week_[a-z0-9_]+$/i.test(db)) refuse("database name must start with ajaleye_test_week_.");
  if (!explicit) refuse("set AJAL_TEST_WEEK_EXECUTION=I_UNDERSTAND_THIS_IS_DISPOSABLE.");
  return { value, db };
}
if (!/^AJAL_TEST_WEEK_[A-Z0-9_-]+$/.test(runId)) refuse("--run-id must match AJAL_TEST_WEEK_<unique-id>.");
if (!['create', 'verify', 'summary', 'remove'].includes(action)) refuse("unknown --action.");
const target = safeTarget(url);
process.env.DATABASE_URL = target.value;
const prisma = new PrismaClient();
const id = (suffix: string) => `${runId}_${suffix}`;
const ref = (suffix: string) => `${runId}-${suffix}`;
const at = (day: number, hour: number, minute = 0) => {
  // Build from the supplied Lagos business date, then convert its local hour
  // to UTC. Scenario hours are all after midnight, so the business date is stable.
  const d = new Date(`${start}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + day); d.setUTCHours(hour - 1, minute, 0, 0); return d;
};
const payload = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const manifestPath = resolve(".tmp", "development-test-weeks", `${runId}.json`);

const accounts = [
  ['owner','Fictional Owner','OWNER',['*']],
  ['manager1','Fictional Operations Manager','MANAGER',['operations:read','tasks:assign','tasks:priority','tasks:due','tasks:reassign','tasks:review','tasks:request-explanation','hall.booking.manage','notifications:read']],
  ['manager2','Fictional Independent Manager','MANAGER',['operations:read','tasks:assign','tasks:review','hall.booking.manage','notifications:read']],
  ['reception','Fictional Reception Cashier','STAFF',['reservation.manage','order.create','order.view_assigned','payment.reception','variance.explain','task.execute']],
  ['indoor','Fictional Indoor Bar Server','STAFF',['order.create','order.view_assigned','payment.indoor_bar','variance.explain','task.execute']],
  ['lounge','Fictional Lounge Server','STAFF',['order.create','order.view_assigned','payment.lounge','variance.explain','task.execute']],
  ['kitchen','Fictional Kitchen Cook','STAFF',['kitchen.record_production','variance.explain','task.execute']],
  ['laundry','Fictional Laundry Attendant','STAFF',['laundry.manage','task.execute']],
  ['hallstaff','Fictional Hall Attendant','STAFF',['hall.manage','order.create','task.execute']],
  ['pos_rcp','Reception POS Centre','STAFF',['pos.login']], ['pos_ibr','Indoor Bar POS Centre','STAFF',['pos.login']], ['pos_lng','Lounge POS Centre','STAFF',['pos.login']],
  ['kitchen_station','Kitchen Station','STAFF',['kitchen.station']],
] as const;
const fixedStaffIds:Record<string,string>={reception:'FICCA',indoor:'FICSE',lounge:'FISER',kitchen:'FICCO',laundry:'FICAT',hallstaff:'FIATT',pos_rcp:'RCP-01',pos_ibr:'IBR-01',pos_lng:'LNG-01',kitchen_station:'KIT-01'};
const roomInventory = Array.from({length:19},(_,index)=>({
  number:String(101+index),
  type:index<8?'Standard':index<18?'Executive':'Suite',
}));
const reservationRoomNumbers=['101','102','109','110','119'] as const;

const orderDefs = [
  // day, key, outlet, staff, service, status, product keys/qty, payments
  [0,'ROOM1','hotel','reception','ROOM_SERVICE','COMPLETED',[['jollof',2],['water',2]],[['CASH',900000,'SETTLED']]],
  [1,'BAR1','bar','indoor','DINE_IN','COMPLETED',[['jollof',1],['beer',2]],[['POS_CARD',750000,'SETTLED']]],
  [1,'LOUNGE1','lounge','lounge','DINE_IN','OPEN',[['grill',2],['mocktail',2]],[['CASH',500000,'RECORDED']]],
  [2,'TAKE1','restaurant','reception','TAKEAWAY','SENT_TO_KITCHEN',[['jollof',3]],[]],
  [3,'ROOM2','hotel','reception','ROOM_SERVICE','READY',[['grill',1],['water',1]],[['ROOM_CHARGE',450000,'RECORDED']]],
  [4,'HALL1','restaurant','hallstaff','HALL_SERVICE','COMPLETED',[['jollof',10],['mocktail',10]],[['BANK_TRANSFER',3000000,'PENDING']]],
  [5,'BAR2','bar','indoor','DINE_IN','OPEN',[['beer',1]],[]],
  [6,'LOUNGE2','lounge','lounge','DINE_IN','COMPLETED',[['grill',1],['mocktail',1]],[['CASH',500000,'SETTLED'],['POS_CARD',250000,'SETTLED']]],
] as const;

async function create() {
  if (!execute) refuse("create requires --execute and the explicit environment flag.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || Number.isNaN(Date.parse(`${start}T00:00:00Z`))) refuse("create requires valid --start YYYY-MM-DD.");
  const propertyCount = await prisma.property.count();
  if (propertyCount !== 0) refuse("target contains business properties; use a fresh disposable database.");
  const password = process.env.AJAL_TEST_WEEK_PASSWORD;
  if (!password || password.length < 14) refuse("AJAL_TEST_WEEK_PASSWORD must be a non-committed 14+ character local secret.");
  const passwordHash = await hash(password, 10);
  const stationPassword = process.env.AJAL_TEST_WEEK_STATION_PASSWORD;
  if (!stationPassword || stationPassword.length < 14) refuse("AJAL_TEST_WEEK_STATION_PASSWORD must be a distinct non-committed 14+ character local secret.");
  if (stationPassword === password) refuse("AJAL_TEST_WEEK_STATION_PASSWORD must differ from AJAL_TEST_WEEK_PASSWORD.");
  const stationPasswordHash = await hash(stationPassword, 10);
  const staffPin = process.env.AJAL_TEST_WEEK_STAFF_PIN;
  if (!staffPin || !/^\d{4}$/.test(staffPin)) refuse("AJAL_TEST_WEEK_STAFF_PIN must be a non-committed four-digit test PIN.");
  const pinPepper = process.env.STAFF_PIN_PEPPER ?? process.env.AUTH_SECRET;
  if (!pinPepper || pinPepper.length < 32) refuse("STAFF_PIN_PEPPER or AUTH_SECRET must contain at least 32 characters so test PINs match the application verifier.");
  const transactionPinHash = async (userId:string) => hash(createHmac('sha256',pinPepper).update(`${userId}:${staffPin}`,'utf8').digest('base64url'),12);

  await prisma.$transaction(async tx => {
    await tx.property.create({data:{id:id('property'),name:`Fictional Ajaleye Test Hotel (${runId})`,currency:'NGN',timezone:'Africa/Lagos'}});
    const outletDefs = [['hotel','Test Hotel','HOTEL'],['restaurant','Test Restaurant','RESTAURANT'],['bar','Test Indoor Bar','BAR'],['lounge','Test Lounge','LOUNGE']] as const;
    for (const [key,name,type] of outletDefs) await tx.outlet.create({data:{id:id(`outlet_${key}`),propertyId:id('property'),name,code:`${runId}_${key}`.slice(-40),type}});
    for (const [key,name,role,permissions] of accounts) {const userId=id(`user_${key}`),individual=role==='STAFF'&&!key.startsWith('pos_')&&key!=='kitchen_station';await tx.user.create({data:{id:userId,propertyId:id('property'),email:`${runId.toLowerCase()}.${key}@example.test`,staffId:role==='STAFF'?fixedStaffIds[key]:null,ownerId:role==='OWNER'?id('owner'):null,name,passwordHash:key==='kitchen_station'?stationPasswordHash:passwordHash,transactionPinHash:individual?await transactionPinHash(userId):null,transactionPinVersion:individual?1:0,role,active:true,permissions:[...permissions]}})};
    const mappings: Record<string,string[]>={owner:['hotel','restaurant','bar','lounge'],manager1:['hotel','restaurant','bar','lounge'],manager2:['hotel','restaurant','bar','lounge'],reception:['hotel','restaurant'],indoor:['bar'],lounge:['lounge'],kitchen:['restaurant'],laundry:['hotel'],hallstaff:['restaurant'],pos_rcp:['hotel'],pos_ibr:['bar'],pos_lng:['lounge'],kitchen_station:['restaurant']};
    for (const [u, outs] of Object.entries(mappings)) for (const o of outs) await tx.userOutlet.create({data:{userId:id(`user_${u}`),outletId:id(`outlet_${o}`)}});
    for (const [name,price] of [['Standard',4500000],['Executive',6500000],['Suite',11000000]] as const) await tx.roomType.create({data:{id:id(`roomtype_${name.toLowerCase()}`),propertyId:id('property'),name,baseRateMinor:BigInt(price)}});
    for (const {type,number} of roomInventory) await tx.room.create({data:{id:id(`room_${number}`),outletId:id('outlet_hotel'),roomTypeId:id(`roomtype_${type.toLowerCase()}`),number,status:'AVAILABLE'}});
    await tx.hall.create({data:{id:id('hall'),propertyId:id('property'),name:'Fictional Test Hall',capacity:120,rentalRateMinor:15000000n}});
    for (const [name,cap] of [['Lounge T1',4],['Lounge T2',6]] as const) await tx.diningTable.create({data:{id:id(`table_${name.slice(-2)}`),outletId:id('outlet_lounge'),name,capacity:cap}});
    const products=[['jollof','Test Jollof Meal','FOOD',350000],['grill','Test Grilled Meal','FOOD',400000],['beer','Test Malt Drink','DRINK',200000],['mocktail','Test Mocktail','DRINK',350000],['water','Test Water','DRINK',100000]] as const;
    for(const [key,name,productionClass,priceMinor] of products) await tx.product.create({data:{id:id(`product_${key}`),propertyId:id('property'),name,sku:ref(`SKU-${key}`),category:productionClass==='FOOD'?'Food':'Drink',priceMinor:BigInt(priceMinor),productionClass}});
    for(const [service,item,price] of [['WASH_AND_IRON','Test Shirt',150000],['DRY_CLEAN','Test Suit',500000]] as const) await tx.laundryServiceRate.create({data:{id:id(`rate_${item.replace(' ','_')}`),propertyId:id('property'),service,itemName:item,unitPriceMinor:BigInt(price)}});
  });

  // Shifts, reservations and guests are setup around the deterministic historical clock.
  for (const [key,,,] of accounts.filter(a=>a[2]==='STAFF'&&!a[0].startsWith('pos_')&&a[0]!=='kitchen_station')) {
    const outlet = key==='indoor'?'bar':key==='lounge'?'lounge':key==='kitchen'||key==='hallstaff'?'restaurant':'hotel';
    // Production integrity requires the employee's shift to be active when its
    // append-only evidence is inserted. The historical shifts are closed only
    // after every scenario record has been created below.
    await prisma.shift.create({data:{id:id(`shift_${key}`),outletId:id(`outlet_${outlet}`),userId:id(`user_${key}`),terminalId:key==='indoor'?'IBR-01':key==='lounge'?'LNG-01':'RCP-01',duty:key==='kitchen'?'KITCHEN':key==='laundry'?'LAUNDRY':'ORDER_TAKING',openingCashMinor:key==='reception'?1000000n:0n,startedAt:at(0,6),endedAt:null,closeStatus:'ACTIVE',submittedAt:null}});
  }
  for (let i=0;i<5;i++) {
    await prisma.guest.create({data:{id:id(`guest_${i}`),propertyId:id('property'),name:`Fictional Guest ${i+1}`,phone:i===4?'+234000000000':null,email:null}});
    await prisma.reservation.create({data:{id:id(`reservation_${i}`),reference:ref(`RES-${i+1}`),roomId:id(`room_${reservationRoomNumbers[i]}`),guestId:id(`guest_${i}`),status:i===4?'CONFIRMED':i===3?'CHECKED_IN':'CHECKED_OUT',checkInAt:at(i,14),checkOutAt:at(Math.min(i+2,7),11),actualCheckInAt:i<4?at(i,14):null,actualCheckOutAt:i<3?at(i+2,10):null}});
  }
  await prisma.hallBooking.create({data:{id:id('hall_tentative'),reference:ref('HALL-TENT'),propertyId:id('property'),hallId:id('hall'),eventName:'Fictional Planning Hold',clientName:'Fictional Client A',startsAt:at(5,9),endsAt:at(5,12),bookingMinor:10000000n,status:'TENTATIVE',holdExpiresAt:at(4,18),createdById:id('user_manager1')}});
  await prisma.hallBooking.create({data:{id:id('hall_confirmed'),reference:ref('HALL-CONF'),propertyId:id('property'),hallId:id('hall'),eventName:'Fictional Test Reception',clientName:'Fictional Client B',startsAt:at(4,16),endsAt:at(4,22),bookingMinor:15000000n,status:'CONFIRMED',createdById:id('user_manager1'),confirmedById:id('user_manager1'),payments:{create:{id:id('hall_payment'),reference:ref('HPAY-1'),amountMinor:15000000n,receivedAt:at(2,12)}}}});

  const prices:Record<string,number>={jollof:350000,grill:400000,beer:200000,mocktail:350000,water:100000};
  const manifestOrders:Array<{reference:string;businessDay:number;orderingEmployee:string;servingEmployee:string;cashier:string;intendedPaymentPoint:string|null;actualPaymentPoint:string|null;totalMinor:number;collectedMinor:number;outstandingMinor:number;status:string}>=[];
  for(const [day,key,outlet,staff,service,status,items,payments] of orderDefs){
    const total=items.reduce((s,[p,q])=>s+prices[p]*q,0);
    const order=await prisma.order.create({data:{id:id(`order_${key}`),reference:ref(`ORD-${key}`),idempotencyKey:id(`order_${key}`),outletId:id(`outlet_${outlet}`),staffId:id(`user_${staff}`),shiftId:id(`shift_${staff}`),reservationId:key==='ROOM1'?id('reservation_0'):key==='ROOM2'?id('reservation_3'):null,hallBookingId:key==='HALL1'?id('hall_confirmed'):null,tableId:key.startsWith('LOUNGE')?id('table_T1'):null,status,serviceType:service,intendedPaymentPoint:key.startsWith('BAR')?'IBR-01':key.startsWith('LOUNGE')?'LNG-01':'RCP-01',serviceLocation:outlet,originDevice:key.startsWith('BAR')?'IBR-01':key.startsWith('LOUNGE')?'LNG-01':'RCP-01',subtotalMinor:BigInt(total),totalMinor:BigInt(total),completedAt:status==='COMPLETED'?at(day,20):null,createdAt:at(day,12),items:{create:items.map(([p,q])=>({id:id(`item_${key}_${p}`),productId:id(`product_${p}`),quantity:new Prisma.Decimal(q),unitPriceMinor:BigInt(prices[p]),totalMinor:BigInt(prices[p]*q),destination:p==='jollof'||p==='grill'?'KITCHEN':outlet==='bar'?'INDOOR_BAR':outlet==='lounge'?'LOUNGE':'KITCHEN'}))}}});
    let collected=0;
    for(let x=0;x<payments.length;x++){const [method,amount,pstatus]=payments[x];collected+=pstatus==='SETTLED'?amount:0;await prisma.payment.create({data:{id:id(`payment_${key}_${x}`),reference:ref(`PAY-${key}-${x}`),idempotencyKey:id(`payment_${key}_${x}`),orderId:order.id,outletId:id(`outlet_${outlet}`),staffId:id(`user_${staff}`),shiftId:id(`shift_${staff}`),method,status:pstatus,amountMinor:BigInt(amount),verifiedAt:pstatus==='SETTLED'?at(day,21):null,settledAt:pstatus==='SETTLED'?at(day,21):null,createdAt:at(day,21)}})}
    manifestOrders.push({reference:order.reference,businessDay:day,orderingEmployee:id(`user_${staff}`),servingEmployee:id(`user_${staff}`),cashier:id(`user_${staff}`),intendedPaymentPoint:order.intendedPaymentPoint,actualPaymentPoint:order.intendedPaymentPoint,totalMinor:total,collectedMinor:collected,outstandingMinor:Math.max(0,total-collected),status});
    const departments=[...new Set(items.map(([p])=>p==='jollof'||p==='grill'?'KITCHEN':outlet==='bar'?'INDOOR_BAR':outlet==='lounge'?'LOUNGE':'KITCHEN'))];
    for(const dep of departments){
      const producer=dep==='KITCHEN'?'kitchen':dep==='INDOOR_BAR'?'indoor':'lounge';
      const ticket=await prisma.productionTicket.create({data:{id:id(`ticket_${key}_${dep}`),reference:ref(`TKT-${key}-${dep}`),propertyId:id('property'),orderId:order.id,department:dep,status:key==='TAKE1'?'PREPARING':status==='OPEN'?'ACCEPTED':status==='READY'?'READY':'COLLECTED',createdAt:at(day,12,5)}});
      const depItems=items.filter(([p])=>(p==='jollof'||p==='grill'?'KITCHEN':outlet==='bar'?'INDOOR_BAR':outlet==='lounge'?'LOUNGE':'KITCHEN')===dep);
      for(const [p,q] of depItems){
        const base={propertyId:id('property'),ticketId:ticket.id,orderId:order.id,orderItemId:id(`item_${key}_${p}`),productId:id(`product_${p}`),department:dep,employeeId:id(`user_${producer}`),shiftId:id(`shift_${producer}`)};
        for(const [n,type,qty,reason] of [['a','ACCEPTED',q,null],['b','PREPARED',key==='TAKE1'?Math.max(1,q-1):q,null]] as const) await prisma.productionEvent.create({data:{id:id(`prod_${key}_${p}_${n}`),...base,type,quantity:new Prisma.Decimal(qty),reason,idempotencyKey:id(`prod_${key}_${p}_${n}`),payloadHash:payload([key,p,type,qty]),occurredAt:at(day,13)}});
      }
    }
  }

  // Controlled production exceptions and kitchen-only evidence.
  const baseTicket=await prisma.productionTicket.findUniqueOrThrow({where:{id:id('ticket_LOUNGE1_KITCHEN')}});
  for(const [suffix,type,qty,reason] of [['reject','REJECTED',1,'Quality check failed'],['remake','REMAKE',1,'Authorized remake'],['waste','WASTE',1,'Handling loss'],['extra','EXTRA',1,'Approved extra portion']] as const) await prisma.productionEvent.create({data:{id:id(`prod_exception_${suffix}`),propertyId:id('property'),ticketId:baseTicket.id,orderId:id('order_LOUNGE1'),orderItemId:id('item_LOUNGE1_grill'),productId:id('product_grill'),department:'KITCHEN',type,quantity:new Prisma.Decimal(qty),employeeId:id('user_kitchen'),shiftId:id('shift_kitchen'),reason,idempotencyKey:id(`prod_exception_${suffix}`),payloadHash:payload([suffix]),reviewStatus:'REVIEW_REQUIRED',occurredAt:at(2,15)}});
  const ko=await prisma.productionTicket.create({data:{id:id('ticket_kitchen_only'),reference:ref('TKT-KITCHEN-ONLY'),propertyId:id('property'),department:'KITCHEN',status:'READY'}});
  await prisma.productionEvent.create({data:{id:id('prod_kitchen_only'),propertyId:id('property'),ticketId:ko.id,productId:id('product_jollof'),department:'KITCHEN',type:'KITCHEN_ONLY',quantity:new Prisma.Decimal(2),employeeId:id('user_kitchen'),shiftId:id('shift_kitchen'),reason:'Fictional staff meal batch requiring review',idempotencyKey:id('prod_kitchen_only'),payloadHash:payload('kitchen-only'),reviewStatus:'REVIEW_REQUIRED',occurredAt:at(3,10)}});

  // Tasks, service responsibility, laundry and clarifications.
  const taskDefs=[['clean','HOUSEKEEPING','Completed room cleaning','HOUSEKEEPING','reception','COMPLETED','reservation_0'],['maint','MAINTENANCE','Repair fictional tap','MAINTENANCE','reception','IN_PROGRESS','reservation_2'],['ready','ROOM_READINESS','Inspect room readiness','HOUSEKEEPING','reception','ACKNOWLEDGED','reservation_3'],['hall','HALL_SETUP','Prepare fictional hall','HALL','hallstaff','ASSIGNED',null],['guest','GUEST_REQUEST','Fictional guest follow-up','RECEPTION','reception','COMPLETED','reservation_4']] as const;
  for(const [key,type,title,area,assignee,status,res] of taskDefs){const task=await prisma.operationalTask.create({data:{id:id(`task_${key}`),propertyId:id('property'),type,status,title,note:`${runId} operational test`,serviceArea:area,priority:key==='maint'?'HIGH':'NORMAL',reservationId:res?id(res):null,hallBookingId:key==='hall'?id('hall_confirmed'):null,assignedToId:id(`user_${assignee}`),createdById:id('user_manager1'),acknowledgedAt:['ACKNOWLEDGED','IN_PROGRESS','COMPLETED'].includes(status)?at(4,9):null,startedAt:['IN_PROGRESS','COMPLETED'].includes(status)?at(4,10):null,completedAt:status==='COMPLETED'?at(4,11):null,dueAt:at(5,10)}});await prisma.operationalTaskEvent.create({data:{id:id(`task_event_${key}`),taskId:task.id,actorId:id('user_manager1'),action:'ASSIGNED',toStatus:'ASSIGNED',idempotencyKey:id(`task_event_${key}`),payloadHash:payload(key),createdAt:at(4,8)}})}
  await prisma.serviceAssignment.create({data:{id:id('service_assignment'),propertyId:id('property'),orderId:id('order_LOUNGE1'),previousEmployeeId:id('user_lounge'),receivingEmployeeId:id('user_hallstaff'),requestedById:id('user_manager1'),approvedById:id('user_manager1'),reason:'Fictional service handover',status:'ACCEPTED',acceptedAt:at(2,18),idempotencyKey:id('service_assignment'),payloadHash:payload('handover'),acceptanceIdempotencyKey:id('service_assignment_accept'),acceptancePayloadHash:payload('accept')}});
  await prisma.order.update({where:{id:id('order_LOUNGE1')},data:{currentServiceEmployeeId:id('user_hallstaff')}});
  for(const [key,status,due,paid] of [['delivered','DELIVERED',2,true],['ready','READY',4,true],['overdue','WASHING',1,false]] as const){const rate=id('rate_Test_Shirt');const order=await prisma.laundryOrder.create({data:{id:id(`laundry_${key}`),reference:ref(`LDR-${key}`),propertyId:id('property'),guestName:`Fictional Laundry ${key}`,roomNumber:'101',itemSummary:'2 Test Shirts',service:'WASH_AND_IRON',status,paymentStatus:paid?'PAID':'UNPAID',amountMinor:300000n,dueAt:at(due,15),paidAt:paid?at(due,14):null,deliveredAt:status==='DELIVERED'?at(due,16):null,createdAt:at(0,9),items:{create:{id:id(`laundry_item_${key}`),serviceRateId:rate,itemNameSnapshot:'Test Shirt',quantity:2,unitPriceMinor:150000n,totalMinor:300000n}}}});const eventTypes:LaundryEventType[]=['RECEIVED','ITEM_COUNT_CONFIRMED',...(status==='WASHING'?['PROCESSING_STARTED' as const]:['PROCESSING_STARTED' as const,'READY' as const,...(status==='DELIVERED'?['DELIVERED' as const]:[])])];for(const [n,type] of eventTypes.entries()) await prisma.laundryEvent.create({data:{id:id(`laundry_event_${key}_${n}`),laundryOrderId:order.id,actorId:id('user_laundry'),type,itemCount:n<2?2:null,note:key==='overdue'&&n===2?'Fictional missing-item incident recorded separately':null,idempotencyKey:id(`laundry_event_${key}_${n}`),payloadHash:payload([key,n]),createdAt:at(Math.min(due,6),9+n)}})}
  await prisma.laundryEvent.create({data:{id:id('laundry_incident'),laundryOrderId:id('laundry_overdue'),actorId:id('user_laundry'),type:'INCIDENT',itemCount:1,note:'One fictional item reported damaged',idempotencyKey:id('laundry_incident'),payloadHash:payload('incident'),createdAt:at(2,12)}});
  const vc=await prisma.varianceCase.create({data:{id:id('variance_pending'),reference:ref('VAR-PENDING'),propertyId:id('property'),orderId:id('order_LOUNGE1'),orderItemId:id('item_LOUNGE1_grill'),productionTicketId:id('ticket_LOUNGE1_KITCHEN'),salesStaffId:id('user_lounge'),kitchenStaffId:id('user_kitchen'),salesQuantity:new Prisma.Decimal(2),kitchenQuantity:new Prisma.Decimal(1),status:'PENDING_REVIEW',detectionRule:'PRODUCTION_QUANTITY_MISMATCH',sourceType:'ProductionTicket',sourceId:id('ticket_LOUNGE1_KITCHEN'),sourceVersion:0,evidence:{runId},respondents:{create:[{id:id('respondent_lounge'),userId:id('user_lounge'),role:'ORDERING_STAFF'},{id:id('respondent_kitchen'),userId:id('user_kitchen'),role:'PRODUCTION_STAFF'}]}}});
  await prisma.varianceCaseResponse.create({data:{id:id('variance_response'),caseId:vc.id,respondentId:id('respondent_kitchen'),userId:id('user_kitchen'),kind:'INITIAL',explanation:'Fictional item rejected during quality check.',idempotencyKey:id('variance_response'),payloadHash:payload('response'),verificationRef:id('verification_variance')}});
  await prisma.varianceCaseRespondent.update({where:{id:id('respondent_kitchen')},data:{status:'SUBMITTED',submittedAt:at(3,16)}});
  const resolved=await prisma.varianceCase.create({data:{id:id('variance_resolved'),reference:ref('VAR-RESOLVED'),propertyId:id('property'),productionEventId:id('prod_exception_extra'),productId:id('product_grill'),salesQuantity:new Prisma.Decimal(0),kitchenQuantity:new Prisma.Decimal(1),status:'OPERATIONALLY_RESOLVED',detectionRule:'EXTRA_REVIEW',sourceType:'ProductionEvent',sourceId:id('prod_exception_extra'),sourceVersion:0,evidence:{runId}}});
  await prisma.varianceCaseDecision.create({data:{id:id('variance_decision'),caseId:resolved.id,managerId:id('user_manager2'),type:'OPERATIONALLY_RESOLVED',reason:'Fictional operational review completed; no financial decision.',idempotencyKey:id('variance_decision'),payloadHash:payload('decision')}});

  // Cash snapshots: one exact receipt, one shortage with follow-up, one pending.
  const cashSpecs=[['match','reception','pos_rcp','manager1',1250000,1250000,'RECEIVED'],['short','indoor','pos_ibr','manager2',800000,750000,'RECEIVED'],['pending','lounge','pos_lng','manager1',500000,500000,'ASSIGNED']] as const;
  for(const [key,cashier,pos,manager,expected,submitted,hstatus] of cashSpecs){const hand=await prisma.cashHandover.create({data:{id:id(`handover_${key}`),reference:ref(`HND-${key}`),propertyId:id('property'),shiftId:id(`shift_${cashier}`),cashierId:id(`user_${cashier}`),posAccountId:id(`user_${pos}`),terminalId:pos==='pos_rcp'?'RCP-01':pos==='pos_ibr'?'IBR-01':'LNG-01',submittedAt:at(6,22),expectedCashMinor:BigInt(expected),submittedCashMinor:BigInt(submitted),sourceReferences:{runId},status:hstatus}});const assignment=await prisma.cashHandoverAssignment.create({data:{id:id(`handover_assignment_${key}`),propertyId:id('property'),handoverId:hand.id,managerId:id(`user_${manager}`),assignedById:id('user_owner'),status:hstatus==='RECEIVED'?'COMPLETED':'ACTIVE',assignedAt:at(6,22,5)}});if(hstatus==='RECEIVED'){const count=await prisma.cashHandoverCount.create({data:{id:id(`handover_count_${key}`),handoverId:hand.id,assignmentId:assignment.id,managerId:id(`user_${manager}`),countedAt:at(6,22,15),countedCashMinor:BigInt(submitted),expectedDifferenceMinor:BigInt(submitted-expected),submittedDifferenceMinor:0n,note:'Blind independent fictional count'}});if(key==='short'){const req=await prisma.cashHandoverAction.create({data:{id:id('handover_action_short'),propertyId:id('property'),handoverId:hand.id,assignmentId:assignment.id,actorId:id(`user_${manager}`),type:'REQUEST_EXPLANATION',status:'RESPONDED',note:'Explain fictional shortage',idempotencyKey:id('handover_action_short'),payloadHash:payload('action'),respondedAt:at(6,22,30)}});await prisma.cashHandoverResponse.create({data:{id:id('handover_response_short'),propertyId:id('property'),handoverId:hand.id,requestId:req.id,cashierId:id(`user_${cashier}`),respondingEmployeeId:id(`user_${cashier}`),type:'EXPLANATION',explanation:'Fictional recount confirmed the recorded shortage.',idempotencyKey:id('handover_response_short'),payloadHash:payload('response'),verificationJti:id('handover_response_proof'),submittedAt:at(6,22,35)}})}await prisma.cashHandoverReceipt.create({data:{id:id(`handover_receipt_${key}`),handoverId:hand.id,assignmentId:assignment.id,countId:count.id,managerId:id(`user_${manager}`),idempotencyKey:id(`handover_receipt_${key}`),payloadHash:payload(['receipt',key]),verificationJti:id(`handover_receipt_proof_${key}`),receivedAt:at(6,22,45),receivedCashMinor:BigInt(submitted),expectedDifferenceMinor:BigInt(submitted-expected),submittedDifferenceMinor:0n,explanation:key==='short'?'Shortage retained for review':null,decision:'RECEIVED',reviewStatus:key==='short'?'OPEN':'NOT_REQUIRED'}})} }

  // Inventory, delivery shortage and pending purchase request.
  const supplier=await prisma.supplier.create({data:{id:id('supplier'),propertyId:id('property'),name:`${runId} Fictional Supplier`}});
  for(const [p,qty,reorder,outlet] of [['jollof',40,10,'restaurant'],['grill',4,6,'restaurant'],['beer',30,10,'bar'],['mocktail',25,8,'lounge']] as const){const inv=await prisma.inventoryItem.create({data:{id:id(`inventory_${p}`),outletId:id(`outlet_${outlet}`),productId:id(`product_${p}`),quantity:new Prisma.Decimal(qty),reorderLevel:new Prisma.Decimal(reorder),unit:'portion'}});await prisma.stockMovement.create({data:{id:id(`stock_open_${p}`),reference:ref(`STOCK-${p}`),idempotencyKey:id(`stock_open_${p}`),inventoryItemId:inv.id,outletId:id(`outlet_${outlet}`),staffId:id('user_reception'),type:'RECEIPT',quantity:new Prisma.Decimal(qty),reason:`${runId} opening stock`,createdAt:at(0,7)}})}
  await prisma.goodsReceipt.create({data:{id:id('receipt'),reference:ref('GRN-1'),idempotencyKey:id('receipt'),propertyId:id('property'),outletId:id('outlet_restaurant'),supplierId:supplier.id,receivedById:id('user_reception'),invoiceNumber:ref('INV-1'),notes:'Delivered 8 of 10 fictional packages; shortage retained.',receivedAt:at(3,8),items:{create:{id:id('receipt_item'),productId:id('product_jollof'),packagingUnit:'package',unitsPerPackage:new Prisma.Decimal(1),packagesPurchased:new Prisma.Decimal(8),totalUnits:new Prisma.Decimal(8),purchaseCostMinor:1600000n,sellingPriceMinor:350000n}}}});
  await prisma.purchaseOrder.create({data:{id:id('purchase'),reference:ref('PO-1'),idempotencyKey:id('purchase'),propertyId:id('property'),outletId:id('outlet_restaurant'),supplierId:supplier.id,requestedById:id('user_manager1'),expectedDeliveryAt:at(8,10),priority:'NORMAL',notes:'Fictional low-stock replenishment awaiting owner approval',status:'PENDING_APPROVAL',totalMinor:4000000n,items:{create:{id:id('purchase_item'),productId:id('product_grill'),purchaseUnit:'portion',quantity:new Prisma.Decimal(20),estimatedUnitCostMinor:200000n,estimatedTotalMinor:4000000n}}}});
  await prisma.notification.createMany({data:[{id:id('notification_low'),propertyId:id('property'),userId:id('user_manager1'),type:'LOW_STOCK',title:'Stock attention required',body:'A configured item is below its reorder level.',entityType:'InventoryItem',entityId:id('inventory_grill'),createdAt:at(5,8)},{id:id('notification_guest'),propertyId:id('property'),userId:id('user_reception'),type:'ROOM_ISSUE',title:'Guest follow-up assigned',body:'A fictional guest request requires attention.',entityType:'OperationalTask',entityId:id('task_guest'),createdAt:at(5,9)}]});

  for (const [key,,,] of accounts.filter(a=>a[2]==='STAFF'&&!a[0].startsWith('pos_')&&a[0]!=='kitchen_station')) {
    await prisma.shift.update({where:{id:id(`shift_${key}`)},data:{endedAt:at(6,23),closeStatus:key==='reception'?'SUBMITTED':'CLOSED',submittedAt:at(6,23)}});
  }

  const daily=Array.from({length:7},(_,day)=>{const rows=manifestOrders.filter(o=>o.businessDay===day);return {date:at(day,12).toISOString().slice(0,10),recordedSalesMinor:rows.reduce((s,o)=>s+o.totalMinor,0),paymentsCollectedMinor:rows.reduce((s,o)=>s+o.collectedMinor,0),outstandingMinor:rows.reduce((s,o)=>s+o.outstandingMinor,0)}});
  const manifest={schemaVersion:1,runId,property:{id:id('property'),name:`Fictional Ajaleye Test Hotel (${runId})`,timezone:'Africa/Lagos'},businessDates:daily.map(d=>d.date),scenarioReferences:{orders:manifestOrders.map(o=>o.reference),hall:[ref('HALL-TENT'),ref('HALL-CONF')],handovers:['match','short','pending'].map(k=>ref(`HND-${k}`))},orders:manifestOrders,financialDefinitions:{recordedSales:'Order.totalMinor once per non-cancelled fictional order; room-charge posting is included once.',paymentsCollected:'Only SETTLED Payment.amountMinor; pending transfers and recorded room charges are excluded.',outstanding:'max(order total minus settled payments, zero), without item-level payment allocation.',cashHandovers:'Durable expected/submitted/received snapshots; not sales.',refunds:'None.',complimentary:'None.'},daily,weekly:{recordedSalesMinor:daily.reduce((s,d)=>s+d.recordedSalesMinor,0),paymentsCollectedMinor:daily.reduce((s,d)=>s+d.paymentsCollectedMinor,0),outstandingMinor:daily.reduce((s,d)=>s+d.outstandingMinor,0)},expectedVisibility:{manager:'References, quantities, stages, responsibility, timing, tasks, clarification and settlement status; no prices/totals/costs.',owner:'Authorized operational records and financial totals.',staff:'Own outlet/duty/assignment records only.'},unsupported:['No authoritative debtor/contact-attempt model exists; outstanding order and minimal guest contact are recorded, but no fabricated debt workflow.','No item-level payment allocation exists; quantity paid is not inferred.','No general inventory consumption linkage from production events exists; opening/receipt movements are recorded without fabricated sale consumption.']};
  await mkdir(resolve('.tmp','development-test-weeks'),{recursive:true}); await writeFile(manifestPath,JSON.stringify(manifest,null,2));
  const accessPath=resolve('.tmp','development-test-weeks',`${runId}-local-access.txt`);
  await writeFile(accessPath,[`Run: ${runId}`,`Property: ${manifest.property.name}`,`Local password (all fictional test accounts): ${password}`,`Four-digit staff PIN: ${staffPin}`,'','Shared station sign-ins:','Reception POS Centre: RCP-01','Indoor Bar POS Centre: IBR-01','Lounge POS Centre: LNG-01','Kitchen Station: KIT-01',`Kitchen Station password: ${stationPassword}`,'','Individual operational staff:','Reception employee: FICCA','Indoor Bar employee: FICSE','Lounge employee: FISER','Kitchen employee: FICCO','Laundry employee: FICAT','Hall employee: FIATT','','Owner and manager sign-ins:',...accounts.filter(a=>['owner','manager1','manager2'].includes(a[0])).map(a=>`${a[1]}: ${runId.toLowerCase()}.${a[0]}@example.test`),'','Every individual action uses the four-digit staff PIN. KIT-01 is a production-only station, has no POS permission or shift, and never becomes the responsible employee.'].join('\n'),{mode:0o600});
  console.log(JSON.stringify({created:true,runId,database:target.db,propertyId:id('property'),manifest:manifestPath,dates:manifest.businessDates,credentialsPrinted:false},null,2));
}

async function summary() {
  const property=await prisma.property.findUnique({where:{id:id('property')}}); if(!property) refuse("run not found in target database.");
  const [users,rooms,orders,payments,productionEvents,tasks,laundry,handovers,cases,events]=await Promise.all([prisma.user.count({where:{propertyId:property.id}}),prisma.room.count({where:{outlet:{propertyId:property.id}}}),prisma.order.count({where:{outlet:{propertyId:property.id}}}),prisma.payment.count({where:{outlet:{propertyId:property.id}}}),prisma.productionEvent.count({where:{propertyId:property.id}}),prisma.operationalTask.count({where:{propertyId:property.id}}),prisma.laundryOrder.count({where:{propertyId:property.id}}),prisma.cashHandover.count({where:{propertyId:property.id}}),prisma.varianceCase.count({where:{propertyId:property.id}}),prisma.operationalEvent.count({where:{propertyId:property.id}})]);
  console.log(JSON.stringify({runId,database:target.db,property:property.name,counts:{users,rooms,orders,payments,productionEvents,tasks,laundry,handovers,varianceCases:cases,operationalEvents:events},removal:"Dispose the dedicated database; immutable event triggers intentionally prevent row cleanup."},null,2));
}

async function verify() {
  const property=await prisma.property.findUnique({where:{id:id('property')}}); if(!property) refuse("run not found.");
  const checks:Record<string,boolean>={};
  const actualRooms=await prisma.room.findMany({where:{outlet:{propertyId:property.id}},select:{number:true,roomType:{select:{name:true}}},orderBy:{number:'asc'}});
  checks.roomMix=actualRooms.length===roomInventory.length&&actualRooms.every((room,index)=>room.number===roomInventory[index].number&&room.roomType.name===roomInventory[index].type);
  checks.singleHall=(await prisma.hall.count({where:{propertyId:property.id,active:true}}))===1;
  checks.noIndoorTables=(await prisma.diningTable.count({where:{outletId:id('outlet_bar')}}))===0;
  checks.posAccountsNotActors=(await prisma.order.count({where:{staffId:{in:['pos_rcp','pos_ibr','pos_lng'].map(k=>id(`user_${k}`))}}}))===0 && (await prisma.payment.count({where:{staffId:{in:['pos_rcp','pos_ibr','pos_lng'].map(k=>id(`user_${k}`))}}}))===0;
  const station=await prisma.user.findUnique({where:{staffId:'KIT-01'},include:{outlets:true,shifts:true}});
  checks.kitchenStationBoundary=!!station&&station.active&&station.role==='STAFF'&&station.permissions.length===1&&station.permissions[0]==='kitchen.station'&&!station.transactionPinHash&&station.shifts.length===0&&station.outlets.some(row=>row.outletId===id('outlet_restaurant'));
  const individualIds=['reception','indoor','lounge','kitchen','laundry','hallstaff'].map(key=>id(`user_${key}`));
  const individuals=await prisma.user.findMany({where:{id:{in:individualIds}},select:{staffId:true,transactionPinHash:true,transactionPinVersion:true}});
  checks.nameBasedStaffIds=individuals.length===individualIds.length&&individuals.every(user=>!!user.staffId&&/^[A-Z]{2,5}$/.test(user.staffId));
  checks.individualTransactionPins=individuals.length===individualIds.length&&individuals.every(user=>!!user.transactionPinHash&&user.transactionPinVersion>=1);
  checks.kitchenStationNotActor=(await prisma.productionEvent.count({where:{propertyId:property.id,employeeId:id('user_kitchen_station')}}))===0&&(await prisma.order.count({where:{staffId:id('user_kitchen_station')}}))===0;
  checks.productionAttribution=(await prisma.productionEvent.count({where:{propertyId:property.id,employeeId:id('user_kitchen')}}))>0;
  checks.shortagePreserved=(await prisma.cashHandoverReceipt.findUnique({where:{id:id('handover_receipt_short')}}))?.expectedDifferenceMinor===-50000n;
  checks.pendingHandover=(await prisma.cashHandover.findUnique({where:{id:id('handover_pending')}}))?.status==='ASSIGNED';
  checks.unverifiedTransfer=(await prisma.payment.findUnique({where:{id:id('payment_HALL1_0')}}))?.status==='PENDING';
  // Mirror the manager-safe order allowlist as a database-backed projection.
  // The application loader is separately covered by manager-safe-data tests.
  const managerProjection=await prisma.order.findMany({where:{outlet:{propertyId:property.id}},select:{id:true,reference:true,status:true,serviceType:true,serviceLocation:true,intendedPaymentPoint:true,createdAt:true,staff:{select:{id:true,name:true}},currentServiceEmployee:{select:{id:true,name:true}},items:{select:{id:true,quantity:true,destination:true,product:{select:{name:true}}}},productionTickets:{select:{reference:true,department:true,status:true,version:true}},tasks:{select:{id:true,type:true,status:true,priority:true,dueAt:true}}}});
  checks.managerProjectionBoundary=!/totalMinor|priceMinor|amountMinor|subtotalMinor|costMinor/.test(JSON.stringify(managerProjection));
  const manifest=JSON.parse(await (await import('node:fs/promises')).readFile(manifestPath,'utf8'));
  const scenarioReferences=manifest.scenarioReferences.orders as string[];
  const agg=await prisma.order.aggregate({where:{outlet:{propertyId:property.id},reference:{in:scenarioReferences},status:{notIn:['CANCELLED','VOIDED']}},_sum:{totalMinor:true}}); const paid=await prisma.payment.aggregate({where:{outlet:{propertyId:property.id},order:{is:{reference:{in:scenarioReferences}}},status:'SETTLED'},_sum:{amountMinor:true}});
  checks.ownerSalesMatch=BigInt(manifest.weekly.recordedSalesMinor)===agg._sum.totalMinor;
  checks.ownerCollectionsMatch=BigInt(manifest.weekly.paymentsCollectedMinor)===paid._sum.amountMinor;
  const failed=Object.entries(checks).filter(([,ok])=>!ok).map(([name])=>name); console.log(JSON.stringify({runId,database:target.db,checks,passed:failed.length===0,failed},null,2)); if(failed.length) process.exitCode=1;
}

async function remove() {
  const property=await prisma.property.findUnique({where:{id:id('property')}}); const counts=property?{properties:await prisma.property.count(),runProperty:property.name}:null;
  console.log(JSON.stringify({dryRun:!execute,runId,database:target.db,found:!!property,counts,action:execute?'REFUSED_IN_PROCESS':'Drop the dedicated database with the documented db:drop command after supplying the exact run ID.'},null,2));
  if(execute){if(!confirm) refuse(`remove requires --confirm ${runId}.`);refuse("row deletion is disabled because evidence is append-only; dispose the dedicated database with scripts/development-test-week-db.ps1 drop.");}
}

try { if(action==='create') await create(); else if(action==='verify') await verify(); else if(action==='summary') await summary(); else await remove(); } finally { await prisma.$disconnect(); }
