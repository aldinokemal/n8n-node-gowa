import {
	IExecuteFunctions,
	IHttpRequestMethods,
	INodeProperties,
	NodeOperationError,
} from 'n8n-workflow';
import { OperationExecutor, RequestOptions } from './types';
import { operationOptions, operationProperties, versionedOperations } from './properties';
import { getOperationCredentials, requestOperation } from './versioned-list';
import { getDeviceIdHeader } from './app.operations';
import { idempotencyKey, sendHeaders } from './send.operations';

export const messageOperations = versionedOperations(
	'message',
	'revokeMessage',
	operationOptions({
		deleteMessage: ['Delete Message', 'Delete a message'],
		downloadMedia: [
			'Download Media',
			'Download media from message',
			'Download media content from a message',
		],
		forwardMessage: [
			'Forward Message',
			'Forward a stored message',
			'Forward a message from local chat storage to another chat',
		],
		markAsPlayed: [
			'Mark as Played',
			'Mark an audio message as played',
			'Send a played receipt for an incoming audio message or voice note',
		],
		reactMessage: ['React to Message', 'React to a message'],
		readMessage: ['Read Message', 'Mark message as read'],
		revokeMessage: ['Revoke Message', 'Revoke a message'],
		starMessage: ['Star Message', 'Star a message'],
		unstarMessage: ['Unstar Message', 'Unstar a message'],
		updateMessage: ['Update Message', 'Update a message'],
		voteInPoll: ['Vote in Poll', 'Vote in a poll or withdraw a vote'],
	}),
);

export const messageProperties: INodeProperties[] = [
	...operationProperties('message', ['voteInPoll'], {
		voteOptions: {
			displayName: 'Selected Options', type: 'json', required: true, default: '',
			displayOptions: { show: { '@version': [2] } },
			placeholder: '["Sushi"]',
			description: 'JSON array of exact option names. Use [] to withdraw a vote.',
		},
	}),
	{
		displayName: 'Phone Number or Group ID',
		name: 'phoneOrGroupId',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['message'],
			},
		},
		default: '',
		description: 'Phone number or group ID. For Forward Message, enter the destination chat.',
	},
	{
		displayName: 'Message ID',
		name: 'messageId',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['message'],
			},
		},
		default: '',
		description: 'ID of the message to operate on',
	},
	{
		displayName: 'Emoji',
		name: 'emoji',
		type: 'string',
		displayOptions: {
			show: {
				resource: ['message'],
				operation: ['reactMessage'],
			},
		},
		default: '👍',
		description: 'Emoji reaction to add',
	},
	{
		displayName: 'New Message',
		name: 'newMessage',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['message'],
				operation: ['updateMessage'],
			},
		},
		default: '',
		description: 'The new content of the message',
	},
	...operationProperties('message', ['forwardMessage'], {
		idempotencyKey,
		forceReupload: {
			displayName: 'Force Reupload',
			type: 'boolean',
			default: false,
			description: 'Whether to reupload media instead of reusing the original reference',
		},
	}),
	...operationProperties('message', ['updateMessage'], {
		editMediaType: {
			displayName: 'Content Type',
			type: 'options',
			options: [
				{ name: 'Document Caption', value: 'document' },
				{ name: 'Image Caption', value: 'image' },
				{ name: 'Text', value: '' },
			],
			default: '',
			description: 'Select the original message type to edit text or a media caption',
		},
	}),
	{
		displayName: 'Link Preview URL',
		name: 'editLink',
		type: 'string',
		placeholder: 'https://example.com',
		displayOptions: {
			show: {
				resource: ['message'],
				operation: ['updateMessage'],
				editMediaType: [''],
			},
		},
		default: '',
		description: 'Optional URL to include as a link preview when editing text',
	},
];

export const executeMessageOperation: OperationExecutor = async function (
	this: IExecuteFunctions,
	operation: string,
	itemIndex: number,
): Promise<any> {
	const messageId = this.getNodeParameter('messageId', itemIndex) as string;
	const phoneOrGroupId = this.getNodeParameter('phoneOrGroupId', itemIndex) as string;

	const credentials = await getOperationCredentials.call(this, itemIndex);
	const baseUrl = credentials.hostUrl as string || 'http://localhost:3000';
	const deviceIdHeader = getDeviceIdHeader(this, itemIndex, credentials);

	const requestOptions: RequestOptions = {
		method: 'POST' as IHttpRequestMethods,
		url: '',
		body: {
			phone: phoneOrGroupId,
		} as any,
	};

	switch (operation) {
		case 'deleteMessage':
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/message/${messageId}/delete`;
			break;
		case 'downloadMedia':
			requestOptions.method = 'GET';
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/message/${messageId}/download`;
			requestOptions.qs = { phone: phoneOrGroupId };
			delete requestOptions.body;
			break;
		case 'voteInPoll': {
			const input = this.getNodeParameter('voteOptions', itemIndex);
			let options: unknown = input;
			if (typeof input === 'string') {
				try {
					options = JSON.parse(input);
				} catch {
					throw new NodeOperationError(this.getNode(), 'Selected Options must be valid JSON', { itemIndex });
				}
			}
			if (!Array.isArray(options) || !options.every((option) => typeof option === 'string' && option.trim())) {
				throw new NodeOperationError(this.getNode(), 'Selected Options must be an array of option names', { itemIndex });
			}
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/message/${encodeURIComponent(messageId)}/poll-vote`;
			requestOptions.body.options = options;
			break;
		}
		case 'reactMessage':
			const emoji = this.getNodeParameter('emoji', itemIndex) as string;
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/message/${messageId}/reaction`;
			requestOptions.body.emoji = emoji;
			break;
		case 'forwardMessage':
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/message/${messageId}/forward`;
			requestOptions.body.force_reupload = this.getNodeParameter('forceReupload', itemIndex);
			break;
		case 'markAsPlayed':
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/message/${messageId}/played`;
			break;
		case 'readMessage':
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/message/${messageId}/read`;
			break;
		case 'revokeMessage':
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/message/${messageId}/revoke`;
			break;
		case 'starMessage':
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/message/${messageId}/star`;
			break;
		case 'unstarMessage':
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/message/${messageId}/unstar`;
			break;
		case 'updateMessage': {
			const newMessage = this.getNodeParameter('newMessage', itemIndex) as string;
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/message/${messageId}/update`;
			requestOptions.body.message = newMessage;
			const mediaType = this.getNodeParameter('editMediaType', itemIndex, '');
			if (mediaType) {
				requestOptions.body.media_type = mediaType;
			} else {
				const link = this.getNodeParameter('editLink', itemIndex, '');
				if (link) {
					requestOptions.body.link = link;
				}
			}
			break;
		}
		default:
			throw new NodeOperationError(this.getNode(), `Unknown message operation: ${operation}`);
	}

	return requestOperation.call(this, itemIndex, operation, {
		...requestOptions,
		headers: operation === 'forwardMessage' ? sendHeaders(this, itemIndex, deviceIdHeader) : deviceIdHeader,
		json: true,
	});
};
