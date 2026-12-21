import {
	Connector,
	del,
	type Doc,
	type DocUpdate,
	type PollResult,
	upsert,
} from '@gety-ai/connector-sdk';
// @ts-types="../node_modules/@types/html-to-text/index.d.ts"
import { convert } from 'html-to-text';
import type { ManifestConfig } from './gen/manifest.d.ts';
import { Client, normalizeServer, TooLarge } from './api.ts';
import { pdfText } from './pdf.ts';
import type { Asset, Bookmark, State } from './types.ts';
const MAX_TEXT = 1_000_000;
const clip = (s: string) =>
	s.length > MAX_TEXT ? s.slice(0, MAX_TEXT) + '\n[Text limit reached]' : s;
export function htmlText(html: string): string {
	return convert(html, {
		wordwrap: false,
		limits: { maxInputLength: 2_000_000 },
		selectors: [
			{ selector: 'img', format: 'skip' },
			{ selector: 'a', options: { ignoreHref: true } },
			{ selector: 'script', format: 'skip' },
			{ selector: 'style', format: 'skip' },
		],
	});
}
function url(value?: string | null): string | undefined {
	try {
		const u = new URL(value ?? '');
		return ['http:', 'https:'].includes(u.protocol) && !u.username &&
				!u.password
			? u.href
			: undefined;
	} catch {
		return undefined;
	}
}
function date(s?: string | null): string | undefined {
	return s && Number.isFinite(Date.parse(s))
		? new Date(s).toISOString()
		: undefined;
}
async function hash(s: string): Promise<string> {
	return Array.from(
		new Uint8Array(
			await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)),
		),
		(v) => v.toString(16).padStart(2, '0'),
	).join('');
}
function limit(n: number, min: number, max: number, fallback: number) {
	return Number.isFinite(n) && n >= min
		? Math.min(max, Math.floor(n))
		: fallback;
}
export function pdfAssets(b: Bookmark): Asset[] {
	const found = new Map<string, Asset>();
	for (const a of b.assets ?? []) {
		if (a.id && (a.assetType === 'pdf' || /\.pdf$/i.test(a.fileName ?? ''))) {
			found.set(a.id, a);
		}
	}
	const c = b.content;
	if (c.pdfAssetId && !found.has(c.pdfAssetId)) {
		found.set(c.pdfAssetId, { id: c.pdfAssetId, assetType: 'pdf' });
	}
	if (c.type === 'asset' && c.assetType === 'pdf' && c.assetId) {
		found.set(c.assetId, {
			id: c.assetId,
			assetType: 'pdf',
			fileName: c.fileName,
			size: c.size,
		});
	}
	return [...found.values()].sort((a, b) => a.id.localeCompare(b.id));
}
export async function buildDoc(
	b: Bookmark,
	lists: string[],
	client: Client,
	cfg: ManifestConfig,
	signal: AbortSignal,
): Promise<Doc> {
	const c = b.content;
	const original = url(c.url ?? c.sourceUrl);
	const target = `${client.base}/dashboard/preview/${encodeURIComponent(b.id)}`;
	const tags = [
		...new Set(b.tags.map((x) => x.name).filter((x) => typeof x === 'string')),
	].sort();
	lists = [...new Set(lists)].sort();
	const title = b.title?.trim() || c.title?.trim() || c.fileName?.trim() ||
		c.text?.trim().split('\n')[0]?.slice(0, 100) || original ||
		`Karakeep ${b.id}`;
	const body: string[] = [];
	const section = (name: string, value?: string | null) => {
		if (value?.trim()) body.push(`## ${name}\n\n${clip(value.trim())}`);
	};
	if (original) body.push(`Original URL: ${original}`);
	body.push(`Karakeep: ${target}`);
	if (tags.length) body.push(`Tags: ${tags.join(', ')}`);
	if (lists.length) body.push(`Lists: ${lists.join(' / ')}`);
	if (c.author) body.push(`Author: ${c.author}`);
	if (c.publisher) body.push(`Publisher: ${c.publisher}`);
	section('AI summary', b.summary);
	section('Note', b.note);
	section('Description', c.description);
	if (c.type === 'link') {
		let html = c.htmlContent;
		if (!html && c.contentAssetId) {
			try {
				html = new TextDecoder().decode(
					await client.asset(c.contentAssetId, 8 * 1024 * 1024),
				);
			} catch (e) {
				if (e instanceof TooLarge) body.push('[HTML asset exceeds 8 MiB]');
				else throw e;
			}
		}
		if (html) section('Web page', htmlText(html));
	} else if (c.type === 'text') section('Text', c.text);
	else if (
		c.type === 'asset' && (c.assetType !== 'pdf' || cfg.sync_pdfs !== false)
	) section('Extracted content', c.content);
	if (cfg.sync_pdfs !== false) {
		for (const a of pdfAssets(b)) {
			signal.throwIfAborted();
			console.info('Extracting PDF asset');
			const cap = limit(cfg.max_pdf_mb, 1, 100, 30) * 1024 * 1024;
			let text: string;
			if (
				c.type === 'asset' && c.assetId === a.id && c.content?.trim()
			) continue; // Karakeep's own extraction already indexed.
			if (a.size && a.size > cap) text = '[PDF exceeds size limit]';
			else {
				try {
					const data = await client.asset(a.id, cap);
					try {
						text = await pdfText(
							data,
							limit(cfg.max_pdf_pages, 1, 1000, 300),
							signal,
						) || '[No extractable text; scanned PDF may require OCR]';
					} catch (e) {
						signal.throwIfAborted();
						console.warn(
							`PDF extraction failed for asset ${a.id}: ${
								e instanceof Error ? e.name : 'Error'
							}`,
						);
						text = '[PDF extraction failed; encrypted or unsupported PDF]';
					}
				} catch (e) {
					if (e instanceof TooLarge) text = '[PDF exceeds size limit]';
					else throw e;
				}
			}
			section(`PDF: ${a.fileName ?? a.id}`, text);
		}
	}
	return {
		id: `karakeep:${encodeURIComponent(b.id)}`,
		title,
		content: clip(body.join('\n\n')),
		content_format: 'markdown',
		doc_type: c.type === 'asset' && c.assetType === 'pdf'
			? 'file:pdf'
			: `karakeep:${c.type}`,
		doc_updated_at: date(b.modifiedAt ?? b.createdAt),
		metadata: {
			url: cfg.link_target === 'original' && original ? original : target,
			karakeep_url: target,
			original_url: original ?? null,
			created_at: date(b.createdAt) ?? null,
			bookmark_id: b.id,
			tags,
			lists,
			archived: !!b.archived,
			favourited: !!b.favourited,
		},
	};
}
export default class KarakeepConnector
	extends Connector<ManifestConfig, State> {
	async *poll(): AsyncGenerator<PollResult> {
		const signal = this.signal;
		signal.throwIfAborted();
		const base = normalizeServer(this.config.server_url);
		const key = this.config.api_key?.trim();
		if (!key) throw new Error('API Key required');
		const client = new Client(base, key, signal);
		const page = limit(this.config.page_size, 1, 100, 100);
		if (this.lastState && this.lastState.version !== 1) {
			throw new Error('State version mismatch; rebuild index');
		}
		// Prevent account/instance mixups: changing the API key requires an explicit rebuild.
		const source = await hash(base + '\n' + key);
		if (this.lastState && this.lastState.source !== source) {
			throw new Error(
				'Server URL or API key changed; rebuild index in Gety before syncing',
			);
		}
		const old = this.lastState?.hashes ?? {};
		const hashes: Record<string, string> = Object.create(null);
		const missing: string[] = [];
		const changes: DocUpdate[] = [];
		const memberships = new Map<string, string[]>();
		if (this.config.sync_lists !== false) {
			const lists = await client.lists();
			const byId = new Map(lists.map((l) => [l.id, l]));
			const label = (id: string) => {
				const names: string[] = [];
				const visited = new Set<string>();
				let l = byId.get(id);
				while (l && !visited.has(l.id)) {
					visited.add(l.id);
					names.unshift(l.name);
					l = l.parentId ? byId.get(l.parentId) : undefined;
				}
				return names.join(' / ');
			};
			for (const list of lists) {
				console.info(`Scanning list ${list.id}`);
				for await (
					const b of client.bookmarks(
						`/lists/${encodeURIComponent(list.id)}/bookmarks`,
						page,
						false,
					)
				) {
					const arr = memberships.get(b.id) ?? [];
					arr.push(label(list.id));
					memberships.set(b.id, arr);
				}
			}
		}
		let count = 0;
		const seen = new Set<string>();
		for await (const b of client.bookmarks('/bookmarks', page, true)) {
			signal.throwIfAborted();
			if (seen.has(b.id)) continue;
			seen.add(b.id);
			const doc = await buildDoc(
				b,
				memberships.get(b.id) ?? [],
				client,
				this.config,
				signal,
			);
			const digest = await hash(JSON.stringify(doc));
			hashes[doc.id] = digest;
			if (old[doc.id] !== digest) changes.push(upsert(doc));
			if (++count % 50 === 0) console.info(`Scanned ${count} bookmarks`);
		}
		// Require disappearance in two consecutive successful scans before deletion.
		const previouslyMissing = new Set(this.lastState?.missing ?? []);
		for (const id of Object.keys(old)) {
			if (Object.hasOwn(hashes, id)) continue;
			if (previouslyMissing.has(id)) changes.push(del(id));
			else {
				hashes[id] = old[id];
				missing.push(id);
			}
		}
		signal.throwIfAborted();
		console.info(
			`Scan complete: ${count} bookmarks, ${changes.length} changes, ${missing.length} pending deletions`,
		);
		for (let i = 0; i < changes.length; i += 25) {
			signal.throwIfAborted();
			yield { updates: changes.slice(i, i + 25) };
		}
		signal.throwIfAborted();
		yield {
			updates: [],
			state: { version: 1, source, hashes, missing } satisfies State,
		};
	}
}
