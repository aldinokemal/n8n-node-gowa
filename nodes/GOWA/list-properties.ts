import type { INodeProperties } from 'n8n-workflow';

import { isCompleteList, listOperations, pageSizeParameter } from './versioned-list';

export const listProperties: INodeProperties[] = Object.entries(listOperations).flatMap(
	([resource, operations]) => {
		const fields: INodeProperties[] = [];
		const entries = Object.entries(operations);
		const showFor = (names: string[]) => ({
			show: { resource: [resource], operation: names, '@version': [2] },
		});

		fields.push({
			displayName: 'Ambil Semua Halaman',
			name: 'returnAll',
			type: 'boolean',
			default: false,
			description: 'Whether to return all results or only up to a given limit',
			displayOptions: showFor(Object.keys(operations)),
		});

		const complete = entries.filter(([name]) => isCompleteList(name));
		if (complete.length > 0) {
			fields.push({
				displayName: 'Page Size',
				name: pageSizeParameter(complete[0][0]),
				type: 'number',
				typeOptions: { minValue: 0, maxValue: 100, numberPrecision: 0 },
				default: 0,
				description: 'Maximum number of results to fetch per request. 0 returns every result in one request.',
				displayOptions: showFor(complete.map(([name]) => name)),
			});
		}
		for (const maximum of [50, 100]) {
			const names = entries.filter(([name, mode]) => !isCompleteList(name) && (mode === 'directory' ? 50 : 100) === maximum);
			if (names.length === 0) continue;
			fields.push({
				displayName: 'Page Size',
				name: pageSizeParameter(names[0][0]),
				type: 'number',
				typeOptions: { minValue: 1, maxValue: maximum, numberPrecision: 0 },
				default: 25,
				description: 'Maximum number of results to fetch per request',
				displayOptions: showFor(names.map(([name]) => name)),
			});
		}
		const offsets = entries.filter(([, mode]) => mode === 'offset');
		if (offsets.length > 0) {
			fields.push({
				displayName: 'Offset',
				name: 'pageOffset',
				type: 'number',
				typeOptions: { minValue: 0, numberPrecision: 0 },
				default: 0,
				description: 'Number of matching results to skip before fetching the first page',
				displayOptions: showFor(offsets.map(([name]) => name)),
			});
		}
		return fields;
	},
);
