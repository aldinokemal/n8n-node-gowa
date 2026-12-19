import {
	IExecuteFunctions,
	IHttpRequestMethods,
	INodeProperties,
	NodeOperationError,
} from 'n8n-workflow';
import { OperationExecutor, RequestOptions } from './types';
import { getOperationCredentials, requestOperation } from './versioned-list';
import { operationOptions, operationProperties, versionedOperations } from './properties';
import { getDeviceIdHeader } from './app.operations';

export const chatOperations = versionedOperations(
	'chat',
	'listChats',
	operationOptions({
		archiveChat: ['Archive Chat', 'Archive or unarchive a chat'],
		createLabel: ['Create Label', 'Create a WhatsApp label'],
		deleteChat: ['Delete Chat', 'Delete a chat and its local history for the selected account'],
		deleteLabel: ['Delete Label', 'Delete a label from the whole account'],
		getChatMessages: [
			'Get Chat Messages',
			'Get messages from a specific chat',
		],
		labelChat: [
			'Label Chat',
			'Label or unlabel a chat',
			'Apply or remove a label from a chat conversation',
		],
		listChats: ['List Chats', 'Get list of chats'],
		listLabels: ['List Labels', 'List labels and built-in chat lists for the account'],
		muteChat: ['Mute Chat', 'Mute or unmute chat notifications'],
		pinChat: ['Pin Chat', 'Pin or unpin a chat'],
		requestChatHistory: [
			'Request Chat History',
			'Request older chat history',
			'Ask the paired phone to sync older messages asynchronously',
		],
		setDisappearingTimer: [
			'Set Disappearing Timer',
			'Set or disable disappearing messages for a chat',
		],
		updateLabel: ['Update Label', 'Rename or recolor a label'],
	}),
);

