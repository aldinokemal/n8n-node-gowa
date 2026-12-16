import {
	IExecuteFunctions,
	IHttpRequestMethods,
	INodeProperties,
	NodeOperationError,
} from 'n8n-workflow';
import { OperationExecutor, RequestOptions } from './types';
import { getOperationCredentials, requestOperation } from './versioned-list';
import { operationProperties, versionedOperations } from './properties';
import { getDeviceIdHeader } from './app.operations';

export const groupOperations = versionedOperations(
	'group',
	'createGroup',
	[
		{
			name: 'Add Participant',
			value: 'addParticipant',
			description: 'Add participant to group',
			action: 'Add participant to group',
		},
		{
			name: 'Approve Participant Request',
			value: 'approveParticipantRequest',
			description: 'Approve participant request to join group',
			action: 'Approve participant request to join group',
		},
		{
			name: 'Create Group',
			value: 'createGroup',
			description: 'Create a new group',
			action: 'Create a new group',
		},
		{
			name: 'Demote Participant',
			value: 'demoteParticipant',
			description: 'Demote participant from admin',
			action: 'Demote participant from admin',
		},
		{
			name: 'Export Group Participants',
			value: 'exportGroupParticipants',
			description: 'Export group participants as CSV',
			action: 'Export group participants as CSV',
		},
		{
			name: 'Get Group Info',
			value: 'getGroupInfo',
			description: 'Get information about a group',
			action: 'Get group info',
		},
		{
			name: 'Get Group Info From Link',
			value: 'getGroupInfoFromLink',
			description: 'Get group information from invitation link',
			action: 'Get group info from link',
		},
		{
			name: 'Get Group Invite Link',
			value: 'getGroupInviteLink',
			description: 'Get or reset group invite link',
			action: 'Get or reset group invite link',
		},
		{
			name: 'Get Group Participants',
			value: 'getGroupParticipants',
			description: 'Get list of participants in a group',
			action: 'Get list of participants in a group',
		},
		{
			name: 'Get Participant Requests',
			value: 'getParticipantRequests',
			description: 'Get list of participant requests to join group',
			action: 'Get list of participant requests to join group',
		},
		{
			name: 'Join Group With Link',
			value: 'joinGroupWithLink',
			description: 'Join group using invite link',
			action: 'Join group using invite link',
		},
		{
			name: 'Leave Group',
			value: 'leaveGroup',
			description: 'Leave a group',
			action: 'Leave a group',
		},
		{
			name: 'Promote Participant',
			value: 'promoteParticipant',
			description: 'Promote participant to admin',
			action: 'Promote participant to admin',
		},
		{
			name: 'Reject Participant Request',
			value: 'rejectParticipantRequest',
			description: 'Reject participant request to join group',
			action: 'Reject participant request to join group',
		},
		{
			name: 'Remove Participant',
			value: 'removeParticipant',
			description: 'Remove participant from group',
			action: 'Remove participant from group',
		},
		{
			name: 'Set Group Announce Mode',
			value: 'setGroupAnnounce',
			description: 'Enable/disable announce mode so only admins can send messages',
			action: 'Set group announce mode',
		},
		{
			name: 'Set Group Join Approval',
			value: 'setGroupJoinApproval',
			action: 'Set group join approval',
		},
		{
			name: 'Set Group Locked Status',
			value: 'setGroupLocked',
			description: 'Lock/unlock group so only admins can modify group info',
			action: 'Set group locked status',
		},
		{
			name: 'Set Group Member Add Mode',
			value: 'setGroupMemberAddMode',
			action: 'Choose who can add group members',
		},
		{
			name: 'Set Group Name',
			value: 'setGroupName',
			action: 'Set group name',
		},
		{
			name: 'Set Group Photo',
			value: 'setGroupPhoto',
			description: 'Set or remove group photo',
			action: 'Set group photo',
		},
		{
			name: 'Set Group Topic',
			value: 'setGroupTopic',
			description: 'Set or remove group topic/description',
			action: 'Set group topic',
		},
	],
);

