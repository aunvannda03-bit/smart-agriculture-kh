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
  'cultivation/pineapple': P('pineapple'), 'cultivation/pumpkin': P('pumpkin'), 'cultivation/tomato': P('tomato'), 'cultivation/lettuce': P('lettuce'),
  'livestock/chicken': P('chicken'), 'aquaculture/eel': P('eel'), 'aquaculture/marine': P('marine'),
  'livestock/cattle': P('sector-livestock'), 'aquaculture/fish': P('sector-aquaculture'), 'rubber/technique': P('sector-rubber'),
};

export const itemPhoto = (sector: string, item: string): string | null => ITEM_PHOTO[`${sector}/${item}`] ?? null;

/** Photos from Wikimedia Commons (free licences): who took them and under which licence. */
export const PHOTO_CREDITS: { title: string; author: string; license: string; url: string }[] = [
  { title: 'Free Range Chickens', author: 'Martin Addison', license: 'CC BY-SA 2.0', url: 'https://commons.wikimedia.org/wiki/File:Free_Range_Chickens_-_geograph.org.uk_-_395034.jpg' },
  { title: 'Monopterus albus', author: '—', license: 'Public domain', url: 'https://commons.wikimedia.org/wiki/File:Monopterus_albus_5.jpg' },
  { title: 'Lettuce plant', author: 'daSupremo', license: 'CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:Lettuce_plant.jpg' },
  { title: 'MH Lochailort (fish farm)', author: 'Osclay', license: 'CC BY-SA 2.0', url: 'https://commons.wikimedia.org/wiki/File:MH_Lochailort.jpg' },
  { title: 'Pumpkin field', author: 'Tony Bennett', license: 'CC BY-SA 2.0', url: 'https://commons.wikimedia.org/wiki/File:Pumpkin_field_-_geograph.org.uk_-_232609.jpg' },
  { title: 'Rajče (tomato)', author: 'Karelj', license: 'Public domain', url: 'https://commons.wikimedia.org/wiki/File:Raj%C4%8De1.jpg' },
  { title: 'A pineapple plant', author: 'ASally Ruth', license: 'CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:A_pineapple_plant.jpg' },
];