export const chatProperties: INodeProperties[] = [
	// Properties for List Chats
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		displayOptions: {
			show: {
				'@version': [1],
				resource: ['chat'],
				operation: ['listChats', 'getChatMessages'],
			},
		},
		typeOptions: {
			minValue: 1,
		},
		default: 50,
		description: 'Max number of results to return',
	},
	{
		displayName: 'Offset',
		name: 'offset',
		type: 'number',
		displayOptions: {
			show: {
				'@version': [1],
				resource: ['chat'],
				operation: ['listChats', 'getChatMessages'],
			},
		},
		default: 0,
		description: 'Number of chats to skip (for pagination)',
	},
	{
		displayName: 'Search',
		name: 'search',
		type: 'string',
		displayOptions: {
			show: {
				resource: ['chat'],
				operation: ['listChats'],
			},
		},
		default: '',
		description: 'Search chats by name',
	},
	{
		displayName: 'Has Media',
		name: 'hasMedia',
		type: 'boolean',
		displayOptions: {
			show: {
				resource: ['chat'],
				operation: ['listChats'],
			},
		},
		default: false,
		description: 'Whether to filter chats that contain media messages',
	},

	// Properties for Get Chat Messages
	...operationProperties('chat', [
		'getChatMessages',
		'pinChat',
		'setDisappearingTimer',
		'labelChat',
		'muteChat',
		'archiveChat',
		'deleteChat',
		'requestChatHistory',
	], {
		chatJid: {
			displayName: 'Chat JID',
			type: 'string',
			required: true,
			default: '',
			description: 'Chat JID (e.g., phone@s.whatsapp.net for individual or groupid@g.us for group)',
			placeholder: '6289685028129@s.whatsapp.net',
		},
	}),
	{
		displayName: 'Start Time',
		name: 'startTime',
		type: 'string',
		displayOptions: {
			show: {
				resource: ['chat'],
				operation: ['getChatMessages'],
			},
		},
		default: '',
		description: 'Filter messages from this timestamp (ISO 8601 format)',
	},
	{
		displayName: 'End Time',
		name: 'endTime',
		type: 'string',
		displayOptions: {
			show: {
				resource: ['chat'],
				operation: ['getChatMessages'],
			},
		},
		default: '',
		description: 'Filter messages until this timestamp (ISO 8601 format)',
	},
	{
		displayName: 'Media Only',
		name: 'mediaOnly',
		type: 'boolean',
		displayOptions: {
			show: {
				resource: ['chat'],
				operation: ['getChatMessages'],
			},
		},
		default: false,
		description: 'Whether to only return messages with media content',
	},
	{
		displayName: 'Is From Me',
		name: 'isFromMe',
		type: 'options',
		displayOptions: {
			show: {
				resource: ['chat'],
				operation: ['getChatMessages'],
			},
		},
		options: [
			{
				name: 'All Messages',
				value: '',
			},
			{
				name: 'Messages Sent by Me',
				value: true,
			},
			{
				name: 'Messages Received',
				value: false,
			},
		],
		default: '',
		description: 'Filter messages by sender (true for messages sent by you, false for received messages). When both media_only=true and isFromMe=false are provided, media_only takes precedence and will return all media messages regardless of sender.',
	},
	{
		displayName: 'Search',
		name: 'search',
		type: 'string',
		displayOptions: {
			show: {
				resource: ['chat'],
				operation: ['getChatMessages'],
			},
		},
		default: '',
		description: 'Search messages by content text',
	},

	// Properties for Pin Chat
	{
		displayName: 'Pinned',
		name: 'pinned',
		type: 'boolean',
		required: true,
		displayOptions: {
			show: {
				resource: ['chat'],
				operation: ['pinChat'],
			},
		},
		default: true,
		description: 'Whether to pin (true) or unpin (false) the chat',
	},

	// Properties for Set Disappearing Timer
	{
		displayName: 'Timer',
		name: 'timerSeconds',
		type: 'options',
		required: true,
		displayOptions: {
			show: {
				resource: ['chat'],
				operation: ['setDisappearingTimer'],
			},
		},
		options: [
			{
				name: 'Off',
				value: 0,
				description: 'Disable disappearing messages',
			},
			{
				name: '24 Hours',
				value: 86400,
			},
			{
				name: '7 Days',
				value: 604800,
			},
			{
				name: '90 Days',
				value: 7776000,
			},
		],
		default: 86400,
		description: 'Timer duration for disappearing messages',
	},

	// Only legacy custom servers need labelName when assigning a label.
	{
		displayName: 'Label ID',
		name: 'labelId',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['chat'],
				operation: ['labelChat', 'updateLabel', 'deleteLabel'],
			},
		},
		default: '',
		description: 'Unique identifier for the label',
	},
	{
		displayName: 'Label Name',
		name: 'labelName',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['chat'],
				operation: ['labelChat'],
				'@version': [1],
			},
		},
		default: '',
		description: 'Display name for the label',
	},
	{
		displayName: 'Labeled',
		name: 'labeled',
		type: 'boolean',
		required: true,
		displayOptions: {
			show: {
				resource: ['chat'],
				operation: ['labelChat'],
			},
		},
		default: true,
		description: 'Whether to apply (true) or remove (false) the label',
	},
	...operationProperties('chat', ['createLabel'], {
		labelName: {
			displayName: 'Label Name',
			type: 'string',
			required: true,
			default: '',
			displayOptions: { show: { '@version': [2] } },
		},
		labelColor: {
			displayName: 'Label Color',
			type: 'number',
			typeOptions: { minValue: 0, maxValue: 19, numberPrecision: 0 },
			default: 0,
			displayOptions: { show: { '@version': [2] } },
			description: 'Index in the WhatsApp label palette, from 0 to 19',
		},
	}),
	...operationProperties('chat', ['updateLabel'], {
		labelChanges: {
			displayName: 'Update Fields',
			type: 'collection',
			placeholder: 'Add Field',
			default: {},
			displayOptions: { show: { '@version': [2] } },
			options: [
				{
					displayName: 'Color',
					name: 'color',
					type: 'number',
					typeOptions: { minValue: 0, maxValue: 19, numberPrecision: 0 },
					default: 0,
					description: 'Index in the WhatsApp label palette, from 0 to 19',
				},
				{ displayName: 'Name', name: 'name', type: 'string', default: '' },
			],
		},
	}),
	...operationProperties('chat', ['muteChat'], {
		muted: {
			displayName: 'Muted',
			type: 'boolean',
			default: true,
			displayOptions: { show: { '@version': [2] } },
			description: 'Whether to mute chat notifications on this account',
		},
		durationSeconds: {
			displayName: 'Mute Duration',
			type: 'options',
			options: [
				{ name: '8 Hours', value: 28800 },
				{ name: '1 Week', value: 604800 },
				{ name: 'Always', value: 0 },
			],
			default: 0,
			displayOptions: { show: { '@version': [2], muted: [true] } },
		},
	}),
	...operationProperties('chat', ['archiveChat'], {
		archiveChatState: {
			displayName: 'Archived',
			type: 'boolean',
			default: true,
			description: 'Whether to archive the chat',
		},
	}),
	...operationProperties('chat', ['requestChatHistory'], {
		historyCount: {
			displayName: 'Message Count',
			type: 'number',
			typeOptions: { minValue: 1, maxValue: 500, numberPrecision: 0 },
			default: 50,
			description: 'Number of older messages to request from the phone',
		},
	}),
	...operationProperties('chat', ['listChats'], {
		labelId: {
			displayName: 'Label ID',
			type: 'string',
			default: '',
			displayOptions: { show: { '@version': [2] } },
			description: 'Only include chats carrying this label from List Labels',
		},
		archiveFilter: {
			displayName: 'Archive Status',
			type: 'options',
			options: [
				{ name: 'All Chats', value: '' },
				{ name: 'Archived', value: 'true' },
				{ name: 'Unarchived', value: 'false' },
			],
			default: '',
			description: 'Filter chats by whether they are archived',
		},
	}),
];

