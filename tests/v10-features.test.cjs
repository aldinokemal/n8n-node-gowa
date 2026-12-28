const assert = require('node:assert/strict');
const { test } = require('node:test');
const { NodeApiError, NodeHelpers, Workflow } = require('n8n-workflow');
const { Gowa } = require('../dist/nodes/GOWA/Gowa.node.js');
const { GOWAApi } = require('../dist/credentials/GOWAApi.credentials.js');

const node = new Gowa();
const api = new GOWAApi();
const host = 'https://example.test/gowa';
const phone = '628123456789';
const proxy = 'socks5://user:pass@proxy.example.com:1080';

function resolve(typeVersion, parameters) {
	return NodeHelpers.getNodeParameters(node.description.properties, parameters, true, false,
		{ typeVersion }, node.description);
}

// Resolve parameters like a saved workflow and capture the operation's request.
async function request(typeVersion, parameters, { info, requests = [], credentials } = {}) {
	const params = resolve(typeVersion, parameters);
	await node.execute.call({
		getNode: () => ({ name: 'GOWA', typeVersion }),
		getInputData: () => [{ json: {} }],
		getCredentials: async () => credentials ?? { hostUrl: host, deviceId: 'credential-device' },
		getNodeParameter: (key, _i, fallback) => {
			if (Object.hasOwn(params, key)) return params[key];
			if (fallback !== undefined) return fallback;
			assert.fail(`Missing parameter ${key} for ${params.operation} on version ${typeVersion}`);
		},
		continueOnFail: () => false,
		helpers: {
			assertBinaryData: () => params.mediaType === 'video'
				? { fileName: 'note.mp4', mimeType: 'video/mp4' }
				: { fileName: 'a.jpg', mimeType: 'image/jpeg' },
			getBinaryDataBuffer: async () => Buffer.from(params.mediaType === 'video' ? 'mp4' : 'jpg'),
			prepareBinaryData: async (data, name, type) => {
				assert.equal(name, 'call.wav');
				assert.equal(type, 'audio/wav');
				return { data: data.toString('base64') };
			},
			requestWithAuthentication: async (credential, options, _extra, itemIndex) => {
				assert.equal(credential, 'goWhatsappApi');
				if (credentials) options = await api.authenticate(credentials, options);
				requests.push(options);
				if (options.url === host + '/app/info') {
					assert.equal(itemIndex, 0);
					assert.equal(options.method, 'GET');
					if (options.resolveWithFullResponse) return info;
					return { results: info };
				}
				if (options.encoding === null) return Buffer.from('RIFF');
				return options.formData ? '{"code":"SUCCESS"}' : { code: 'SUCCESS' };
			},
		},
	});
	assert.equal(requests.length, info ? 2 : 1);
	return requests.at(-1);
}

const video = {
	resource: 'send', operation: 'sendMedia', mediaType: 'video', phoneNumber: phone,
	mediaSource: 'url', mediaUrl: 'https://example.com/note.mp4',
};

const keyed = { hostUrl: host, authentication: 'deviceApiKey', deviceApiKey: 'gowa_dev_fixture', deviceId: 'desk +1' };
const denied = { statusCode: 403, body: { code: 'ACCESS_DENIED' } };

test('continue on error returns only verified send pacing and lookup details on v2', async () => {
	const paced = { code: 'SEND_PACING_LIMITED', message: 'private', results: { retry_after: 17, secret: 'private' } };
	const lookup = { code: 'RECIPIENT_LOOKUP_FAILED', message: 'private phone' };
	// n8n wraps the HTTP error. Multipart requests receive the body as a string.
	const wrapped = (statusCode, error) => new NodeApiError({ name: 'GOWA' },
		Object.assign(new Error(statusCode + ' - ' + JSON.stringify(error)), { statusCode, error }));
	const run = (typeVersion, errors, continueOnFail = true) => {
		const params = resolve(typeVersion, { resource: 'send', operation: 'sendText', phoneNumber: phone, message: 'private' });
		let index = 0;
		return node.execute.call({
			getNode: () => ({ name: 'GOWA', typeVersion }),
			getInputData: () => errors.map(() => ({ json: {} })),
			getCredentials: async () => ({ hostUrl: host, deviceId: 'desk' }),
			getNodeParameter: (key, _i, fallback) => params[key] ?? fallback,
			continueOnFail: () => continueOnFail,
			helpers: { requestWithAuthentication: async () => {
				const error = errors[index++];
				if (error) throw error;
				return { code: 'SUCCESS' };
			} },
		});
	};
	const original = wrapped(429, paced);
	const timelock = wrapped(429, { code: 'WA_REACHOUT_TIMELOCK' });
	const unavailable = wrapped(503, 'Service unavailable');
	const [items] = await run(2, [
		original, wrapped(429, JSON.stringify(paced)), wrapped(503, lookup), null,
		{ statusCode: 503, error: lookup, message: 'private' },
		wrapped(429, { ...paced, results: { retry_after: 'private' } }),
		timelock, wrapped(503, paced), unavailable,
		{ statusCode: 503, error: { code: 'MAINTENANCE' }, message: 'Offline for maintenance' },
		{ statusCode: 429, error: lookup, message: 'private number' },
		{ statusCode: 503, error: '{"code":"RECIPIENT_LOOKUP_FAILED",', message: 'private number' },
	]);
	assert.deepEqual(items[0].json, { error: 'GOWA send limit reached (HTTP 429)', code: paced.code, results: { retry_after: 17 } });
	assert.deepEqual(items[1], items[0]);
	assert.deepEqual(items[2].json, { error: 'GOWA recipient lookup failed (HTTP 503)', code: lookup.code });
	assert.deepEqual(items[3].json, { code: 'SUCCESS' });
	assert.deepEqual(items[4], items[2]);
	for (const item of items.slice(5)) assert.deepEqual(Object.keys(item.json), ['error']);
	assert.deepEqual(items[6].json, { error: timelock.message });
	assert.deepEqual(items[8].json, { error: unavailable.message });
	assert.deepEqual(items[9].json, { error: 'Offline for maintenance' });
	assert.doesNotMatch(JSON.stringify(items), /private/);
	assert.deepEqual(await run(1, [original]), [[{ json: { error: original.message } }]]);
	await assert.rejects(run(2, [original], false), (err) => err === original);
});

