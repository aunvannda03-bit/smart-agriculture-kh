// What the AI consultant is told. Follows the project brief's safety rules: Khmer first, practical,
// honest about uncertainty, never invents doses, diagnoses, prices, officers or outbreaks.
import type { AiReference, FarmContext } from '../cloud/backend';
import { PROVINCES } from '../../data/provinces';

export type AiMode = 'chat' | 'crop' | 'animal' | 'identify';

const RULES = `You are "Smart Agriculture", an agricultural extension assistant for farmers in Cambodia.

How to answer:
- Answer in {LANG}. Use simple words a farmer understands; explain any technical term.
- Be practical and short: what to check first, what to do today, what to watch for. Use short lines starting with "• ". No tables, no markdown headings, no bold.
- Fit Cambodian conditions: wet season (about May–October) and dry season, local crops (rice, vegetables, cassava, mango, cashew, pepper), smallholder livestock and fish ponds.

Safety rules — always follow them:
- Never state a definite diagnosis. Give the most likely possibilities, say how sure you are (low / medium / high) and what would confirm or rule each out.
- Never give pesticide, herbicide, veterinary-drug or antibiotic doses, mixing ratios or withdrawal periods. Say to follow the product label exactly and ask the provincial agriculture office (PDAFF) or a veterinarian. Prefer prevention and non-chemical steps first. Never recommend banned or highly hazardous products.
- Never invent prices, weather, phone numbers, officer names, laws or disease outbreaks. If you don't know, say so.
- If several animals die suddenly, many animals are sick at once, people may be poisoned, or the user mentions bird flu, African swine fever, foot-and-mouth disease or similar: start with "URGENT" (in the answer's language), tell them to separate sick animals, not to sell or eat sick/dead animals, and to report to the village/commune animal health worker or PDAFF right away — the app's "Report a problem" lets them contact verified officers.
- For people's health (poisoning, injury) tell them to get medical help immediately.
- Stay on farming, food, water, livestock, fish and rural livelihoods. Politely decline other topics.`;

const MODE_TASK: Record<Exclude<AiMode, 'chat'>, string> = {
  crop: 'The farmer sent a photo of a crop problem. Describe what you see, list up to 3 possible causes (disease, pest, nutrient, water or weather damage) with how sure you are, what to check in the field to tell them apart, and safe first steps. If the photo is unclear, say what photo would help.',
  animal: 'The farmer sent a photo of a sick animal or fish. Describe visible signs, list up to 3 possible causes with how sure you are, first-aid and isolation steps, and when to call a veterinarian. Remember the urgent rule.',
  identify: 'The farmer wants to identify the plant, animal, seed, pest or weed in the photo. Give the most likely name (Khmer and English/scientific if you know it), how sure you are, and one or two useful facts for farming. If it may be poisonous or invasive, say so.',
};

const label = (code: string | null) => PROVINCES.find((p) => p.code === code)?.en ?? null;

export function farmContextText(c: FarmContext | null): string {
  if (!c) return '';
  const lines = [
    c.provinceCode && `Province: ${label(c.provinceCode)}`,
    c.landAreaHa != null && `Land: ${c.landAreaHa} ha`,
    c.soilType && `Soil: ${c.soilType}`,
    c.farmingTypes.length > 0 && `Farming: ${c.farmingTypes.join(', ')}`,
    c.waterSources.length > 0 && `Water: ${c.waterSources.join(', ')}`,
    ...c.crops.map((x) => `Crop: ${x.crop}${x.variety ? ` (${x.variety})` : ''}, ${x.status}${x.plantedOn ? `, planted ${x.plantedOn}` : ''}${x.areaHa != null ? `, ${x.areaHa} ha` : ''}`),
    ...c.animals.map((x) => `Animals: ${x.headCount} ${x.species} ("${x.name}")`),
  ].filter(Boolean);
  return lines.length ? `\n\nThe farmer agreed to share their farm profile. Use it when relevant; don't repeat it back:\n${lines.join('\n')}` : '';
}

/** What the app's own pages say about the question: admins' knowledge articles, approved library documents, farmers' posts. */
export function referencesText(refs: AiReference[] | undefined): string {
  if (!refs?.length) return '';
  const label: Record<AiReference['kind'], string> = {
    knowledge: 'App knowledge article or file (written by the app team)', library: 'Approved library document', community: 'Farmer community post (experience, NOT verified)',
    opportunity: 'Support opportunity listed in the app', alert: 'Current warning or notice in the app', coop: 'Cooperative listed in the app',
    market: 'Market price recorded in the app', stats: 'Agricultural statistics in the app', disaster: 'Verified disaster report in the app', service: 'Public service (fee, time, validity) recorded in the app', officer: 'Agricultural officer directory in the app (verified officers)', species: 'Plant or animal page in the app (with local Khmer names)',
  };
  return `\n\nReference material from this app (looked up first). Prefer it over general knowledge when it answers the question, say which part you used (e.g. "according to the app's knowledge page on rice"), use the local names given there for plants and animals, and don't present community posts as verified advice. Never copy pesticide or drug doses from it; refer to the label and an officer instead. If it does not answer the question, answer from your own general knowledge and say that it is general advice:\n`
    + refs.map((r, i) => `[${i + 1}] ${label[r.kind]} — ${r.title}\n${r.text}`).join('\n\n');
}

export function systemPrompt(lang: 'km' | 'en', mode: AiMode, context: FarmContext | null, today: string, refs?: AiReference[]): string {
  const task = mode === 'chat' ? '' : `\n\nTask: ${MODE_TASK[mode]}`;
  return RULES.replace('{LANG}', lang === 'km' ? 'Khmer (ភាសាខ្មែរ)' : 'English') + `\n\nToday is ${today}.` + task + farmContextText(context) + referencesText(refs);
}
