# Account Portal

The member and admin interfaces are authored in React + TypeScript (TSX). The build renders their shells to static HTML; the existing account-scoped browser logic and accessible tab controls run without client-side hydration.

## Development

- Install: `pnpm install`
- Build member/admin pages: `pnpm build`
- Check TSX types: `pnpm typecheck`
- Run API and account-isolation regression tests: `pnpm test`

Edit `src/pages.tsx`, `src/portal.css`, `src/member-runtime.js`, `src/admin-runtime.js` and `src/ui-runtime.js`. The root HTML files are generated and checked in for compatibility. Vercel builds the deployable pages into `public/`; APIs stay under `api/`.

## Account ownership

Authenticated account profiles and balances are read from the canonical account folder. New ledger entries carry `ownerAccountId` and `ownerAccountNumber`. Legacy entries must match their original account number, or an account-specific initialization ID, before they appear in that account's history. Copied or unassigned records are excluded from API results without deleting stored data.

Balance mutations and their ledger entry are written together under the same account folder. Global active-account balances are not read or written by member flows.
