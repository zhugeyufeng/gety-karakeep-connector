import assert from 'node:assert/strict';
import Connector, { htmlText, pdfAssets } from './index.ts';
import { Client, normalizeServer, TooLarge } from './api.ts';
import { pdfText } from './pdf.ts';
import type { Bookmark, State } from './types.ts';
import type { PollResult } from '@gety-ai/connector-sdk';
const url = 'https://example.test';
const cfg = {
	server_url: url,
	api_key: 'test-key',
	page_size: 1,
	sync_lists: true,
	sync_pdfs: true,
	max_pdf_mb: 1,
	max_pdf_pages: 3,
	link_target: 'karakeep',
};
const book = (id: string, content: Bookmark['content']): Bookmark => ({
	id,
	createdAt: '2025-01-01T00:00:00Z',
	modifiedAt: null,
	tags: [{ id: 't1', name: '科研' }],
	content,
	note: '笔记',
	summary: 'AI 摘要',
	assets: [],
});
const a = book('a', {
	type: 'link',
	url: 'https://source.test',
	htmlContent: '<p>Hello &amp; 中文</p><script>hidden</script>',
});
const b = book('b', { type: 'text', text: 'Text note' });
const pdfFile = await Deno.readFile(
	new URL('../tests/fixtures/sample.pdf', import.meta.url),
);
Deno.test('HTML, source normalization and PDF parsing', async () => {
	assert.equal(normalizeServer('https://a.test/api/v1/'), 'https://a.test');
	assert.throws(() => normalizeServer('https://username:pass@a.test'));
	assert.match(htmlText(a.content.htmlContent!), /Hello & 中文/);
	assert.doesNotMatch(htmlText(a.content.htmlContent!), /hidden/);
	assert.match(
		await pdfText(pdfFile.slice(), 3, new AbortController().signal),
		/Karakeep PDF integration test/,
	);
});
Deno.test('PDF association deduplicates asset ids', () => {
	assert.equal(
		pdfAssets({
			...a,
			assets: [{ id: 'p', assetType: 'pdf' }],
			content: { ...a.content, pdfAssetId: 'p' },
		}).length,
		1,
	);
});
Deno.test('incremental, pagination, membership, updates, deletion, failure and recovery', async () => {
	const original = globalThis.fetch;
	let records = [a, b];
	let listName = 'Research';
	let fail = false;
	let repeated = false;
	const calls: string[] = [];
	globalThis.fetch = (async (input, init) => {
		assert.equal(
			new Headers(init?.headers).get('authorization'),
			'Bearer test-key',
		);
		assert.equal(init?.redirect, 'error');
		const u = new URL(String(input));
		calls.push(u.pathname + u.search);
		if (u.pathname.endsWith('/lists')) {
			return Response.json({ lists: [{ id: 'l', name: listName }] });
		}
		const list = u.pathname.includes('/lists/l/');
		const cursor = u.searchParams.get('cursor');
		if (fail && !list && cursor) return new Response('', { status: 401 });
		const items = list ? records.filter((x) => x.id === 'a') : records;
		const i = cursor ? Number(cursor) : 0;
		return Response.json({
			bookmarks: items.slice(i, i + 1),
			nextCursor: repeated && !list
				? '1'
				: i + 1 < items.length
				? String(i + 1)
				: null,
		});
	}) as typeof fetch;
	const run = async (state?: State) => {
		const connector = Object.assign(new Connector(), {
			config: cfg,
			lastState: state ?? null,
		});
		const results: PollResult[] = [];
		for await (const batch of connector.poll()) results.push(batch);
		return {
			updates: results.flatMap((x) => x.updates),
			state: results.at(-1)?.state as State,
		};
	};
	try {
		const first = await run();
		assert.equal(first.updates.length, 2);
		assert.ok(calls.some((x) => x.includes('cursor=1')));
		const item = first.updates.find((x) =>
			x.kind === 'upsert' && x.doc.id === 'karakeep:a'
		);
		assert.ok(item?.kind === 'upsert');
		assert.match(item.doc.content!, /Research/);
		assert.match(item.doc.content!, /AI 摘要/);
		assert.match(item.doc.content!, /Hello & 中文/);
		assert.equal(
			(item.doc.metadata as { url: string }).url,
			url + '/dashboard/preview/a',
		);
		assert.equal((await run(first.state)).updates.length, 0);
		listName = 'New list';
		const renamed = await run(first.state);
		assert.equal(renamed.updates.length, 1);
		fail = true;
		await assert.rejects(run(renamed.state), /401/);
		fail = false;
		repeated = true;
		await assert.rejects(run(renamed.state), /cursor/);
		repeated = false;
		records = [a];
		const pending = await run(renamed.state);
		assert.equal(pending.updates.length, 0);
		assert.deepEqual(pending.state.missing, ['karakeep:b']);
		const removed = await run(pending.state);
		assert.deepEqual(removed.updates, [{ kind: 'delete', id: 'karakeep:b' }]);
		records = [a, b];
		assert.equal((await run(removed.state)).updates.length, 1);
		const cancel = new AbortController();
		cancel.abort();
		await assert.rejects(
			Object.assign(new Connector(), { config: cfg, signal: cancel.signal })
				.poll().next(),
			{ name: 'AbortError' },
		);
		await assert.rejects(
			Object.assign(new Connector(), {
				config: { ...cfg, api_key: 'changed' },
				lastState: first.state,
			}).poll().next(),
			/rebuild index/i,
		);
	} finally {
		globalThis.fetch = original;
	}
});
Deno.test('PDF asset HTTP fetch, real bytes and size guard', async () => {
	const c = new Client(
		url,
		'test',
		new AbortController().signal,
		async () => new Response(pdfFile.slice()),
	);
	assert.match(
		await pdfText(
			await c.asset('pdf', 1024 * 1024),
			3,
			new AbortController().signal,
		),
		/Karakeep PDF integration test/,
	);
	await assert.rejects(c.asset('pdf', 10), TooLarge);
});
