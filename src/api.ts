import type { Bookmark, List } from './types.ts';
export function normalizeServer(input: string): string {
	const u = new URL(input.trim());
	if (
		!['http:', 'https:'].includes(u.protocol) || u.username || u.password ||
		u.search || u.hash
	) {
		throw new Error(
			'Server URL must be an HTTP(S) address without credentials, query or fragment',
		);
	}
	return u.href.replace(/\/+$/, '').replace(/\/api\/v1$/, '');
}
export class ApiError extends Error {
	constructor(readonly status: number, path: string) {
		super(`Karakeep GET ${path.split('?')[0]}: HTTP ${status}`);
	}
}
export class TooLarge extends Error {}
export class Client {
	constructor(
		readonly base: string,
		private key: string,
		private signal: AbortSignal,
		private fetcher: typeof fetch = fetch,
	) {}
	async request(path: string): Promise<Response> {
		// Do not forward bearer credentials through redirects, including same-host redirects.
		for (let attempt = 0;; attempt++) {
			this.signal.throwIfAborted();
			let r: Response;
			try {
				r = await this.fetcher(`${this.base}/api/v1${path}`, {
					headers: { Authorization: `Bearer ${this.key}` },
					redirect: 'error',
					signal: AbortSignal.any([this.signal, AbortSignal.timeout(60_000)]),
				});
			} catch (e) {
				this.signal.throwIfAborted();
				if (attempt >= 2) {
					throw new Error('Karakeep network request failed', { cause: e });
				}
				await this.pause(500 * 2 ** attempt);
				continue;
			}
			if (r.ok) return r;
			const retry = r.status === 429 || r.status >= 500;
			const seconds = Number(r.headers.get('retry-after'));
			await r.body?.cancel();
			if (!retry || attempt >= 2) throw new ApiError(r.status, path);
			await this.pause(
				seconds > 0 ? Math.min(seconds * 1000, 30_000) : 500 * 2 ** attempt,
			);
		}
	}
	private async pause(ms: number) {
		await new Promise<void>((resolve, reject) => {
			const abort = () => {
				clearTimeout(timer);
				reject(this.signal.reason);
			};
			const timer = setTimeout(() => {
				this.signal.removeEventListener('abort', abort);
				resolve();
			}, ms);
			this.signal.addEventListener('abort', abort, { once: true });
			if (this.signal.aborted) abort();
		});
	}
	async json(path: string): Promise<unknown> {
		return await (await this.request(path)).json();
	}
	async *bookmarks(
		path = '/bookmarks',
		limit = 100,
		full = true,
	): AsyncGenerator<Bookmark> {
		let cursor: string | null = null;
		const visited = new Set<string>();
		do {
			const q = new URLSearchParams({
				limit: String(limit),
				includeContent: String(full),
				sortOrder: 'asc',
			});
			if (cursor) q.set('cursor', cursor);
			const page = await this.json(`${path}?${q}`) as {
				bookmarks?: unknown;
				nextCursor?: unknown;
			};
			if (
				!page || !Array.isArray(page.bookmarks) ||
				!(page.nextCursor === null || typeof page.nextCursor === 'string')
			) {
				throw new Error(
					'Invalid paginated bookmark response; no deletions committed',
				);
			}
			for (const item of page.bookmarks) {
				if (
					!item || typeof item.id !== 'string' || !item.id ||
					(full &&
						(!item.content || typeof item.content.type !== 'string' ||
							!Array.isArray(item.tags)))
				) throw new Error('Invalid bookmark response');
				yield item as Bookmark;
			}
			cursor = page.nextCursor as string | null;
			if (cursor !== null) {
				if (!cursor || visited.has(cursor)) {
					throw new Error('Repeated or empty pagination cursor');
				}
				visited.add(cursor);
			}
		} while (cursor !== null);
	}
	async lists(): Promise<List[]> {
		const result = await this.json('/lists') as { lists?: List[] };
		if (
			!Array.isArray(result?.lists) ||
			result.lists.some((x) =>
				!x || typeof x.id !== 'string' || typeof x.name !== 'string'
			)
		) throw new Error('Invalid lists response');
		return result.lists;
	}
	async asset(id: string, max: number): Promise<Uint8Array<ArrayBuffer>> {
		const r = await this.request(`/assets/${encodeURIComponent(id)}`);
		const n = Number(r.headers.get('content-length'));
		if (n > max) {
			await r.body?.cancel();
			throw new TooLarge('Asset exceeds byte limit');
		}
		if (!r.body) throw new Error('Empty asset body');
		const reader = r.body.getReader();
		let size = 0;
		const chunks: Uint8Array[] = [];
		try {
			while (true) {
				this.signal.throwIfAborted();
				const { done, value } = await reader.read();
				if (done) break;
				size += value.length;
				if (size > max) throw new TooLarge('Asset exceeds byte limit');
				chunks.push(value);
			}
		} finally {
			await reader.cancel().catch(() => {});
			reader.releaseLock();
		}
		const out = new Uint8Array(size);
		let pos = 0;
		for (const chunk of chunks) {
			out.set(chunk, pos);
			pos += chunk.length;
		}
		return out;
	}
}
