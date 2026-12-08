import { IExecuteFunctions, IRequestOptions, NodeOperationError } from 'n8n-workflow';

import { requestList, type ListMode } from './pagination';

export const listOperations = {
	app: { getDeviceInfo: 'offset' },
	device: { listDevices: 'offset' },
	user: {
		getMyGroups: 'offset',
		getMyNewsletters: 'offset',
		getMyContacts: 'offset',
		getMyDetailedContacts: 'offset',
	},
	group: { getGroupParticipants: 'offset', getParticipantRequests: 'offset' },
	chat: { listChats: 'offset', getChatMessages: 'offset' },
	send: { listScheduledSends: 'offset' },
	newsletter: {
		listNewsletterLiveUpdates: 'offset',
		searchNewsletterDirectory: 'directory',
		getNewsletterMessages: 'before',
		getNewsletterMessageUpdates: 'after',
	},
} as const;

const modes = new Map<string, ListMode>(Object.values(listOperations).flatMap(Object.entries));
const pagedInV9 = new Set(['listChats', 'getChatMessages', 'listScheduledSends']);

// Resolve the host and device with the same input item used to authenticate every page.
export function getOperationCredentials(this: IExecuteFunctions, operation: string, itemIndex: number) {
	const paginated = modes.has(operation) && this.getNode().typeVersion >= 2;
	return this.getCredentials('goWhatsappApi', paginated ? itemIndex : undefined);
}

export async function requestOperation(
	this: IExecuteFunctions,
	itemIndex: number,
	operation: string,
	options: IRequestOptions,
): Promise<any> {
	const mode = modes.get(operation);
	if (!mode || this.getNode().typeVersion < 2) {
		const response = await this.helpers.requestWithAuthentication.call(this, 'goWhatsappApi', options);
		if (mode === 'offset' && !pagedInV9.has(operation) && response?.results?.pagination) {
			throw new NodeOperationError(this.getNode(),
				'This workflow expects the complete GOWA v9 list. Upgrade this node to version 2 and review the v10 output fields before running it again.',
				{ itemIndex });
		}
		return response;
	}

	const sizeKey = mode === 'before' || mode === 'after' ? 'count' : 'limit';
	const qs = { ...options.qs, [sizeKey]: this.getNodeParameter('pageSize', itemIndex, 25) as number };
	if (mode === 'offset') {
		qs.offset = this.getNodeParameter('pageOffset', itemIndex, 0) as number;
	}
	return requestList.call(this, itemIndex, mode, { ...options, qs });
}
