import {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	NodeOperationError,
	NodeConnectionTypes,
} from 'n8n-workflow';

import { executeAppOperation, appOperations, appProperties } from './app.operations';
import { executeCallOperation, callProperties } from './call.operations';
import { executeDeviceOperation, deviceOperations, deviceProperties } from './device.operations';
import { executeSendOperation, sendOperations, sendProperties } from './send.operations';
import { executeMessageOperation, messageOperations, messageProperties } from './message.operations';
import { executeGroupOperation, groupOperations, groupProperties } from './group.operations';
import { executeUserOperation, userOperations, userProperties } from './user.operations';
import { executeChatOperation, chatOperations, chatProperties } from './chat.operations';
import { executeNewsletterOperation, newsletterOperations, newsletterProperties } from './newsletter.operations';
import { v2Only } from './properties';
import { listProperties } from './list-properties';

function continuedError(error: any): IDataObject {
	const status = String(error.httpCode ?? error.statusCode);
	if (status !== '429' && status !== '503') return { error: error.message };

	// n8n can wrap the body in NodeApiError.messages[0]. Multipart responses are JSON strings.
	const fallback = { error: `GOWA request failed (HTTP ${status})` };
	let body = error.error ?? error.errorResponse?.error ?? error.cause?.error ?? error.context?.data;
	const wrapped = error.messages?.[0];
	const prefix = status + ' - ';
	try {
		if (body == null && typeof wrapped === 'string' && wrapped.startsWith(prefix)) {
			body = JSON.parse(wrapped.slice(prefix.length));
		}
		if (typeof body === 'string' && body.trimStart().startsWith('{')) body = JSON.parse(body);
	} catch {
		return fallback;
	}

	// A lookup error may contain the recipient's number. Never return the raw response.
	if (body?.code === 'RECIPIENT_LOOKUP_FAILED') {
		if (status !== '503') return fallback;
		return { error: 'GOWA recipient lookup failed (HTTP 503)', code: body.code };
	}
	if (body?.code !== 'SEND_PACING_LIMITED') return { error: error.message };
	const delay = body.results?.retry_after;
	if (status !== '429' || !Number.isSafeInteger(delay) || delay <= 0) return fallback;
	return { error: 'GOWA send limit reached (HTTP 429)', code: body.code, results: { retry_after: delay } };
}

export class Gowa implements INodeType {
	description: INodeTypeDescription = {
		name: 'gowa',
		displayName: 'GOWA',
		icon: 'file:gowa-icon.svg',
		group: ['output'],
		version: [1, 2],
		defaultVersion: 2,
		subtitle: '={{$parameter["resource"] + ": " + $parameter["operation"]}}',
		description: 'Interact with Go WhatsApp Web MultiDevice API',
		defaults: {
			name: 'GOWA',
		},
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'goWhatsappApi',
				required: true,
			},
		],
		requestDefaults: {
			baseURL: '={{$credentials.hostUrl}}',
			headers: {
				Accept: 'application/json',
				'Content-Type': 'application/json',
			},
		},
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'App',
						value: 'app',
						description: 'App connection and device management',
					},
					{
						name: 'Call',
						value: 'call',
						description: 'Manage WhatsApp calls',
					},
					{
						name: 'Chat',
						value: 'chat',
						description: 'Chat conversations and messaging',
					},
					{
						name: 'Device',
						value: 'device',
						description: 'Device management for multi-device support',
					},
					{
						name: 'Group',
						value: 'group',
						description: 'Group management operations',
					},
					{
						name: 'Message',
						value: 'message',
						description: 'Message management operations',
					},
					{
						name: 'Newsletter',
						value: 'newsletter',
						description: 'Newsletter management',
					},
					{
						name: 'Send',
						value: 'send',
						description: 'Send messages and media',
					},
					{
						name: 'User',
						value: 'user',
						description: 'User profile and settings',
					},
				],
				default: 'send',
			},
			{
				displayName: 'Device ID',
				name: 'deviceIdOverride',
				type: 'string',
				displayOptions: {
					show: {
						resource: ['app', 'call', 'chat', 'group', 'message', 'newsletter', 'send', 'user'],
					},
				},
				default: '',
				description: 'Overrides the Basic Auth device. With a Device API key, leave empty or use the same Device ID.',
			},
			...appOperations,
			...appProperties,
			...callProperties,
			...deviceOperations,
			...deviceProperties,
			...sendOperations,
			...sendProperties,
			...messageOperations,
			...messageProperties,
			...groupOperations,
			...groupProperties,
			...userOperations,
			...userProperties,
			...chatOperations,
			...chatProperties,
			...newsletterOperations,
			...newsletterProperties,
			...listProperties,
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;

				if (this.getNode().typeVersion < 2 && v2Only.has(operation)) {
					throw new NodeOperationError(this.getNode(), 'This operation requires node version 2', { itemIndex: i });
				}

				let responseData: any;

				if (resource === 'app') {
					responseData = await executeAppOperation.call(this, operation, i);
				} else if (resource === 'call') {
					responseData = await executeCallOperation.call(this, operation, i);
				} else if (resource === 'device') {
					responseData = await executeDeviceOperation.call(this, operation, i);
				} else if (resource === 'send') {
					responseData = await executeSendOperation.call(this, operation, i);
				} else if (resource === 'message') {
					responseData = await executeMessageOperation.call(this, operation, i);
				} else if (resource === 'group') {
					responseData = await executeGroupOperation.call(this, operation, i);
				} else if (resource === 'user') {
					responseData = await executeUserOperation.call(this, operation, i);
				} else if (resource === 'chat') {
					responseData = await executeChatOperation.call(this, operation, i);
				} else if (resource === 'newsletter') {
					responseData = await executeNewsletterOperation.call(this, operation, i);
				} else {
					throw new NodeOperationError(this.getNode(), `Unknown resource: ${resource}`);
				}

				if (Array.isArray(responseData)) {
					returnData.push.apply(returnData, responseData);
				} else {
					returnData.push({
						json: responseData,
					});
				}
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: this.getNode().typeVersion >= 2 ? continuedError(error) : { error: error.message },
					});
					continue;
				}
				throw error;
			}
		}

		return [returnData];
	}

}
