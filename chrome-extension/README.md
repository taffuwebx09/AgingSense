# AgingSense Chat Sender — separate Chrome extension

Sends the current AgingSense report in two sequential Google Chat posts:
1. **Morning Pendency Report (DD-MM-YY)** with a generated PNG of the Area-wise pivot.
2. The full **Morning Pendency Report (DD-MM-YY).xlsx** attachment (Enriched Projection + Pivot Table).

No MailPilot files are changed. No passwords are stored. The extension uses Google Chat API under the signed-in, authorized Chrome profile. Reports are held in memory and sent directly to Google Chat; only group choice and delivery receipts/attachment references are stored in Chrome local extension storage.

## One-time OAuth setup (company authorization required)

1. Download the repository ZIP, extract it, and open the `chrome-extension` folder.
2. Open `chrome://extensions`, enable Developer mode, and click Load unpacked. Choose `chrome-extension`. Its stable extension ID is `clbcgkgflfeobpkfgekdljcikoocmbpp`.
3. In your company-approved Google Cloud project enable Google Chat API. Configure OAuth consent / Google Auth Platform, including the required scopes. If your Workspace restricts apps, obtain IT/admin approval before proceeding.
4. Create an OAuth client of type **Chrome Extension** using the exact extension ID above. Copy its public OAuth client ID (not a secret).
5. The repository already contains the configured AgingSense OAuth client ID. If setting up a different authorized project, use its Chrome Extension OAuth client ID in `manifest.json`. Do not change the public key or use MailPilot's client ID. Reload the unpacked extension.
6. Supported origins: `https://agingsense.vercel.app` and `http://127.0.0.1:4317` (updated local Windows application). The company Google account should be the intended Chrome profile.

Scopes:
- `https://www.googleapis.com/auth/chat.spaces.readonly` — list accessible groups.
- `https://www.googleapis.com/auth/chat.messages.create` — upload attachments and create messages.

## Daily use (v1.1+)
1. Update the files in the existing unpacked extension folder, reload it at `chrome://extensions`, and refresh AgingSense.
2. Open AgingSense **Settings**, connect the authorized company Google account, and choose the default destination group. It is saved automatically.
3. In **Report Studio**, process the Projection. Click **Send to Google Chat** alongside **Process Projection file**.
4. Check the destination, date, pivot image and attachment preview. Tick the confirmation checkbox and click **Send Report to Google Chat**. Keep the preview open until both messages are confirmed.
5. On a partial failure, retry the identical report and destination. Stored request IDs and receipts prevent re-posting confirmed messages.
6. The extension toolbar still opens the standalone sender as a fallback.

The date defaults to the local current date and can be changed before sending. Google Chat controls the actual visual styling of titles, image display, and file thumbnails. No group messages are read, no automatic background sends are enabled, and no real report is sent during installation. If admin restrictions block OAuth or media upload, request approval instead of bypassing them.

Official documentation:
- https://developer.chrome.com/docs/extensions/reference/manifest/oauth2
- https://developers.google.com/workspace/chat/upload-media-attachments
- https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces.messages/create