test('Get Media by Path preserves signed URLs and binary responses under the configured statics path', async () => {
	const requests = [];
	const body = Buffer.from([0xff, 0x00, 0x80]);
	const headers = { 'content-type': 'image/png', 'content-length': '3' };
	const data = { data: 'filesystem-v2', fileName: 'a b.png', mimeType: 'image/png' };
	const download = (mediaPath, typeVersion = 2) => {
		const params = { resource: 'app', operation: 'getMediaByPath', mediaPath };
		const credentials = typeVersion === 2 ? keyed : { hostUrl: host, username: 'user', password: 'test' };
		return node.execute.call({
			getNode: () => ({ name: 'GOWA', typeVersion }),
			getInputData: () => [{ json: {} }],
			getCredentials: async () => credentials,
			getNodeParameter: (key, _i, fallback) => params[key] ?? fallback,
			continueOnFail: () => false,
			helpers: {
				requestWithAuthentication: async (_, options) => {
					requests.push(await api.authenticate(credentials, options));
					return { statusCode: 200, headers, body };
				},
				prepareBinaryData: async (buffer, name, type) => {
					assert.equal(typeVersion, 2);
					assert.deepEqual(buffer, body);
					assert.equal(name, data.fileName);
					assert.equal(type, data.mimeType);
					return data;
				},
			},
		});
	};
	const signed = 'statics/qrcode/a%20b.png?device_id=desk+%2B1&sig=abc';
	for (const path of [signed, '/' + signed, '/gowa/' + signed, host + '/' + signed]) {
		const [[{ json, binary, pairedItem }]] = await download(path);
		const sent = requests.pop();
		assert.equal(sent.url, host + '/' + signed);
		assert.equal(sent.headers.Authorization, 'Bearer ' + keyed.deviceApiKey);
		assert.equal(sent.followRedirect, false);
		assert.equal(sent.encoding, null);
		assert.equal(sent.resolveWithFullResponse, true);
		assert.deepEqual(json, { mediaPath: path, statusCode: 200, headers, contentType: 'image/png', contentLength: '3' });
		assert.deepEqual(binary, { data });
		assert.deepEqual(pairedItem, { item: 0 });
	}
	const [[legacy]] = await download('/statics/media/old.jpg', 1);
	assert.deepEqual(legacy.json.body, body);
	assert.equal(legacy.binary, undefined);
	const saved = requests.pop();
	assert.equal(saved.url, host + '/statics/media/old.jpg');
	assert.equal(saved.followRedirect, false);
	for (const invalid of [
		'https://other.test/gowa/statics/media/a', '//other.test/gowa/statics/media/a',
		'https://user@example.test/gowa/statics/media/a', 'https://example.test/statics/media/a',
		host + '/statics-other/a', 'statics/%2e%2e/app/info', 'statics/a%2f..%2fsecret', 'statics/',
	]) {
		await assert.rejects(download(invalid), /statics/);
	}
	assert.deepEqual(requests, []);
});

test('the n8n credential test uses the configured root or encoded device status', async () => {
	const workflow = new Workflow({ nodes: [], connections: {}, active: false, nodeTypes: {} });
	const probe = (data) => api.authenticate(data, {
		url: workflow.expression.getSimpleParameterValue(
			{ name: 'probe', type: 'n8n-nodes-base.noOp', typeVersion: 1, parameters: {} },
			api.test.request.url, 'internal', { $credentials: data }, undefined, ''),
	});
	const basic = await probe({ hostUrl: host + '/', username: 'user', password: 'test' });
	assert.equal(basic.url, host + '/');
	assert.deepEqual(basic.auth, { username: 'user', password: 'test' });
	assert.equal(basic.sendCredentialsOnCrossOriginRedirect, false);
	assert.notEqual(basic.disableFollowRedirect, true);
	const options = await probe(keyed);
	assert.equal(options.url, host + '/devices/desk%20%2B1/status');
	assert.equal(options.headers.Authorization, 'Bearer ' + keyed.deviceApiKey);
	assert.equal(options.disableFollowRedirect, true);
	assert.match(api.test.rules.find(rule => rule.properties.value === 403).properties.message, /whatsapp:read/);
});

