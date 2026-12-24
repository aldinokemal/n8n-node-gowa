import { INodeProperties, IRequestOptions, NodeOperationError } from 'n8n-workflow';
import { getDeviceIdHeader } from './app.operations';
import { operationOptions, operationProperties } from './properties';
import { OperationExecutor } from './types';
import { getBaseUrl, getOperationCredentials, requestOperation } from './versioned-list';

const mediaOperations = ['controlCallMedia', 'downloadCallRecording'];

const operations: INodeProperties[] = [1, 2].map((version) => ({
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['call'], '@version': [version] } },
	options: operationOptions({
		answerCall: ['Answer Call', 'Answer a ringing voice call', 'Answer a voice call. Use the browser dashboard for video offers.'],
		controlCallMedia: ['Control Call Media', 'Play audio or control a recording'],
		downloadCallRecording: ['Download Call Recording', 'Download a completed stereo WAV'],
		getCallStatus: ['Get Call Status', 'Get the current or last ended voice or video call'],
		hangupCall: ['Hang Up', 'End a call or cancel an outgoing call'],
		listCallLogs: ['List Call Logs', 'List recorded incoming calls', 'List incoming calls recorded for the device, newest first'],
		rejectCall: ['Reject Call', 'Reject an incoming call', 'Reject a call that is still ringing'],
		startCall: ['Start Call', 'Start a voice call', 'Start a voice call. Use the browser dashboard for video calls.'],
	}).filter(({ value }) => version === 2 || value === 'rejectCall'),
	default: 'rejectCall',
}));

export const callProperties: INodeProperties[] = [
	...operations,
	...operationProperties('call', ['rejectCall'], {
		callerJid: {
			displayName: 'Caller JID', type: 'string', required: true, default: '',
			description: 'Caller JID from payload.from in the call.offer webhook',
		},
	}),
	...operationProperties('call', ['answerCall', 'hangupCall', 'rejectCall', ...mediaOperations], {
		callId: {
			displayName: 'Call ID', type: 'string', required: true, default: '',
			description: 'Call ID from the webhook or the start or status response for this device',
		},
	}),
	...operationProperties('call', ['listCallLogs'], {
		callChatJid: {
			displayOptions: { show: { '@version': [2] } },
			displayName: 'Chat JID', type: 'string', default: '',
			placeholder: '6289685028129@s.whatsapp.net',
			description: 'Only return calls from this chat. Leave empty to return calls from every chat.',
		},
	}),
	...operationProperties('call', ['startCall'], {
		callTarget: {
			displayOptions: { show: { '@version': [2] } },
			displayName: 'Call Target', type: 'string', required: true, default: '',
			description: 'International phone number with country code, phone JID or LID',
		},
	}),
	...operationProperties('call', ['startCall', 'answerCall'], {
		mediaControl: {
			displayOptions: { show: { '@version': [2] } },
			displayName: 'Enable Media Control', type: 'boolean', default: false,
			description: 'Whether to return a private media token for playback and recording. Protect the workflow execution data.',
		},
	}),
	...operationProperties('call', mediaOperations, {
		mediaToken: {
			displayOptions: { show: { '@version': [2] } },
			displayName: 'Media Token', type: 'string', typeOptions: { password: true },
			required: true, default: '', description: 'Media token from the start or answer response for this call',
		},
	}),
	...operationProperties('call', ['controlCallMedia'], {
		mediaAction: {
			displayOptions: { show: { '@version': [2] } },
			displayName: 'Media Action', type: 'options', default: 'play',
			options: [
				{ name: 'Delete Recording', value: 'discard_recording' },
				{ name: 'Play Audio', value: 'play' },
				{ name: 'Start Recording', value: 'start_recording' },
				{ name: 'Stop Playback', value: 'stop_playback' },
				{ name: 'Stop Recording', value: 'stop_recording' },
			],
		},
		callAudioField: {
			displayName: 'Input Binary Field', type: 'string', required: true, default: 'data',
			description: 'Binary field containing a WAV or MP3 up to 8 MiB and 120 seconds',
			displayOptions: { show: { '@version': [2], mediaAction: ['play'] } },
		},
		recordingConsent: {
			displayName: 'Everyone Agrees to Recording', type: 'boolean', default: false,
			description: 'Whether every participant has consented to recording this call',
			displayOptions: { show: { '@version': [2], mediaAction: ['start_recording'] } },
		},
	}),
];

