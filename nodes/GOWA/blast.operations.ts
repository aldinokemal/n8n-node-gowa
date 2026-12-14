import { IDataObject, IExecuteFunctions, INodeProperties, IRequestOptions, NodeOperationError } from 'n8n-workflow';

import { operationOptions, operationProperties } from './properties';
import { requestOperation } from './versioned-list';

export const blastOptions = operationOptions({
	cancelBlast: ['Cancel Blast', 'Cancel pending recipients in a blast'],
	createBlast: ['Create Blast', 'Queue a reviewed CSV blast'],
	getBlast: ['Get Blast', 'Get a blast and its delivery counts'],
	listBlastRecipients: ['List Blast Recipients', 'List recipients and their delivery outcomes'],
	listBlasts: ['List Blasts', 'List blasts for this device'],
	pauseBlast: ['Pause Blast', 'Pause a queued or running blast'],
	previewBlast: ['Preview Blast', 'Validate a CSV or preview personalized messages'],
	resumeBlast: ['Resume Blast', 'Resume a paused blast'],
});

const upload = ['previewBlast', 'createBlast'];
const statusOptions = (statuses: string[]) => [
	{ name: 'All', value: '' },
	...statuses.map((value) => ({ name: value[0].toUpperCase() + value.slice(1), value })),
];

export const blastProperties: INodeProperties[] = [
	...operationProperties('send', ['getBlast', 'listBlastRecipients', 'pauseBlast', 'resumeBlast', 'cancelBlast'], {
		blastId: {
			displayName: 'Blast ID', type: 'string', required: true, default: '',
			description: 'ID of the blast returned by Create Blast or List Blasts',
		},
	}),
	...operationProperties('send', ['listBlasts'], {
		blastStatus: {
			displayName: 'Status', type: 'options', default: '',
			options: statusOptions(['cancelled', 'completed', 'paused', 'queued', 'running']),
		},
	}),
	...operationProperties('send', ['listBlastRecipients'], {
		blastRecipientStatus: {
			displayName: 'Recipient Status', type: 'options', default: '',
			options: statusOptions(['cancelled', 'failed', 'pending', 'sending', 'sent', 'unknown']),
		},
	}),
	...operationProperties('send', upload, {
		blastCsvField: {
			displayName: 'CSV Binary Field', type: 'string', required: true, default: 'data',
			description: 'Input binary field with a UTF-8 CSV containing a phone column and optional template variables',
		},
	}),
	...operationProperties('send', ['previewBlast'], {
		blastCsvOnly: {
			displayName: 'Check CSV Only', type: 'boolean', default: false,
			description: 'Whether to check the recipient list and discover variables without rendering messages',
		},
	}),
	...upload.flatMap((operation) => operationProperties('send', [operation], {
		blastName: {
			displayName: 'Blast Name', type: 'string', required: true, default: '',
		},
		blastMessageType: {
			displayName: 'Message Type', type: 'options', default: 'text',
			options: [
				{ name: 'File', value: 'file' },
				{ name: 'Image', value: 'image' },
				{ name: 'Text', value: 'text' },
				{ name: 'Video', value: 'video' },
			],
		},
		blastTemplate: {
			displayName: 'Template', type: 'string', default: '', typeOptions: { rows: 3 },
			description: 'Message text or optional media caption. Use CSV columns such as {{name}} in fixed-text mode.',
		},
		blastMediaField: {
			displayName: 'Media Binary Field', type: 'string', required: true, default: 'media',
			displayOptions: { show: { blastMessageType: ['file', 'image', 'video'] } },
			description: 'Input binary field containing the attachment shared by all recipients',
		},
		blastInterval: {
			displayName: 'Interval (Seconds)', type: 'number', default: 2,
			typeOptions: { minValue: 2, maxValue: 60, numberPrecision: 0 },
			description: 'Minimum delay after each attempt for this sending account',
		},
		blastScheduledAt: {
			displayName: 'Scheduled At', type: 'dateTime', default: '',
			description: 'Optional future start time. Leave empty to send when the account is online.',
		},
		blastTimezone: {
			displayName: 'Timezone', type: 'string', default: 'UTC',
			description: 'IANA timezone for the scheduled start, such as Asia/Jakarta',
		},
	}).map((field) => operation === 'createBlast' ? field : {
		...field, displayOptions: { ...field.displayOptions, hide: { blastCsvOnly: [true] } },
	})),
	...operationProperties('send', ['createBlast'], {
		blastSenderRef: {
			displayName: 'Sender Reference', type: 'string', required: true, default: '',
			description: 'Copy results.sender_ref from the full preview for the same device and recipient list',
		},
		blastConsent: {
			displayName: 'Recipients Have Consented', type: 'boolean', default: false,
			description: 'Whether you verified the sender and confirmed that every recipient agreed to receive this message',
		},
	}),
].map((field) => ({
	...field,
	displayOptions: { ...field.displayOptions, show: { ...field.displayOptions?.show, '@version': [2] } },
}));