export const executeChatOperation: OperationExecutor = async function (
	this: IExecuteFunctions,
	operation: string,
	itemIndex: number,
): Promise<any> {
	const credentials = await getOperationCredentials.call(this, itemIndex);
	const baseUrl = (credentials.hostUrl as string || 'http://localhost:3000').replace(/\/$/, '');
	const legacy = this.getNode().typeVersion === 1;
	const deviceIdHeader = getDeviceIdHeader(this, itemIndex, credentials);

	const requestOptions: RequestOptions = {
		method: 'GET' as IHttpRequestMethods,
		url: '',
		qs: {},
		body: {},
	};

	switch (operation) {
		case 'listChats': {
			requestOptions.url = `${baseUrl}/chats`;
			requestOptions.qs = {
				search: this.getNodeParameter('search', itemIndex),
				has_media: this.getNodeParameter('hasMedia', itemIndex),
			};
			const archiveFilter = this.getNodeParameter('archiveFilter', itemIndex, '');
			if (archiveFilter !== '') {
				requestOptions.qs.archived = archiveFilter;
			}
			if (!legacy) {
				const labelId = this.getNodeParameter('labelId', itemIndex, '');
				if (labelId !== '') requestOptions.qs.label_id = labelId;
			}
			break;
		}
		case 'getChatMessages':
			const chatJidForMessages = this.getNodeParameter('chatJid', itemIndex) as string;
			requestOptions.url = `${baseUrl}/chat/${chatJidForMessages}/messages`;
			const isFromMeValue = this.getNodeParameter('isFromMe', itemIndex);
			requestOptions.qs = {
				start_time: this.getNodeParameter('startTime', itemIndex),
				end_time: this.getNodeParameter('endTime', itemIndex),
				media_only: this.getNodeParameter('mediaOnly', itemIndex),
				search: this.getNodeParameter('search', itemIndex),
			};
			if (isFromMeValue !== '') {
				requestOptions.qs.is_from_me = isFromMeValue;
			}
			break;
		case 'pinChat':
			const chatJidForPin = this.getNodeParameter('chatJid', itemIndex) as string;
			requestOptions.method = 'POST';
			requestOptions.url = `${baseUrl}/chat/${chatJidForPin}/pin`;
			requestOptions.body = {
				pinned: this.getNodeParameter('pinned', itemIndex),
			};
			break;
		case 'setDisappearingTimer':
			const chatJidForDisappearing = this.getNodeParameter('chatJid', itemIndex) as string;
			requestOptions.method = 'POST';
			requestOptions.url = `${baseUrl}/chat/${chatJidForDisappearing}/disappearing`;
			requestOptions.body = {
				timer_seconds: this.getNodeParameter('timerSeconds', itemIndex),
			};
			break;
		case 'listLabels':
			requestOptions.url = `${baseUrl}/labels`;
			break;
		case 'createLabel':
			requestOptions.method = 'POST';
			requestOptions.url = `${baseUrl}/labels`;
			requestOptions.body = {
				name: this.getNodeParameter('labelName', itemIndex),
				color: this.getNodeParameter('labelColor', itemIndex),
			};
			break;
		case 'deleteLabel':
		case 'updateLabel': {
			const labelId = this.getNodeParameter('labelId', itemIndex) as string;
			if (!labelId || labelId === '.' || labelId === '..') {
				throw new NodeOperationError(this.getNode(), 'Choose a label ID from List Labels', { itemIndex });
			}
			requestOptions.url = `${baseUrl}/labels/${encodeURIComponent(labelId)}`;
			if (operation === 'deleteLabel') {
				requestOptions.method = 'DELETE';
				delete requestOptions.body;
			} else {
				const changes = this.getNodeParameter('labelChanges', itemIndex, {}) as { name?: string; color?: number };
				if (changes.name === undefined && changes.color === undefined) {
					throw new NodeOperationError(this.getNode(), 'Choose a name or color to update', { itemIndex });
				}
				requestOptions.method = 'PATCH';
				requestOptions.body = changes;
			}
			break;
		}
		case 'labelChat': {
			const chatJid = this.getNodeParameter('chatJid', itemIndex) as string;
			requestOptions.method = 'POST';
			requestOptions.url = `${baseUrl}/chat/${legacy ? chatJid : encodeURIComponent(chatJid)}/label`;
			requestOptions.body = {
				label_id: this.getNodeParameter('labelId', itemIndex),
				...(legacy && { label_name: this.getNodeParameter('labelName', itemIndex) }),
				labeled: this.getNodeParameter('labeled', itemIndex),
			};
			break;
		}
		case 'muteChat':
		case 'deleteChat':
		case 'archiveChat':
		case 'requestChatHistory': {
			const chatJid = encodeURIComponent(String(this.getNodeParameter('chatJid', itemIndex)));
			const chatUrl = `${baseUrl}/chat/${chatJid}`;
			requestOptions.method = 'POST';
			if (operation === 'deleteChat') {
				requestOptions.url = `${chatUrl}/delete`;
				delete requestOptions.body;
			} else if (operation === 'muteChat') {
				requestOptions.url = `${chatUrl}/mute`;
				const muted = this.getNodeParameter('muted', itemIndex);
				requestOptions.body = { muted };
				if (muted) requestOptions.body.duration_seconds = this.getNodeParameter('durationSeconds', itemIndex);
			} else if (operation === 'archiveChat') {
				requestOptions.url = `${chatUrl}/archive`;
				requestOptions.body = { archived: this.getNodeParameter('archiveChatState', itemIndex) };
			} else {
				requestOptions.url = `${chatUrl}/history`;
				requestOptions.body = { count: this.getNodeParameter('historyCount', itemIndex) };
			}
			break;
		}
		default:
			throw new NodeOperationError(this.getNode(), `Unknown chat operation: ${operation}`);
	}

	if (operation === 'listChats' || operation === 'getChatMessages') {
		if (legacy) {
			requestOptions.qs.limit = this.getNodeParameter('limit', itemIndex);
			requestOptions.qs.offset = this.getNodeParameter('offset', itemIndex);
		} else {
			requestOptions.qs.include_labels = true;
		}
	}

	const response = await requestOperation.call(this, itemIndex, operation, {
		...requestOptions,
		headers: deviceIdHeader,
		json: true,
	});

	// Older servers silently ignore label_id. Never pass unrelated chats to later workflow steps.
	const filter = requestOptions.qs.label_id;
	if (filter !== undefined && response.results.data.some(
		({ labels }: { labels?: string[] }) => !Array.isArray(labels) || !labels.includes(filter),
	)) {
		throw new NodeOperationError(this.getNode(), 'The label filter did not match every chat. Check that the server supports GOWA v10.7.0 labels.', { itemIndex });
	}
	return response;
};
