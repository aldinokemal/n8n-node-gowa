const assert = require('node:assert/strict');
const { test } = require('node:test');
const { NodeHelpers } = require('n8n-workflow');
const { Gowa } = require('../dist/nodes/GOWA/Gowa.node.js');

const node = new Gowa();
const host = 'https://example.test/gowa';
const channel = '993@newsletter';

function resolve(typeVersion, parameters) {
	return NodeHelpers.getNodeParameters(node.description.properties, parameters, true, false,
		{ typeVersion }, node.description);
}

// Use n8n's parameter resolver so the version, visible fields and defaults match a saved workflow.
async function run(typeVersion, inputs, send, continueOnFail = false, credentials = () => ({ hostUrl: host, deviceId: 'credential-device' })) {
	const items = inputs.map((input) => resolve(typeVersion, input));
	const [output] = await node.execute.call({
		getNode: () => ({ name: 'GOWA', typeVersion }),
		getInputData: () => inputs.map(() => ({ json: {} })),
		getCredentials: async (_name, i) => credentials(i),
		getNodeParameter: (key, i, fallback) => {
			if (Object.hasOwn(items[i], key)) return items[i][key];
			if (fallback !== undefined) return fallback;
			assert.fail(`Missing parameter ${key} for ${items[i].operation} on version ${typeVersion}`);
		},
		continueOnFail: () => continueOnFail,
		helpers: { requestWithAuthentication: async (credential, request, _options, i) => {
			assert.equal(credential, 'goWhatsappApi');
			assert.equal(request.method, 'GET');
			assert.equal(request.json, true);
			return send(request, i);
		} },
	});
	return output.map(({ json }) => json);
}

const completeLists = new Set(['getDeviceInfo', 'listDevices', 'getMyGroups', 'getMyNewsletters', 'getMyContacts',
	'getMyDetailedContacts', 'getGroupParticipants', 'getParticipantRequests', 'listNewsletterLiveUpdates', 'listLabels', 'getMyBlocklist']);
const lists = [
	['app', 'getDeviceInfo', '/devices'],
	['device', 'listDevices', '/devices'],
	['user', 'getMyGroups', '/user/my/groups'],
	['user', 'getMyNewsletters', '/user/my/newsletters'],
	['user', 'getMyContacts', '/user/my/contacts'],
	['user', 'getMyDetailedContacts', '/user/my/contacts/detailed'],
	['user', 'getMyBlocklist', '/user/my/blocklist'],
	['call', 'listCallLogs', '/call/logs'],
	['group', 'getGroupParticipants', '/group/participants', { groupId: '123@g.us' }],
	['group', 'getParticipantRequests', '/group/participant-requests', { groupId: '123@g.us' }],
	['chat', 'listChats', '/chats'],
	['chat', 'listLabels', '/labels'],
	['chat', 'getChatMessages', '/chat/123@g.us/messages', { chatJid: '123@g.us' }],
	['send', 'listScheduledSends', '/send/schedules'],
	['newsletter', 'listNewsletterLiveUpdates', '/newsletter/live-updates'],
	['newsletter', 'searchNewsletterDirectory', '/newsletter/directory', { newsletterSearch: 'team' }, 'cursor'],
	['newsletter', 'getNewsletterMessages', '/newsletter/messages', { newsletterId: channel }, 'before'],
	['newsletter', 'getNewsletterMessageUpdates', '/newsletter/message-updates', { newsletterId: channel }, 'after'],
];

const envelope = (results) => ({ code: 'SUCCESS', message: 'OK', results });
const records = Array.from({ length: 51 }, (_, i) => ({ server_id: 10 + 3 * i }));
function offsetPage(rows, { limit, offset }, extra = {}) {
	const end = limit === 0 ? rows.length : offset + limit; // limit 0 returns every remaining row
	return envelope({ ...extra, data: rows.slice(offset, end), pagination: { limit, offset, total: rows.length } });
}

