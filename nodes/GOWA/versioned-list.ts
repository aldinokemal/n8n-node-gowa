import { ICredentialDataDecryptedObject, IExecuteFunctions, IRequestOptions, NodeOperationError } from 'n8n-workflow';

import { requestList, type ListMode } from './pagination';

export const listOperations = {
	app: { getDeviceInfo: 'offset' },
	call: { listCallLogs: 'offset' },
	device: { listDevices: 'offset' },
	user: {
		getMyGroups: 'offset',
		getMyNewsletters: 'offset',
		getMyContacts: 'offset',
		getMyDetailedContacts: 'offset',
		getMyBlocklist: 'offset',
	},
	group: { getGroupParticipants: 'offset', getParticipantRequests: 'offset' },
	chat: { listChats: 'offset', getChatMessages: 'offset', listLabels: 'offset' },
	send: { listScheduledSends: 'offset', listBlasts: 'offset', listBlastRecipients: 'offset' },
	newsletter: {
		listNewsletterLiveUpdates: 'offset',
		searchNewsletterDirectory: 'directory',
		getNewsletterMessages: 'before',
		getNewsletterMessageUpdates: 'after',
	},
} as const;

const modes = new Map<string, ListMode>(Object.values(listOperations).flatMap(Object.entries));
const paged = new Set(['listCallLogs', 'listChats', 'getChatMessages', 'listScheduledSends', 'listBlasts', 'listBlastRecipients']);

export function pageMaximum(operation: string): number {
	if (operation === 'listBlasts' || operation === 'listBlastRecipients') return 1000;
	return modes.get(operation) === 'directory' ? 50 : 100;
}

/** Offset lists GOWA returns whole when the size is 0; the others are database pages. */
export function isCompleteList(operation: string): boolean {
	return modes.get(operation) === 'offset' && !paged.has(operation);
}

/**
 * Each size range has its own parameter name. n8n keeps a field's value when the
 * operation changes, so a shared name would carry 25 into a complete list (silently
 * truncating it) or 0 into a paged one (failing validation).
 */
export function pageSizeParameter(operation: string): string {
	if (isCompleteList(operation)) return 'completePageSize';
	if (pageMaximum(operation) === 1000) return 'blastPageSize';
	return modes.get(operation) === 'directory' ? 'directoryPageSize' : 'pageSize';
}

// Resolve the host, device and authentication against the same input item.
export async function getOperationCredentials(this: IExecuteFunctions, itemIndex: number) {
	const v2 = this.getNode().typeVersion >= 2;
	const credentials = await this.getCredentials('goWhatsappApi', v2 ? itemIndex : undefined);
	if (credentials.authentication === 'deviceApiKey') {
		if (!v2) throw new NodeOperationError(this.getNode(), 'Device API keys require node version 2', { itemIndex });
		const field = this.getNodeParameter('resource', itemIndex) === 'device' ? 'deviceId' : 'deviceIdOverride';
		const device = this.getNodeParameter(field, itemIndex, '');
		if (device && device !== credentials.deviceId) {
			throw new NodeOperationError(this.getNode(), 'Use the Device ID from the Device API key credential', { itemIndex });
		}
	}
	return credentials;
}

export function getBaseUrl(credentials: ICredentialDataDecryptedObject): string {
	return String(credentials.hostUrl || 'http://localhost:3000').replace(/\/$/, '');
}

export async function requestOperation(
	this: IExecuteFunctions,
	itemIndex: number,
	operation: string,
	options: IRequestOptions,
): Promise<any> {
	const mode = modes.get(operation);
	if (!mode || this.getNode().typeVersion < 2) {
		const response = await this.helpers.requestWithAuthentication.call(
			this, 'goWhatsappApi', options, undefined, this.getNode().typeVersion >= 2 ? itemIndex : undefined,
		);
		if (isCompleteList(operation) && response?.results?.pagination) {
			throw new NodeOperationError(this.getNode(),
				'This workflow expects the complete GOWA v9 list. Upgrade this node to version 2 and review the v10 output fields before running it again.',
				{ itemIndex });
		}
		return response;
	}

	const sizeKey = mode === 'before' || mode === 'after' ? 'count' : 'limit';
	const complete = isCompleteList(operation);
	const qs = { ...options.qs, [sizeKey]: this.getNodeParameter(pageSizeParameter(operation), itemIndex, complete ? 0 : 25) as number };
	if (mode === 'offset') {
		qs.offset = this.getNodeParameter('pageOffset', itemIndex, 0) as number;
	}
	return requestList.call(this, itemIndex, mode, { ...options, qs }, complete ? 0 : 1, pageMaximum(operation));
}
