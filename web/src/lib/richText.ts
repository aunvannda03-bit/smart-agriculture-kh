// Formatted text written by admins (bold, italic, underline, headings, lists, a few colours).
// Only these tags and colours are kept: anything else (scripts, links, styles) is dropped before it is
// saved and again before it is shown.
const TAGS = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'P', 'BR', 'DIV', 'UL', 'OL', 'LI', 'H3', 'H4', 'SPAN', 'FONT']);
export const TEXT_COLORS = ['#1f2937', '#1A6A45', '#b91c1c', '#c2410c', '#1d4ed8', '#7e22ce'];
const okColor = (c: string | null | undefined) => {
  if (!c) return null;
  const v = c.trim().toLowerCase();
  const hex = v.startsWith('rgb') ? `#${(v.match(/\d+/g) ?? []).slice(0, 3).map((x) => Number(x).toString(16).padStart(2, '0')).join('')}` : v;
  return TEXT_COLORS.some((x) => x.toLowerCase() === hex) ? hex : null;
};

export function sanitizeHtml(html: string): string {
  if (typeof DOMParser === 'undefined') return html.replace(/<[^>]+>/g, '');
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const clean = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as HTMLElement;
    if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'TEMPLATE'].includes(el.tagName)) return '';
    const inner = Array.from(el.childNodes).map(clean).join('');
    if (!TAGS.has(el.tagName)) return inner;
    const tag = el.tagName === 'FONT' ? 'span' : el.tagName === 'STRONG' ? 'b' : el.tagName === 'EM' ? 'i' : el.tagName.toLowerCase();
    if (tag === 'br') return '<br>';
    const color = okColor(el.getAttribute('color') ?? el.style?.color);
    if (tag === 'span') return color ? `<span style="color:${color}">${inner}</span>` : inner;
    return `<${tag}${color ? ` style="color:${color}"` : ''}>${inner}</${tag}>`;
  };
  return Array.from(doc.body.firstElementChild?.childNodes ?? []).map(clean).join('').trim();
}

/** Plain text, for previews. */
export const htmlToPlain = (html: string) => html.replace(/<(br|\/p|\/div|\/li|\/h\d)[^>]*>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