test('Device API keys stay on the configured HTTPS server and base path for url and uri', async () => {
	for (const field of ['url', 'uri']) {
		const options = await api.authenticate(keyed, { [field]: host + '/send/video' });
		assert.equal(options.headers.Authorization, 'Bearer ' + keyed.deviceApiKey);
		assert.equal(options.followRedirect, false);
		assert.equal(options.followAllRedirects, false);
		for (const url of [host + '-other/send/video', host + '/send/../../other', host + '/%2e%2e/other',
			host + '/..%2Fother', 'https://other.test/gowa/send/video']) {
			await assert.rejects(api.authenticate(keyed, { [field]: url }), /configured GOWA server/);
		}
	}
	const insecure = { ...keyed, hostUrl: 'http://example.test' };
	await assert.rejects(api.authenticate(insecure, { url: insecure.hostUrl + '/app/info' }), /HTTPS/);
	for (const address of ['localhost', '127.0.0.1', '[::1]']) {
		const hostUrl = 'http://' + address + ':3000';
		await api.authenticate({ ...keyed, hostUrl }, { uri: hostUrl + '/app/info' });
	}
	for (const changes of [{ deviceId: '' }, { deviceApiKey: '' }, { deviceApiKey: 'bad key' }]) {
		await assert.rejects(api.authenticate({ ...keyed, ...changes }, { url: host + '/send/video' }), /Device API Key/);
	}
});

test('device keys bind node v2 to the credential device on send and device operations', async () => {
	const options = { credentials: keyed, requests: [] };
	await assert.rejects(request(1, video, options), /require node version 2/);
	await assert.rejects(request(2, { ...video, deviceIdOverride: 'other' }, options), /Device ID/);
	await assert.rejects(request(2, { resource: 'device', operation: 'getDeviceStatus', deviceId: 'other' }, options), /Device ID/);
	assert.deepEqual(options.requests, []);
	const sent = await request(2, video, options);
	assert.equal(sent.headers['X-Device-Id'], 'desk%20%2B1');
	assert.equal(sent.headers.Authorization, 'Bearer ' + keyed.deviceApiKey);
	assert.equal(sent.followRedirect, false);
});

test('video notes with a Device API key require the authenticated GOWA denial before upload', async () => {
	const params = { ...video, asNote: true, mediaSource: 'file' };
	const requests = [];
	const upload = await request(2, params, { credentials: keyed, info: denied, requests });
	assert.equal(requests[0].simple, false);
	assert.equal(requests[0].headers.Authorization, upload.headers.Authorization);
	assert.equal(upload.formData.as_note, 'true');
	for (const info of [
		{ statusCode: 401, body: { code: 'INVALID_DEVICE_API_KEY' } },
		{ statusCode: 403, body: { code: 'FORBIDDEN' } },
		{ statusCode: 200, body: { results: { video_note: true } } },
	]) {
		const requests = [];
		await assert.rejects(request(2, params, { credentials: keyed, info, requests }), /Cannot verify/);
		assert.deepEqual(requests.map(r => r.url), [host + '/app/info']);
	}
});

test('chat presence adds recording on v2 while keeping saved typing actions on v1', async () => {
	const params = { resource: 'send', operation: 'sendChatPresence', phoneNumber: phone };
	for (const version of [1, 2]) {
		const property = node.description.properties.find(p => p.name === 'chatPresenceAction' &&
			p.displayOptions.show['@version'].includes(version));
		const actions = version === 2 ? ['start', 'recording', 'stop'] : ['start', 'stop'];
		assert.deepEqual(property.options.map(o => o.value), actions);
		for (const action of actions) {
			const sent = await request(version, { ...params, chatPresenceAction: action });
			assert.equal(sent.url, host + '/send/chat-presence');
			assert.deepEqual(sent.body, { phone, action });
		}
	}
	await assert.rejects(request(1, { ...params, chatPresenceAction: 'recording' }), /requires node version 2/);
});

test('version 2 sends video notes by URL and binary upload after checking server support', async () => {
	const params = { ...video, asNote: true, compress: true, replyMessageId: 'msg', duration: 86400,
		deviceIdOverride: 'desk +1', idempotencyKey: 'note-1' };
	const info = { video_note: true };
	const url = await request(2, params, { info });
	const upload = await request(2, { ...params, mediaSource: 'file', phoneNumber: '123@g.us' }, { info });
	for (const sent of [url, upload]) {
		assert.equal(sent.url, host + '/send/video');
		assert.equal(sent.method, 'POST');
		assert.deepEqual(sent.headers, { 'X-Device-Id': 'desk%20%2B1', 'Idempotency-Key': 'note-1' });
	}
	assert.deepEqual(url.body, { phone, video_url: video.mediaUrl, as_note: true,
		compress: true, reply_message_id: 'msg', duration: 86400 });
	assert.deepEqual(upload.formData, { phone: '123@g.us', as_note: 'true', compress: 'true',
		reply_message_id: 'msg', duration: '86400',
		video: { value: Buffer.from('mp4'), options: { filename: 'note.mp4', contentType: 'video/mp4' } } });
});

test('unsupported media types never reach the server', async () => {
	for (const version of [1, 2]) {
		const requests = [];
		await assert.rejects(request(version, { ...video, mediaType: 'other' }, { requests }), /Unsupported media type/);
		assert.deepEqual(requests, []);
	}
});

test('a missing or false video_note flag stops the send before posting media', async () => {
	for (const info of [{}, { video_note: false }, { video_note: 'true' }]) {
		const requests = [];
		await assert.rejects(request(2, { ...video, asNote: true }, { info, requests }), /does not support video notes/);
		assert.deepEqual(requests.map(r => r.url), [host + '/app/info']);
		assert.equal(requests[0].followRedirect, false);
	}
});

