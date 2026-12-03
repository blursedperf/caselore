/**
 * DOM measurement and paginated page rendering for Bluebook Page Preview.
 * Uses the exact same page geometry, typography, Whitepages Small Caps, and pagination engine
 * as Word export so page breaks and footnotes stay faithful.
 */
import { buildTableOfAuthorities, formatNoteRefs } from '../bluebook/authorities';
import { type BlockNode, type InlineNode, inlineToPlain, parseInline, parseMarkdown } from '../export/markdown';
import type { EffectiveExportStyle } from '../scope';
import { numberHeadings } from './headings';
import { type ParaStyle, cssFontStack, documentStyles, keepFootnoteTogether, pageGeometry } from './metrics';
import { type PBlock, type PNote, type PagePlan, paginate } from './paginate';

function renderInlineDom(parent: HTMLElement, nodes: InlineNode[], underlineEmphasis: boolean, onFnRef?: (id: number, el: HTMLElement) => void): void {
	for (const n of nodes) {
		switch (n.type) {
			case 'text': parent.appendText(n.text); break;
			case 'em': {
				const el = parent.createEl(underlineEmphasis ? 'u' : 'em');
				renderInlineDom(el, n.children, underlineEmphasis, onFnRef);
				break;
			}
			case 'strong': {
				const el = parent.createEl('strong');
				renderInlineDom(el, n.children, underlineEmphasis, onFnRef);
				break;
			}
			case 'underline': {
				const el = parent.createEl('u');
				renderInlineDom(el, n.children, underlineEmphasis, onFnRef);
				break;
			}
			case 'smallcaps': {
				const el = parent.createSpan({ cls: 'bb-pv-sc' });
				renderInlineDom(el, n.children, underlineEmphasis, onFnRef);
				break;
			}
			case 'strike': {
				const el = parent.createEl('del');
				renderInlineDom(el, n.children, underlineEmphasis, onFnRef);
				break;
			}
			case 'highlight': {
				const el = parent.createEl('mark');
				renderInlineDom(el, n.children, underlineEmphasis, onFnRef);
				break;
			}
			case 'code': parent.createEl('code', { text: n.text }); break;
			case 'break': parent.createEl('br'); break;
			case 'footnoteRef': {
				const sup = parent.createEl('sup', { cls: 'bb-pv-fnref', text: String(n.id) });
				onFnRef?.(n.id, sup);
				break;
			}
			case 'link': {
				const a = parent.createSpan({ cls: 'bb-pv-link' });
				renderInlineDom(a, n.text, underlineEmphasis, onFnRef);
				break;
			}
		}
	}
}

function applyParaStyle(el: HTMLElement, st: ParaStyle): void {
	el.style.fontSize = `${st.fontSize}pt`;
	el.style.lineHeight = `${st.lineHeight}pt`;
	el.style.marginLeft = `${st.indentLeft}pt`;
	el.style.marginRight = `${st.indentRight}pt`;
	el.style.textIndent = `${st.firstLineIndent}pt`;
	el.style.textAlign = st.align;
	if (st.bold) el.style.fontWeight = '700';
	if (st.italic) el.style.fontStyle = 'italic';
	if (st.smallCaps) el.style.fontVariant = 'small-caps';
}

export interface RenderedBlock {
	el: HTMLElement;
	meta: PBlock;
}

export interface RenderedNote {
	el: HTMLElement;
	meta: PNote;
}

export interface PreviewLayout {
	pages: PagePlan[];
	blocks: RenderedBlock[];
	notes: Map<number, RenderedNote>;
	style: EffectiveExportStyle;
}

