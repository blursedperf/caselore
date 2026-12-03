/** Minimal zero-dependency XML parser for importing `.docx` OOXML files offline. */

export interface XmlNode {
	tag: string;
	attrs: Record<string, string>;
	children: (XmlNode | string)[];
}

function decodeEntities(s: string): string {
	return s
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
		.replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
		.replace(/&amp;/g, '&');
}

export function parseXml(xml: string): XmlNode {
	const root: XmlNode = { tag: '#root', attrs: {}, children: [] };
	const stack: XmlNode[] = [root];
	const tokenRe = /<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([^\s>]+)\s*>|<([^\s/>]+)([^>]*?)(\/?)>|([^<]+)/g;
	for (const m of xml.matchAll(tokenRe)) {
		const top = stack[stack.length - 1]!;
		if (m[1] !== undefined) {
			top.children.push(m[1]);
		} else if (m[2] !== undefined) {
			if (stack.length > 1) stack.pop();
		} else if (m[3] !== undefined) {
			const attrs: Record<string, string> = {};
			for (const am of (m[4] ?? '').matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
				attrs[am[1]!] = decodeEntities(am[2] ?? am[3] ?? '');
			}
			const node: XmlNode = { tag: m[3], attrs, children: [] };
			top.children.push(node);
			if (m[5] !== '/') stack.push(node);
		} else if (m[6] !== undefined) {
			top.children.push(decodeEntities(m[6]));
		}
	}
	return root;
}

export function localName(tag: string): string {
	const i = tag.indexOf(':');
	return i >= 0 ? tag.slice(i + 1) : tag;
}

export function childNodes(node: XmlNode, name?: string): XmlNode[] {
	const out: XmlNode[] = [];
	for (const c of node.children) {
		if (typeof c === 'string') continue;
		if (!name || localName(c.tag) === name) out.push(c);
	}
	return out;
}

export function firstChild(node: XmlNode, name: string): XmlNode | null {
	return childNodes(node, name)[0] ?? null;
}

export function textContent(node: XmlNode): string {
	let out = '';
	for (const c of node.children) {
		out += typeof c === 'string' ? c : textContent(c);
	}
	return out;
}