test('video notes reject incompatible fields and recipients before any request', async () => {
	for (const fields of [{ caption: 'hi' }, { viewOnce: true }, { phoneNumber: ' +status@broadcast ' }, { phoneNumber: '123@newsletter' }]) {
		const requests = [];
		await assert.rejects(request(2, { ...video, ...fields, asNote: true }, { requests }), /video note/i);
		assert.deepEqual(requests, []);
	}
});

test('the note option defaults off and never changes version 1 or non-video media', async () => {
	assert.equal(resolve(2, video).asNote, false);
	assert.equal(resolve(1, video).asNote, undefined);
	const ordinary = await request(2, video);
	assert.deepEqual(ordinary.body, { phone, video_url: video.mediaUrl });
	for (const [version, mediaType] of [[1, 'video'], [2, 'image']]) {
		const params = { ...video, mediaType, asNote: true, caption: 'hello', viewOnce: true };
		assert.equal(resolve(version, params).asNote, undefined);
		const sent = await request(version, params);
		assert.deepEqual(sent.body, { phone, [mediaType + '_url']: video.mediaUrl, caption: 'hello', view_once: true });
	}
});

const sends = [
	{ resource: 'send', operation: 'sendText', phoneNumber: phone, message: 'hi' },
	{ resource: 'send', operation: 'sendSticker', phoneNumber: phone, stickerSource: 'url', stickerUrl: 'https://example.com/s.png' },
	{ resource: 'send', operation: 'sendMedia', phoneNumber: phone, mediaType: 'image' },
	{ resource: 'send', operation: 'sendSticker', phoneNumber: phone },
	{ resource: 'message', operation: 'forwardMessage', phoneOrGroupId: phone, messageId: 'MSG1' },
];

test('ordinary uploads keep their multipart fields on both node versions', async () => {
	for (const version of [1, 2]) {
		const sent = await request(version, {
			...video, mediaSource: 'file', caption: 'Demo', viewOnce: true, isForwarded: true, duration: 86400,
		});
		assert.deepEqual(sent.formData, {
			phone, caption: 'Demo', view_once: 'true', is_forwarded: 'true', duration: '86400',
			video: { value: Buffer.from('mp4'), options: { filename: 'note.mp4', contentType: 'video/mp4' } },
		});
	}
});

test('v2 sends carry the Idempotency-Key header only when a key is set', async () => {
	for (const send of sends) {
		const plain = await request(2, send);
		assert.deepEqual(plain.headers, { 'X-Device-Id': 'credential-device' }, send.operation);
		const keyed = await request(2, { ...send, idempotencyKey: 'order-1042' });
		assert.deepEqual(keyed.headers, { 'X-Device-Id': 'credential-device', 'Idempotency-Key': 'order-1042' });
	}
});

test('v1 sends never send an Idempotency-Key, and invalid keys fail before calling GOWA', async () => {
	assert.equal(resolve(1, sends[0]).idempotencyKey, undefined);
	assert.equal(resolve(2, sends[0]).idempotencyKey, '');
	const legacy = await request(1, { ...sends[0], idempotencyKey: 'order-1042' });
	assert.equal(legacy.headers['Idempotency-Key'], undefined);
	for (const idempotencyKey of ['x'.repeat(256), 'naïve', 'line\nbreak']) {
		await assert.rejects(request(2, { ...sends[0], idempotencyKey }), /1-255 printable ASCII/);
	}
});

test('device proxy operations use the v10 routes and are hidden on v1', async () => {
	const device = { resource: 'device', deviceId: 'my device' };
	const path = `${host}/devices/my%20device/proxy`;
	for (const [params, method, url, body] of [
		[{ operation: 'getDeviceProxy' }, 'GET', path, {}],
		[{ operation: 'setDeviceProxy', proxyUrl: proxy }, 'PUT', path, { proxy_url: proxy }],
		[{ operation: 'setDeviceProxy' }, 'PUT', path, { proxy_url: '' }],
		[{ operation: 'checkDeviceProxy' }, 'POST', `${path}/check`, {}],
		[{ operation: 'checkDeviceProxy', proxyUrl: proxy }, 'POST', `${path}/check`, { proxy_url: proxy }],
	]) {
		const sent = await request(2, { ...device, ...params });
		assert.deepEqual([sent.method, sent.url, sent.body], [method, url, body], params.operation);
	}

	const added = await request(2, { resource: 'device', operation: 'addDevice', customDeviceId: 'slot', proxyUrl: proxy });
	assert.deepEqual([added.method, added.url, added.body], ['POST', `${host}/devices`, { device_id: 'slot', proxy_url: proxy }]);
	assert.equal(resolve(1, { resource: 'device', operation: 'addDevice', proxyUrl: proxy }).proxyUrl, undefined);

	const operations = (version) => node.description.properties.find((property) => property.name === 'operation' &&
		NodeHelpers.displayParameter({ resource: 'device' }, property, { typeVersion: version }, node.description))
		.options.map(({ value }) => value);
	assert.ok(['getDeviceProxy', 'setDeviceProxy', 'checkDeviceProxy'].every((op) => operations(2).includes(op)));
	assert.ok(!operations(1).some((op) => op.endsWith('Proxy')));
	assert.ok(!operations(1).some((op) => op.endsWith('Webhook')));
	assert.equal(operations(1).length, operations(2).length - 5);
});

