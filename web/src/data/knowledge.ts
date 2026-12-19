// Agricultural knowledge: the structure the owner set out (sector → group → item → topic).
// Admins write the content for each topic (text, photos, PDF) — see features/knowledge.
// The same structure filters the library (category → item).

export interface Label { km: string; en: string }
export interface KItem extends Label { id: string }
export interface KGroup extends Label { id: string; items: KItem[] }
export interface KSector extends Label { id: SectorId; groups: KGroup[]; topics: KItem[]; /** Items are themselves the topics (rubber). */ flat?: boolean }
export type SectorId = 'cultivation' | 'livestock' | 'aquaculture' | 'rubber';

const i = (id: string, km: string, en: string): KItem => ({ id, km, en });

/** Topics for every crop (example given for rice). */
const CROP_TOPICS: KItem[] = [
  i('variety', 'ការជ្រើសរើសពូជ', 'Choosing varieties'),
  i('land', 'ការរៀបចំដី និងការភ្ជួររាស់', 'Land preparation and ploughing'),
  i('nursery', 'ការរៀបចំថ្នាល និងការសាបព្រោះ', 'Nursery beds and sowing'),
  i('planting', 'ការដាំដុះ និងការស្ទូង', 'Planting and transplanting'),
  i('fertilizer', 'ការប្រើប្រាស់ជី', 'Using fertilizer'),
  i('water', 'ការគ្រប់គ្រងទឹក', 'Water management'),
  i('protection', 'ការការពារជំងឺ និងសត្វល្អិត', 'Disease and pest protection'),
  i('harvest', 'ការប្រមូលផល', 'Harvesting'),
  i('storage', 'ការសម្ងួត និងការរក្សាទុក', 'Drying and storage'),
  i('market', 'ទីផ្សារ និងតម្លៃ', 'Market and prices'),
];
const LIVESTOCK_TOPICS: KItem[] = [
  i('breed', 'ការជ្រើសរើសពូជ', 'Choosing breeds'),
  i('housing', 'ទ្រុង និងទីតាំងចិញ្ចឹម', 'Housing and site'),
  i('feeding', 'ចំណី និងការផ្ដល់ចំណី', 'Feed and feeding'),
  i('health', 'សុខភាព វ៉ាក់សាំង និងជំងឺ', 'Health, vaccination and disease'),
  i('breeding', 'ការបង្កាត់ពូជ និងការថែកូន', 'Breeding and young animals'),
  i('hygiene', 'អនាម័យ និងសុវត្ថិភាពជីវសាស្ត្រ', 'Hygiene and biosecurity'),
  i('market', 'ការលក់ និងទីផ្សារ', 'Selling and markets'),
];
const AQUA_TOPICS: KItem[] = [
  i('site', 'ការរៀបចំស្រះ ឬកន្លែងចិញ្ចឹម', 'Pond or site preparation'),
  i('seed', 'ការជ្រើសរើសកូន និងពូជ', 'Choosing fry and stock'),
  i('feeding', 'ចំណី និងការផ្ដល់ចំណី', 'Feed and feeding'),
  i('water', 'គុណភាពទឹក', 'Water quality'),
  i('health', 'ជំងឺ និងការការពារ', 'Disease and prevention'),
  i('harvest', 'ការប្រមូលផល', 'Harvesting'),
  i('market', 'ការលក់ និងទីផ្សារ', 'Selling and markets'),
];