export const groupProperties: INodeProperties[] = [
	...operationProperties('group', ['setGroupMemberAddMode'], {
		memberAddMode: {
			displayName: 'Who Can Add Members', type: 'options', default: 'admin_add',
			displayOptions: { show: { '@version': [2] } },
			options: [{ name: 'Admins Only', value: 'admin_add' }, { name: 'All Members', value: 'all_member_add' }],
		},
	}),
	...operationProperties('group', ['setGroupJoinApproval'], {
		joinApproval: {
			displayName: 'Require Join Approval', type: 'boolean', default: true,
			displayOptions: { show: { '@version': [2] } },
			description: 'Whether an admin must approve new members',
		},
	}),
	{
		displayName: 'Group Title',
		name: 'groupTitle',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['group'],
				operation: ['createGroup'],
			},
		},
		default: '',
		description: 'Title for the new group',
	},
	{
		displayName: 'Group Name',
		name: 'groupName',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['group'],
				operation: ['setGroupName'],
			},
		},
		default: '',
		description: 'New name for the group',
	},
	{
		displayName: 'Participants',
		name: 'groupParticipants',
		type: 'string',
		displayOptions: {
			show: {
				resource: ['group'],
				operation: ['createGroup'],
			},
		},
		default: '',
		placeholder: '628123,628456',
		description: 'Comma-separated phone numbers of participants to add to the new group',
	},
	{
		displayName: 'Group ID',
		name: 'groupId',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['group'],
				operation: ['addParticipant', 'removeParticipant', 'promoteParticipant', 'demoteParticipant', 'leaveGroup', 'getGroupInfo', 'getGroupParticipants', 'getGroupInviteLink', 'exportGroupParticipants', 'getParticipantRequests', 'approveParticipantRequest', 'rejectParticipantRequest', 'setGroupName', 'setGroupLocked', 'setGroupAnnounce', 'setGroupJoinApproval', 'setGroupMemberAddMode', 'setGroupTopic', 'setGroupPhoto'],
			},
		},
		default: '',
		description: 'ID of the group',
	},
	{
		displayName: 'Participant Phone',
		name: 'participantPhone',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['group'],
				operation: ['addParticipant', 'removeParticipant', 'promoteParticipant', 'demoteParticipant'],
			},
		},
		default: '',
		description: 'Comma-separated phone numbers of the participant(s)',
	},
	{
		displayName: 'Participants',
		name: 'participants',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['group'],
				operation: ['approveParticipantRequest', 'rejectParticipantRequest'],
			},
		},
		default: '',
		placeholder: '6281234567890,6281234567891',
		description: 'Comma-separated WhatsApp IDs of participants to approve/reject',
	},
	{
		displayName: 'Group Link',
		name: 'groupLink',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['group'],
				operation: ['joinGroupWithLink', 'getGroupInfoFromLink'],
			},
		},
		default: '',
		placeholder: 'https://chat.whatsapp.com/whatsappKeyJoinGroup',
		description: 'WhatsApp group invite link',
	},

	{
		displayName: 'Locked',
		name: 'locked',
		type: 'boolean',
		required: true,
		displayOptions: {
			show: {
				resource: ['group'],
				operation: ['setGroupLocked'],
			},
		},
		default: true,
		description: 'Whether to lock the group (true) or unlock it (false)',
	},
	{
		displayName: 'Announce Mode',
		name: 'announce',
		type: 'boolean',
		required: true,
		displayOptions: {
			show: {
				resource: ['group'],
				operation: ['setGroupAnnounce'],
			},
		},
		default: true,
		description: 'Whether to enable announce mode (true) or disable it (false)',
	},
	{
		displayName: 'Topic',
		name: 'topic',
		type: 'string',
		displayOptions: {
			show: {
				resource: ['group'],
				operation: ['setGroupTopic'],
			},
		},
		default: '',
		description: 'The group topic/description. Leave empty to remove the topic.',
	},
	{
		displayName: 'Reset Invite Link',
		name: 'resetInviteLink',
		type: 'boolean',
		displayOptions: {
			show: {
				resource: ['group'],
				operation: ['getGroupInviteLink'],
			},
		},
		default: false,
		description: 'Whether to reset and generate a new invite link',
	},
	{
		displayName: 'Photo File Property',
		name: 'groupPhotoFile',
		type: 'string',
		displayOptions: {
			show: {
				resource: ['group'],
				operation: ['setGroupPhoto'],
			},
		},
		default: 'data',
		description: 'Name of the binary property containing the photo file. Leave empty to remove the group photo.',
	},
];