test('complete lists read every item and other lists one page of 25 by default on v2, while v1 has no new controls', async (t) => {
	for (const [resource, operation, path, fields, mode = 'offset'] of lists) {
		await t.test(operation, async () => {
			const params = { resource, operation, ...fields };
			const v2 = resolve(2, params);
			const size = completeLists.has(operation) ? 0 : 25;
			const sizeName = completeLists.has(operation) ? 'completePageSize' : mode === 'cursor' ? 'directoryPageSize' : 'pageSize';
			assert.equal(v2[sizeName], size);
			for (const other of ['pageSize', 'completePageSize', 'directoryPageSize'].filter((name) => name !== sizeName)) {
				assert.equal(v2[other], undefined, `${other} visible for ${operation}`);
			}
			assert.equal(v2.returnAll, false);
			assert.equal(v2.pageOffset, mode === 'offset' ? 0 : undefined);
			const v1 = resolve(1, params);
			for (const key of ['pageSize', 'completePageSize', 'directoryPageSize', 'returnAll', 'pageOffset']) {
				assert.equal(v1[key], undefined);
			}
			for (const key of ['limit', 'offset', 'schedulePageSize', 'scheduleOffset', 'newsletterCount', 'newsletterDirectoryCount']) {
				assert.equal(v2[key], undefined, `Legacy parameter ${key} visible for v2 ${operation}`);
			}
			const pageSizeField = node.description.properties.find((field) =>
				field.name === sizeName && NodeHelpers.displayParameter(params, field, { typeVersion: 2 }, node.description));
			assert.equal(pageSizeField.typeOptions.maxValue, mode === 'cursor' ? 50 : 100);
			let calls = 0;
			let page;
			const output = await run(2, [params], (request) => {
				calls++;
				assert.equal(decodeURIComponent(request.url), host + path);
				if (operation === 'listChats' || operation === 'getChatMessages') {
					assert.equal(request.qs.include_labels, true);
					assert.equal(request.qs.label_id, undefined);
				}
				const data = records.slice(0, 25);
				if (mode === 'offset') {
					assert.deepEqual([request.qs.limit, request.qs.offset], [size, 0]);
					page = offsetPage(records, request.qs);
				} else if (mode === 'cursor') {
					assert.equal(request.qs.limit, 25);
					page = envelope({ data, has_more: true, next_cursor: 'more' });
				} else {
					assert.equal(request.qs.count, 25);
					page = envelope(mode === 'before' ? { data, next_before: 10 } : { data, next_after: data.at(-1).server_id });
				}
				return page;
			});
			assert.equal(calls, 1);
			assert.deepEqual(output, [page]);
		});
	}
});

test('mutations and exports keep their operation-specific parameters', () => {
	for (const params of [
		{ resource: 'group', operation: 'exportGroupParticipants' },
		{ resource: 'newsletter', operation: 'followNewsletter' },
		{ resource: 'send', operation: 'sendText' },
	]) {
		const resolved = resolve(2, params);
		assert.equal(resolved.returnAll, undefined);
		assert.equal(resolved.pageSize, undefined);
		assert.equal(resolved.pageOffset, undefined);
	}
});

test('Get My Groups includes participants only when enabled on v2 and keeps them across pages', async () => {
	const params = { resource: 'user', operation: 'getMyGroups', deviceIdOverride: 'office' };
	assert.equal(resolve(1, params).includeParticipants, undefined);
	const rows = ['1@g.us', '2@g.us'].map(jid => ({ jid, participants: [{ jid: '3@lid' }] }));
	const output = await run(2, [params, { ...params, includeParticipants: true, completePageSize: 1, returnAll: true }], ({ qs, headers }, i) => {
		assert.equal(qs.participants, i === 0 ? undefined : true);
		assert.equal(headers['X-Device-Id'], 'office');
		return offsetPage(i === 0 ? [] : rows, qs);
	});
	assert.deepEqual(output[1].results.data, rows);
});

test('call log pages keep the chat filter', async () => {
	const call = { resource: 'call', operation: 'listCallLogs', returnAll: true };
	const filters = [];
	const send = (request) => {
		filters.push(request.qs.chat_jid);
		return offsetPage(records, request.qs);
	};
	const [output] = await run(2, [{ ...call, callChatJid: '123@g.us' }], send);
	assert.equal(output.results.data.length, records.length);
	assert.deepEqual(filters, Array(3).fill('123@g.us'));
	await run(2, [{ ...call, returnAll: false }], send);
	assert.equal(filters.at(-1), undefined);
});

