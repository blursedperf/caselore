/** CM6 snippet placeholder navigation (Tab / Shift+Tab / Escape) for inserted Bluebook templates. */
import { EditorSelection, type Extension, Prec, StateEffect, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, keymap } from '@codemirror/view';
import { expandSnippet } from './context';

interface Stop { from: number; to: number }

const setStops = StateEffect.define<Stop[]>({
	map: (stops, change) => stops.map((s) => ({ from: change.mapPos(s.from, 1), to: change.mapPos(s.to, -1) })).filter((s) => s.from <= s.to),
});

const clearStops = StateEffect.define<null>();

const stopMark = Decoration.mark({ class: 'bb-placeholder' });

const stopsField = StateField.define<Stop[]>({
	create: () => [],
	update(stops, tr) {
		for (const e of tr.effects) {
			if (e.is(clearStops)) return [];
			if (e.is(setStops)) return e.value;
		}
		if (stops.length === 0) return stops;
		if (tr.docChanged) {
			return stops
				.map((s) => ({ from: tr.changes.mapPos(s.from, 1), to: tr.changes.mapPos(s.to, -1) }))
				.filter((s) => s.from <= s.to);
		}
		return stops;
	},
	provide: (f) => EditorView.decorations.from(f, (stops): DecorationSet => {
		const marks = stops.filter((s) => s.to > s.from).map((s) => stopMark.range(s.from, s.to));
		return Decoration.set(marks, true);
	}),
});

/** Insert a `${Placeholder}` template at the cursor and select the first placeholder. */
export function insertTemplate(view: EditorView, template: string, from?: number, to?: number): void {
	const sel = view.state.selection.main;
	const a = from ?? sel.from;
	const b = to ?? sel.to;
	const expanded = expandSnippet(template);
	const stops = expanded.stops.map((s) => ({ from: a + s.from, to: a + s.to }));
	const first = stops[0];
	const nextSel = first
		? EditorSelection.range(first.from, first.to)
		: EditorSelection.cursor(a + expanded.text.length);
	view.dispatch({
		changes: { from: a, to: b, insert: expanded.text },
		selection: nextSel,
		effects: stops.length > 0 ? setStops.of(stops) : clearStops.of(null),
	});
}

function jumpStop(view: EditorView, dir: 1 | -1): boolean {
	const stops = view.state.field(stopsField, false) ?? [];
	if (stops.length === 0) return false;
	const sel = view.state.selection.main;
	let idx = stops.findIndex((s) => sel.from >= s.from && sel.to <= s.to);
	if (idx < 0) idx = dir > 0 ? stops.findIndex((s) => s.from >= sel.to) : stops.length - 1;
	else idx += dir;
	if (idx < 0 || idx >= stops.length) {
		const end = stops[stops.length - 1]!.to;
		view.dispatch({ selection: EditorSelection.cursor(end), effects: clearStops.of(null) });
		return true;
	}
	const target = stops[idx]!;
	view.dispatch({ selection: EditorSelection.range(target.from, target.to) });
	return true;
}

export function placeholderExtension(): Extension {
	return [
		stopsField,
		Prec.highest(keymap.of([
			{ key: 'Tab', run: (v) => jumpStop(v, 1) },
			{ key: 'Shift-Tab', run: (v) => jumpStop(v, -1) },
			{
				key: 'Escape',
				run: (v) => {
					const stops = v.state.field(stopsField, false) ?? [];
					if (stops.length === 0) return false;
					v.dispatch({ effects: clearStops.of(null) });
					return true;
				},
			},
		])),
	];
}
