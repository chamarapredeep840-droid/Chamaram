# Security Summary

**Reviewed Files**: 9
**Issues Resolved**: 0

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Secrets & Key Boundaries | `server.ts` | Reads `ADMIN_PASSCODE` and optional `JWT_SECRET` from `process.env` with an ephemeral in-memory `crypto.randomBytes(32)` fallback for JWT signing; no secrets are hardcoded or exposed to the browser. |
| Password Hashing & Timing Safety | `server.ts` | Hashes user and admin passcodes with `bcryptjs` (cost 12) and executes a constant-time dummy hash check on unknown usernames to prevent account enumeration. |
| Device Lock & Access Control | `server.ts` | Binds a single `deviceId` on initial sign-in, blocks mismatched devices with `403 Forbidden`, verifies subscription expiry on login and token issuance, and protects `/api/device/reset` behind admin authentication. |
| Brute-Force & Rate Limiting | `server.ts` | Applies `express-rate-limit` on authentication routes alongside per-username failed-attempt cooldown tracking. |
| Client Session Hygiene | `src/App.tsx` | Keeps auth, tunnel, and admin Bearer JWTs exclusively in React memory (never persisted in `localStorage` or `sessionStorage`), and renders zero raw server config keys in the UI. |