test('a scheduled v2 send carries the Idempotency-Key header', async () => {
	const scheduled = await request(2, { ...sends[0], scheduledAt: '2027-01-01T09:00:00Z', idempotencyKey: 'order-1042' });
	assert.equal(scheduled.body.scheduled_at, '2027-01-01T09:00:00Z');
	assert.equal(scheduled.headers['Idempotency-Key'], 'order-1042');
});

test('device pairing keeps phone numbers out of the URL on v2', async () => {
	const input = { resource: 'device', operation: 'loginDeviceWithCode', deviceId: 'office', phone };
	const v2 = await request(2, input);
	assert.equal(v2.url, host + '/devices/office/login/code');
	assert.equal(v2.method, 'POST');
	assert.deepEqual(v2.body, { phone });
	assert.deepEqual(v2.qs, {});
	const v1 = await request(1, input);
	assert.deepEqual(v1.qs, { phone });
});

test('Label Chat keeps label_name on v1 and only sends the ID and boolean on v2', async () => {
	const input = { resource: 'chat', operation: 'labelChat', chatJid: '123@g.us', labelId: '1', labelName: 'Test' };
	const hasLabelChat = (typeVersion) => node.description.properties.find((property) =>
		property.name === 'operation' && NodeHelpers.displayParameter(input, property, { typeVersion }, node.description))
		.options.some(({ value }) => value === 'labelChat');
	assert.equal(hasLabelChat(1), true);
	assert.equal(hasLabelChat(2), true);
	const v1 = await request(1, input);
	assert.equal(v1.url, host + '/chat/123@g.us/label');
	assert.deepEqual(v1.body, { label_id: '1', label_name: 'Test', labeled: true });
	assert.equal(resolve(2, input).labelName, undefined);
	for (const labeled of [true, false]) {
		const v2 = await request(2, { ...input, labeled });
		assert.equal(v2.method, 'POST');
		assert.equal(v2.url, host + '/chat/123%40g.us/label');
		assert.deepEqual(v2.body, { label_id: '1', labeled });
	}
});

test('only v2 exposes label management and chat mute operations', async () => {
	const ops = (typeVersion) => node.description.properties.find((field) => field.name === 'operation' &&
		NodeHelpers.displayParameter({ resource: 'chat' }, field, { typeVersion }, node.description))
		.options.map(({ value }) => value);
	for (const operation of ['listLabels', 'createLabel', 'updateLabel', 'deleteLabel', 'muteChat']) {
		assert.equal(ops(1).includes(operation), false);
		assert.equal(ops(2).includes(operation), true);
		await assert.rejects(request(1, { resource: 'chat', operation }), /version 2/);
	}
});

test('label edits omit unchanged fields, preserve zero and distinguish deleting a label from unlabeling a chat', async () => {
	const chat = { resource: 'chat', deviceIdOverride: 'desk +1' };
	for (const [input, method, path, body] of [
		[{ operation: 'createLabel', labelName: 'Lead', labelColor: 19 }, 'POST', '/labels', { name: 'Lead', color: 19 }],
		[{ operation: 'updateLabel', labelId: '7', labelChanges: { name: 'Paid' } }, 'PATCH', '/labels/7', { name: 'Paid' }],
		[{ operation: 'updateLabel', labelId: '7', labelChanges: { color: 0 } }, 'PATCH', '/labels/7', { color: 0 }],
		[{ operation: 'updateLabel', labelId: '7', labelChanges: { name: 'Order', color: 4 } }, 'PATCH', '/labels/7', { name: 'Order', color: 4 }],
		[{ operation: 'deleteLabel', labelId: '7' }, 'DELETE', '/labels/7', undefined],
	]) {
		const sent = await request(2, { ...chat, ...input });
		assert.deepEqual([sent.method, sent.url, sent.body], [method, host + path, body]);
		assert.equal(sent.headers['X-Device-Id'], 'desk%20%2B1');
	}
	await assert.rejects(request(2, { ...chat, operation: 'updateLabel', labelId: '7' }), /name or color/i);
	for (const labelId of ['', '.', '..']) {
		await assert.rejects(request(2, { ...chat, operation: 'deleteLabel', labelId }), /label ID/);
	}
});

test('v2 chat mute accepts each duration and unmute omits any saved duration', async () => {
	const input = { resource: 'chat', operation: 'muteChat', chatJid: '123@lid' };
	for (const durationSeconds of [0, 28800, 604800]) {
		const sent = await request(2, { ...input, muted: true, durationSeconds });
		assert.equal(sent.url, host + '/chat/123%40lid/mute');
		assert.equal(sent.method, 'POST');
		assert.deepEqual(sent.body, { muted: true, duration_seconds: durationSeconds });
	}
	const off = { ...input, muted: false, durationSeconds: 604800 };
	assert.equal(resolve(2, off).durationSeconds, undefined);
	assert.deepEqual((await request(2, off)).body, { muted: false });
});

