const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Expression, NodeHelpers } = require('n8n-workflow');
const { Tournament } = require('@n8n/tournament');
const { Gowa } = require('../dist/nodes/GOWA/Gowa.node.js');

// n8n registers this at startup. n8n-workflow no longer bundles it.
Expression.registerLegacyEvaluator(Tournament);

const node = new Gowa();
const host = 'https://example.test/gowa';
const base = host + '/send/blasts';
const envelope = (results) => ({ code: 'SUCCESS', message: 'OK', results });
const preview = { operation: 'previewBlast', blastName: 'Reminder', blastTemplate: 'Hi {{name}}' };
const create = {
	...preview, operation: 'createBlast', blastConsent: true,
	blastSenderRef: 'sender-a', idempotencyKey: 'queue-01',
};

function resolve(params, typeVersion = 2) {
	return NodeHelpers.getNodeParameters(node.description.properties, { resource: 'send', ...params },
		true, false, { typeVersion }, node.description);
}

async function run(inputs, send, { typeVersion = 2, deviceId = 'desk +1' } = {}) {
	const params = inputs.map((input) => resolve(input, typeVersion));
	const items = params.map(() => ({
		json: {}, binary: {
			data: { fileName: 'recipients.csv', mimeType: 'text/csv' },
			media: { fileName: 'clip.mp4', mimeType: 'video/mp4' },
		},
	}));
	const [output] = await node.execute.call({
		getNode: () => ({ name: 'GOWA', typeVersion }),
		getInputData: () => items,
		getCredentials: async (_name, i) => ({ hostUrl: i === 0 ? host : host + '/other', deviceId }),
		getNodeParameter: (name, i, fallback) => {
			const value = params[i][name] ?? fallback;
			// Expressions produce runtime objects after the saved parameters are loaded.
			return typeof value === 'string' && value.startsWith('=')
				? new Expression('UTC').resolveSimpleParameterValue(value, {}) : value;
		},
		continueOnFail: () => false,
		helpers: {
			assertBinaryData: (i, key) => items[i].binary[key],
			getBinaryDataBuffer: async (i, key) => Buffer.from(key + '-' + i),
			requestWithAuthentication: async (credential, options, _extra, i) => {
				assert.equal(credential, 'goWhatsappApi');
				assert.ok(Number.isInteger(i));
				return send(options, i);
			},
		},
	});
	return output;
}

test('Blast operations are visible and executable only on version 2', async () => {
	const operations = ['previewBlast', 'createBlast', 'getBlast', 'listBlasts', 'listBlastRecipients',
		'pauseBlast', 'resumeBlast', 'cancelBlast'];
	for (const typeVersion of [1, 2]) {
		const field = node.description.properties.find((p) => p.name === 'operation' &&
			NodeHelpers.displayParameter({ resource: 'send' }, p, { typeVersion }, node.description));
		for (const operation of operations) {
			assert.equal(field.options.some((option) => option.value === operation), typeVersion === 2, operation);
		}
	}
	assert.equal(resolve(create, 1).blastSenderRef, undefined);
	assert.equal(resolve({ ...preview, blastCsvOnly: true }).blastName, undefined);
	assert.equal(resolve({ ...create, blastCsvOnly: true }).blastName, create.blastName);
	await assert.rejects(run([create], assert.fail, { typeVersion: 1 }), /version 2/i);
});

test('CSV-only preview sends just the file and passes the binary through to the next step', async () => {
	const [item] = await run([{ ...preview, blastCsvOnly: true }], (request) => {
		assert.equal(request.url, base + '/preview');
		assert.equal(request.method, 'POST');
		assert.deepEqual(Object.keys(request.formData), ['recipients_csv']);
		assert.equal(request.formData.recipients_csv.options.contentType, 'text/csv');
		assert.deepEqual(request.formData.recipients_csv.value, Buffer.from('data-0'));
		return JSON.stringify(envelope({ variables: ['phone', 'name'] }));
	});
	assert.deepEqual(item.json.results.variables, ['phone', 'name']);
	assert.equal(item.binary.data.fileName, 'recipients.csv');
});

test('full preview verifies the selected sender and rejects a changed pairing', async () => {
	const calls = [];
	const send = (request) => {
		calls.push(request.url);
		if (request.method === 'GET') return envelope({ id: 'desk +1', sender_ref: 'sender-a' });
		assert.equal(request.formData.template, preview.blastTemplate);
		assert.equal(request.formData.sender_ref, undefined);
		assert.equal(request.headers['Idempotency-Key'], undefined);
		return envelope({ valid: 1, invalid: 0, sender_ref: 'sender-a' });
	};
	const [item] = await run([preview], send);
	assert.deepEqual(calls, [host + '/devices/desk%20%2B1', base + '/preview']);
	assert.equal(item.json.results.sender_ref, 'sender-a');
	await assert.rejects(run([preview], (request) => request.method === 'GET'
		? send(request) : envelope({ sender_ref: 'sender-b' })), /sender|account/i);
});

