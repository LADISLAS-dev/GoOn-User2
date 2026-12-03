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

Each operator must use an individual Firebase account. Both the console and backend currently require Super Admin authorization: a verified `superAdmin` claim or a UID in the backend's `SUPER_ADMIN_UIDS` allowlist. Business team roles in Admin team do not provide restricted access to this entire console.

Only grant access to fully trusted platform administrators. Implement scoped platform roles before onboarding restricted support operators. Test an authorized account and an ordinary account: the ordinary account must be denied by `/admin/access` and protected endpoints. Never share a login.

Rotate previously exposed credentials and coordinate repository-history cleanup before sharing repository access. Do not commit credentials, environment files or migration backups.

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
