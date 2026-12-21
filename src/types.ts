export interface Asset {
	id: string;
	assetType: string;
	fileName?: string | null;
	size?: number | null;
}
export interface Content {
	type: string;
	url?: string;
	title?: string | null;
	description?: string | null;
	htmlContent?: string | null;
	contentAssetId?: string | null;
	pdfAssetId?: string | null;
	text?: string;
	sourceUrl?: string | null;
	assetType?: string;
	assetId?: string;
	fileName?: string | null;
	content?: string | null;
	size?: number | null;
	author?: string | null;
	publisher?: string | null;
	crawledAt?: string | null;
}
export interface Bookmark {
	id: string;
	userId?: string;
	title?: string | null;
	createdAt: string;
	modifiedAt?: string | null;
	archived?: boolean;
	favourited?: boolean;
	note?: string | null;
	summary?: string | null;
	tags: { id: string; name: string }[];
	content: Content;
	assets?: Asset[];
}
export interface List {
	id: string;
	name: string;
	parentId?: string | null;
	type?: string;
}
export interface State {
	version: 1;
	source: string;
	hashes: Record<string, string>;
	missing: string[];
}