test('voice controls are opt-in and scoped to the version 2 device and call', async () => {
	const params = { resource: 'call', deviceIdOverride: 'desk', callId: 'c1', mediaToken: 'fixture' };
	const start = { ...params, operation: 'startCall', callTarget: '15550100101' };
	assert.equal(resolve(1, start).callTarget, undefined);
	await assert.rejects(request(1, start), /version 2/);
	const dial = await request(2, start);
	assert.equal(dial.url, host + '/call/start');
	assert.deepEqual(dial.body, { target: start.callTarget });
	assert.deepEqual(dial.headers, { 'X-Device-Id': 'desk' });
	const answer = await request(2, { ...params, operation: 'answerCall', mediaControl: true });
	assert.equal(answer.url, host + '/call/answer');
	assert.deepEqual(answer.body, { call_id: 'c1', media_control: true });
	const status = await request(2, { ...params, operation: 'getCallStatus' });
	assert.equal(status.url, host + '/call/status');
	assert.equal(status.method, 'GET');
	assert.equal(status.headers['X-Call-Token'], undefined);
	const done = await request(2, { ...params, operation: 'hangupCall' });
	assert.equal(done.url, host + '/call/hangup');
	assert.deepEqual(done.body, { call_id: 'c1' });
	const media = { ...params, operation: 'controlCallMedia', mediaAction: 'start_recording' };
	await assert.rejects(request(2, media), /every participant/);
	const record = await request(2, { ...media, recordingConsent: true });
	assert.deepEqual(record.headers, { 'X-Device-Id': 'desk', 'X-Call-Token': 'fixture' });
	assert.deepEqual(record.body, { call_id: 'c1', action: 'start_recording', consent: true });
	const play = await request(2, { ...media, mediaAction: 'play' });
	assert.equal(play.formData.call_id, 'c1');
	assert.equal(play.formData.action, 'play');
	assert.ok(Buffer.isBuffer(play.formData.audio.value));
	const download = await request(2, { ...params, operation: 'downloadCallRecording' });
	assert.equal(download.url, host + '/call/recording');
	assert.equal(download.encoding, null);
	assert.equal(download.headers['X-Call-Token'], 'fixture');
	assert.deepEqual(download.qs, { call_id: 'c1' });
});

test('video calls keep their status fields but browser attach tokens stay out of workflow history', async () => {
	const inputs = [
		{ operation: 'getCallStatus' },
		{ operation: 'startCall', callTarget: phone },
		{ operation: 'answerCall', callId: 'c1' },
		{ operation: 'answerCall', mediaControl: true, callId: 'c2' },
	];
	const seen = [];
	const [results] = await node.execute.call({
		getNode: () => ({ name: 'GOWA', typeVersion: 2 }),
		getInputData: () => inputs.map(() => ({ json: { results: { video: true } } })),
		getCredentials: async () => ({ hostUrl: host, deviceId: 'desk' }),
		getNodeParameter: (key, i, fallback) => key === 'resource' ? 'call' : inputs[i][key] ?? fallback,
		continueOnFail: () => true,
		helpers: {
			requestWithAuthentication: async (_name, options) => {
				seen.push([options.url, options.body]);
					if (options.body?.call_id === 'c1') throw new Error('409 video must match the incoming offer');
				const status = options.method === 'GET'
					? { call_id: 'c1', video: true, received_video_frames: 17 }
					: { call_id: 'c2', media_token: 'opt-in' };
				return { results: { ...status, video_token: 'browser', audio_token: 'browser' } };
			},
		},
	});
	assert.deepEqual(seen, [
		[host + '/call/status', undefined],
		[host + '/call/start', { target: phone }],
		[host + '/call/answer', { call_id: 'c1' }],
		[host + '/call/answer', { call_id: 'c2', media_control: true }],
	]);
	assert.deepEqual(results[0].json.results, { call_id: 'c1', video: true, received_video_frames: 17 });
	assert.equal(results[1].json.results.video_token, undefined);
	assert.match(results[2].json.error, /409/);
	assert.deepEqual(results[3].json.results, { call_id: 'c2', media_token: 'opt-in' });
});

test('version 2 account, group, poll and chat actions keep the selected device', async () => {
	const groupId = '123@g.us';
	for (const [input, path, body] of [
		[{ resource: 'user', operation: 'changeAbout', about: 'Available' }, '/user/about', { about: 'Available' }],
		[{ resource: 'group', operation: 'setGroupMemberAddMode', groupId, memberAddMode: 'all_member_add' },
			'/group/member-add-mode', { group_id: groupId, member_add_mode: 'all_member_add' }],
		[{ resource: 'group', operation: 'setGroupJoinApproval', groupId, joinApproval: false },
			'/group/join-approval', { group_id: groupId, join_approval: false }],
		[{ resource: 'message', operation: 'voteInPoll', phoneOrGroupId: groupId, messageId: 'A/B', voteOptions: '["Tea, hot"]' },
			'/message/A%2FB/poll-vote', { phone: groupId, options: ['Tea, hot'] }],
		[{ resource: 'chat', operation: 'deleteChat', chatJid: groupId }, '/chat/123%40g.us/delete', undefined],
	]) {
		const sent = await request(2, { ...input, deviceIdOverride: 'desk' });
		assert.equal(sent.method, 'POST');
		assert.equal(sent.headers['X-Device-Id'], 'desk');
		assert.equal(sent.url, host + path);
		assert.deepEqual(sent.body, body);
		await assert.rejects(request(1, input), /version 2/);
	}
	const poll = { resource: 'message', operation: 'voteInPoll', phoneOrGroupId: groupId, messageId: 'a' };
	assert.deepEqual((await request(2, { ...poll, voteOptions: '[]' })).body.options, []);
	await assert.rejects(request(2, { ...poll, voteOptions: '[false]' }), /Selected Options/);
});

