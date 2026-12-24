import type { MessageKey } from '../i18n/km';

/** Fields of expertise an admin can tick for an officer; anything else is typed under "Other". */
export const EXPERTISE = ['crops', 'livestock', 'veterinary', 'aquaculture', 'irrigation', 'soil', 'plant_protection', 'extension'] as const;
export const isListed = (x: string) => (EXPERTISE as readonly string[]).includes(x);
/** A listed field's name, or the admin's own words for one typed under "Other". */
export const expertiseLabel = (x: string, t: (k: MessageKey) => string) => (isListed(x) ? t(`off.ex.${x}` as MessageKey) : x);
