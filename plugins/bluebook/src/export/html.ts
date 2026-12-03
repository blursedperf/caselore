/**
 * Self-contained print-ready HTML5 export for Bluebook Citations (Whitepages & Bluepages).
 * Also feeds Obiterism's host `printToPdf()` for PDF export.
 */
import { buildTableOfAuthorities, formatNoteRefs } from '../bluebook/authorities';
import { numberHeadings } from '../layout/headings';
import { cssFontStack } from '../layout/metrics';
import type { EffectiveExportStyle } from '../scope';
import { type BlockNode, type InlineNode, parseInline, parseMarkdown } from './markdown';

function esc(s: string): string {
	return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderInlineHtml(nodes: InlineNode[], underlineEmphasis: boolean): string {
	return nodes.map((n) => {
		switch (n.type) {
			case 'text': return esc(n.text);
			case 'em': return underlineEmphasis ? `<u>${renderInlineHtml(n.children, underlineEmphasis)}</u>` : `<em>${renderInlineHtml(n.children, underlineEmphasis)}</em>`;
			case 'strong': return `<strong>${renderInlineHtml(n.children, underlineEmphasis)}</strong>`;
			case 'underline': return `<u>${renderInlineHtml(n.children, underlineEmphasis)}</u>`;
			case 'smallcaps': return `<span class="sc">${renderInlineHtml(n.children, underlineEmphasis)}</span>`;
			case 'strike': return `<del>${renderInlineHtml(n.children, underlineEmphasis)}</del>`;
			case 'highlight': return `<mark>${renderInlineHtml(n.children, underlineEmphasis)}</mark>`;
			case 'code': return `<code>${esc(n.text)}</code>`;
			case 'break': return '<br>';
			case 'footnoteRef': return `<sup class="fn-ref"><a id="fnref-${n.id}" href="#fn-${n.id}">${n.id}</a></sup>`;
			case 'link': return `<a href="${esc(n.url)}">${renderInlineHtml(n.text, underlineEmphasis)}</a>`;
		}
	}).join('');
}

/** Export Markdown note to a standalone print-ready HTML5 string. */
export function exportHtml(markdown: string, title: string, style: EffectiveExportStyle): string {
	const parsed = parseMarkdown(markdown, style.whitepagesSmallCaps);
	const underlineEmphasis = style.mode === 'bluepages' && style.emphasis === 'underline';
	const rawHeadings = parsed.blocks
		.filter((b): b is Extract<BlockNode, { type: 'heading' }> => b.type === 'heading')
		.map((h) => ({ level: h.level, text: h.plain }));
	const numbered = numberHeadings(rawHeadings);
	let headingIdx = 0;

	const renderBlocks = (blocks: BlockNode[]): string => blocks.map((b) => {
		switch (b.type) {
			case 'heading': {
				const nh = numbered[headingIdx++]!;
				const tag = nh.level === 0 ? 'h1' : `h${Math.min(6, nh.level + 1)}`;
				const cls = [
					nh.level === 0 ? 'doc-title' : `bb-h${nh.level}`,
					nh.backMatter ? 'page-break' : '',
				].filter(Boolean).join(' ');
				const prefix = style.headingStyle === 'bluebook' && nh.number ? `<span class="h-num">${esc(nh.number)} </span>` : '';
				return `<${tag} class="${cls}">${prefix}${renderInlineHtml(b.children, underlineEmphasis)}</${tag}>`;
			}
			case 'paragraph':
				return `<p>${renderInlineHtml(b.children, underlineEmphasis)}</p>`;
			case 'blockquote':
				return `<blockquote>${renderBlocks(b.blocks)}</blockquote>`;
			case 'code':
				return `<pre><code>${esc(b.text)}</code></pre>`;
			case 'hr':
				return '<hr>';
			case 'list': {
				const tag = b.ordered ? 'ol' : 'ul';
				const items = b.items.map((it) => `<li>${renderBlocks(it.blocks)}</li>`).join('');
				return `<${tag}>${items}</${tag}>`;
			}
			case 'table': {
				const th = b.header.map((c, i) => `<th${b.aligns[i] ? ` style="text-align:${b.aligns[i]}"` : ''}>${renderInlineHtml(c, underlineEmphasis)}</th>`).join('');
				const trs = b.rows.map((r) => `<tr>${r.map((c, i) => `<td${b.aligns[i] ? ` style="text-align:${b.aligns[i]}"` : ''}>${renderInlineHtml(c, underlineEmphasis)}</td>`).join('')}</tr>`).join('');
				return `<table><thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table>`;
			}
		}
	}).join('\n');

	let toaHtml = '';
	const hasToaHeading = rawHeadings.some((h) => /^table of authorities\b/i.test(h.text.trim()));
	if (style.includeTableOfAuthorities && !hasToaHeading) {
		const toa = buildTableOfAuthorities(markdown, { mode: style.mode, emphasis: style.emphasis, checkInline: false });
		if (toa.sections.length > 0) {
			const secHtml = toa.sections.map((s) => {
				const items = s.entries.map((e) => {
					const refs = formatNoteRefs(e.notes);
					const nodes = parseInline(refs ? `${e.citation} (${refs})` : e.citation);
					return `<p class="toa-entry">${renderInlineHtml(nodes, underlineEmphasis)}</p>`;
				}).join('\n');
				return `<h3 class="toa-cat">${esc(s.category)}</h3>\n${items}`;
			}).join('\n');
			toaHtml = `<section class="toa page-break"><h2 class="bb-h1">Table of Authorities</h2>\n${secHtml}</section>`;
		}
	}

	const fnHtml = parsed.footnotes.length > 0
		? `<section class="footnotes"><hr class="fn-sep"><ol>${parsed.footnotes.map((fn) =>
			`<li id="fn-${fn.id}">${fn.paragraphs.map((p) => `<p>${renderInlineHtml(p, underlineEmphasis)} <a class="fn-back" href="#fnref-${fn.id}">↩</a></p>`).join('')}</li>`,
		).join('\n')}</ol></section>`
		: '';

	const pageRule = style.paperSize === 'a4' ? 'A4' : 'letter';
	const scHeading = style.whitepagesSmallCaps ? 'font-variant: small-caps;' : '';
	const l1Weight = style.mode === 'bluepages' ? 'font-weight: bold;' : 'font-weight: normal;';
	const l2Style = style.mode === 'whitepages' ? 'font-style: italic; font-weight: normal;' : 'font-weight: bold;';

	return `<!DOCTYPE html>
<html lang="en-US">
<head>
<meta charset="utf-8">
<title>${esc(title)}</title>
<style>
@page { size: ${pageRule}; margin: 1in; }
body {
	font-family: ${cssFontStack(style.font)};
	font-size: ${style.bodyFontSize}pt;
	line-height: ${style.lineSpacing};
	color: #111;
	max-width: ${style.paperSize === 'a4' ? '160mm' : '6.5in'};
	margin: 0.75in auto;
}
.sc { font-variant: small-caps; }
h1.doc-title { text-align: center; font-size: ${style.bodyFontSize + 2}pt; line-height: 1.3; margin: 0 0 18pt; ${scHeading} }
.bb-h1 { text-align: center; font-size: ${style.bodyFontSize}pt; line-height: 1.25; margin: 18pt 0 8pt; ${l1Weight} ${scHeading} }
.bb-h2 { font-size: ${style.bodyFontSize}pt; line-height: 1.25; margin: 14pt 0 6pt; ${l2Style} }
.bb-h3 { font-size: ${style.bodyFontSize}pt; line-height: 1.25; margin: 12pt 0 4pt; font-style: italic; font-weight: normal; }
.bb-h4 { font-size: ${style.bodyFontSize}pt; line-height: 1.25; margin: 10pt 0 4pt 18pt; font-style: italic; font-weight: normal; }
.bb-h5 { font-size: ${style.bodyFontSize}pt; line-height: 1.25; margin: 8pt 0 4pt 36pt; font-weight: normal; }
p { margin: 0 0 6pt; orphans: 2; widows: 2; }
blockquote { margin: 6pt 0.5in 10pt; line-height: 1.15; }
table { border-collapse: collapse; width: 100%; margin: 10pt 0; font-size: ${style.bodyFontSize - 1}pt; line-height: 1.3; }
th, td { border: 1px solid #999; padding: 4pt 8pt; }
th { background: #f2f2f2; text-align: left; }
code { font-family: "Courier New", monospace; font-size: 0.9em; }
pre { background: #f6f6f6; padding: 8pt; line-height: 1.25; overflow-x: auto; }
.fn-ref a { text-decoration: none; color: inherit; }
.footnotes { margin-top: 24pt; font-size: ${style.footnoteFontSize}pt; line-height: 1.2; }
.fn-sep { width: 2in; margin: 0 0 8pt; border: 0; border-top: 1px solid #444; }
.footnotes ol { padding-left: 18pt; }
.footnotes li p { margin: 0 0 3pt; }
.fn-back { text-decoration: none; color: #666; }
.toa-cat { font-size: ${style.bodyFontSize}pt; margin: 12pt 0 4pt; ${l2Style} }
.toa-entry { margin: 0 0 4pt; padding-left: 0.5in; text-indent: -0.5in; line-height: 1.25; }
.page-break { page-break-before: always; break-before: page; }
@media print { body { max-width: none; margin: 0; } .fn-back { display: none; } }
</style>
</head>
<body>
${renderBlocks(parsed.blocks)}
${toaHtml}
${fnHtml}
</body>
</html>`;
}
