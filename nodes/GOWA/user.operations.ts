import {
	IExecuteFunctions,
	IHttpRequestMethods,
	INodeProperties,
	NodeOperationError,
} from 'n8n-workflow';
import { OperationExecutor, RequestOptions } from './types';
import { getBaseUrl, getOperationCredentials, requestOperation } from './versioned-list';
import { operationOptions, operationProperties, versionedOperations } from './properties';
import { getDeviceIdHeader } from './app.operations';

export const userOperations = versionedOperations(
	'user',
	'getUserInfo',
	operationOptions({
		blockUser: ['Block User', 'Block a user'],
		changeAbout: ['Change About', 'Update the profile About text'],
		changePushName: [
			'Change Push Name',
			'Change push name',
			'Update the display name (push name) shown to others in WhatsApp',
		],
		checkContact: ['Check Contact', 'Check if contact is on whats app', 'Check if contact is on WhatsApp'],
		getAvatar: ['Get Avatar', 'Get user avatar'],
		getBusinessProfile: [
			'Get Business Profile',
			'Get business profile information',
		],
		getMyBlocklist: ['Get My Blocklist', 'Get my blocklist', 'Get the blocklist of the selected account'],
		getMyContacts: ['Get My Contacts', 'Get my contacts', 'Get list of user contacts'],
		getMyDetailedContacts: [
			'Get My Detailed Contacts',
			'Get my detailed contacts',
			'List contacts with separate full, first, push, and business names',
		],
		getMyGroups: ['Get My Groups', 'Get my groups', 'Get list of groups the user is in'],
		getMyNewsletters: [
			'Get My Newsletters',
			'Get my newsletters',
			'Get list of newsletters the user follows',
		],
		getPrivacySettings: ['Get Privacy Settings', 'Get privacy settings', null],
		getUserInfo: ['Get User Info', 'Get user information'],
		removeAvatar: ['Remove Avatar', 'Remove the selected account’s profile photo'],
		setAvatar: ['Set Avatar', 'Set user avatar'],
		subscribePresence: [
			'Subscribe to Presence',
			'Subscribe to contact presence',
			'Receive contact presence updates through GOWA webhooks. For continuous tracking, set WHATSAPP_PRESENCE_ON_CONNECT=available and WHATSAPP_PRESENCE_PULSE_ENABLED=false on the server. Keeping the device available suppresses phone push notifications.',
		],
		unblockUser: ['Unblock User', 'Unblock a user'],
	}),
);

export const userProperties: INodeProperties[] = [
	...operationProperties('user', ['changeAbout'], {
		about: {
			displayName: 'About', type: 'string', required: true, default: '',
			displayOptions: { show: { '@version': [2] } },
			description: 'Profile text for the selected account, up to 139 characters',
		},
	}),
	{
		displayName: 'Include Participants',
		name: 'includeParticipants',
		type: 'boolean',
		displayOptions: { show: { resource: ['user'], operation: ['getMyGroups'], '@version': [2] } },
		default: false,
		description: 'Whether to include members of each returned group without display names. Requires a server that supports participants=true.',
	},
	{
		displayName: 'User Phone',
		name: 'userPhone',
		type: 'string',
		displayOptions: {
			show: {
				resource: ['user'],
				operation: ['getUserInfo', 'getAvatar', 'checkContact', 'getBusinessProfile'],
			},
		},
		default: '',
		description: 'Phone number to get info for (leave empty for own info)',
	},
	{
		displayName: 'Avatar File Property',
		name: 'avatarFile',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['user'],
				operation: ['setAvatar'],
			},
		},
		default: 'data',
		description: 'Name of the binary property containing the avatar image file',
	},
	{
		displayName: 'Push Name',
		name: 'pushName',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['user'],
				operation: ['changePushName'],
			},
		},
		default: '',
		description: 'The new display name to set',
	},
	...operationProperties('user', ['subscribePresence'], {
		presencePhone: {
			displayName: 'Contact Phone or JID',
			type: 'string',
			required: true,
			default: '',
			description: 'Contact to subscribe to for online and offline updates',
		},
	}),
	...operationProperties('user', ['blockUser', 'unblockUser'], {
		blockPhone: {
			displayName: 'Contact Phone or JID',
			type: 'string',
			required: true,
			default: '',
			displayOptions: { show: { '@version': [2] } },
			description: 'International phone number, phone JID or contact LID',
		},
	}),
];