test('v2 label pages and filtered chats keep the input device and filter on each request', async () => {
	const base = { resource: 'chat', returnAll: true };
	const labels = [{ id: '1' }, { id: '7' }];
	const chats = [{ jid: '123@lid', labels: ['1', '7'] }, { jid: '456@lid', labels: ['7'] }];
	const seen = [];
	const result = await run(2, [
		{ ...base, operation: 'listLabels', completePageSize: 1, deviceIdOverride: 'desk+1' },
		{ ...base, operation: 'listChats', pageSize: 1, labelId: '7', archiveFilter: 'false' },
	], ({ headers, qs, url }, i) => {
		assert.equal(url, host + '/' + i + (i ? '/chats' : '/labels'));
		assert.equal(headers['X-Device-Id'], i ? 'sales%202' : 'desk%2B1');
		assert.equal(qs.label_id, i ? '7' : undefined);
		assert.equal(qs.include_labels, i ? true : undefined);
		assert.equal(qs.archived, i ? 'false' : undefined);
		seen.push([i, qs.offset]);
		return offsetPage(i ? chats : labels, qs);
	}, false, (i) => ({ hostUrl: host + '/' + i, deviceId: 'sales 2' }));
	assert.deepEqual(seen, [[0, 0], [0, 1], [1, 0], [1, 1]]);
	assert.deepEqual(result, [envelope({ data: labels }), envelope({ data: chats })]);
});

test('v2 refuses unfiltered results from a server that ignores the label filter', async () => {
	const input = { resource: 'chat', operation: 'listChats', labelId: '7', pageSize: 1, returnAll: true };
	for (const unrelated of [{ jid: '456@lid' }, { jid: '456@lid', labels: ['17'] }]) {
		const rows = [{ jid: '123@lid', labels: ['7'] }, unrelated];
		const output = await run(2, [input], ({ qs }) => offsetPage(rows, qs), true);
		assert.match(output[0].error, /label filter/);
		assert.equal(output[0].results, undefined);
	}
});

test('a saved v1 groups workflow and its full roster still work on GOWA v9', async () => {
	const saved = JSON.parse('{"typeVersion":1,"parameters":{"resource":"user","operation":"getMyGroups","deviceIdOverride":"office"}}');
	const legacy = envelope({ data: [{ JID: '123@g.us', Participants: [{ JID: '1@s.whatsapp.net' }] }] });
	const output = await run(saved.typeVersion, [saved.parameters], (request) => {
		assert.equal(request.qs?.limit, undefined);
		assert.equal(request.headers['X-Device-Id'], 'office');
		return legacy;
	});
	assert.deepEqual(output, [legacy]);
	await assert.rejects(run(1, [saved.parameters], () => offsetPage(records, { limit: 25, offset: 0 })), /v9|upgrade/i);
});

test('saved v1 paged operations keep their explicit sizes and offsets on v9', async () => {
	const saved = { resource: 'chat', operation: 'listChats', limit: 7, offset: 14, search: 'old', archiveFilter: 'false' };
	const output = await run(1, [{ ...saved, labelId: '7' }], ({ qs }) => {
		assert.deepEqual(qs, { limit: 7, offset: 14, search: 'old', has_media: false, archived: 'false' });
		return offsetPage(records, qs);
	});
	assert.deepEqual(output, [offsetPage(records, { limit: 7, offset: 14 })]);
});

test('all offset pages start at the specified offset and retain filters, scope and result context', async () => {
	const offsets = [];
	const output = await run(2, [{
		resource: 'chat', operation: 'getChatMessages', chatJid: '123@g.us', deviceIdOverride: 'office',
		search: 'invoice', mediaOnly: true, pageOffset: 1, returnAll: true,
	}], (request) => {
		const qs = request.qs;
		assert.equal(qs.limit, 25);
		assert.equal(qs.search, 'invoice');
		assert.equal(qs.media_only, true);
		assert.equal(request.headers['X-Device-Id'], 'office');
		offsets.push(qs.offset);
		return offsetPage(records, qs, { chat_info: { jid: '123@g.us' } });
	});
	assert.deepEqual(offsets, [1, 26]);
	assert.deepEqual(output, [envelope({ data: records.slice(1), chat_info: { jid: '123@g.us' } })]);
});

