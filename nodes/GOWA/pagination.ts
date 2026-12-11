import { IExecuteFunctions, IRequestOptions, NodeOperationError } from 'n8n-workflow';

export type ListMode = 'offset' | 'directory' | 'before' | 'after';

interface ListResult {
	data: unknown[];
	[key: string]: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isInteger(value: unknown, minimum: number): value is number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum;
}

function nextOffset(result: ListResult, size: number, offset: number): number | undefined {
	const page = result.pagination;
	if (!isRecord(page) || page.limit !== size || page.offset !== offset || !isInteger(page.total, 0)) {
		throw new Error('Expected matching GOWA v10 offset pagination metadata');
	}
	const next = offset + result.data.length;
	if (result.data.length === 0) {
		if (offset < page.total) throw new Error('GOWA returned an empty page before the reported total');
		return undefined;
	}
	if (next > page.total) throw new Error('GOWA returned more rows than the reported total');
	return next < page.total ? next : undefined;
}

function nextDirectoryCursor(result: ListResult): string | undefined {
	if (result.has_more === false) return undefined;
	if (result.has_more !== true || typeof result.next_cursor !== 'string' || result.next_cursor.length === 0) {
		throw new Error('Invalid GOWA directory continuation');
	}
	return result.next_cursor;
}

function nextMessageId(
	mode: 'before' | 'after', result: ListResult, prior: unknown, returnAll: boolean,
): number | undefined {
	const marker = result[mode === 'before' ? 'next_before' : 'next_after'];
	if (result.data.length === 0) {
		if (marker !== undefined) throw new Error('GOWA returned a continuation for an empty message page');
		return undefined;
	}
	// A single v9 message page has no marker. Traversal needs the native v10 marker.
	if (marker === undefined && !returnAll) return undefined;
	if (!isInteger(marker, 1)) throw new Error('Expected a GOWA v10 message continuation');
	const ids = new Set<number>();
	for (const row of result.data) {
		const id = isRecord(row) && row.server_id;
		if (!isInteger(id, 1) || ids.has(id) ||
			(isInteger(prior, 1) && (mode === 'before' ? id >= prior : id <= prior))) {
			throw new Error('GOWA returned a repeated or invalid message ID');
		}
		ids.add(id);
	}
	const boundary = mode === 'before' ? Math.min(...ids) : Math.max(...ids);
	if (marker !== boundary) throw new Error('GOWA returned an inconsistent message continuation');
	return marker;
}

/** Each input item publishes one envelope, only after its requested pages succeed. */
export async function requestList(
	this: IExecuteFunctions, itemIndex: number, mode: ListMode, options: IRequestOptions, minSize = 1,
) {
	const returnAll = this.getNodeParameter('returnAll', itemIndex, false) === true;
	const qs = { ...options.qs };
	const sizeKey = mode === 'before' || mode === 'after' ? 'count' : 'limit';
	const size = qs[sizeKey] === undefined ? 25 : qs[sizeKey];
	const maxSize = mode === 'directory' ? 50 : 100;
	if (options.method !== 'GET') throw new NodeOperationError(this.getNode(), 'Pagination requires a GET request', { itemIndex });
	if (!isInteger(size, minSize) || size > maxSize) {
		throw new NodeOperationError(this.getNode(), `Page Size must be an integer between ${minSize} and ${maxSize}`, { itemIndex });
	}
	qs[sizeKey] = size;
	if ((mode === 'before' && qs.before !== undefined && !isInteger(qs.before, 0)) ||
		(mode === 'after' && (!isInteger(qs.after, 1) || (qs.since !== undefined && !isInteger(qs.since, 0))))) {
		throw new NodeOperationError(this.getNode(), 'Invalid GOWA message position or timestamp', { itemIndex });
	}
	if (mode === 'offset') {
		if (qs.offset === undefined) qs.offset = 0;
		if (!isInteger(qs.offset, 0)) throw new NodeOperationError(this.getNode(), 'Invalid GOWA starting offset', { itemIndex });
	}

	const rows: unknown[] = [];
	// A directory that keeps answering has_more with empty pages would never end.
	const maxEmptyDirectoryPages = 20;
	let emptyDirectoryPages = 0;
	const cursors = new Set<string>();
	if (typeof qs.cursor === 'string') cursors.add(qs.cursor);
	let aggregate: Record<string, unknown> | undefined;
	const signal = this.getExecutionCancelSignal?.();

	for (let pageNumber = 1; ; pageNumber++) {
		if (signal?.aborted) throw new NodeOperationError(this.getNode(), 'GOWA list request cancelled', { itemIndex });
		let envelope: unknown;
		try {
			envelope = await this.helpers.requestWithAuthentication.call(
				this, 'goWhatsappApi', { ...options, qs: { ...qs } }, undefined, itemIndex,
			);
		} catch (error) {
			const status = isRecord(error) ? error.statusCode ?? error.httpCode : undefined;
			const suffix = /^\d{3}$/.test(String(status)) ? ` (HTTP ${status})` : '';
			// Keep GOWA's own reason (bad group ID, unknown device, invalid limit) visible.
			const body = isRecord(error) && isRecord(error.error) ? error.error : undefined;
			const reason = typeof body?.message === 'string' ? body.message
				: isRecord(error) && typeof error.message === 'string' ? error.message : '';
			throw new NodeOperationError(this.getNode(),
				`GOWA list request failed on page ${pageNumber}${suffix}${reason ? `: ${reason}` : ''}`, { itemIndex });
		}
		if (!isRecord(envelope) || envelope.code !== 'SUCCESS' || !isRecord(envelope.results) ||
			!Array.isArray(envelope.results.data) || (size > 0 && envelope.results.data.length > size) || !envelope.results.data.every(isRecord)) {
			throw new NodeOperationError(this.getNode(), `Expected a successful GOWA v10 list response on page ${pageNumber}`, { itemIndex });
		}

		const result = envelope.results as ListResult;
		const key = mode === 'directory' ? 'cursor' : mode;
		let next: string | number | undefined;
		try {
			if (mode === 'offset') {
				next = nextOffset(result, size, qs.offset as number);
			} else if (mode === 'directory') {
				next = nextDirectoryCursor(result);
				if (next !== undefined) {
					if (cursors.has(next)) throw new Error('GOWA repeated a directory cursor');
					cursors.add(next);
				}
			} else {
				next = nextMessageId(mode, result, qs[mode], returnAll);
			}
		} catch (error) {
			throw new NodeOperationError(this.getNode(), `Invalid GOWA page ${pageNumber}: ${error.message}`, { itemIndex });
		}

		if (mode === 'directory') {
			emptyDirectoryPages = result.data.length === 0 ? emptyDirectoryPages + 1 : 0;
			if (emptyDirectoryPages > maxEmptyDirectoryPages) {
				throw new NodeOperationError(this.getNode(),
					`GOWA returned ${maxEmptyDirectoryPages} empty directory pages in a row; stopping`, { itemIndex });
			}
		}
		if (!returnAll) return envelope;
		if (!aggregate) {
			const results: Record<string, unknown> = { ...result, data: rows };
			for (const key of ['pagination', 'has_more', 'next_cursor', 'next_before', 'next_after']) delete results[key];
			aggregate = { ...envelope, results };
		}
		rows.push(...result.data);
		if (next === undefined) return aggregate;
		qs[key] = next;
	}
}
