import type { OutletType, ProductProductionClass } from "@prisma/client";

export const salesOutlets = ["HOTEL", "RESTAURANT", "BAR", "LOUNGE", "CAR_WASH"] as const;
export type SalesOutlet = typeof salesOutlets[number];
export type SalesLine = { destination: string; totalMinor: bigint; product: { productionClass: ProductProductionClass | null } };

export function saleOutlet(line: SalesLine, original: OutletType): SalesOutlet {
  if (line.product.productionClass === "FOOD") return "RESTAURANT";
  if (line.product.productionClass !== "DRINK" && line.destination === "KITCHEN") return "RESTAURANT";
  if (original === "BAR" || original === "LOUNGE") return "BAR";
  if (line.destination === "LOUNGE") return "BAR";
  if (line.destination === "INDOOR_BAR") return "BAR";
  return original;
}

export function saleWeights(order: { outlet: { type: OutletType }; items: SalesLine[]; serviceType?: string }) {
  if (order.serviceType === "CAR_WASH") return new Map<SalesOutlet, bigint>([["CAR_WASH", 1n]]);
  const weights = new Map<SalesOutlet, bigint>();
  for (const item of order.items) {
    const outlet = saleOutlet(item, order.outlet.type);
    weights.set(outlet, (weights.get(outlet) ?? 0n) + item.totalMinor);
  }
  if ([...weights.values()].every(amount => amount <= 0n)) {
    return new Map<SalesOutlet, bigint>([[weights.keys().next().value ?? (order.outlet.type === "LOUNGE" ? "BAR" : order.outlet.type), 1n]]);
  }
  return new Map([...weights].filter(([, amount]) => amount > 0n));
}

/** Divide order-level fees, discounts and refunds without losing kobo. */
export function allocateSale(amount: bigint, weights: ReadonlyMap<SalesOutlet, bigint>) {
  const positive = amount < 0n ? -amount : amount;
  const total = [...weights.values()].reduce((sum, value) => sum + value, 0n);
  const shares = [...weights].map(([outlet, weight]) => ({
    outlet, share: positive * weight / total, remainder: positive * weight % total,
  }));
  shares.sort((a, b) => a.remainder === b.remainder ? salesOutlets.indexOf(a.outlet) - salesOutlets.indexOf(b.outlet) : a.remainder > b.remainder ? -1 : 1);
  const spare = positive - shares.reduce((sum, part) => sum + part.share, 0n);
  return new Map(shares.map(({ outlet, share }, index) => [
    outlet, (share + (BigInt(index) < spare ? 1n : 0n)) * (amount < 0n ? -1n : 1n),
  ]));
}

export function emptyOutletSales() {
  return { HOTEL: { salesMinor: 0, completed: 0 }, RESTAURANT: { salesMinor: 0, completed: 0 }, BAR: { salesMinor: 0, completed: 0 }, LOUNGE: { salesMinor: 0, completed: 0 }, CAR_WASH: { salesMinor: 0, completed: 0 } };
}