/** Measure every block & footnote in an off-screen US Letter / A4 box and paginate them. */
export async function layoutNote(host: HTMLElement, markdown: string, style: EffectiveExportStyle): Promise<PreviewLayout> {
	const parsed = parseMarkdown(markdown, style.whitepagesSmallCaps);
	const geom = pageGeometry(style.paperSize);
	const st = documentStyles(style);
	const underlineEmphasis = style.mode === 'bluepages' && style.emphasis === 'underline';

	const measure = host.createDiv({ cls: 'bb-pv-measure' });
	measure.style.width = `${geom.contentWidth}pt`;
	measure.style.fontFamily = cssFontStack(style.font);

	const rawHeadings = parsed.blocks
		.filter((b): b is Extract<BlockNode, { type: 'heading' }> => b.type === 'heading')
		.map((h) => ({ level: h.level, text: h.plain }));
	const numbered = numberHeadings(rawHeadings);
	let headingIdx = 0;

	const blocks: RenderedBlock[] = [];
	let prevWasHeading = false;

	const addBlockEl = (
		el: HTMLElement,
		pStyle: ParaStyle,
		extra: Partial<PBlock> = {},
		refEls: { id: number; el: HTMLElement }[] = [],
	) => {
		const rect = el.getBoundingClientRect();
		const pxPerPt = measure.getBoundingClientRect().width / geom.contentWidth || (96 / 72);
		const heightPt = rect.height / pxPerPt;
		const lines = Math.max(1, Math.round(heightPt / pStyle.lineHeight));
		const refsByLine = new Map<number, number[]>();
		for (const ref of refEls) {
			const rRect = ref.el.getBoundingClientRect();
			const relPt = Math.max(0, (rRect.top - rect.top) / pxPerPt);
			const ln = Math.min(lines - 1, Math.floor(relPt / pStyle.lineHeight));
			const arr = refsByLine.get(ln) ?? [];
			arr.push(ref.id);
			refsByLine.set(ln, arr);
		}
		blocks.push({
			el,
			meta: {
				index: blocks.length,
				lines,
				lineHeight: pStyle.lineHeight,
				spaceBefore: pStyle.spaceBefore,
				spaceAfter: pStyle.spaceAfter,
				widowControl: !prevWasHeading,
				refsByLine: refsByLine.size > 0 ? refsByLine : undefined,
				...extra,
			},
		});
	};

	const renderBlockList = (list: BlockNode[], inQuote = false) => {
		for (const b of list) {
			if (b.type === 'heading') {
				const nh = numbered[headingIdx++]!;
				const pStyle = nh.level === 0 ? st.title : (st.headings[nh.level] ?? st.headings[5]!);
				const el = measure.createDiv({ cls: 'bb-pv-block bb-pv-heading' });
				applyParaStyle(el, pStyle);
				if (style.headingStyle === 'bluebook' && nh.number) {
					el.createSpan({ cls: 'bb-pv-hnum', text: `${nh.number} ` });
				}
				const refEls: { id: number; el: HTMLElement }[] = [];
				renderInlineDom(el, b.children, underlineEmphasis, (id, refEl) => refEls.push({ id, el: refEl }));
				addBlockEl(el, pStyle, { keepNext: true, keepLines: true, widowControl: false, pageBreakBefore: nh.backMatter }, refEls);
				prevWasHeading = true;
			} else if (b.type === 'paragraph') {
				const pStyle = inQuote ? st.quote : st.body;
				const el = measure.createDiv({ cls: 'bb-pv-block' });
				applyParaStyle(el, pStyle);
				const refEls: { id: number; el: HTMLElement }[] = [];
				renderInlineDom(el, b.children, underlineEmphasis, (id, refEl) => refEls.push({ id, el: refEl }));
				addBlockEl(el, pStyle, {}, refEls);
				prevWasHeading = false;
			} else if (b.type === 'blockquote') {
				renderBlockList(b.blocks, true);
			} else if (b.type === 'list') {
				for (let idx = 0; idx < b.items.length; idx++) {
					const item = b.items[idx]!;
					const first = item.blocks[0];
					const el = measure.createDiv({ cls: 'bb-pv-block' });
					const pStyle: ParaStyle = { ...st.body, indentLeft: 24, firstLineIndent: -12 };
					applyParaStyle(el, pStyle);
					el.createSpan({ text: b.ordered ? `${idx + 1}. ` : '• ' });
					const refEls: { id: number; el: HTMLElement }[] = [];
					if (first && first.type === 'paragraph') {
						renderInlineDom(el, first.children, underlineEmphasis, (id, refEl) => refEls.push({ id, el: refEl }));
					}
					addBlockEl(el, pStyle, {}, refEls);
				}
				prevWasHeading = false;
			} else if (b.type === 'code') {
				const el = measure.createEl('pre', { cls: 'bb-pv-block bb-pv-code', text: b.text });
				const pStyle: ParaStyle = { ...st.quote, fontSize: Math.max(9, style.bodyFontSize - 2), indentLeft: 18, indentRight: 0 };
				applyParaStyle(el, pStyle);
				addBlockEl(el, pStyle, { keepLines: true });
				prevWasHeading = false;
			} else if (b.type === 'table') {
				const el = measure.createDiv({ cls: 'bb-pv-block bb-pv-table-wrap' });
				const table = el.createEl('table', { cls: 'bb-pv-table' });
				const trH = table.createTHead().insertRow();
				for (const cell of b.header) {
					const th = trH.createEl('th');
					renderInlineDom(th, cell, underlineEmphasis);
				}
				const tbody = table.createTBody();
				for (const row of b.rows) {
					const tr = tbody.insertRow();
					for (const cell of row) {
						const td = tr.createEl('td');
						renderInlineDom(td, cell, underlineEmphasis);
					}
				}
				const pStyle: ParaStyle = { ...st.body, spaceBefore: 6, spaceAfter: 8 };
				addBlockEl(el, pStyle, { keepLines: true });
				prevWasHeading = false;
			} else if (b.type === 'hr') {
				const el = measure.createEl('hr', { cls: 'bb-pv-block bb-pv-hr' });
				addBlockEl(el, { ...st.body, lineHeight: 12, spaceBefore: 6, spaceAfter: 6 }, { keepLines: true });
				prevWasHeading = false;
			}
		}
	};

	if (typeof document !== 'undefined' && document.fonts?.ready) {
		await document.fonts.ready;
	}
	renderBlockList(parsed.blocks);

	// Optional Table of Authorities at end of preview.
	const hasToaHeading = rawHeadings.some((h) => /^table of authorities\b/i.test(h.text.trim()));
	if (style.includeTableOfAuthorities && !hasToaHeading) {
		const toa = buildTableOfAuthorities(markdown, { mode: style.mode, emphasis: style.emphasis, checkInline: false });
		if (toa.sections.length > 0) {
			const h = measure.createDiv({ cls: 'bb-pv-block bb-pv-heading', text: 'Table of Authorities' });
			applyParaStyle(h, st.headings[1]!);
			addBlockEl(h, st.headings[1]!, { keepNext: true, keepLines: true, pageBreakBefore: true });
			for (const sec of toa.sections) {
				const sh = measure.createDiv({ cls: 'bb-pv-block bb-pv-heading', text: sec.category });
				applyParaStyle(sh, st.headings[2]!);
				addBlockEl(sh, st.headings[2]!, { keepNext: true, keepLines: true });
				for (const entry of sec.entries) {
					const refs = formatNoteRefs(entry.notes);
					const nodes = parseInline(refs ? `${entry.citation} (${refs})` : entry.citation);
					const eEl = measure.createDiv({ cls: 'bb-pv-block' });
					const pStyle: ParaStyle = { ...st.body, lineHeight: st.headings[1]!.lineHeight, indentLeft: 36, firstLineIndent: -36, spaceAfter: 4 };
					applyParaStyle(eEl, pStyle);
					renderInlineDom(eEl, nodes, underlineEmphasis);
					addBlockEl(eEl, pStyle, { keepLines: true });
				}
			}
		}
	}

	// Measure footnotes.
	const notes = new Map<number, RenderedNote>();
	const pxPerPt = measure.getBoundingClientRect().width / geom.contentWidth || (96 / 72);
	for (const fn of parsed.footnotes) {
		const el = measure.createDiv({ cls: 'bb-pv-footnote' });
		applyParaStyle(el, st.footnote);
		el.createEl('sup', { cls: 'bb-pv-fnnum', text: `${fn.id} ` });
		for (let i = 0; i < fn.paragraphs.length; i++) {
			if (i > 0) el.createEl('br');
			renderInlineDom(el, fn.paragraphs[i]!, underlineEmphasis);
		}
		const heightPt = el.getBoundingClientRect().height / pxPerPt;
		const lines = Math.max(1, Math.round(heightPt / st.footnote.lineHeight));
		const plain = fn.paragraphs.map(inlineToPlain).join(' ');
		notes.set(fn.id, {
			el,
			meta: {
				id: fn.id,
				lines,
				lineHeight: st.footnote.lineHeight,
				spaceAfter: st.footnote.spaceAfter,
				keepTogether: style.keepFootnotesTogether && keepFootnoteTogether(plain),
			},
		});
	}

	const pBlocks = blocks.map((b) => b.meta);
	const pNotes = new Map<number, PNote>();
	for (const [id, rn] of notes) pNotes.set(id, rn.meta);
	const pages = paginate(pBlocks, pNotes, geom.contentHeight, st.footnoteSeparatorHeight);
	measure.remove();

	return { pages, blocks, notes, style };
}

