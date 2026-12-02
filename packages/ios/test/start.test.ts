import { describe, expect, it } from 'vitest';
import type { HostBridge } from '@obiterism/api';
import { RENDERER, start } from '../src/start';

describe('start', () => {
	it('installs window.obiterism (and window.quire alias), with the homebase native opened, before it loads the renderer', async () => {
		const scope: Record<string, unknown> = {};
		const order: string[] = [];
		const native = async (channel: string) => {
			order.push(channel);
			if (channel === 'host:info') return { platform: 'ios', appVersion: '0.20.0', formFactor: 'phone', vault: { path: 'iCloud Drive/Law', name: 'Law' } };
			if (channel === 'fs:read') return '# Start';
			throw new Error(`Unknown channel: ${channel}`);
		};
		let hostWhenLoaded: HostBridge | undefined;
		await start(native, async (url) => {
			order.push(url);
			hostWhenLoaded = scope.obiterism as HostBridge;
		}, scope);
		expect(order).toEqual(['host:info', RENDERER]);
		expect(hostWhenLoaded?.platform).toBe('ios');
		expect(scope.quire).toBe(hostWhenLoaded);
		expect(hostWhenLoaded?.vault).toEqual({ path: 'iCloud Drive/Law', name: 'Law' });
		expect(await hostWhenLoaded!.fs.read('Start here.md')).toBe('# Start');
		expect(typeof (scope.__obiterismNative as { emit: unknown }).emit).toBe('function');
	});

	it('does not load the renderer when native cannot answer', async () => {
		let loaded = false;
		await expect(start(async () => { throw new Error('no native'); }, async () => { loaded = true; }, {})).rejects.toThrow('no native');
		expect(loaded).toBe(false);
	});
});
