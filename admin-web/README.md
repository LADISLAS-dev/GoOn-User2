# GoOn Control Room

## Deploy on Render

Use the repository's `render.yaml` with Render **New > Blueprint**, or create a separate **Static Site**:

- Repository: `LADISLAS-dev/GoOn-User2`, branch `main`.
- Root directory: `admin-web`.
- Build command: `npm ci && npm run build`.
- Publish directory: `dist`.
- Node: `22.14.0` or a compatible supported LTS version.

Do not replace the existing `goon-user` backend service. The new site calls `https://goon-user.onrender.com`.

Set public build variables from `.env.example`, using the Firebase Web configuration in Firebase project settings. Never put MongoDB, Cloudinary, Stripe, OpenAI or service-account secrets in `VITE_*`: these variables are visible in browser bundles. Builds reject preview authentication, missing Firebase configuration and non-HTTPS/local backend URLs.

After deploying, add the actual site domain to Firebase **Authentication > Settings > Authorized domains**. Enable Email/Password sign-in if necessary. Rebuild after changing `VITE_*` variables.

## Team access

Each operator must use an individual Firebase account. Global console routes require Super Admin authorization: a verified `superAdmin` claim or a UID in the backend's `SUPER_ADMIN_UIDS` allowlist.

Admin team delegations do not inherit Super Admin access. Active delegates use a separate `/admin/delegated` API surface that returns only assigned, non-archived businesses. Managers can read sales orders for those businesses; Staff cannot. Global users, payments, subscriptions, audit, moderation, communication, and platform settings remain unavailable to delegates. The backend checks the active delegation and company scope on every request; suspending or revoking a delegation removes access without changing the account's unrelated GoOn access.

New Firebase accounts receive a password setup link. Existing Firebase accounts can be assigned without resetting their password. When the email already belongs to a GoOn account, the delegation links directly to that account without calling Firebase Admin. When Firebase Admin is unavailable or not configured for a new email, the backend stores a pending invitation. The invitation binds automatically when the person signs in with that email; the Super Admin can also prepare the Firebase account and generate a secure password link from the account drawer. Super Admins can edit the name, role, and assigned businesses of an existing delegation, filter and search accounts, suspend or reactivate access, and revoke access with confirmation. Test a Super Admin, an active Manager, an active Staff account, a pending invitation, a suspended delegate, a revoked delegate, and an ordinary account. Confirm that requests for unassigned businesses are denied and that the ordinary account is denied by `/admin/access` and protected endpoints. Never share a login.

Rotate previously exposed credentials and coordinate repository-history cleanup before sharing repository access. Do not commit credentials, environment files or migration backups.

## Temporary Pro access

In **Subscriptions**, a Super Admin can choose **Accorder une periode de grace**, enter an existing GoOn account's email, choose Starter/Growth/Business, and grant 1 to 90 days with a required administrative reason. Access starts immediately and expires automatically, without creating a payment or changing Stripe billing or trial history. Already active or trialing account subscriptions cannot be replaced by a grace grant.

The subscription list shows the grace plan and end date. To end it early, enter a reason in the subscription-change reason field and choose **Revoquer la grace**. Grants and revocations are recorded in the platform audit log, and mutations are refused when the initial audit cannot be saved. Beneficiaries sign in normally and reopen the Pro space to refresh their access. Private account suspension/deletion rules and business permissions are not bypassed.

This feature requires deployment of both the admin site and the backend. A native app rebuild is not required for clients that already check `/subscriptions/account/me` before entering Pro.

## Local development

Configure `.env.local` from `.env.example`, then run `npm ci` and `npm run dev`. Preview authentication is only available in development and never grants backend permissions.

## Tooling

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.
