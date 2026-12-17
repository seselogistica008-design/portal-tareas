# Special messages — foundation (draft)

Separate from the existing private space. This branch contains the reference schema only; it is not a production migration and does not seed accounts or enable delivery. Do not run the entire schema on a live database.

## Design
- Exactly one configured sender/recipient pair, assigned with a separately reviewed server-side configuration. No identifiers, messages or images in Git. Disabled until configuration and release review.
- Sender creates drafts and publishes immediately or schedules delivery. Store dates as timestamptz; display and convert input explicitly in America/Monterrey. Recipient only sees published messages whose server-side delivery time has arrived.
- Sender may edit/cancel only drafts and future deliveries. Delivered history is retained. Recipient sees a dismissible login modal and history from the modal; no reply interface. Add a recipient-controlled option to disable future popups; dismissal is private, not a sender-visible tracking signal.
- At most six attachments, using unique numbered slots; private bucket, exact image metadata path, MIME and size restrictions. Future server API must inspect file bytes, clean EXIF/location metadata where feasible, reject invalid image contents and prevent direct client writes. Use authenticated download or short-lived signed URLs only; do not cache message bodies, signed URLs or photos in service worker or persistent browser storage.
- Use existing rich-text renderer, visual editor and theme with escaped content. No email, Teams, push or corporate notifications. No personal content in logs. Account switching must clear all private state.

## Pending write API
All writes are server-only in the foundation. Verify session, active account, exact pair and action on each call. Do not trust sender/recipient IDs from client. Draft/upload/finalize/cancel/dismiss must use immutable actor identity, appropriate locks and transaction-safe transitions. Publish only after all attachment objects are confirmed; no edits to published messages after server delivery time. Handle failed uploads and orphan cleanup without deleting delivered history. Return generic not-found for unauthorized IDs. Add rate limits and recipient opt-out. No use of service-role keys in frontend. Review existing storage policies for broad grants before deployment.

## Acceptance before activation
Manual verification by operator with isolated accounts: sender can create and schedule; recipient cannot see scheduled content or attachments early, cannot create/reply/edit; unrelated authenticated admin and anon cannot read or write even with known IDs; dismissed popup does not erase history; sign-out/account changes clear data; cancel before delivery; six-photo limit under concurrency; mobile, dark mode, keyboard/Escape, reduced motion; recipient can decline future popups. Server-clock scheduling (including timezone conversion), private download, RLS and no public access must be verified before activation. Privileged database/service-role operators may access data; this is not end-to-end encryption.

No operational SQL, actual messages, account IDs, automated tests, or deployment in this branch.

## Implementation update (still draft)
Write RPC and authenticated Storage reservation are now proposed; the UI can create and schedule, edit future text/time, cancel, read paginated history, dismiss a login popup and disable future popups. Photo access uses authenticated downloads and ephemeral object URLs. No production activation. Pending: server-side image signature/metadata review, cleanup of cancelled/orphaned drafts, review of account-deletion foreign-key behavior, verification of all current Storage policies, recipient-controlled popup consent and manual two-account acceptance. Do not apply reference schema wholesale. No read receipts for sender. The two existing private-space accounts are the intended participants; pair must be configured securely outside Git.

## Preflight de integración
Consulta de solo lectura: las políticas actuales de storage.objects están acotadas por bucket. Repetir la comprobación justo antes de la migración. El borrador rechaza un bucket preexistente con configuración inesperada y el cliente bloquea envíos simultáneos del mismo formulario. La función de pendientes comprueba explícitamente publicación y hora de entrega además de RLS. Falta verificar la firma real de los archivos del lado servidor, limpieza de huérfanos y cancelados, pruebas aisladas de dos cuentas y configuración privada de la pareja. No se ha aplicado SQL ni configurado ninguna cuenta. Mantener deshabilitada la pareja hasta completar los controles.