export const executeCallOperation: OperationExecutor = async function (operation, itemIndex) {
	const v2 = this.getNode().typeVersion >= 2;
	if (!v2 && operation !== 'rejectCall') {
		throw new NodeOperationError(this.getNode(), 'Voice controls require node version 2', { itemIndex });
	}
	const credentials = await getOperationCredentials.call(this, itemIndex);
	const base = getBaseUrl(credentials) + '/call';
	const headers = getDeviceIdHeader(this, itemIndex, credentials);
	const param = (name: string) => this.getNodeParameter(name, itemIndex) as string;
	const requestCall = async (options: IRequestOptions) => {
		const response = await requestOperation.call(this, itemIndex, operation, options);
		if (!v2) return response;
		const data = typeof response === 'string' ? JSON.parse(response) : response;
		// Browser sessions cannot attach from an n8n workflow. Keep their tokens out of execution history.
		if (data?.results) {
			delete data.results.audio_token;
			delete data.results.video_token;
		}
		return data;
	};
	const post = (path: string, body: Record<string, string | boolean>) =>
		requestCall({ method: 'POST', url: base + path, headers, body, json: true });

	if (mediaOperations.includes(operation)) headers['X-Call-Token'] = param('mediaToken');
	switch (operation) {
		case 'rejectCall':
			return post('/reject', { caller_jid: param('callerJid'), call_id: param('callId') });
		case 'startCall':
		case 'answerCall': {
			const grant: Record<string, boolean> = this.getNodeParameter('mediaControl', itemIndex, false) === true ? { media_control: true } : {};
			return operation === 'startCall'
				? post('/start', { target: param('callTarget'), ...grant })
				: post('/answer', { call_id: param('callId'), ...grant });
		}
		case 'hangupCall':
			return post('/hangup', { call_id: param('callId') });
		case 'getCallStatus':
			return requestCall({ method: 'GET', url: base + '/status', headers, json: true });
		case 'listCallLogs': {
			const chat_jid = param('callChatJid');
			return requestCall({ method: 'GET', url: base + '/logs', headers, qs: chat_jid ? { chat_jid } : {}, json: true });
		}
		case 'controlCallMedia': {
			const action = param('mediaAction');
			const call_id = param('callId');
			if (action === 'start_recording') {
				if (this.getNodeParameter('recordingConsent', itemIndex, false) !== true) {
					throw new NodeOperationError(this.getNode(), 'Confirm that every participant agrees to recording', { itemIndex });
				}
				return post('/media', { call_id, action, consent: true });
			}
			if (action !== 'play') return post('/media', { call_id, action });
			const field = param('callAudioField');
			const binary = this.helpers.assertBinaryData(itemIndex, field);
			const value = await this.helpers.getBinaryDataBuffer(itemIndex, field);
			const audio = { value, options: { filename: binary.fileName || 'audio', contentType: binary.mimeType } };
			return requestCall({
				method: 'POST', url: base + '/media', headers, formData: { call_id, action, audio },
			});
		}
		case 'downloadCallRecording': {
			const call_id = param('callId');
			const wav = await requestOperation.call(this, itemIndex, operation, {
				method: 'GET', url: base + '/recording', headers, qs: { call_id }, encoding: null,
			});
			const data = await this.helpers.prepareBinaryData(wav, 'call.wav', 'audio/wav');
			return [{ json: { call_id }, binary: { data }, pairedItem: { item: itemIndex } }];
		}
		default:
			throw new NodeOperationError(this.getNode(), `Unknown call operation: ${operation}`, { itemIndex });
	}
};
