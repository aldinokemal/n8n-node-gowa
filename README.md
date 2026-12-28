# n8n-nodes-gowa

[![npm version](https://badge.fury.io/js/%40aldinokemal2104%2Fn8n-nodes-gowa.svg)](https://www.npmjs.com/package/@aldinokemal2104/n8n-nodes-gowa)

![Banner image](https://user-images.githubusercontent.com/10284570/173569848-c624317f-42b1-45a6-ab09-f0ea3c247648.png)

This is an n8n community node for [GOWA (Go WhatsApp Web MultiDevice)](https://github.com/aldinokemal/go-whatsapp-web-multidevice) API integration.

GOWA provides a comprehensive WhatsApp Web API implementation written in Go, supporting multi-device functionality and extensive WhatsApp features.

**Use node version 2 for GOWA v10 and node version 1 for GOWA v9.** Use the 3.x package series for GOWA v8.

Existing version 1 workflows keep their resource and operation IDs. **Label Chat** on version 1 still sends the label name and ID to a custom server. On version 2, use **List Labels** on GOWA v10.7.0 or later to find a label ID for the selected device.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/reference/license/) workflow automation platform.

[Installation](#installation)  
[Operations](#operations)  
[Credentials](#credentials)  
[Usage](#usage)

Package 4.6.0 adds blocklist, message pin, call log and device webhook operations to node version 2. It also fixes **Set Avatar** uploads on both node versions.

## GOWA v10.11.0

With package 4.8.0 and node version 2, workflows that continue on error can check `$json.code` alongside `$json.error`. Use a **Switch** node to handle two failures that occur before GOWA sends a message.

- HTTP 429 `SEND_PACING_LIMITED` means the account has to wait. Set a **Wait** node to `{{ $json.results.retry_after }}` seconds, then retry the original input with the [same idempotency key](#example-retry-sends-safely). The server can limit sends in any 60 seconds as well as per UTC day. Scheduled sends and Blast wait on the server.
- HTTP 503 `RECIPIENT_LOOKUP_FAILED` means GOWA could not finish checking a number. Retry with backoff. Other HTTP 503 or 429 responses may have a different cause. Check the outcome before retrying a send that timed out.

To track archived chats, add `chat.archive` to the existing **Events** list under **Device → Update Device Webhook**. Compare `timestamp` before applying `payload.archived` to a chat. Events can arrive out of order and include changes made through GOWA.

To answer a bot's menu, use an **HTTP Request** node with the experimental `POST /send/interactive-reply` endpoint. The original menu must be stored in the same account and chat. A Device API key needs both `whatsapp:read` and `whatsapp:send`. **Send Interactive Message** creates a new menu.

## GOWA v10.10.0

Use package 4.7.0 or later and node version 2 for [Device API keys](#credentials), [video notes](#send-a-video-note) and the [recording audio indicator](#example-send-chat-presence). Package 4.6.0 uses Basic Auth only. Upgrade the node before enabling a key on a device used by an existing workflow.

## GOWA v10.7.0

Use package 4.5.0 or later and node version 2. Check `GET /app/info` for
`results.labels` and `results.chat_mute` before using the corresponding operations.
If an older server ignores the label filter, the node rejects any result
that contains a chat without the requested label.

- **Chat → List Labels** returns the selected account's labels and built-in lists in `results.data`. WhatsApp may reject label changes on non-Business accounts.
- **Chat → Create Label** takes a name and a color from 0 to 19. Use `{{ $json.results.id }}` as the **Label ID** in a subsequent **Label Chat** step on the same device. Enter a **Chat JID** and switch **Labeled** off to remove the label from just that chat.
- **Chat → List Chats** accepts an optional **Label ID** to filter stored chats. Version 2 requests label IDs on **List Chats** and **Get Chat Messages**. Labeled chats include `labels` in each matching row or in `results.chat_info`. Unlabeled chats omit the field.
- **Chat → Update Label** sends only the fields you add under **Update Fields**. To rename a label without changing its color, add only **Name**. Selecting color 0 sets the first palette color. **Delete Label** removes the label from the entire account.
- **Chat → Mute Chat** silences a chat for 8 hours, 1 week or indefinitely. Switch **Muted** off to restore notifications.

## GOWA v10.6.0

With package 4.4.0 and node version 2, use **Get Call Status** to check
`results.video` before answering. Route a video offer to the dashboard or
use **Reject Call**. **Start Call** and **Answer Call** remain voice-only.
The node keeps browser tokens out of workflow results.

The same version adds four operations for GOWA v10.6.0. To create a channel,
choose **Newsletter → Create Newsletter**, enter a **Newsletter Name** such
as `Store Updates` and optionally add a **Newsletter Description**. WhatsApp
may require the account owner to accept its channel terms in the app first.
Use `{{ $json.results.id }}` as the **Newsletter ID** in a subsequent
**Mute Newsletter** or **Unmute Newsletter** step on the same device.

**User → Remove Avatar** deletes the selected account's profile photo.
Check the **Device ID** for each input item before running this operation.
It takes no phone number or file.

## GOWA v10.5.0

Use package 4.3.0 or later and workflow node version 2 for these operations. The server version and npm package version are independent. Check `GET /app/info` before deploying a workflow on another server.

| Resource and operation | Input | Flag under `results` |
| --- | --- | --- |
| User → Change About | **About**, up to 139 characters | `profile_about` |
| Message → Vote in Poll | **Phone Number or Group ID**, **Message ID** and **Selected Options** | `poll_vote` |
| Chat → Delete Chat | **Chat JID** | `delete_chat` |
| Group → Set Group Member Add Mode | **Group ID** and **Who Can Add Members** | `group_membership_settings` |
| Group → Set Group Join Approval | **Group ID** and **Require Join Approval** | `group_membership_settings` |
| Send → Send Text | Set the phone number to `status@broadcast` to reveal the color and font fields | `status_styling` |
| Send → Send Link | Supply the link and caption. Any nonempty preview field replaces automatic metadata | `custom_link_preview` |

**Device → Get Device Status** also returns `$json.results.is_business` on supporting servers. Treat a missing field as unknown. A false value can mean the account is logged out or the pairing supplied no Business metadata.

**Delete Chat** removes the selected account's conversation and local history. Verify the device and chat on every input item before executing the workflow. Existing v2 workflows should pass the raw device ID, including spaces and plus signs.

## List workflows on GOWA v9 and v10

The node version is saved in the workflow as `typeVersion`. Existing version 1 nodes keep their v9 request parameters, defaults, and output. Newly added version 2 nodes support paginated GOWA v10 lists. Package releases and workflow node versions are independent.

On version 2, lists that GOWA keeps whole (devices, groups, group participants and join requests, contacts, blocklist, labels, followed channels, channel live updates) return every item at the default **Page Size** of **0**. Chats, chat messages, call logs, schedules, Blasts, Blast recipients, and the channel directory and message history fetch one page of **25** by default. Set **Page Size** to 1–100 (1–50 for the newsletter directory and 1–1,000 for Blasts and their recipients). Enable **Ambil Semua Halaman** to collect every remaining page from the configured starting position. Device selection, filters, and credentials apply to every page. The node returns **one GOWA envelope per input item**. Read the rows from `$json.results.data`.

| Operations | Starting position and continuation |
| --- | --- |
| Device info and registry, groups, contacts, detailed contacts, blocklist, call logs, followed newsletters, group members and join requests, labels, chats and chat messages, scheduled sends, Blasts and their recipients, active newsletter subscriptions | **Offset** defaults to 0. The next request skips the number of matching rows already read. |
| Newsletter directory search | Start with an optional cursor. Each subsequent request uses the exact `next_cursor` returned by GOWA while `has_more` is true. |
| Newsletter messages | Start from the latest messages or a **Before** server ID. Follow `next_before` through short pages until an empty page. |
| Newsletter message updates | Set a positive **After** server ID. Follow `next_after` with the same optional **Since** timestamp throughout. |

For example, with 26 registered devices, **Device → List Devices** returns all 26 devices and the server's pagination metadata by default. With **Page Size** 25 it returns the first 25; enabling **Ambil Semua Halaman** then fetches offsets 0 and 25 and returns all 26 in `results.data`. The combined envelope keeps operation-specific fields such as `chat_info`; page-only fields such as `pagination` or `next_cursor` apply only to single-page output. All-pages mode holds rows in memory until the read succeeds. The server reads current data on each request, so changes during traversal can affect the result.

If a later request fails or a continuation repeats, the input item fails. With n8n configured to continue on error, that item returns an error instead of a partial list. Other input items can still complete independently.

### Migrating a saved workflow

1. Keep existing nodes on version 1 while their server runs v9. Before switching the server to v10, test a copy of the workflow with version 2 nodes on the v10 server.
2. Copy any saved legacy limit, count, or offset into **Page Size** and **Offset** as applicable. Jobs that consumed a complete v9 collection keep it with the default **Page Size** 0. For paged lists, enable **Ambil Semua Halaman** to read every page; keep it disabled when the workflow manages continuation itself.
3. Update expressions for the v10 data shape. For example, the registry moves from `$json.results` to `$json.results.data`. **Get My Groups** returns summaries on v10. On servers with [#1052](https://github.com/aldinokemal/go-whatsapp-web-multidevice/pull/1052), enable **Include Participants** to read `$json.results.data[i].participants` for each group. For older servers or display names, use **Get Group Participants** or the CSV export.
4. Verify the row count and downstream fields on a data set with more than 25 entries. A version 1 node expecting a complete v9 collection reports a migration error if it receives a v10 offset page.

## Installation

### Option 1: Install from npm (Recommended)

```bash
npm install @aldinokemal2104/n8n-nodes-gowa
```

### Option 2: Manual Installation

Follow the [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) in the n8n community nodes documentation.

- Open Settings > Community Nodes > Install
- Enter `@aldinokemal2104/n8n-nodes-gowa`
- Click Install

## Operations

This node supports the following operations:

### App Management

On node version 2, login, logout, reconnect, and status calls use `/devices/{device_id}/...`. Set a **Device ID** on the node or the credential for those operations. Both pairing-code operations send the phone number in the JSON body. **Get Device Info** lists the registry through `GET /devices` and needs no device ID. Version 1 retains the v9 `/app/...` routes.

- **Get Connection Status** - Check whether the WhatsApp client is connected and logged in
- **Get Device Info** - List registered devices on v10 or WhatsApp sessions on v9
- **Get Media by Path** - Pass the complete `file_url` or `qr_link` from GOWA, including `device_id` and `sig`, with the same credential that requested it. The URL must point to `/statics/` under your configured Host URL. The node accepts relative `statics/` paths and does not follow redirects. On v2, connect the output to **Send Media → File Upload** using the binary field `data`. File metadata stays in JSON. On v1, the bytes remain in `json.body`. A Device API key needs `whatsapp:read` for media or `whatsapp:session` for a login QR code.
- **Login** - Login to WhatsApp server with QR code
- **Login with Code** - Login with pairing code
- **Logout** - Disconnect the WhatsApp account and keep the device slot for pairing
- **Reconnect** - Reconnect to WhatsApp Web

### Device Management

- **List Devices** - List all registered devices with connection status
- **Add Device** - Create a new device slot for multi-device management
- **Get Device** - Get detailed information about a specific device
- **Remove Device** - Remove a device from the server
- **Login Device** - Initiate QR code login for a specific device
- **Login Device with Code** - Initiate pairing code login for a specific device
- **Logout Device** - Logout a specific device from WhatsApp
- **Reconnect Device** - Reconnect a specific device to WhatsApp
- **Get Device Status** - Check a device's connection. On supporting servers, `results.is_business` is true for a logged-in account with a Business platform or business name. False can also mean the metadata is unavailable.
- **Get Device Proxy / Set Device Proxy / Check Device Proxy** - (Node version 2, GOWA v10) Read, set, or test a device's own proxy. **Add Device** also accepts an optional **Proxy URL** on version 2. An empty **Proxy URL** in **Set Device Proxy** returns the device to the server's `WHATSAPP_PROXY`; in **Check Device Proxy** it tests the device's current proxy. GOWA masks proxy credentials in its responses.
- **Get Device Webhook / Update Device Webhook** - Read or change a device's own webhook on version 2. Only the fields you add under **Update Fields** change. Changing the URL clears the secret and headers unless you add them again. An empty **URL** returns the device to the global webhook. Responses report only whether a secret or headers are set. n8n saves typed values in the workflow and its exports, so supply the secret and credential headers through expressions and protect the execution data.

### Send Messages

- **Send Text** - Send text with optional replies, mentions, disappearing duration, and one-time scheduling. Version 2 also accepts background color, text color and font for `status@broadcast`. Use `#RRGGBB` for colors.
- **List/Get/Pause/Resume/Cancel Scheduled Sends** - Manage scheduled messages for the selected device
- **Preview Blast / Create Blast** - Validate a CSV and queue a personalized text, image, video or document for consenting recipients on version 2
- **List Blasts / Get Blast / List Blast Recipients** - Track progress and individual outcomes on version 2
- **Pause Blast / Resume Blast / Cancel Blast** - Control pending recipients on version 2
- **Send Link** - Send a URL and caption. On version 2, setting a preview title, description or thumbnail URL replaces automatic page metadata.
- **Send Media** - Send images, audio, videos or files with an optional caption, or a round video note on node version 2
- **Send Interactive Message** - Send experimental buttons, lists, or carousel cards using GOWA’s interactive message schema
- **Send Sticker** - Send sticker with automatic conversion to WebP format
- **Send Contact** - Send contact information
- **Send Location** - Send location coordinates
- **Send Poll** - Send polls with multiple options. GOWA v10.11.0 also accepts a channel ID ending in `@newsletter`.
- **Send Chat Presence** - Show typing, indicate audio recording on version 2, or clear the indicator
- **Send Presence** - Send presence status (available/unavailable)

On node version 2 with GOWA v10, text, link, media, sticker, contact, location, poll, and interactive sends accept an optional **Idempotency Key**. See [Retry sends safely](#example-retry-sends-safely).

### Message Management

- **Delete Message** - Delete a message
- **Download Media** - Download media content from a message
- **Revoke Message** - Revoke a message for everyone
- **Vote in Poll** - Supply the chat, poll message ID and a JSON array of exact option names on version 2. Send `[]` to withdraw a vote. The account must have the poll and its encryption secret. Voting in channel polls is unsupported.
- **React to Message** - Enter an emoji to react or clear **Emoji** to remove your reaction. On GOWA v10.11.0, use the message ID of one of the latest 100 channel posts.
- **Update Message** - Edit text, including an optional link preview, or update an image or document caption
- **Read Message** - Mark message as read
- **Mark as Played** - Send a played receipt for an incoming voice note or audio message
- **Forward Message** - Forward a stored message by ID to the destination phone number or group. Version 2 supports [Idempotency Key](#example-retry-sends-safely).
- **Star Message** - Star a message
- **Unstar Message** - Unstar a message
- **Pin Message / Unpin Message** - Pin a stored message for everyone in the chat for 24 hours, 7 days or 30 days, or unpin it, on version 2. Group permissions may restrict pinning.

### Group Management

- **Create Group** - Create new WhatsApp groups
- **Add Participant** - Add participants to groups
- **Remove Participant** - Remove participants from groups
- **Promote Participant** - Promote participants to admin
- **Demote Participant** - Demote participants from admin
- **Leave Group** - Leave a group
- **Join Group With Link** - Join group using invite link
- **Get Participant Requests** - Get list of participant requests to join group
- **Approve Participant Request** - Approve participant request to join group
- **Reject Participant Request** - Reject participant request to join group
- **Set Group Name** - Set group name
- **Set Group Photo** - Set or remove group photo
- **Set Group Topic** - Set or remove group topic/description
- **Set Group Locked Status** - Lock/unlock group so only admins can modify group info
- **Set Group Join Approval** - Require admin approval for new members on version 2.
- **Set Group Member Add Mode** - Choose admins only or all members on version 2.
- **Set Group Announce Mode** - Enable/disable announce mode so only admins can send messages
- **Get Group Info** - Get information about a group. GOWA v10 returns snake_case fields (`jid`, `name`, `participant_count`, `admin_count`, `is_locked`, ...) without the member list; use **Get Group Participants** for members
- **Get Group Participants** - Get list of participants in a group
- **Get Group Invite Link** - Get or reset group invite link
- **Export Group Participants** - Export group participants as CSV
- **Get Group Info From Link** - Get group information from an invitation link

### Call Management

- **Reject Call** - Reject a ringing call using the caller JID and call ID from the GOWA `call.offer` webhook
- **List Call Logs** - List incoming calls recorded while the device was connected, newest first, with an optional **Chat JID** filter, on version 2. Outgoing calls and durations are not recorded.

Version 2 adds direct voice controls for GOWA v10.2.0 with
`WHATSAPP_VOIP_ENABLED=true`. The official Docker image includes the voice plugin.

- **Start Call**, **Answer Call**, **Get Call Status** and **Hang Up** use the selected device. Check status before retrying a start to avoid placing a second call.
- Turn on **Enable Media Control** when starting or answering to get `results.media_token`. Pass that value and `results.call_id` to **Control Call Media** on the same device. Treat workflow execution history as sensitive.
- Play a WAV or MP3 from a binary field. Start recording only after everyone agrees. **Download Call Recording** returns the completed WAV in binary field `data`. Download or delete it within ten minutes.
- On servers with experimental video support, check `results.video` from **Get Call Status** before answering. Route video offers to the [browser dashboard](https://docs.gowaoss.dev/examples/voice-calls) or use **Reject Call**. **Hang Up** also works on active video calls. The optional `results.received_video_frames` counts incoming frames at the server.
- **Start Call** and **Answer Call** handle voice only. Live video needs two WebSocket connections in a browser. The node never requests or returns browser audio or video tokens. Playback and recording cover audio only.

### Chat Management

- **List Chats** - List chats with optional archive and label filters
- **Delete Chat** - Remove the conversation from the selected account and its local history on version 2. Other participants keep their copies. This does not delete media files.
- **Archive Chat** - Archive or unarchive a chat
- **Request Chat History** - Ask the paired phone to sync older messages asynchronously. After they arrive, retrieve them with **Get Chat Messages**.
- **Get Chat Messages** - Retrieve messages from a specific chat
- **List Labels / Create Label / Update Label / Delete Label** - Manage account labels on version 2
- **Label Chat** - Apply or remove a label on one chat. Version 1 requires the legacy custom endpoint.
- **Mute Chat** - Mute or unmute chat notifications on version 2
- **Pin Chat** - Pin or unpin a chat in the conversation list
- **Set Disappearing Timer** - Set or disable disappearing messages for a chat

### User Operations

- **Change About** - Update the selected account's profile text on version 2.
- **Change Push Name** - Update the display name shown to others in WhatsApp
- **Get User Info** - Get user profile information
- **Get Avatar** - Get user avatar image
- **Set Avatar** - Set user avatar image
- **Remove Avatar** - Delete the selected account's profile photo on version 2
- **Get Business Profile** - Get business profile information
- **Get Privacy Settings** - Get privacy settings
- **Get My Groups** - List joined groups. Node v2 can include participants without display names. Page size applies to groups.
- **Get My Newsletters** - Get list of newsletters the user follows
- **Get My Contacts** - Get list of user contacts
- **Check Contact** - Check if contact is on WhatsApp
- **Get My Blocklist** - List the selected account's blocked contacts on version 2
- **Block User / Unblock User** - Block or unblock a phone number, phone JID or LID on version 2. After a timeout, check the blocklist before retrying.

### Newsletter Management

- **Create Newsletter** - Create a channel and return its metadata on version 2
- **Follow Newsletter / Unfollow Newsletter** - Manage channel follows
- **Mute Newsletter / Unmute Newsletter** - Turn notifications off or on for a followed or owned channel on version 2
- **Get Newsletter Info** - Look up a channel by ID or invite
- **Search Newsletter Directory** - Search public channels by name
- **Get Newsletter Messages / Get Newsletter Message Updates** - Retrieve recent posts or fetch their reaction and forward counts
- **Download Newsletter Media** - Retrieve the URL and metadata for a media file downloaded by GOWA
- **List Live Subscriptions / Subscribe to Live Updates / Unsubscribe From Live Updates** - Manage live channel updates delivered through GOWA webhooks

## Credentials

Set **Host URL** to your GOWA server, including any base path. Use HTTPS outside local development. Enter the raw **Device ID**, including spaces and plus signs. Version 2 encodes it once for each input item.

- **Basic Auth** is the default for saved credentials. Enter your **Username** and **Password**. The node can override the credential's Device ID for each item. Use Basic Auth for administration, including device registration and webhooks.
- **Device API Key** requires GOWA v10.10.0 or later and node version 2. Create one credential per device. Enter the key starting with `gowa_dev_` and the matching **Device ID**. Leave the node override empty or use that same ID. Store the key only in the credential. Use HTTPS except on loopback. Enter the final Host URL because requests with a device key and video note capability checks do not follow redirects.

An active key replaces Basic Auth for that device's WhatsApp operations. Sending requires `whatsapp:send`. Quoting a stored message or running a full Blast preview also requires `whatsapp:read`.

**Test credential** checks the selected device's status and requires `whatsapp:read` for a Device API key. A send-only key can still send messages even if this optional test returns 403.

## Usage

For local development, run `npm run build` after changing a node or credential,
then `npm run lint`. Run `npm run prepublishOnly` before publishing because it
rebuilds the package and applies the publish-time lint rules.

1. Set up your GOWA API server following the [official documentation](https://github.com/aldinokemal/go-whatsapp-web-multidevice)
2. Configure the GOWA API credentials in n8n
3. Add the GOWA node to your workflow
4. Select the desired resource and operation
5. Configure the required parameters for your operation

### Example: Send Text Message

1. Select **Send** as the resource
2. Select **Send Text** as the operation
3. Enter the phone number (with country code, without +)
4. Enter your message text
5. Execute the node

### Example: Vote in a poll

1. Choose **Message → Vote in Poll** and set **Device ID** to the slot that received or created the poll.
2. From the poll creation webhook, copy `payload.chat_id` into **Phone Number or Group ID** and `payload.poll.poll_id` into **Message ID**.
3. Enter `["Sushi"]` in **Selected Options**. Names must match exactly and the selection must fit the poll's limit. Use `[]` to withdraw a vote.
4. Keep the original poll ID for future changes. The returned `$json.results.message_id` identifies the vote.

If a group switched from phone numbers to LIDs, keep its original group JID. GOWA checks the current group addressing mode. It still needs the original poll and its encryption secret.

### Example: Schedule a Text Message

1. Select **Send → Send Text** and enter the recipient and message
2. Set **Scheduled At** to a future RFC3339 timestamp, such as `2027-01-01T09:00:00+07:00`
3. Set **Schedule Timezone** to an IANA name such as `Asia/Jakarta`
4. Execute the node and use the returned schedule ID to look up, pause, resume, or cancel the send

GOWA v9.10.0 does not deduplicate repeated schedule creation or message forwarding requests. Leave n8n's **Retry On Fail** disabled for these operations. After a timeout, check **List Scheduled Sends** or the destination chat before retrying.

### Example: Preview and Create a Blast

Package 4.2.0 adds [CSV Blast](https://docs.gowaoss.dev/examples/scheduled-sends#gowa-blast) to workflow node version 2 for GOWA v10.3.0. Use administrator Basic Auth to check that `GET /app/info` reports `results.blast_sends: true`. A full preview reads `sender_ref` from `GET /devices/{device_id}` before submitting the CSV, so a Device API key needs both `whatsapp:read` and `whatsapp:send`. **Check CSV Only** needs only `whatsapp:send`. Set an explicit **Device ID** on the node or its credential. Each input item represents one campaign. Supply one binary CSV in the `data` field, for example:

```csv
phone,name
12025550101,Ayu
12025550102,Budi
```

1. Choose **Send → Preview Blast**. Turn on **Check CSV Only** to inspect the columns and format without sending anything. For a full preview, turn it off, enter a name and use a template such as `Hi {{name}}` in fixed-text mode. For image, video or file, supply the shared attachment in the `media` binary field with its correct MIME type. The template becomes an optional caption.
2. Set **Interval (Seconds)** to 2–60. For a scheduled start, set **Scheduled At** and an IANA **Timezone**, such as `Asia/Jakarta`. The full preview checks the selected device's sender reference and passes the input binaries through. Review the sending account, sample messages and counts. Fix invalid rows before creating a campaign.
3. Connect **Send → Create Blast** with the same settings, binary fields and device. Map **Sender Reference** to `{{ $json.results.sender_ref }}` from the full preview. Confirm **Recipients Have Consented** only after verifying that everyone opted in. Set a unique **Idempotency Key** of 1–255 printable ASCII characters and keep it stable on retries. A change of account or a conflicting key can return HTTP 409. Check the original campaign before retrying.
4. Use `results.id` as **Blast ID** in **Get Blast**, **List Blast Recipients**, **Pause Blast**, **Resume Blast** or **Cancel Blast**. A send in progress may finish after cancellation. A recipient marked `sent` has a server acknowledgement. Check delivery separately. GOWA does not automatically retry `unknown` outcomes.

Protect execution data containing recipient details, message content or attachments. The node uses the same REST calls for SQLite and PostgreSQL. Keep database credentials on GOWA.

### Example: Retry Sends Safely

On node version 2 with GOWA v10, set **Idempotency Key** on a send or forward operation. Choose a unique key of 1–255 printable ASCII characters for each intended send and keep it unchanged on retries. Use an order ID from the input data or `{{ $execution.id }}-{{ $runIndex }}-{{ $itemIndex }}`. Include `$runIndex` because each loop iteration starts at item 0. The node sends the key in the `Idempotency-Key` header.

- For immediate sends, GOWA reuses the first successful `message_id` for that WhatsApp account. GOWA caches results for up to 24 hours and can also recover them from chat storage. A retry can still upload media again.
- When **Scheduled At** is set, GOWA returns the existing schedule for the same device slot and key while the schedule record exists. Use a new key to schedule another send, even when only the time changes.

### Example: Send a Selection List

Select **Send Interactive Message**, enter the recipient and body text, and set **Layout** to **Buttons or Selection List**. Enter this JSON in **Items**.

```json
[
  {
    "name": "single_select",
    "params": {
      "title": "Choose an option",
      "sections": [
        {
          "title": "Options",
          "rows": [{ "id": "status", "title": "Order status" }]
        }
      ]
    }
  }
]
```

### Contact Presence Updates

For continuous updates after **Subscribe to Presence**, set `WHATSAPP_PRESENCE_ON_CONNECT=available` and `WHATSAPP_PRESENCE_PULSE_ENABLED=false` on the GOWA server. Keeping the linked device available suppresses push notifications on the phone. [GOWA webhook documentation](https://github.com/aldinokemal/go-whatsapp-web-multidevice/blob/v9.10.0/docs/webhook-payload.md#presence-events)

### Example: Send Media

1. Select **Send** as the resource
2. Select **Send Media** as the operation
3. Enter the phone number (with country code, without +)
4. Choose the media type (Image, Audio, Video, or File)
5. Choose the media source (File Upload or URL - note: Files can only be uploaded)
6. For file uploads: specify the binary property name containing the file
7. For URLs: enter the media URL
8. Optionally add a caption
9. Execute the node

### Send a video note

On node version 2, choose **Send → Send Media → Video** and turn on **Video Note**.
Enter a phone number or a group ID such as `120363025246125486@g.us`.
Choose **File Upload** for binary input or **URL** for a public video URL.
Leave **Caption** empty and **View Once** off. You can still compress the
video and reply to a message. Channels and Status cannot receive notes.

Before posting a note, the node checks `GET /app/info`. With Basic Auth it requires
`results.video_note: true`. A Device API key cannot read this admin endpoint.
GOWA introduced keys and video notes together in v10.10.0, so the node checks for
the authenticated key response (HTTP 403 with `ACCESS_DENIED`). A proxy that
changes this response will block the check. If verification fails, the node
stops before sending the video. Regular videos skip the check.

### Example: Multi-Device Management

1. Select **Device** as the resource
2. Select **Add Device** to create a new device slot
3. Use **Login Device** or **Login Device with Code** to authenticate
4. Use **Get Device Status** to check connection status
5. With Basic Auth, set **Device ID** on the node to override the credential's device per item. With a Device API key, use the device bound to the key.

### Example: Get Business Profile

1. Select **User** as the resource
2. Select **Get Business Profile** as the operation
3. Enter the business phone number (with country code)
4. Execute the node

### Example: Send Chat Presence

1. Select **Send** as the resource
2. Select **Send Chat Presence** as the operation
3. Enter the phone number
4. Choose **Start Typing** or, on node version 2 with GOWA v10.10.0 or later, **Recording Audio**. Choose **Stop** to clear either indicator (**Stop Typing** on version 1).
5. Execute the node

## Resources

- [n8n community nodes documentation](https://docs.n8n.io/integrations/community-nodes/)
- [GOWA GitHub Repository](https://github.com/aldinokemal/go-whatsapp-web-multidevice)
- [GOWA API Documentation](https://github.com/aldinokemal/go-whatsapp-web-multidevice/blob/main/docs/openapi.yaml)
- [npm package](https://www.npmjs.com/package/@aldinokemal2104/n8n-nodes-gowa)

## License

[MIT](LICENSE.md)