/** Render a computed PreviewLayout as scaled US Letter / A4 page cards inside `container`. */
export function renderPages(container: HTMLElement, layout: PreviewLayout, zoom: number): void {
	container.empty();
	const geom = pageGeometry(layout.style.paperSize);
	const fontCss = cssFontStack(layout.style.font);

	for (const page of layout.pages) {
		const slot = container.createDiv({ cls: 'bb-pv-slot' });
		slot.style.width = `${geom.width * zoom}pt`;
		slot.style.height = `${geom.height * zoom}pt`;

		const sheet = slot.createDiv({ cls: 'bb-pv-page' });
		sheet.style.width = `${geom.width}pt`;
		sheet.style.height = `${geom.height}pt`;
		sheet.style.padding = `${geom.marginTop}pt ${geom.marginRight}pt ${geom.marginBottom}pt ${geom.marginLeft}pt`;
		sheet.style.fontFamily = fontCss;
		sheet.style.transform = `scale(${zoom})`;
		sheet.style.transformOrigin = 'top left';

		const body = sheet.createDiv({ cls: 'bb-pv-body' });
		for (const slice of page.blocks) {
			const rb = layout.blocks[slice.blockIndex];
			if (!rb) continue;
			const clip = body.createDiv({ cls: 'bb-pv-clip' });
			const sliceLines = slice.endLine - slice.startLine;
			clip.style.height = `${sliceLines * rb.meta.lineHeight}pt`;
			clip.style.marginTop = `${slice.spaceBefore}pt`;
			clip.style.marginBottom = `${slice.spaceAfter}pt`;
			const clone = rb.el.cloneNode(true) as HTMLElement;
			clone.style.marginTop = `${-slice.startLine * rb.meta.lineHeight}pt`;
			clip.appendChild(clone);
		}

		if (page.notes.length > 0) {
			const fnBox = sheet.createDiv({ cls: 'bb-pv-footnotes' });
			fnBox.createDiv({ cls: 'bb-pv-fn-rule' });
			for (const ns of page.notes) {
				const rn = layout.notes.get(ns.noteId);
				if (!rn) continue;
				const clip = fnBox.createDiv({ cls: 'bb-pv-clip' });
				const sliceLines = ns.endLine - ns.startLine;
				clip.style.height = `${sliceLines * rn.meta.lineHeight}pt`;
				clip.style.marginBottom = ns.endLine === rn.meta.lines ? `${rn.meta.spaceAfter}pt` : '0';
				const clone = rn.el.cloneNode(true) as HTMLElement;
				clone.style.marginTop = `${-ns.startLine * rn.meta.lineHeight}pt`;
				clip.appendChild(clone);
			}
		}

		if (layout.style.includePageNumbers) {
			sheet.createDiv({ cls: 'bb-pv-footer', text: String(page.pageNumber) });
		}
	}
}
