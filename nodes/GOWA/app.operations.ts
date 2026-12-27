import {
	IExecuteFunctions,
	IHttpRequestMethods,
	INodeProperties,
	NodeOperationError,
} from 'n8n-workflow';
import { OperationExecutor, RequestOptions } from './types';
import { getBaseUrl, getOperationCredentials, requestOperation } from './versioned-list';

export const appOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: {
				resource: ['app'],
			},
		},
		options: [
			{
				name: 'Get Connection Status',
				value: 'getStatus',
				description: 'Check whether the WhatsApp client is connected and logged in',
				action: 'Get connection status',
			},
			{
				name: 'Get Device Info',
				value: 'getDeviceInfo',
				description: 'List registered devices on GOWA v10 or WhatsApp sessions on v9',
				action: 'Get device information',
			},
			{
				name: 'Get Media by Path',
				value: 'getMediaByPath',
				description: 'Get media file by its storage path',
				action: 'Get media file by storage path',
			},
			{
				name: 'Login',
				value: 'login',
				description: 'Login to WhatsApp server with QR code',
				action: 'Login to whats app server',
			},
			{
				name: 'Login with Code',
				value: 'loginWithCode',
				description: 'Login with pairing code',
				action: 'Login with pairing code',
			},
			{
				name: 'Logout',
				value: 'logout',
				description: 'Log out the WhatsApp account and keep the device slot',
				action: 'Logout from whats app',
			},
			{
				name: 'Reconnect',
				value: 'reconnect',
				description: 'Reconnect to WhatsApp Web',
				action: 'Reconnect to whats app web',
			},
		],
		default: 'getDeviceInfo',
	},
	{
		displayName: 'Media Path',
		name: 'mediaPath',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['app'],
				operation: ['getMediaByPath'],
			},
		},
		default: '',
		placeholder: 'statics/media/628123456789/2024-01-15/1705123456-abc123.jpg',
		description: 'A statics/ path or a complete file_url or qr_link from this GOWA server, including any signature',
	},
];

export const appProperties: INodeProperties[] = [
	{
		displayName: 'Phone Number',
		name: 'phone',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['app'],
				operation: ['loginWithCode'],
			},
		},
		default: '',
		placeholder: '628912344551',
		description: 'Your phone number for pairing',
	},
];

export function getDeviceIdHeader(
	context: IExecuteFunctions,
	itemIndex: number,
	credentials: { [key: string]: any },
): { [key: string]: string } {
	const id = String(context.getNodeParameter('deviceIdOverride', itemIndex, '') || credentials.deviceId || '');
	if (!id) return {};
	if (context.getNode().typeVersion < 2) return { 'X-Device-Id': id };
	if (!id.trim()) throw new NodeOperationError(context.getNode(), 'Set a non-blank Device ID', { itemIndex });
	// v10 decodes the header once. A raw plus selects a space on ordinary REST routes.
	return { 'X-Device-Id': encodeURIComponent(id) };
}

const DEVICE_ROUTES: Record<string, { method: IHttpRequestMethods; path: string }> = {
	getDeviceInfo: { method: 'GET', path: '' },
	login: { method: 'GET', path: 'login' },
	loginWithCode: { method: 'POST', path: 'login/code' },
	logout: { method: 'POST', path: 'logout' },
	reconnect: { method: 'POST', path: 'reconnect' },
	getStatus: { method: 'GET', path: 'status' },
};

export const executeAppOperation: OperationExecutor = async function (
	this: IExecuteFunctions,
	operation: string,
	itemIndex: number,
): Promise<any> {
	const credentials = await getOperationCredentials.call(this, itemIndex);
	const baseUrl = getBaseUrl(credentials);
	const deviceIdHeader = getDeviceIdHeader(this, itemIndex, credentials);

	const requestOptions: RequestOptions = {
		method: 'GET' as IHttpRequestMethods,
		url: '',
		body: {},
		qs: {} as any,
	};

	// GOWA v10 keeps device lifecycle under /devices/{device_id}; v1 keeps the v9 /app routes.
	const lifecycle = DEVICE_ROUTES[operation];
	if (this.getNode().typeVersion >= 2 && lifecycle) {
		if (operation === 'getDeviceInfo') {
			requestOptions.url = `${baseUrl}/devices`;
		} else {
			const deviceId = deviceIdHeader['X-Device-Id'];
			if (!deviceId) {
				throw new NodeOperationError(this.getNode(), 'Set a Device ID on the node or the credential for this operation', { itemIndex });
			}
			requestOptions.method = lifecycle.method;
			requestOptions.url = `${baseUrl}/devices/${deviceId}/${lifecycle.path}`;
			if (operation === 'loginWithCode') {
				requestOptions.body.phone = this.getNodeParameter('phone', itemIndex) as string;
			}
		}
		return requestOperation.call(this, itemIndex, operation, { ...requestOptions, json: true });
	}

	switch (operation) {
		case 'getDeviceInfo':
			requestOptions.url = `${baseUrl}/app/devices`;
			break;
		case 'getMediaByPath': {
			const mediaPath = this.getNodeParameter('mediaPath', itemIndex) as string;
			const base = new URL(baseUrl + '/');
			let link: URL;
			try {
				// Saved workflows use both statics/... and /statics/... relative to Host URL.
				link = new URL(mediaPath.replace(/^\/(?=statics\/)/, ''), base);
			} catch {
				throw new NodeOperationError(this.getNode(), 'Invalid GOWA media path', { itemIndex });
			}
			if (link.origin !== base.origin || link.username || link.password || link.hash ||
				!link.pathname.startsWith(base.pathname + 'statics/') || link.pathname.endsWith('/') ||
				/%2f|%5c/i.test(link.pathname)) {
				throw new NodeOperationError(this.getNode(), 'Use a statics/ file from the configured GOWA server', { itemIndex });
			}
			const response = await requestOperation.call(this, itemIndex, operation, {
				method: 'GET', url: baseUrl + '/' + link.pathname.slice(base.pathname.length) + link.search,
				headers: deviceIdHeader, followRedirect: false, encoding: null, resolveWithFullResponse: true,
			});
			const json = {
				mediaPath,
				statusCode: response.statusCode,
				headers: response.headers,
				contentType: response.headers['content-type'],
				contentLength: response.headers['content-length'],
			};
			if (this.getNode().typeVersion < 2) return { ...json, body: response.body };

			const fileName = decodeURIComponent(link.pathname.slice(link.pathname.lastIndexOf('/') + 1));
			const data = await this.helpers.prepareBinaryData(response.body, fileName, json.contentType?.split(';')[0]);
			return [{ json, binary: { data }, pairedItem: { item: itemIndex } }];
		}
		case 'reconnect':
			requestOptions.url = `${baseUrl}/app/reconnect`;
			break;
		case 'login':
			requestOptions.url = `${baseUrl}/app/login`;
			break;
		case 'loginWithCode':
			const phone = this.getNodeParameter('phone', itemIndex) as string;
			requestOptions.url = `${baseUrl}/app/login-with-code`;
			requestOptions.qs.phone = phone;
			break;
		case 'logout':
			requestOptions.url = `${baseUrl}/app/logout`;
			break;
		case 'getStatus':
			requestOptions.url = `${baseUrl}/app/status`;
			break;
		default:
			throw new NodeOperationError(this.getNode(), `Unknown app operation: ${operation}`);
	}

	return requestOperation.call(this, itemIndex, operation, {
		...requestOptions,
		headers: deviceIdHeader,
		json: true,
	});
};
