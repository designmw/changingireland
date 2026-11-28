/**
 * Serialise structured data for `<script type="application/ld+json" set:html>`.
 *
 * Plain JSON.stringify is NOT safe there: it leaves `<` alone, so a headline,
 * author or category containing `</script><script>…` closes the tag and runs
 * as page script. Escaping `<`, `>` and `&` as \u-sequences keeps the JSON
 * identical to a parser while making it inert to the HTML tokenizer. U+2028/9
 * are escaped too, for older JS parsers that treat them as line breaks.
 *
 * Always use this for JSON-LD; never inline JSON.stringify in set:html.
 */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
