import {
	IExecuteFunctions,
	IHttpRequestMethods,
	INodeProperties,
	INodePropertyOptions,
	NodeOperationError,
} from 'n8n-workflow';
import { OperationExecutor, RequestOptions } from './types';
import { getBaseUrl, getOperationCredentials, requestOperation } from './versioned-list';
import { operationOptions, operationProperties, v2Only } from './properties';

const proxyOperations = ['checkDeviceProxy', 'getDeviceProxy', 'setDeviceProxy'];
const webhookOperations = ['getDeviceWebhook', 'updateDeviceWebhook'];

const deviceOperation: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: {
		show: {
			resource: ['device'],
		},
	},
	options: operationOptions({
		addDevice: ['Add Device', 'Add a new device', 'Create a new device slot for multi-device management'],
		checkDeviceProxy: ['Check Device Proxy', 'Check device proxy', 'Check whether WhatsApp Web is reachable through the device proxy or a proxy URL'],
		getDevice: ['Get Device', 'Get device info', 'Get detailed information about a specific device'],
		getDeviceProxy: ['Get Device Proxy', 'Get device proxy', 'Get the proxy a specific device uses, with credentials masked'],
		getDeviceStatus: ['Get Device Status', 'Get device connection status', 'Get the current connection status of a specific device'],
		getDeviceWebhook: ['Get Device Webhook', 'Get device webhook', 'Get the webhook settings of a specific device'],
		listDevices: ['List Devices', 'List all devices', 'Returns all registered devices with their connection status'],
		loginDevice: ['Login Device', 'Login device with QR code', 'Initiate QR code login for a specific device'],
		loginDeviceWithCode: ['Login Device with Code', 'Login device with pairing code', 'Initiate pairing code login for a specific device'],
		logoutDevice: ['Logout Device', 'Logout device', 'Logout a specific device from WhatsApp and remove its session'],
		reconnectDevice: ['Reconnect Device', 'Reconnect device', 'Reconnect a specific device to WhatsApp'],
		removeDevice: ['Remove Device', 'Remove a device', 'Remove a device from the server (does not logout from WhatsApp)'],
		setDeviceProxy: ['Set Device Proxy', 'Set device proxy', 'Set or clear the proxy for a specific device'],
		updateDeviceWebhook: ['Update Device Webhook', 'Update device webhook', 'Change or clear the webhook settings of a specific device'],
	}),
	default: 'listDevices',
};

// Proxy and webhook operations target GOWA v10, so version 1 nodes keep the v9 operation list.
export const deviceOperations: INodeProperties[] = [
	{
		...deviceOperation,
		displayOptions: { show: { resource: ['device'], '@version': [1] } },
		options: (deviceOperation.options as INodePropertyOptions[])
			.filter(({ value }) => !proxyOperations.includes(value as string) && !v2Only.has(value as string)),
	},
	{ ...deviceOperation, displayOptions: { show: { resource: ['device'], '@version': [2] } } },
];

