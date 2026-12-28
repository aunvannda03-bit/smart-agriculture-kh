import { describe, expect, it } from 'vitest';
import { matchKind, searchItems, searchScore } from '../shared/search';
import { pageItems } from '../features/library/LibraryPages';

describe('search finds the same and similar words', () => {
  it('scores an exact phrase as exact', () => {
    expect(matchKind(searchScore('ស្រូវ', 'បច្ចេកទេសដាំស្រូវប្រាំង'))).toBe('exact');
    expect(searchScore('Rice', 'growing rice in the dry season')).toBe(1);
  });
  it('finds similar spellings', () => {
    expect(searchScore('fertiliser', 'how to use fertilizer on rice')).toBeGreaterThan(0);
    expect(matchKind(searchScore('fertiliser', 'how to use fertilizer on rice'))).toBe('similar');
    // Khmer with a zero-width space typed inside the word
    expect(searchScore('ជី​ធម្មជាតិ', 'ការធ្វើជីធម្មជាតិ')).toBe(1);
  });
  it('ignores unrelated text and sorts exact matches first', () => {
    expect(searchScore('ម្រេច', 'ការចិញ្ចឹមត្រី')).toBe(0);
    const found = searchItems(['fertilizer guide', 'fertiliser for pepper', 'fish ponds'], 'fertiliser', (x) => x);
    expect(found.map((f) => f.item)).toEqual(['fertiliser for pepper', 'fertilizer guide']);
  });
});

describe('library pagination', () => {
  it('always shows page 1, the current page and the last', () => {
    expect(pageItems(1, 1)).toEqual([1]);
    expect(pageItems(1, 5)).toEqual([1, 2, 3, '…', 5]);
    expect(pageItems(6, 12)).toEqual([1, '…', 5, 6, 7, '…', 12]);
    expect(pageItems(12, 12)).toEqual([1, '…', 11, 12]);
  });
});
