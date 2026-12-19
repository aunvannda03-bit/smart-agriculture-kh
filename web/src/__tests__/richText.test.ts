import { describe, expect, it } from 'vitest';
import { sanitizeHtml } from '../lib/richText';

describe('sanitizeHtml', () => {
  it('keeps bold, lists and the allowed colours, drops scripts, links and other styles', () => {
    const out = sanitizeHtml('<b>ដិត</b><script>alert(1)</script><a href="javascript:x">link</a><font color="#1A6A45">green</font><span style="color:#123456;font-size:40px">odd</span><ul><li onclick="x()">a</li></ul>');
    expect(out).toBe('<b>ដិត</b>link<span style="color:#1a6a45">green</span>odd<ul><li>a</li></ul>');
  });
});
