import {
	ICredentialDataDecryptedObject,
	ICredentialTestFunction,
	ICredentialType,
	IHttpRequestOptions,
	INodeProperties,
} from 'n8n-workflow';

function withAuth(data: ICredentialDataDecryptedObject, request: IHttpRequestOptions) {
	if (data.authentication !== 'deviceApiKey') {
		return { ...request, auth: { username: String(data.username || ''), password: String(data.password || '') } };
	}
	const key = String(data.deviceApiKey || '');
	if (!/^gowa_dev_[A-Za-z0-9_-]+$/.test(key) || !String(data.deviceId || '').trim()) {
		throw new Error('Set the Device API Key and its Device ID');
	}
	if (!request.url.startsWith(String(data.hostUrl).replace(/\/$/, '') + '/')) {
		throw new Error('Device API keys can only be used on the configured GOWA server');
	}
	const headers = { ...request.headers, Authorization: 'Bearer ' + key };
	// requestWithAuthentication uses the legacy redirect flags.
	return { ...request, headers, followRedirect: false, followAllRedirects: false, disableFollowRedirect: true };
}

// /app/info is admin-only. GOWA authenticates a Device API key before checking
// access, so a valid key gets this exact response even with send-only scope.
export function verifiedDeviceKey(response: { statusCode: number; body?: { code?: string } }) {
	return response.statusCode === 403 && response.body?.code === 'ACCESS_DENIED';
}

export const testGowa: ICredentialTestFunction = async function ({ data }) {
	try {
		if (data) {
			const keyed = data.authentication === 'deviceApiKey';
			const response = await this.helpers.request({
				...withAuth(data, { url: String(data.hostUrl).replace(/\/$/, '') + (keyed ? '/app/info' : '/') }),
				method: 'GET',
				json: true, simple: false, resolveWithFullResponse: true, followRedirect: false,
			});
			if (keyed ? verifiedDeviceKey(response) : response.statusCode >= 200 && response.statusCode < 300) {
				return { status: 'OK', message: 'Connected to GOWA' };
			}
		}
	} catch {
		// Request errors may contain the Authorization header.
	}
	return { status: 'Error', message: 'Check the GOWA Host URL, credentials and Device ID' };
};

export class GOWAApi implements ICredentialType {
	name = 'goWhatsappApi';
	displayName = 'GOWA API';
	documentationUrl = 'https://github.com/aldinokemal/go-whatsapp-web-multidevice';
	properties: INodeProperties[] = [
		{
			displayName: 'Host URL',
			name: 'hostUrl',
			type: 'string',
			default: 'http://localhost:3000',
		},
		{
			displayName: 'Authentication',
			name: 'authentication',
			type: 'options',
			options: [
				{ name: 'Basic Auth', value: 'basic' },
				{ name: 'Device API Key', value: 'deviceApiKey' },
			],
			default: 'basic',
		},
		{
			displayName: 'Username',
			name: 'username',
			displayOptions: { hide: { authentication: ['deviceApiKey'] } },
			type: 'string',
			default: '',
		},
		{
			displayName: 'Password',
			name: 'password',
			displayOptions: { hide: { authentication: ['deviceApiKey'] } },
			type: 'string',
			default: '',
			typeOptions: {
				password: true,
			}
		},
		{
			displayName: 'Device API Key',
			name: 'deviceApiKey',
			type: 'string',
			typeOptions: { password: true },
			displayOptions: { show: { authentication: ['deviceApiKey'] } },
			required: true,
			default: '',
			description: 'Paste the gowa_dev_ key without the Bearer prefix. Use node version 2 and set the matching Device ID.',
		},
		{
			displayName: 'Device ID',
			name: 'deviceId',
			type: 'string',
			default: '',
			description: 'Required for a Device API key. With Basic Auth, a single registered device is selected by default.',
		},
	];

	async authenticate(data: ICredentialDataDecryptedObject, request: IHttpRequestOptions) {
		return withAuth(data, request);
	}
}
