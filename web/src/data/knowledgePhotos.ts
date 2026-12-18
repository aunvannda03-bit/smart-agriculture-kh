// Photos on the knowledge cards that ship with the app (public/knowledge/*.webp, from the owner).
// Cards without one show an admin's photo (chosen in the app) or a coloured tile until one is added.
const P = (f: string) => `/knowledge/${f}.webp`;

export const SECTOR_PHOTO: Record<string, string> = {
  cultivation: P('sector-cultivation'), livestock: P('sector-livestock'), aquaculture: P('sector-aquaculture'), rubber: P('sector-rubber'),
};

const ITEM_PHOTO: Record<string, string> = {
  'cultivation/rice': P('rice'), 'cultivation/maize': P('maize'), 'cultivation/beans': P('beans'), 'cultivation/cassava': P('cassava'),
  'cultivation/sugarcane': P('sugarcane'), 'cultivation/sesame': P('sesame'), 'cultivation/mixed_field': P('mixed_field'),
  'cultivation/watermelon': P('watermelon'), 'cultivation/jackfruit': P('jackfruit'), 'cultivation/papaya': P('papaya'), 'cultivation/coconut': P('coconut'),
  'cultivation/banana': P('banana'), 'cultivation/citrus': P('citrus'), 'cultivation/durian': P('durian'), 'cultivation/mango': P('mango'), 'cultivation/cashew': P('cashew'),
  'livestock/cattle': P('sector-livestock'), 'aquaculture/fish': P('sector-aquaculture'), 'rubber/technique': P('sector-rubber'),
};

export const itemPhoto = (sector: string, item: string): string | null => ITEM_PHOTO[`${sector}/${item}`] ?? null;