test('channel polls and reaction removal keep the channel ID and empty emoji', async () => {
	const channel = '123@newsletter';
	for (const version of [1, 2]) {
		const poll = await request(version, { resource: 'send', operation: 'sendPoll', phoneNumber: channel,
			question: 'Lunch?', options: 'Rice, Noodles', maxAnswer: 1 });
		assert.deepEqual(poll.body, { phone: channel, question: 'Lunch?', options: ['Rice', 'Noodles'], max_answer: 1 });
		const remove = await request(version, { resource: 'message', operation: 'reactMessage',
			phoneOrGroupId: channel, messageId: 'POST', emoji: '' });
		assert.deepEqual(remove.body, { phone: channel, emoji: '' });
	}
});

test('blocking, pinning, call logs and device webhooks are available only on version 2', async () => {
	const message = { resource: 'message', phoneOrGroupId: phone, messageId: 'A/B' };
	const device = { resource: 'device', deviceId: 'desk +1' };
	const webhookPath = '/devices/desk%20%2B1/webhook';
	const update = { ...device, operation: 'updateDeviceWebhook' };
	for (const [input, method, path, body] of [
		[{ resource: 'user', operation: 'blockUser', blockPhone: phone }, 'POST', '/user/block', { phone }],
		[{ resource: 'user', operation: 'unblockUser', blockPhone: phone }, 'POST', '/user/unblock', { phone }],
		[{ ...message, operation: 'pinMessage' }, 'POST', '/message/A%2FB/pin', { phone, duration: 604800 }],
		[{ ...message, operation: 'pinMessage', pinDuration: 86400 }, 'POST', '/message/A%2FB/pin', { phone, duration: 86400 }],
		[{ ...message, operation: 'unpinMessage' }, 'POST', '/message/A%2FB/unpin', { phone }],
		[{ ...device, operation: 'getDeviceWebhook' }, 'GET', webhookPath, {}],
		[{ ...update, webhookChanges: { webhook_url: '', webhook_insecure_skip_verify: false } }, 'PATCH', webhookPath,
			{ webhook_url: '', webhook_insecure_skip_verify: false }],
		[{ ...update, webhookChanges: { webhook_headers: '{"X-Tenant":"42"}' } }, 'PATCH', webhookPath,
			{ webhook_headers: { 'X-Tenant': '42' } }],
		[{ ...update, webhookChanges: { webhook_headers: {} } }, 'PATCH', webhookPath, { webhook_headers: {} }],
		[{ ...update, webhookChanges: { webhook_events: 'message,chat.archive' } }, 'PATCH', webhookPath, { webhook_events: 'message,chat.archive' }],
	]) {
		const sent = await request(2, { ...input, deviceIdOverride: 'desk' });
		assert.deepEqual([sent.method, sent.url, sent.body], [method, host + path, body]);
		if (input.resource !== 'device') assert.equal(sent.headers['X-Device-Id'], 'desk');
	}
	for (const [resource, operation] of [
		['user', 'getMyBlocklist'], ['user', 'blockUser'], ['user', 'unblockUser'], ['call', 'listCallLogs'],
		['message', 'pinMessage'], ['message', 'unpinMessage'], ['device', 'getDeviceWebhook'], ['device', 'updateDeviceWebhook'],
	]) {
		const visible = (typeVersion) => node.description.properties.find((prop) =>
			prop.name === 'operation' && NodeHelpers.displayParameter({ resource }, prop, { typeVersion }, node.description))
			.options.some(({ value }) => value === operation);
		assert.deepEqual([visible(1), visible(2)], [false, true], operation);
		await assert.rejects(request(1, { resource, operation }), /version 2/);
	}
	await assert.rejects(request(2, update), /at least one webhook field/);
	await assert.rejects(request(2, { ...update, webhookChanges: { webhook_headers: '{' } }), /valid JSON/);
	for (const webhook_headers of ['null', '[]', '"a"']) {
		await assert.rejects(request(2, { ...update, webhookChanges: { webhook_headers } }), /JSON object/);
	}
});

test('Set Avatar uploads the image bytes on both versions', async () => {
	for (const version of [1, 2]) {
		const sent = await request(version, { resource: 'user', operation: 'setAvatar' });
		assert.deepEqual([sent.method, sent.url], ['POST', host + '/user/avatar']);
		assert.deepEqual(sent.formData.avatar, { value: Buffer.from('jpg'), options: { filename: 'a.jpg', contentType: 'image/jpeg' } });
	}
});

test('every message action encodes the message ID in the path', async () => {
	const field = node.description.properties.find((prop) => prop.name === 'operation' &&
		NodeHelpers.displayParameter({ resource: 'message' }, prop, { typeVersion: 2 }, node.description));
	for (const { value: operation } of field.options) {
		const sent = await request(2, { resource: 'message', operation, phoneOrGroupId: phone, messageId: 'A?/#', newMessage: 'new', voteOptions: '[]' });
		assert.ok(sent.url.startsWith(host + '/message/A%3F%2F%23/'), operation);
	}
});

