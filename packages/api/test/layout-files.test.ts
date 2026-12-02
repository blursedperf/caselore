import { describe, expect, it } from 'vitest';
import { layoutFiles } from '../src/workspace';

describe('the pane layout, per kind of device', () => {
	it('desktop keeps workspace.json, as before', () => {
		expect(layoutFiles('.obiterism')).toEqual({ save: '.obiterism/workspace.json', read: ['.obiterism/workspace.json'] });
		expect(layoutFiles('.obiterism', 'desktop')).toEqual({ save: '.obiterism/workspace.json', read: ['.obiterism/workspace.json'] });
	});
	it('an iPad and an iPhone keep their own, and start from the desktop one', () => {
		expect(layoutFiles('.obiterism', 'tablet')).toEqual({ save: '.obiterism/workspace.ipad.json', read: ['.obiterism/workspace.ipad.json', '.obiterism/workspace.json'] });
		expect(layoutFiles('.obiterism', 'phone')).toEqual({ save: '.obiterism/workspace.iphone.json', read: ['.obiterism/workspace.iphone.json', '.obiterism/workspace.json'] });
	});
});