test('directory reads empty intermediate pages by their opaque cursor, and rejects cycles', async () => {
	const params = { resource: 'newsletter', operation: 'searchNewsletterDirectory', newsletterSearch: 'Team A', returnAll: true };
	const tokens = [' abc+/=& ', 'continue'];
	let hops = 0;
	const output = await run(2, [params], ({ qs }) => {
		assert.equal(qs.search_text, 'Team A');
		assert.equal(qs.cursor, hops ? tokens[hops - 1] : undefined);
		const i = hops++;
		if (i === 2) return envelope({ data: [records[1]], has_more: false });
		return envelope({ data: i === 0 ? [records[0]] : [], has_more: true, next_cursor: tokens[i] });
	});
	assert.deepEqual(output, [envelope({ data: records.slice(0, 2) })]);
	assert.equal(hops, 3);
	let calls = 0;
	await assert.rejects(run(2, [params], () => {
		assert.ok(++calls <= 3, 'must stop on a repeated cursor');
		return envelope({ data: [], has_more: true, next_cursor: tokens[(calls - 1) % 2] });
	}));
	assert.equal(calls, 3);
});

test('history and counter updates traverse sparse IDs through short pages and keep since fixed', async () => {
	for (const forward of [false, true]) {
		const operation = forward ? 'getNewsletterMessageUpdates' : 'getNewsletterMessages';
		const params = { resource: 'newsletter', operation, newsletterId: channel, newsletterBefore: 164,
			newsletterAfter: 9, newsletterSince: 1000, returnAll: true, deviceIdOverride: 'second-slot' };
		let calls = 0;
		const expected = forward ? records : [...records].reverse();
		const output = await run(2, [params], ({ qs, headers }) => {
			assert.equal(qs.newsletter_id, channel);
			assert.equal(qs.count, 25);
			assert.equal(headers['X-Device-Id'], 'second-slot');
			if (forward) assert.equal(qs.since, 1000);
			const boundary = forward ? qs.after : qs.before;
			if (calls === 0) assert.equal(boundary, forward ? 9 : 164);
			// The source may return a short page with a valid continuation.
			const data = expected.filter(({ server_id }) => forward ? server_id > boundary : server_id < boundary).slice(0, 17);
			assert.ok(++calls <= 4, 'continuation must advance');
			if (!data.length) return envelope({ data });
			return envelope({ data, [forward ? 'next_after' : 'next_before']: data.at(-1).server_id });
		});
		assert.equal(calls, 4);
		assert.deepEqual(output, [envelope({ data: expected })]);
	}
});

test('a second-page failure cannot output page one, including when continueOnFail is enabled', async () => {
	const bad = { resource: 'user', operation: 'getMyContacts', deviceIdOverride: 'office', completePageSize: 25, returnAll: true };
	const good = { ...bad, deviceIdOverride: 'other' };
	const seen = [];
	const send = ({ headers, qs }) => {
		const device = headers['X-Device-Id'];
		seen.push([device, qs.offset]);
		if (device === 'office' && qs.offset === 25) throw new Error('fixture 503');
		return offsetPage(device === 'office' ? records : [records[0]], qs);
	};
	await assert.rejects(run(2, [bad], send), /page 2/i);
	assert.deepEqual(seen, [['office', 0], ['office', 25]]);
	seen.length = 0;
	const [failed, succeeded] = await run(2, [bad, good], send, true);
	assert.deepEqual(Object.keys(failed), ['error']);
	assert.match(failed.error, /page 2/i);
	assert.deepEqual(succeeded, envelope({ data: [records[0]] }));
	assert.deepEqual(seen, [['office', 0], ['office', 25], ['other', 0]]);
});

test('an HTTP 200 with a failed API envelope or non-advancing metadata cannot finish a partial list', async () => {
	const params = { resource: 'device', operation: 'listDevices', completePageSize: 25, returnAll: true };
	for (const second of [
		{ code: 'ERROR', message: 'bad response', results: null },
		envelope({ data: [], pagination: { offset: 25, limit: 25, total: 26 } }),
		offsetPage(records, { offset: 0, limit: 25 }),
	]) {
		let calls = 0;
		await assert.rejects(run(2, [params], () => {
			assert.ok(++calls <= 2, 'must reject the invalid second page');
			return calls === 1 ? offsetPage(records, { limit: 25, offset: 0 }) : second;
		}));
		assert.equal(calls, 2);
	}
});

