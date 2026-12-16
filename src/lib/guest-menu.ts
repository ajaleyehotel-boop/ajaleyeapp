export type GuestProduct = {
  id: string;
  name: string;
  category: string;
  productionClass: "FOOD" | "DRINK" | null;
  priceMinor: number;
};

type Choice = { product: GuestProduct; soup: string; protein: string };
export type GuestMenuCard = {
  id: string;
  name: string;
  category: string;
  choices: Choice[];
};

const swallowName = /^(Pounded yam|Poundo yam|Semovita|Amala|Eba|Semo|Fufu|Wheat|Lafun)(?:,\s*|\s+and\s+)(.+)$/i;
const proteinName = /^(.*?)\s+—\s+(Beef|Goat meat|Chicken|Fish)$/i;

export const extraProteinPageSize = 5;
export const isExtraProteinCategory = (category: string) => /extra.*(?:meat|protein)/i.test(category);

export function groupGuestMenu(products: GuestProduct[]) {
  const cards = new Map<string, GuestMenuCard>();
  for (const product of products) {
    const food = product.productionClass === "FOOD";
    const protein = food ? product.name.match(proteinName) : null;
    const dish = protein?.[1] ?? product.name;
    const swallow = food ? dish.match(swallowName) : null;
    const name = swallow?.[1] ?? dish;
    const id = swallow || protein ? JSON.stringify([product.category, name]) : product.id;
    const card = cards.get(id) ?? { id, name, category: product.category, choices: [] };
    card.choices.push({ product, soup: swallow?.[2] ?? "", protein: protein?.[2] ?? "" });
    cards.set(id, card);
  }
  return [...cards.values()];
}