test('create sends the confirmed reference, retry key and exactly one scheduled video', async () => {
	const params = { ...create, blastMessageType: 'video', blastScheduledAt: '2030-01-01T00:00:00Z', blastTimezone: 'Asia/Jakarta' };
	const calls = [];
	const [item] = await run([params], (request) => {
		calls.push(request);
		return JSON.stringify(envelope({ id: 'new', status: 'queued' }));
	});
	assert.equal(calls.length, 1);
	const [{ method, url, headers, formData }] = calls;
	assert.deepEqual([method, url], ['POST', base]);
	assert.equal(headers['X-Device-Id'], 'desk%20%2B1');
	assert.equal(headers['Idempotency-Key'], create.idempotencyKey);
	assert.deepEqual([formData.sender_ref, formData.message_type, formData.interval_seconds],
		[create.blastSenderRef, 'video', '2']);
	assert.deepEqual([formData.scheduled_at, formData.timezone], [params.blastScheduledAt, params.blastTimezone]);
	assert.equal(formData.video.options.contentType, 'video/mp4');
	assert.deepEqual(formData.video.value, Buffer.from('media-0'));
	assert.deepEqual(formData.recipients_csv.value, Buffer.from('data-0'));
	assert.equal(item.json.results.id, 'new');
});

test('scheduled previews and creates serialize date expressions and preserve RFC3339 text', async () => {
	const timestamp = '2030-01-01T09:00:00+07:00';
	const fields = [
		[timestamp, timestamp],
		[`={{ DateTime.fromISO("${timestamp}", { setZone: true }) }}`, '2030-01-01T09:00:00.000+07:00'],
		[`={{ new Date("${timestamp}") }}`, '2030-01-01T02:00:00.000Z'],
	];
	for (const operation of [preview, create]) {
		const actual = [];
		await run(fields.map(([blastScheduledAt]) => ({
			...operation, blastScheduledAt, blastMessageType: 'video', blastTimezone: 'Asia/Jakarta',
		})), (request) => {
			if (request.formData) actual.push(request.formData.scheduled_at);
			return envelope({ sender_ref: 'sender-a' });
		});
		assert.deepEqual(actual, fields.map(([, expected]) => expected));
	}
});

test('create refuses missing consent, sender, key or explicit device before queuing', async () => {
	let calls = 0;
	const send = () => { calls++; };
	for (const [override, reason] of [
		[{ blastConsent: false }, /consent|recipient/i],
		[{ blastSenderRef: '' }, /sender|preview/i],
		[{ idempotencyKey: '' }, /idempotency/i],
		[{ idempotencyKey: 'bad\nkey' }, /printable ASCII/i],
	]) {
		await assert.rejects(run([{ ...create, ...override }], send), reason);
	}
	await assert.rejects(run([create], send, { deviceId: '' }), /device/i);
	assert.equal(calls, 0);
});

test('detail and control calls use the Blast ID and the selected device for each item', async () => {
	const inputs = ['getBlast', 'pauseBlast', 'resumeBlast', 'cancelBlast'].map((operation, i) =>
		({ operation, blastId: 'a/b', deviceIdOverride: i ? 'slot+' + i : '' }));
	const calls = [];
	await run(inputs, (request, i) => {
		calls.push([request.method, request.url, request.headers['X-Device-Id'], i]);
		return envelope({ id: 'a/b' });
	});
	assert.deepEqual(calls, ['', '/pause', '/resume', '/cancel'].map((suffix, i) => [
		i ? 'POST' : 'GET', (i ? host + '/other/send/blasts' : base) + '/a%2Fb' + suffix,
		i ? 'slot%2B' + i : 'desk%20%2B1', i,
	]));
});

test('both Blast lists keep status, offset, and item scope across pages', async () => {
	for (const [operation, key, status, suffix] of [
		['listBlasts', 'blastStatus', 'paused', ''],
		['listBlastRecipients', 'blastRecipientStatus', 'unknown', '/abc/recipients'],
	]) {
		assert.equal(resolve({ operation }).blastPageSize, 25);
		const calls = [];
		const [item] = await run([{ operation, [key]: status, blastId: 'abc', pageOffset: 4, blastPageSize: 1000, returnAll: true }], (request) => {
			assert.equal(request.method, 'GET');
			assert.equal(request.url, base + suffix);
			assert.equal(request.headers['X-Device-Id'], 'desk%20%2B1');
			const { offset, limit } = request.qs;
			calls.push([offset, limit, request.qs.status]);
			return envelope({ data: [{ offset }], pagination: { offset, limit, total: 6 } });
		});
		assert.deepEqual(calls, [[4, 1000, status], [5, 1000, status]]);
		assert.deepEqual(item.json.results, { data: [{ offset: 4 }, { offset: 5 }] });
	}
});

test('switching between Blast and scheduled lists preserves separate page size limits', () => {
	const blasts = resolve({ operation: 'listBlasts', blastPageSize: 1000 });
	const schedules = resolve({ ...blasts, operation: 'listScheduledSends' });
	assert.equal(schedules.pageSize, 25);
	assert.equal(schedules.blastPageSize, undefined);
	const recipients = resolve({ ...schedules, operation: 'listBlastRecipients', pageSize: 100 });
	assert.equal(recipients.blastPageSize, 25);
	assert.equal(recipients.pageSize, undefined);
});

test('Blast conflicts keep multipart and credential details out of errors', async () => {
	const send = () => {
		throw Object.assign(new Error('private-csv'), { statusCode: 409, error: { message: 'private-key' } });
	};
	await assert.rejects(run([create], send), (error) => {
		assert.match(error.message, /HTTP 409/);
		assert.doesNotMatch(error.message, /private-csv|private-key/);
		return true;
	});
});