export async function executeBlastOperation(
	this: IExecuteFunctions, operation: string, itemIndex: number, host: string, headers: Record<string, string>,
) {
	const fail = (message: string) => new NodeOperationError(this.getNode(), message, { itemIndex });
	const param = (name: string) => this.getNodeParameter(name, itemIndex, '') as string;
	const device = headers['X-Device-Id'];
	if (!device?.trim()) throw fail('Set a Device ID on the node or credential for Blast');
	headers['X-Device-Id'] = encodeURIComponent(device);
	const base = host.replace(/\/$/, '');
	const url = base + '/send/blasts';
	const request = async (options: IRequestOptions) => {
		try {
			const response = await this.helpers.requestWithAuthentication.call(this, 'goWhatsappApi', options, undefined, itemIndex);
			const result = typeof response === 'string' ? JSON.parse(response) : response;
			if (result?.code !== 'SUCCESS' || !result.results) throw fail('Invalid Blast response');
			return result;
		} catch (error) {
			// Multipart errors may include the CSV or attachment. Report only a status.
			const status = String(error?.statusCode ?? error?.httpCode);
			if (status === '409') throw fail('Blast conflict (HTTP 409). Verify the sender and the original Idempotency Key.');
			throw fail('GOWA Blast request failed' + (/^\d{3}$/.test(status) ? ' (HTTP ' + status + ')' : ''));
		}
	};

	if (!upload.includes(operation)) {
		const id = operation === 'listBlasts' ? '' : param('blastId');
		if (operation !== 'listBlasts' && !id.trim()) throw fail('Blast ID is required');
		const path = id ? url + '/' + encodeURIComponent(id) : url;
		if (operation === 'listBlasts' || operation === 'listBlastRecipients') {
			const recipients = operation === 'listBlastRecipients';
			const status = param(recipients ? 'blastRecipientStatus' : 'blastStatus');
			return requestOperation.call(this, itemIndex, operation, {
				method: 'GET', url: path + (recipients ? '/recipients' : ''), headers,
				qs: status ? { status } : {}, json: true,
			});
		}
		if (operation === 'getBlast') return request({ method: 'GET', url: path, headers, json: true });
		const action = { pauseBlast: 'pause', resumeBlast: 'resume', cancelBlast: 'cancel' }[operation];
		if (!action) throw fail('Unknown Blast operation');
		return request({ method: 'POST', url: path + '/' + action, headers, json: true });
	}

	const create = operation === 'createBlast';
	const csvOnly = !create && this.getNodeParameter('blastCsvOnly', itemIndex, false) === true;
	const formData: IDataObject = {};
	if (create) {
		if (this.getNodeParameter('blastConsent', itemIndex, false) !== true) throw fail('Confirm recipient consent before creating a Blast');
		const ref = param('blastSenderRef');
		if (!ref.trim()) throw fail('Sender Reference is required from a full Blast preview');
		if (!headers['Idempotency-Key']?.trim()) throw fail('Idempotency Key is required to create a Blast');
		formData.sender_ref = ref;
	}

	const binary = async (field: string, csv = false) => {
		const file = this.helpers.assertBinaryData(itemIndex, field);
		return {
			value: await this.helpers.getBinaryDataBuffer(itemIndex, field),
			options: {
				filename: file.fileName || (csv ? 'recipients.csv' : 'attachment'),
				contentType: csv ? 'text/csv' : file.mimeType,
			},
		};
	};
	formData.recipients_csv = await binary(param('blastCsvField'), true);
	let sender: string | undefined;
	if (!csvOnly) {
		const kind = param('blastMessageType');
		if (!['text', 'image', 'video', 'file'].includes(kind)) throw fail('Choose a supported Blast message type');
		formData.name = param('blastName');
		formData.message_type = kind;
		formData.template = param('blastTemplate');
		if (!formData.name.trim()) throw fail('Blast Name is required');
		if (kind === 'text' && !formData.template.trim()) throw fail('Template is required for a text Blast');
		if (kind !== 'text') formData[kind] = await binary(param('blastMediaField'));
		formData.interval_seconds = String(this.getNodeParameter('blastInterval', itemIndex, 2));
		const start = this.getNodeParameter('blastScheduledAt', itemIndex, '');
		if (start) {
			// Multipart expects text. Luxon DateTime already stringifies to ISO with its offset.
			formData.scheduled_at = start instanceof Date ? start.toISOString() : String(start);
			formData.timezone = param('blastTimezone');
		}
		if (!create) {
			const slot = await request({ method: 'GET', url: base + '/devices/' + encodeURIComponent(device), json: true });
			sender = slot?.results?.sender_ref;
			if (typeof sender !== 'string' || !sender.trim()) throw fail('Pair the selected device before previewing a Blast');
		}
	}
	const response = await request({ method: 'POST', url: url + (create ? '' : '/preview'), headers, formData });
	if (create) return response;
	if (!csvOnly && response?.results?.sender_ref !== sender) throw fail('Blast sender changed. Check the device and preview again.');
	// Pass the reviewed CSV and attachment through to the create step.
	return [{ json: response, binary: this.getInputData()[itemIndex].binary, pairedItem: { item: itemIndex } }];
}