test('each v2 input uses its own credential host and device for every authenticated page', async () => {
	const input = { resource: 'user', operation: 'getMyContacts', completePageSize: 25, returnAll: true };
	const calls = [];
	const credentials = (i) => ({ hostUrl: `https://server-${i}.example`, deviceId: `device-${i}` });
	const output = await run(2, [input, input], (request, i) => {
		assert.equal(request.url, credentials(i).hostUrl + '/user/my/contacts');
		assert.equal(request.headers['X-Device-Id'], credentials(i).deviceId);
		calls.push([i, request.qs.offset]);
		return offsetPage(records.slice(0, 26), request.qs);
	}, false, credentials);
	assert.equal(output.length, 2);
	assert.deepEqual(calls, [[0, 0], [0, 25], [1, 0], [1, 25]]);
});

test('v1 Get Device Info keeps the v9 session list and does not request pages', async () => {
	const response = envelope([{ device: '62811', name: 'office' }]);
	const output = await run(1, [{ resource: 'app', operation: 'getDeviceInfo' }], (request) => {
		assert.equal(request.url, host + '/app/devices');
		assert.deepEqual(request.qs, {});
		return response;
	});
	assert.deepEqual(output, [response]);
});

test('v2 app lifecycle operations use the device routes, while v1 keeps the v9 app routes', async () => {
	const calls = [];
	const execute = (typeVersion, params, credentials = { hostUrl: host, deviceId: 'office/b' }) => {
		const item = resolve(typeVersion, params);
		return node.execute.call({
			getNode: () => ({ name: 'GOWA', typeVersion }),
			getInputData: () => [{ json: {} }],
			getCredentials: async () => credentials,
			getNodeParameter: (key, _i, fallback) => (Object.hasOwn(item, key) ? item[key] : fallback),
			continueOnFail: () => false,
			helpers: { requestWithAuthentication: async (_credential, request) => {
				calls.push([request.method, decodeURIComponent(request.url), request.qs?.phone, request.body?.phone]);
				return envelope({});
			} },
		});
	};
	for (const [operation, method, path, extra] of [
		['login', 'GET', 'login'],
		['loginWithCode', 'POST', 'login/code', { phone: '62811' }],
		['logout', 'POST', 'logout'],
		['reconnect', 'POST', 'reconnect'],
		['getStatus', 'GET', 'status'],
	]) {
		calls.length = 0;
		await execute(2, { resource: 'app', operation, ...extra });
		assert.deepEqual(calls, [[method, `${host}/devices/office/b/${path}`, undefined, extra?.phone]]);
		calls.length = 0;
		await execute(1, { resource: 'app', operation, ...extra });
		assert.equal(calls[0][0], 'GET');
		assert.match(calls[0][1], new RegExp(`${host}/app/`));
		assert.deepEqual(calls[0].slice(2), [extra?.phone, undefined]);
	}
	await assert.rejects(execute(2, { resource: 'app', operation: 'logout' }, { hostUrl: host }), /Device ID/);
});

test('a failed v2 list request keeps GOWA\'s reason', async () => {
	const params = { resource: 'group', operation: 'getGroupParticipants', groupId: 'missing@g.us' };
	const failure = Object.assign(new Error('400 - {"code":"BAD_REQUEST"}'), {
		statusCode: 400, error: { code: 'BAD_REQUEST', message: 'group not found' },
	});
	await assert.rejects(run(2, [params], () => { throw failure; }), /page 1 \(HTTP 400\): group not found/);
});

test('switching operations never carries a page size into a list with a different range', () => {
	const paged = resolve(2, { resource: 'chat', operation: 'listChats', pageSize: 80 });
	assert.equal(paged.pageSize, 80);
	const complete = resolve(2, { ...paged, resource: 'user', operation: 'getMyContacts' });
	assert.equal(complete.completePageSize, 0);
	const directory = resolve(2, { ...paged, resource: 'newsletter', operation: 'searchNewsletterDirectory', newsletterSearch: 'team' });
	assert.equal(directory.directoryPageSize, 25);
});

test('directory traversal stops after a long run of empty pages', async () => {
	const params = { resource: 'newsletter', operation: 'searchNewsletterDirectory', newsletterSearch: 'team', returnAll: true };
	let calls = 0;
	await assert.rejects(run(2, [params], () => envelope({ data: [], has_more: true, next_cursor: `c${++calls}` })), /empty directory pages/);
	assert.equal(calls, 21);
});