export const deviceProperties: INodeProperties[] = [
	{
		displayName: 'Device ID',
		name: 'deviceId',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['device'],
				operation: ['getDevice', 'removeDevice', 'loginDevice', 'loginDeviceWithCode', 'logoutDevice', 'reconnectDevice', 'getDeviceStatus', ...proxyOperations, ...webhookOperations],
			},
		},
		default: '',
	},
	{
		displayName: 'Custom Device ID',
		name: 'customDeviceId',
		type: 'string',
		displayOptions: {
			show: {
				resource: ['device'],
				operation: ['addDevice'],
			},
		},
		default: '',
		description: 'Optional custom device ID. If not provided, one will be generated.',
	},
	{
		displayName: 'Phone Number',
		name: 'phone',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['device'],
				operation: ['loginDeviceWithCode'],
			},
		},
		default: '',
		placeholder: '628912344551',
		description: 'Phone number to pair with',
	},
	...operationProperties('device', ['addDevice'], {
		proxyUrl: {
			displayOptions: { show: { '@version': [2] } },
			displayName: 'Proxy URL',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			placeholder: 'socks5://user:pass@proxy.example.com:1080',
			description: 'Optional socks5, http or https proxy for this device. Leave empty to use the server proxy (WHATSAPP_PROXY).',
		},
	}),
	...operationProperties('device', ['setDeviceProxy'], {
		proxyUrl: {
			displayName: 'Proxy URL',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			placeholder: 'socks5://user:pass@proxy.example.com:1080',
			description: 'Socks5, http or https proxy for this device. Leave empty to return the device to the server proxy (WHATSAPP_PROXY). A connected device reconnects to apply the change.',
		},
	}),
	...operationProperties('device', ['checkDeviceProxy'], {
		proxyUrl: {
			displayName: 'Proxy URL',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			placeholder: 'socks5://user:pass@proxy.example.com:1080',
			description: 'Proxy to test instead of the device\'s current one. Leave empty to check the device\'s current proxy.',
		},
	}),
	...operationProperties('device', ['updateDeviceWebhook'], {
		webhookChanges: {
			displayName: 'Update Fields',
			type: 'collection',
			placeholder: 'Add Field',
			default: {},
			displayOptions: { show: { '@version': [2] } },
			description: 'Fields you leave out keep their current values. Changing the URL clears the secret and headers unless you add them again.',
			options: [
				{
					displayName: 'Events',
					name: 'webhook_events',
					type: 'string',
					default: '',
					placeholder: 'message,message.ack',
					description: 'Comma-separated events to deliver. Leave empty to use the global event filter.',
				},
				{
					displayName: 'Headers',
					name: 'webhook_headers',
					type: 'json',
					default: '{}',
					placeholder: '{"Authorization": "Bearer token"}',
					description: 'JSON object of extra headers for this device\'s webhook URLs. Use {} to clear them. Exported workflows include typed values, so use an expression for credentials.',
				},
				{
					displayName: 'Secret',
					name: 'webhook_secret',
					type: 'string',
					typeOptions: { password: true },
					default: '',
					description: 'Secret used to sign payloads. Leave empty to clear it. Exported workflows include a typed value, so use an expression.',
				},
				{
					displayName: 'Skip TLS Verification',
					name: 'webhook_insecure_skip_verify',
					type: 'boolean',
					default: false,
					description: 'Whether to skip TLS certificate verification for this device\'s webhook',
				},
				{
					displayName: 'URL',
					name: 'webhook_url',
					type: 'string',
					default: '',
					placeholder: 'https://example.com/webhook',
					description: 'One or more HTTP or HTTPS URLs separated by commas. Leave empty to return to the global webhook.',
				},
			],
		},
	}),
];