export const SECTORS: KSector[] = [
  {
    id: 'cultivation', km: 'ការដាំដុះដំណាំ', en: 'Crop cultivation', topics: CROP_TOPICS,
    groups: [
      { id: 'field', km: 'ដំណាំស្រូវ និងដំណាំចម្ការ', en: 'Rice and field crops', items: [
        i('rice', 'ដំណាំស្រូវ', 'Rice'), i('maize', 'ដំណាំពោត', 'Maize'), i('beans', 'ដំណាំសណ្ដែក', 'Beans'), i('cassava', 'ដំណាំដំឡូង', 'Cassava and potatoes'),
        i('sugarcane', 'ដំណាំអំពៅ', 'Sugarcane'), i('sesame', 'ដំណាំល្ង', 'Sesame'), i('mixed_field', 'ដំណាំចម្រុះ', 'Mixed cropping'), i('other_field', 'ដំណាំផ្សេងៗ', 'Other field crops'),
      ] },
      { id: 'fruit', km: 'ដំណាំហូបផ្លែ', en: 'Fruit crops', items: [
        i('watermelon', 'ដំណាំឪឡឹក', 'Watermelon'), i('jackfruit', 'ដំណាំខ្នុរ', 'Jackfruit'), i('papaya', 'ដំណាំល្ហុង', 'Papaya'), i('coconut', 'ដំណាំដូង', 'Coconut'),
        i('banana', 'ដំណាំចេក', 'Banana'), i('citrus', 'ដំណាំក្រូច', 'Citrus'), i('durian', 'ដំណាំធូរេន', 'Durian'), i('mango', 'ដំណាំស្វាយ', 'Mango'),
        i('cashew', 'ដំណាំស្វាយចន្ទី', 'Cashew'), i('pineapple', 'ដំណាំម្នាស់', 'Pineapple'), i('lychee', 'ដំណាំគូលែន', 'Lychee'), i('longan', 'ដំណាំមៀន', 'Longan'),
        i('dragonfruit', 'ដំណាំស្រកានាគ', 'Dragon fruit'), i('custard_apple', 'ដំណាំទៀប', 'Custard apple'), i('guava', 'ដំណាំត្របែក', 'Guava'), i('soursop', 'ដំណាំសាវម៉ាវ', 'Soursop'),
      ] },
      { id: 'vegetables', km: 'ដំណាំបន្លែ', en: 'Vegetables', items: [
        i('kale', 'ដំណាំខាត់ណា', 'Chinese kale'), i('mustard', 'ដំណាំស្ពៃ', 'Mustard greens'), i('carrot', 'ដំណាំការ៉ុត', 'Carrot'), i('radish', 'ដំណាំឆៃថាវ', 'Radish'),
        i('wax_gourd', 'ដំណាំត្រឡាច', 'Wax gourd'), i('sponge_gourd', 'ដំណាំននោង', 'Sponge gourd'), i('pumpkin', 'ដំណាំល្ពៅ', 'Pumpkin'), i('cucumber', 'ដំណាំត្រសក់', 'Cucumber'),
        i('tomato', 'ដំណាំប៉េងប៉ោះ', 'Tomato'), i('morning_glory', 'ដំណាំត្រកួន', 'Morning glory'), i('eggplant', 'ដំណាំត្រប់', 'Eggplant'), i('chili', 'ដំណាំម្ទេស', 'Chili'),
        i('taro', 'ដំណាំត្រាវ', 'Taro'), i('garlic_onion', 'ដំណាំខ្ទឹម', 'Garlic and onion'), i('bottle_gourd', 'ដំណាំឃ្លោក', 'Bottle gourd'), i('bitter_gourd', 'ដំណាំម្រះ', 'Bitter gourd'),
        i('lettuce', 'ដំណាំសាលាដ', 'Lettuce'), i('mushroom', 'ដំណាំផ្សិត', 'Mushrooms'), i('other_veg', 'ដំណាំបន្លែផ្សេងៗ', 'Other vegetables'),
      ] },
      { id: 'industrial', km: 'ដំណាំឧស្សាហកម្ម និងដំណាំពាណិជ្ជកម្មផ្សេងៗ', en: 'Industrial and commercial crops', items: [
        i('flowers', 'ដំណាំផ្កា', 'Flowers'), i('pepper', 'ដំណាំម្រេច', 'Pepper'), i('bamboo', 'ដំណាំទំពាំង', 'Bamboo'), i('moringa', 'ដំណាំម្រុំ', 'Moringa'), i('other_industrial', 'ដំណាំផ្សេងៗ', 'Other crops'),
      ] },
    ],
  },
  {
    id: 'livestock', km: 'ការចិញ្ចឹមសត្វ', en: 'Livestock', topics: LIVESTOCK_TOPICS,
    groups: [{ id: 'animals', km: 'ការចិញ្ចឹមសត្វ', en: 'Livestock', items: [
      i('chicken', 'ការចិញ្ចឹមមាន់', 'Chickens'), i('duck', 'ការចិញ្ចឹមទា', 'Ducks'), i('pig', 'ការចិញ្ចឹមជ្រូក', 'Pigs'), i('cattle', 'ការចិញ្ចឹមគោ', 'Cattle'),
      i('bee', 'ការចិញ្ចឹមឃ្មុំ', 'Bees'), i('goat', 'ការចិញ្ចឹមពពែ', 'Goats'), i('earthworm', 'ការចិញ្ចឹមជន្លេន', 'Earthworms'), i('insects', 'ការចិញ្ចឹមសត្វល្អិត', 'Insects (crickets…)'),
      i('wildlife', 'ព័ត៌មានអំពីសត្វព្រៃ', 'About wildlife'), i('birds', 'ព័ត៌មានអំពីសត្វស្លាប', 'About birds'), i('other_animals', 'ការចិញ្ចឹមសត្វផ្សេងៗ', 'Other animals'),
    ] }],
  },
  {
    id: 'aquaculture', km: 'វារីវប្បកម្ម', en: 'Aquaculture', topics: AQUA_TOPICS,
    groups: [{ id: 'aqua', km: 'វារីវប្បកម្ម', en: 'Aquaculture', items: [
      i('fish', 'ការចិញ្ចឹមត្រី', 'Fish'), i('frog', 'ការចិញ្ចឹមកង្កែប', 'Frogs'), i('eel', 'ការចិញ្ចឹមអន្ទង់', 'Eels'), i('prawn', 'ការចិញ្ចឹមបង្កង', 'Freshwater prawns'),
      i('freshwater', 'វារីវប្បកម្មទឹកសាប', 'Freshwater aquaculture'), i('marine', 'វារីវប្បកម្មទឹកប្រៃ', 'Marine aquaculture'), i('turtle', 'ការចិញ្ចឹមកន្ធាយ', 'Soft-shell turtles'),
    ] }],
  },
  {
    id: 'rubber', km: 'កៅស៊ូ', en: 'Rubber', flat: true,
    topics: [],
    groups: [{ id: 'rubber', km: 'កៅស៊ូ', en: 'Rubber', items: [
      i('technique', 'បច្ចេកទេសដាំដុះកៅស៊ូ', 'Growing techniques'), i('variety', 'ការជ្រើសរើសពូជកៅស៊ូ', 'Choosing clones'),
      i('planting', 'ការរៀបចំដី និងដាំកៅស៊ូ', 'Land preparation and planting'), i('care', 'ការថែទាំ និងដាក់ជី', 'Care and fertilizer'),
      i('protection', 'ការការពារជំងឺ និងសត្វល្អិត', 'Disease and pest protection'), i('tapping', 'បច្ចេកទេសចៀរជ័រកៅស៊ូ', 'Tapping'),
      i('processing', 'ការប្រមូលផល និងកែច្នៃជ័រកៅស៊ូ', 'Collecting and processing latex'), i('market', 'ទីផ្សារ និងតម្លៃកៅស៊ូ', 'Market and prices'),
    ] }],
  },
];

