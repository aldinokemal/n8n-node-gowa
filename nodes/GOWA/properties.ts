import type { INodeProperties, INodePropertyOptions } from 'n8n-workflow';

type OperationLabel = readonly [name: string, action: string, description?: string | null];

export const v2Only = new Set([
	'changeAbout', 'voteInPoll', 'setGroupMemberAddMode', 'setGroupJoinApproval', 'deleteChat',
	'removeAvatar', 'createNewsletter', 'muteNewsletter', 'unmuteNewsletter',
	'listLabels', 'createLabel', 'updateLabel', 'deleteLabel', 'muteChat',
	'getMyBlocklist', 'blockUser', 'unblockUser', 'listCallLogs', 'getDeviceWebhook', 'updateDeviceWebhook',
	'pinMessage', 'unpinMessage',
]);

// Keep the selector and execution guard in agreement for saved v1 workflows.
export function versionedOperations(resource: string, defaultOperation: string, choices: INodePropertyOptions[]): INodeProperties[] {
	return [1, 2].map((version) => ({
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: [resource], '@version': [version] } },
		options: choices.filter(({ value }) => version === 2 || !v2Only.has(String(value))),
		default: defaultOperation,
	}));
}

export function operationOptions(labels: Record<string, OperationLabel>): INodePropertyOptions[] {
	return Object.entries(labels).map(([value, [name, action, description = action]]) => ({
		name,
		value,
		action,
		...(description === null ? {} : { description }),
	}));
}

export function operationProperties(
	resource: string,
	operations: string[],
	properties: Record<string, Omit<INodeProperties, 'name'>>,
): INodeProperties[] {
	return Object.entries(properties).map(([name, property]) => ({
		...property,
		name,
		displayOptions: {
			...property.displayOptions,
			show: { ...property.displayOptions?.show, resource: [resource], operation: operations },
		},
	}));
}