export const executeDeviceOperation: OperationExecutor = async function (
	this: IExecuteFunctions,
	operation: string,
	itemIndex: number,
): Promise<any> {
	const credentials = await getOperationCredentials.call(this, itemIndex);
	const baseUrl = getBaseUrl(credentials);

	const requestOptions: RequestOptions = {
		method: 'GET' as IHttpRequestMethods,
		url: '',
		body: {},
		qs: {} as any,
	};

	switch (operation) {
		case 'listDevices':
			requestOptions.url = `${baseUrl}/devices`;
			break;

		case 'addDevice':
			const customDeviceId = this.getNodeParameter('customDeviceId', itemIndex, '') as string;
			requestOptions.method = 'POST';
			requestOptions.url = `${baseUrl}/devices`;
			if (customDeviceId) {
				requestOptions.body.device_id = customDeviceId;
			}
			const addProxyUrl = this.getNodeParameter('proxyUrl', itemIndex, '') as string;
			if (addProxyUrl) {
				requestOptions.body.proxy_url = addProxyUrl;
			}
			break;

		case 'getDevice':
			const getDeviceId = this.getNodeParameter('deviceId', itemIndex) as string;
			requestOptions.url = `${baseUrl}/devices/${encodeURIComponent(getDeviceId)}`;
			break;

		case 'removeDevice':
			const removeDeviceId = this.getNodeParameter('deviceId', itemIndex) as string;
			requestOptions.method = 'DELETE';
			requestOptions.url = `${baseUrl}/devices/${encodeURIComponent(removeDeviceId)}`;
			break;

		case 'loginDevice':
			const loginDeviceId = this.getNodeParameter('deviceId', itemIndex) as string;
			requestOptions.url = `${baseUrl}/devices/${encodeURIComponent(loginDeviceId)}/login`;
			break;

		case 'loginDeviceWithCode':
			const loginCodeDeviceId = this.getNodeParameter('deviceId', itemIndex) as string;
			const phone = this.getNodeParameter('phone', itemIndex) as string;
			requestOptions.method = 'POST';
			requestOptions.url = `${baseUrl}/devices/${encodeURIComponent(loginCodeDeviceId)}/login/code`;
			if (this.getNode().typeVersion >= 2) {
				requestOptions.body.phone = phone;
			} else {
				requestOptions.qs.phone = phone;
			}
			break;

		case 'logoutDevice':
			const logoutDeviceId = this.getNodeParameter('deviceId', itemIndex) as string;
			requestOptions.method = 'POST';
			requestOptions.url = `${baseUrl}/devices/${encodeURIComponent(logoutDeviceId)}/logout`;
			break;

		case 'reconnectDevice':
			const reconnectDeviceId = this.getNodeParameter('deviceId', itemIndex) as string;
			requestOptions.method = 'POST';
			requestOptions.url = `${baseUrl}/devices/${encodeURIComponent(reconnectDeviceId)}/reconnect`;
			break;

		case 'getDeviceStatus':
			const statusDeviceId = this.getNodeParameter('deviceId', itemIndex) as string;
			requestOptions.url = `${baseUrl}/devices/${encodeURIComponent(statusDeviceId)}/status`;
			break;

		case 'getDeviceProxy':
		case 'setDeviceProxy':
		case 'checkDeviceProxy': {
			const proxyDeviceId = encodeURIComponent(this.getNodeParameter('deviceId', itemIndex) as string);
			requestOptions.url = `${baseUrl}/devices/${proxyDeviceId}/proxy`;
			const proxyUrl = this.getNodeParameter('proxyUrl', itemIndex, '') as string;
			if (operation === 'setDeviceProxy') {
				requestOptions.method = 'PUT';
				// An empty proxy_url is meaningful: it returns the device to the server proxy.
				requestOptions.body = { proxy_url: proxyUrl };
			} else if (operation === 'checkDeviceProxy') {
				requestOptions.method = 'POST';
				requestOptions.url += '/check';
				if (proxyUrl) {
					requestOptions.body = { proxy_url: proxyUrl };
				}
			}
			break;
		}

		case 'getDeviceWebhook':
		case 'updateDeviceWebhook': {
			const webhookDeviceId = encodeURIComponent(this.getNodeParameter('deviceId', itemIndex) as string);
			requestOptions.url = `${baseUrl}/devices/${webhookDeviceId}/webhook`;
			if (operation === 'updateDeviceWebhook') {
				const changes = { ...this.getNodeParameter('webhookChanges', itemIndex, {}) as Record<string, unknown> };
				if (Object.keys(changes).length === 0) {
					throw new NodeOperationError(this.getNode(), 'Choose at least one webhook field to update', { itemIndex });
				}
				if (typeof changes.webhook_headers === 'string') {
					try {
						changes.webhook_headers = JSON.parse(changes.webhook_headers);
					} catch {
						throw new NodeOperationError(this.getNode(), 'Headers must be valid JSON', { itemIndex });
					}
				}
				const headers = changes.webhook_headers;
				if (headers !== undefined && (typeof headers !== 'object' || headers === null || Array.isArray(headers))) {
					throw new NodeOperationError(this.getNode(), 'Headers must be a JSON object', { itemIndex });
				}
				requestOptions.method = 'PATCH';
				requestOptions.body = changes;
			}
			break;
		}

		default:
			throw new NodeOperationError(this.getNode(), `Unknown device operation: ${operation}`);
	}

	return requestOperation.call(this, itemIndex, operation, {
		...requestOptions,
		json: true,
	});
};
