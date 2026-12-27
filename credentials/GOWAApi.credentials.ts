import {
	ICredentialDataDecryptedObject,
	ICredentialTestRequest,
	ICredentialType,
	IHttpRequestOptions,
	INodeProperties,
} from 'n8n-workflow';

// /app/info is admin-only. GOWA authenticates a Device API key before checking
// access, so a valid key gets this exact response even with send-only scope.
export function verifiedDeviceKey(response: { statusCode: number; body?: { code?: string } }) {
	return response.statusCode === 403 && response.body?.code === 'ACCESS_DENIED';
}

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
			description: 'Enter the raw gowa_dev_ key for node version 2. The optional status test needs whatsapp:read. Send-only keys can still send if the test returns 403.',
		},
		{
			displayName: 'Device ID',
			name: 'deviceId',
			type: 'string',
			default: '',
			description: 'Required for a Device API key. With Basic Auth, a single registered device is selected by default.',
		},
	];

	async authenticate(data: ICredentialDataDecryptedObject, request: IHttpRequestOptions & { uri?: string }) {
		if (data.authentication !== 'deviceApiKey') {
			const auth = { username: String(data.username || ''), password: String(data.password || '') };
			return { ...request, auth, sendCredentialsOnCrossOriginRedirect: false };
		}
		const key = String(data.deviceApiKey || '');
		if (!/^gowa_dev_[A-Za-z0-9_-]+$/.test(key) || !String(data.deviceId || '').trim()) {
			throw new Error('Set the Device API Key and its Device ID');
		}

		// The HTTP Request node uses uri. Check the normalized destination before adding a key.
		const base = new URL(String(data.hostUrl));
		const target = new URL(request.url ?? request.uri ?? '');
		const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
		if (base.protocol !== 'https:' && !(loopback && base.protocol === 'http:')) {
			throw new Error('Device API keys require HTTPS outside localhost');
		}
		if (target.origin !== base.origin || target.username || target.password || base.search || base.hash ||
			!target.pathname.startsWith(base.pathname.replace(/\/$/, '') + '/') || /%2f|%5c/i.test(target.pathname)) {
			throw new Error('Device API keys can only be used on the configured GOWA server');
		}
		const headers = { ...request.headers, Authorization: 'Bearer ' + key };
		return { ...request, headers, followRedirect: false, followAllRedirects: false, disableFollowRedirect: true };
	}

	// Declarative tests run through n8n's workflow request and outbound policies.
	test: ICredentialTestRequest = {
		request: {
			url: '={{$credentials.hostUrl.replace(/\\/$/, "") + ($credentials.authentication === "deviceApiKey" ? "/devices/" + encodeURIComponent($credentials.deviceId) + "/status" : "/")}}',
		},
		rules: [{
			type: 'responseCode',
			properties: {
				value: 403,
				message: 'Check your credentials and Device ID. The status test needs whatsapp:read for Device API keys. Send-only workflows can run without it.',
			},
		}],
	};
}