export const executeUserOperation: OperationExecutor = async function (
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
		qs: {} as any,
	};

	switch (operation) {
		case 'getUserInfo':
			const userInfoPhone = this.getNodeParameter('userPhone', itemIndex, '') as string;
			requestOptions.url = `${baseUrl}/user/info`;
			if (userInfoPhone) requestOptions.qs.phone = userInfoPhone;
			break;

		case 'getAvatar':
			const avatarPhone = this.getNodeParameter('userPhone', itemIndex, '') as string;
			requestOptions.url = `${baseUrl}/user/avatar`;
			if (avatarPhone) requestOptions.qs.phone = avatarPhone;
			break;

		case 'removeAvatar':
			requestOptions.method = 'DELETE';
			requestOptions.url = `${baseUrl}/user/avatar`;
			break;

		case 'setAvatar':
			const binaryPropertyName = this.getNodeParameter('avatarFile', itemIndex) as string;
			const binaryData = this.helpers.assertBinaryData(itemIndex, binaryPropertyName);
			const fileBuffer = await this.helpers.getBinaryDataBuffer(itemIndex, binaryPropertyName);
			const formData = {
				avatar: {
					value: fileBuffer,
					options: {
						filename: binaryData.fileName || 'file',
						contentType: binaryData.mimeType,
					},
				},
			};
			const avatarResponse = await requestOperation.call(this, itemIndex, operation, {
				method: 'POST' as IHttpRequestMethods,
				url: `${baseUrl}/user/avatar`,
				headers: deviceIdHeader,
				formData,
				json: true,
			});
			return avatarResponse;

		case 'getPrivacySettings':
			requestOptions.url = `${baseUrl}/user/my/privacy`;
			break;

		case 'checkContact':
			const checkPhone = this.getNodeParameter('userPhone', itemIndex) as string;
			requestOptions.url = `${baseUrl}/user/check`;
			requestOptions.qs.phone = checkPhone;
			break;

		case 'getBusinessProfile':
			const businessPhone = this.getNodeParameter('userPhone', itemIndex) as string;
			requestOptions.url = `${baseUrl}/user/business-profile`;
			requestOptions.qs.phone = businessPhone;
			break;

		case 'changeAbout':
			requestOptions.method = 'POST';
			requestOptions.url = `${baseUrl}/user/about`;
			requestOptions.body = { about: this.getNodeParameter('about', itemIndex) };
			break;

		case 'changePushName':
			const pushName = this.getNodeParameter('pushName', itemIndex) as string;
			const pushNameResponse = await requestOperation.call(this, itemIndex, operation, {
				method: 'POST' as IHttpRequestMethods,
				url: `${baseUrl}/user/pushname`,
				headers: deviceIdHeader,
				body: { push_name: pushName },
				json: true,
			});
			return pushNameResponse;

		case 'getMyGroups':
			requestOptions.url = `${baseUrl}/user/my/groups`;
			if (this.getNode().typeVersion >= 2 && this.getNodeParameter('includeParticipants', itemIndex, false) === true) {
				requestOptions.qs.participants = true;
			}
			break;

		case 'getMyNewsletters':
			requestOptions.url = `${baseUrl}/user/my/newsletters`;
			break;

		case 'getMyContacts':
			requestOptions.url = `${baseUrl}/user/my/contacts`;
			break;

		case 'getMyDetailedContacts':
			requestOptions.url = `${baseUrl}/user/my/contacts/detailed`;
			break;

		case 'getMyBlocklist':
			requestOptions.url = `${baseUrl}/user/my/blocklist`;
			break;

		case 'blockUser':
		case 'unblockUser':
			requestOptions.method = 'POST';
			requestOptions.url = `${baseUrl}/user/${operation === 'blockUser' ? 'block' : 'unblock'}`;
			requestOptions.body = { phone: this.getNodeParameter('blockPhone', itemIndex) };
			break;

		case 'subscribePresence':
			requestOptions.method = 'POST';
			requestOptions.url = `${baseUrl}/user/presence/subscribe`;
			requestOptions.body = { phone: this.getNodeParameter('presencePhone', itemIndex) };
			break;

		default:
			throw new NodeOperationError(this.getNode(), `Unknown user operation: ${operation}`);
	}

	return requestOperation.call(this, itemIndex, operation, {
		...requestOptions,
		headers: deviceIdHeader,
		json: true,
	});
};