export const executeGroupOperation: OperationExecutor = async function (
	this: IExecuteFunctions,
	operation: string,
	itemIndex: number,
): Promise<any> {
	const credentials = await getOperationCredentials.call(this, itemIndex);
	const baseUrl = credentials.hostUrl as string || 'http://localhost:3000';
	const deviceIdHeader = getDeviceIdHeader(this, itemIndex, credentials);

	const requestOptions: RequestOptions = {
		method: 'POST' as IHttpRequestMethods,
		url: '',
		body: {} as any,
	};

	switch (operation) {
		case 'createGroup':
			const groupTitle = this.getNodeParameter('groupTitle', itemIndex) as string;
			const groupParticipants = this.getNodeParameter('groupParticipants', itemIndex, '') as string;
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/group`;
			requestOptions.body.title = groupTitle;
			if (groupParticipants) {
				requestOptions.body.participants = groupParticipants.split(',').map(p => p.trim());
			}
			break;

		case 'addParticipant':
			const addGroupId = this.getNodeParameter('groupId', itemIndex) as string;
			const addParticipantPhone = this.getNodeParameter('participantPhone', itemIndex) as string;
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/group/participants`;
			requestOptions.body.group_id = addGroupId;
			requestOptions.body.participants = addParticipantPhone.split(',').map(p => p.trim());
			break;

		case 'removeParticipant':
			const removeGroupId = this.getNodeParameter('groupId', itemIndex) as string;
			const removeParticipantPhone = this.getNodeParameter('participantPhone', itemIndex) as string;
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/group/participants/remove`;
			requestOptions.body.group_id = removeGroupId;
			requestOptions.body.participants = removeParticipantPhone.split(',').map(p => p.trim());
			break;

		case 'promoteParticipant':
			const promoteGroupId = this.getNodeParameter('groupId', itemIndex) as string;
			const promoteParticipantPhone = this.getNodeParameter('participantPhone', itemIndex) as string;
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/group/participants/promote`;
			requestOptions.body.group_id = promoteGroupId;
			requestOptions.body.participants = promoteParticipantPhone.split(',').map(p => p.trim());
			break;

		case 'demoteParticipant':
			const demoteGroupId = this.getNodeParameter('groupId', itemIndex) as string;
			const demoteParticipantPhone = this.getNodeParameter('participantPhone', itemIndex) as string;
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/group/participants/demote`;
			requestOptions.body.group_id = demoteGroupId;
			requestOptions.body.participants = demoteParticipantPhone.split(',').map(p => p.trim());
			break;

		case 'leaveGroup':
			const leaveGroupId = this.getNodeParameter('groupId', itemIndex) as string;
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/group/leave`;
			requestOptions.body.group_id = leaveGroupId;
			break;

		case 'joinGroupWithLink':
			const groupLink = this.getNodeParameter('groupLink', itemIndex) as string;
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/group/join-with-link`;
			requestOptions.body.link = groupLink;
			break;

		case 'getGroupInfo':
			const infoGroupId = this.getNodeParameter('groupId', itemIndex) as string;
			requestOptions.method = 'GET' as IHttpRequestMethods;
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/group/info?group_id=${encodeURIComponent(infoGroupId)}`;
			delete requestOptions.body;
			break;

		case 'getGroupInfoFromLink':
			const infoGroupLink = this.getNodeParameter('groupLink', itemIndex) as string;
			requestOptions.method = 'GET' as IHttpRequestMethods;
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/group/info-from-link?link=${encodeURIComponent(infoGroupLink)}`;
			delete requestOptions.body;
			break;

		case 'getGroupParticipants':
		case 'getParticipantRequests': {
			const groupId = this.getNodeParameter('groupId', itemIndex) as string;
			const path = operation === 'getGroupParticipants' ? '/group/participants' : '/group/participant-requests';
			requestOptions.method = 'GET';
			requestOptions.url = baseUrl.replace(/\/$/, '') + path;
			if (this.getNode().typeVersion === 1) {
				requestOptions.url += `?group_id=${encodeURIComponent(groupId)}`;
			} else {
				requestOptions.qs = { group_id: groupId };
			}
			delete requestOptions.body;
			break;
		}

		case 'getGroupInviteLink':
			const inviteLinkGroupId = this.getNodeParameter('groupId', itemIndex) as string;
			const resetInviteLink = this.getNodeParameter('resetInviteLink', itemIndex, false) as boolean;
			requestOptions.method = 'GET' as IHttpRequestMethods;
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/group/invite-link?group_id=${encodeURIComponent(inviteLinkGroupId)}&reset=${resetInviteLink}`;
			delete requestOptions.body;
			break;

		case 'exportGroupParticipants':
			const exportGroupId = this.getNodeParameter('groupId', itemIndex) as string;
			requestOptions.method = 'GET' as IHttpRequestMethods;
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/group/participants/export?group_id=${encodeURIComponent(exportGroupId)}`;
			delete requestOptions.body;
			break;

		case 'approveParticipantRequest':
			const approveGroupId = this.getNodeParameter('groupId', itemIndex) as string;
			const approveParticipants = this.getNodeParameter('participants', itemIndex) as string;
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/group/participant-requests/approve`;
			requestOptions.body.group_id = approveGroupId;
			requestOptions.body.participants = approveParticipants.split(',').map(p => p.trim());
			break;

		case 'rejectParticipantRequest':
			const rejectGroupId = this.getNodeParameter('groupId', itemIndex) as string;
			const rejectParticipants = this.getNodeParameter('participants', itemIndex) as string;
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/group/participant-requests/reject`;
			requestOptions.body.group_id = rejectGroupId;
			requestOptions.body.participants = rejectParticipants.split(',').map(p => p.trim());
			break;

		case 'setGroupName':
			const nameGroupId = this.getNodeParameter('groupId', itemIndex) as string;
			const newGroupName = this.getNodeParameter('groupName', itemIndex) as string;
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/group/name`;
			requestOptions.body.group_id = nameGroupId;
			requestOptions.body.name = newGroupName;
			break;

		case 'setGroupLocked':
			const lockedGroupId = this.getNodeParameter('groupId', itemIndex) as string;
			const locked = this.getNodeParameter('locked', itemIndex) as boolean;
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/group/locked`;
			requestOptions.body.group_id = lockedGroupId;
			requestOptions.body.locked = locked;
			break;

		case 'setGroupJoinApproval':
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/group/join-approval`;
			requestOptions.body.group_id = this.getNodeParameter('groupId', itemIndex);
			requestOptions.body.join_approval = this.getNodeParameter('joinApproval', itemIndex);
			break;

		case 'setGroupMemberAddMode':
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/group/member-add-mode`;
			requestOptions.body.group_id = this.getNodeParameter('groupId', itemIndex);
			requestOptions.body.member_add_mode = this.getNodeParameter('memberAddMode', itemIndex);
			break;

		case 'setGroupAnnounce':
			const announceGroupId = this.getNodeParameter('groupId', itemIndex) as string;
			const announce = this.getNodeParameter('announce', itemIndex) as boolean;
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/group/announce`;
			requestOptions.body.group_id = announceGroupId;
			requestOptions.body.announce = announce;
			break;

		case 'setGroupTopic':
			const topicGroupId = this.getNodeParameter('groupId', itemIndex) as string;
			const topic = this.getNodeParameter('topic', itemIndex, '') as string;
			requestOptions.url = `${baseUrl.replace(/\/$/, '')}/group/topic`;
			requestOptions.body.group_id = topicGroupId;
			requestOptions.body.topic = topic;
			break;

		case 'setGroupPhoto':
			const photoGroupId = this.getNodeParameter('groupId', itemIndex) as string;
			const groupPhotoFile = this.getNodeParameter('groupPhotoFile', itemIndex, '') as string;
			const fullUrl = `${baseUrl.replace(/\/$/, '')}/group/photo`;

			const formData: any = {
				group_id: photoGroupId,
			};

			if (groupPhotoFile) {
				const binaryData = this.helpers.assertBinaryData(itemIndex, groupPhotoFile);
				const fileBuffer = await this.helpers.getBinaryDataBuffer(itemIndex, groupPhotoFile);
				formData.photo = {
					value: fileBuffer,
					options: {
						filename: binaryData.fileName || 'photo.jpg',
						contentType: binaryData.mimeType,
					},
				};
			}

			const photoResponse = await requestOperation.call(this, itemIndex, operation, {
				method: 'POST' as IHttpRequestMethods,
				url: fullUrl,
				headers: deviceIdHeader,
				formData,
			});
			return JSON.parse(photoResponse);

		default:
			throw new NodeOperationError(this.getNode(), `Unknown group operation: ${operation}`);
	}

	return requestOperation.call(this, itemIndex, operation, {
		...requestOptions,
		headers: deviceIdHeader,
		json: true,
	});
};
