import { describe, expect, it } from 'vitest';
import { km } from '../i18n/km';
import { en } from '../i18n/en';
import { translate } from '../i18n/I18nProvider';
import { PROVINCES } from '../data/provinces';
import { MODULES } from '../data/modules';

describe('i18n', () => {
  it('has identical keys in Khmer and English with no empty strings', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(km).sort());
    for (const [k, v] of Object.entries({ ...km, ...en })) expect(v.trim(), k).not.toBe('');
  });
  it('interpolates variables with language-appropriate numerals', () => {
    expect(translate('km', 'common.comingPhase', { n: 3 })).toBe('នឹងមកដល់ ដំណាក់កាលទី ៣');
    expect(translate('en', 'common.comingPhase', { n: 3 })).toBe('Coming in Phase 3');
  });
});

describe('reference data', () => {
  it('lists exactly 25 capital/provincial areas with one capital', () => {
    expect(PROVINCES).toHaveLength(25);
    expect(PROVINCES.filter((p) => p.capital)).toHaveLength(1);
    expect(new Set(PROVINCES.map((p) => p.code)).size).toBe(25);
  });
  it('gives every planned module a phase and every module a route', () => {
    for (const m of MODULES) {
      expect(m.route.startsWith('/')).toBe(true);
      if (m.status === 'planned') expect(m.phase).toBeGreaterThan(1);
    }
  });
});

import { render } from '@testing-library/react';
import { Card } from '../components/ui/primitives';
describe('Card', () => {
  it('uses a white background only when no other background is given', () => {
    const { container } = render(<><Card className="p-4" /><Card className="bg-leaf-800 p-4" /></>);
    const [plain, coloured] = Array.from(container.children);
    expect(plain.className).toContain('bg-white');
    expect(coloured.className).not.toContain('bg-white');
  });
});