export const sectorById = (id: string) => SECTORS.find((s) => s.id === id);
export function findItem(sectorId: string, itemId: string) {
  const s = sectorById(sectorId);
  for (const g of s?.groups ?? []) {
    const it = g.items.find((x) => x.id === itemId);
    if (it) return { sector: s!, group: g, item: it };
  }
  return null;
}
/** Topics shown for an item: the sector's topics, or — for a flat sector — the item is the topic. */
export const topicsFor = (s: KSector) => (s.flat ? [{ id: 'main', km: '', en: '' }] : s.topics);
export const allItems = (s: KSector) => s.groups.flatMap((g) => g.items);
export const label = (l: Label, lang: string) => (lang === 'km' ? l.km : l.en);

/** Library categories, with the knowledge items as sub-categories for the four sectors. */
export const DOC_CATS = ['policy', 'officers', 'crops', 'livestock', 'aquaculture', 'rubber', 'diseases', 'pests', 'soil', 'fertilizer', 'pesticide_safety', 'organic', 'post_harvest', 'water', 'report', 'other'] as const;
const CAT_SECTOR: Record<string, SectorId> = { crops: 'cultivation', livestock: 'livestock', aquaculture: 'aquaculture', rubber: 'rubber' };
/** Sub-categories for a library category, grouped as in the knowledge structure (empty if none). */
export function subcategoriesFor(cat: string): { group: Label; items: KItem[] }[] {
  const s = sectorById(CAT_SECTOR[cat] ?? '');
  return s ? s.groups.map((g) => ({ group: g, items: g.items })) : [];
}
export function subcategoryLabel(cat: string, id: string | null | undefined, lang: string) {
  for (const g of subcategoriesFor(cat)) { const it = g.items.find((x) => x.id === id); if (it) return label(it, lang); }
  return null;
}