test('avatar removal and channel management are available only on version 2', async () => {
	const newsletterId = '120363024512399999@newsletter';
	const create = { resource: 'newsletter', operation: 'createNewsletter', newsletterName: 'Updates' };
	for (const [input, method, path, body] of [
		[{ resource: 'user', operation: 'removeAvatar', userPhone: phone }, 'DELETE', '/user/avatar', undefined],
		[{ ...create, newsletterDescription: 'Daily' }, 'POST', '/newsletter/create', { name: 'Updates', description: 'Daily' }],
		[{ resource: 'newsletter', operation: 'muteNewsletter', newsletterId }, 'POST', '/newsletter/mute', { newsletter_id: newsletterId }],
		[{ resource: 'newsletter', operation: 'unmuteNewsletter', newsletterId }, 'POST', '/newsletter/unmute', { newsletter_id: newsletterId }],
	]) {
		const visible = (typeVersion) => node.description.properties.find((prop) =>
			prop.name === 'operation' && NodeHelpers.displayParameter(input, prop, { typeVersion }, node.description))
			.options.some(({ value }) => value === input.operation);
		assert.equal(visible(1), false);
		assert.equal(visible(2), true);
		await assert.rejects(request(1, input), /version 2/);

		const sent = await request(2, { ...input, deviceIdOverride: 'desk +1' });
		assert.deepEqual([sent.method, sent.url, sent.body], [method, host + path, body]);
		assert.deepEqual(sent.qs ?? {}, {});
		assert.equal(sent.headers['X-Device-Id'], 'desk%20%2B1');
	}
	assert.equal(resolve(1, create).newsletterName, undefined);
	assert.deepEqual((await request(2, create)).body, { name: 'Updates' });
});

test('version 2 keeps preview metadata and styling out of ordinary messages', async () => {
	const status = { ...sends[0], phoneNumber: 'status@broadcast', statusColor: '#123456', statusBackground: '#aaaaaa', statusFont: 'system' };
	assert.deepEqual((await request(2, status)).body, {
		phone: status.phoneNumber, message: 'hi', text_color: '#123456', background_color: '#aaaaaa', font: 'system',
	});
	assert.equal((await request(1, status)).body.font, undefined);
	assert.equal((await request(2, { ...status, phoneNumber: phone })).body.font, undefined);
	const link = { resource: 'send', operation: 'sendLink', phoneNumber: phone, link: host, caption: 'Hi',
		previewTitle: 'Offer', previewDescription: 'Today', previewThumbnailUrl: host + '/image.png' };
	assert.deepEqual((await request(2, link)).body, {
		phone, link: host, caption: 'Hi', preview_title: 'Offer', preview_description: 'Today', preview_thumbnail_url: link.previewThumbnailUrl,
	});
	assert.equal((await request(1, link)).body.preview_title, undefined);
	await assert.rejects(request(2, { ...link, caption: '' }), /Caption is required/);
});

test('v2 action routes encode device IDs once and use each input item for auth', async () => {
	const inputs = [
		{ resource: 'chat', operation: 'deleteChat', chatJid: '123@g.us', deviceIdOverride: 'desk+1' },
		{ resource: 'chat', operation: 'labelChat', labelId: '7', chatJid: '123@g.us', labeled: false },
		{ resource: 'chat', operation: 'muteChat', chatJid: '123@g.us', muted: false },
		{ resource: 'chat', operation: 'updateLabel', labelId: '7', labelChanges: { color: 0 } },
		{ resource: 'group', operation: 'setGroupJoinApproval', groupId: '123@g.us', joinApproval: false },
		{ resource: 'user', operation: 'changeAbout', about: 'Open' },
		{ resource: 'user', operation: 'removeAvatar' },
		{ resource: 'newsletter', operation: 'createNewsletter', newsletterName: 'News' },
		{ resource: 'newsletter', operation: 'muteNewsletter', newsletterId: '123@newsletter' },
		{ resource: 'newsletter', operation: 'unmuteNewsletter', newsletterId: '123@newsletter' },
		{ resource: 'message', operation: 'voteInPoll', phoneOrGroupId: phone, messageId: 'p1', voteOptions: '["One"]' },
		{ resource: 'send', operation: 'sendText', phoneNumber: 'status@broadcast', message: 'Hi' },
		{ resource: 'send', operation: 'sendLink', phoneNumber: phone, link: host, caption: 'Hi' },
		{ resource: 'call', operation: 'hangupCall', callId: 'c1' },
		{ resource: 'call', operation: 'getCallStatus' },
		{ resource: 'call', operation: 'controlCallMedia', mediaAction: 'play', callId: 'c2', mediaToken: 'fixture' },
		{ resource: 'call', operation: 'downloadCallRecording', callId: 'c3', mediaToken: 'fixture' },
	].map((item) => resolve(2, item));
	const seen = [];
	await node.execute.call({
		getNode: () => ({ name: 'GOWA', typeVersion: 2 }),
		getInputData: () => inputs.map(() => ({ json: {} })),
		getCredentials: async (_name, i = 0) => ({ hostUrl: host + '/' + i, deviceId: 'desk +%' + i }),
		getNodeParameter: (key, i, fallback) => inputs[i][key] ?? fallback,
		continueOnFail: () => false,
		helpers: {
			assertBinaryData: () => ({ fileName: 'sample.wav', mimeType: 'audio/wav' }),
			getBinaryDataBuffer: async () => Buffer.from('RIFF'),
			prepareBinaryData: async (data) => ({ data: data.toString('base64') }),
			requestWithAuthentication: async (_name, req, _options, i = 0) => {
				seen.push([i, req.url.split('/')[4], req.headers['X-Device-Id']]);
				return req.encoding === null ? Buffer.from('RIFF') : { code: 'SUCCESS' };
			},
		},
	});
	assert.deepEqual(seen, inputs.map((_, i) => [i, String(i), i ? 'desk%20%2B%25' + i : 'desk%2B1']));
	const status = await request(2, { resource: 'app', operation: 'getStatus', deviceIdOverride: 'desk+1' });
	assert.equal(status.url, host + '/devices/desk%2B1/status');
});
