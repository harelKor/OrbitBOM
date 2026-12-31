# Web Push notifications (Harel, 2026-12-21)

Audit 2026-12-20 §1.4: nobody is told anything. Harel chose Web Push (free, no "My work" page).

## What

Standard Web Push (VAPID) through the service worker we already ship (`public/sw.js`). No paid
service: the browser's own push service (Google FCM for Chrome / Android, Apple for an installed
iPhone app, Mozilla for Firefox) delivers it for free. Sent with the `web-push` npm package.

Kinds (`src/config/push.ts`), each a member's own choice in Profile → Notifications:

| Kind | Who can pick it | On by default | Sent when | Tap opens |
| --- | --- | --- | --- | --- |
| `qa` QA waiting | CAD team and admins (`review`) | yes | a part becomes Ready for QA (`applyEachPartChanges`) | the robot's dashboard (QA box) |
| `comments` Comments to approve | mentors (`members.isMentor`) | yes | a CAD comment is set To check (`tickComments`, `setCommentStatus`) | the robot's CAD page (isolated to the system) |
| `arrived` Your system's parts arrived | members with a system (`members.systemId`) | yes | a COTS part of that system goes Arrived / In Stock from the Order List | the system's page |
| `batch` A batch for you | everyone | yes | someone else picks the member for a Shop Fab batch (`createFabBatch`, `updateGroup`, Suggest batches), once per batch and person | that batch in Shop Fab's Work |
| `machines` Parts for your machines | Build Team members with machines | yes | every evening (`/api/cron/evening`, `orbitparts-evening.timer`): parts waiting there with nobody on them | Shop Fab's Work |
| `lends` Lends overdue | everyone | admins | daily keep-alive: a lend (out or in) past its return date with items not back | Lent to teams |
| `join` Join requests | admins | yes | someone new asks to join (`resolveMembership`; name only, never the email) | Members |
| `onshape` Onshape year running low | admins | yes | daily keep-alive: the year's calls pass 75 % and 90 % | Profile (team usage) |

Not someone's own doing: the member who made the change isn't told about it.

## Data (one migration)

- `push_subscriptions`: one row per device (`endpoint` unique, `p256dh`, `auth`, `member_id`,
  `user_agent`, `created_at`, `last_sent_at`). Deleted when the push service answers 404 / 410.
- `push_sent`: what was sent, by key (`qa:<partId>:<n>`, `arrived:<partId>`,
  `check:<commentId>:<doneAt>`, `lend:<lendId>:<returnBy>`, `onshape:<yearStart>:<pct>`) and when.
  A key is claimed atomically (insert … on conflict do update where older than the kind's window …
  returning), so two paths or a quick undo / redo never send the same thing twice. Pruned after 60
  days by the keep-alive.
- `members.push_choices` (jsonb, kind → on / off): only what the member switched themselves; every other
  kind follows the defaults (Harel, 2026-12-31). `push_kinds`, the whole list saved before, is still written
  for an older release and is to be dropped.

## Keys

`PUSH_VAPID_SECRET` on the server (`set-env PUSH_VAPID_SECRET --generate`): the VAPID P-256 private
key is derived from it (sha-256), the public key from that, so one generated env var is all the
server needs and nothing is a GitHub secret. Browsers get the public key from `GET /api/push/key`
(no `NEXT_PUBLIC_`). Without the variable Profile says notifications aren't set up and nothing is
sent. `PUSH_SUBJECT` (optional) is the VAPID contact, default the site's address.

## Flow

- Profile → Notifications: "Turn on for this device" asks the browser's permission, subscribes with
  the public key, `POST /api/push/subscription`. "Turn off" unsubscribes and `DELETE`s. Checkboxes
  for the kinds the member can pick (`setPushKind` action). "Send a test".
- `public/sw.js`: `push` shows the notification (title, body, `tag` so a newer one replaces an
  older one of the same thing, `data.url`); `notificationclick` focuses an open OrbitParts window
  and navigates it, else opens one; `pushsubscriptionchange` re-subscribes and tells the server.
  A visit to `/login` (sign-out, shared shop phones) unsubscribes the device too, as it already
  deletes the saved pages.
- Sending (`src/lib/push/send.ts`): recipients = members whose choices include the kind (and who
  can pick it), minus the one who caused it; every device of theirs; a few at a time; 404 / 410
  deletes the subscription. Always from `afterResponse` or the daily timer, never in the request.
- iPhone: Web Push works only in the installed app (Add to Home Screen, iOS 16.4+); Profile says so.
