// @ts-types="../node_modules/unpdf/dist/pdfjs.d.mts"
import { getDocument } from 'unpdf/pdfjs';
export async function pdfText(
	data: Uint8Array<ArrayBuffer>,
	pages: number,
	signal: AbortSignal,
): Promise<string> {
	signal.throwIfAborted();
	const task = getDocument({
		data,
		useSystemFonts: false,
		disableFontFace: true,
		verbosity: 0,
		useWorkerFetch: false,
	});
	const stop = () => {
		void task.destroy().catch(() => {});
	};
	signal.addEventListener('abort', stop, { once: true });
	try {
		const doc = await task.promise;
		const out: string[] = [];
		let chars = 0;
		for (let p = 1; p <= Math.min(doc.numPages, pages); p++) {
			signal.throwIfAborted();
			const page = await doc.getPage(p);
			const text = await page.getTextContent();
			const str = text.items.map((x) =>
				'str' in x ? x.str + (x.hasEOL ? '\n' : ' ') : ''
			).join('').trim();
			page.cleanup();
			if (str) out.push(`### Page ${p}\n\n${str}`);
			chars += str.length;
			if (chars > 1_000_000) {
				out.push('[PDF text limit reached]');
				break;
			}
		}
		if (doc.numPages > pages) {
			out.push(`[PDF page limit: ${pages}/${doc.numPages}]`);
		}
		return out.join('\n\n');
	} finally {
		signal.removeEventListener('abort', stop);
		await task.destroy().catch(() => {});
	}
}
