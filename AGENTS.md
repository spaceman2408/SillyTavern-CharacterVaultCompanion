# CharacterVault Companion — Agent Guide

A SillyTavern UI extension that pairs a SillyTavern profile with CharacterVault so personas, character cards and lorebooks move both ways without files. This repo is the SillyTavern half. The Vault half lives in the CharacterVault repo (`src/services/companion/`, `public/companion-relay.html`, `src/pages/CompanionPage.tsx`); its `src/services/companion/AGENTS.md` documents that side and the shared protocol.

This is not `SillyTavern-CharacterVaultExport` (the older clipboard-export extension). Keep the two separate: different names, settings key, element ids and storage keys.

## Repository rules

- Track only what SillyTavern loads plus repo basics. `.gitignore` is a whitelist: add a `!/file` line for every new file that must ship. Test files, `package.json` and `node_modules` stay local and untracked.
- No build step and no runtime dependencies: plain ES modules loaded by SillyTavern. Import SillyTavern internals by absolute path (`/scripts/...`, `/lib.js`) and prefer `SillyTavern.getContext()`.
- Prefix DOM ids and classes with `cvc_` / `cvc-`. Extension settings live under `extension_settings.CharacterVaultCompanion`.
- Bump `manifest.json` `version` for releases. The Vault refuses versions below its `MIN_COMPANION_VERSION`; raise that in CharacterVault when a protocol change makes older extensions incompatible.

## Layout

| File | Role |
|------|------|
| `manifest.json` | Extension metadata; `version` is sent to the Vault in the handshake. |
| `index.js` | Settings panel (Vault URL, connect/disconnect, fast transfers), "Send to CharacterVault" in the character Export menu, Persona Management and World Info. |
| `connection.js` | `installCompanion()`: pairing, the relay iframe, resume, Web Lock, message routing, `sendCard`, `sendPersona`, `sendLorebook`. Returns `{disconnect, sendCard, sendPersona, sendLorebook, reconnectTime, connected, pairedUrl}`. |
| `room.js` | Encrypted relay channel for a Vault on another site. Converted from CharacterVault's `src/services/companion/room.ts`; change that first. |
| `transfers.js` | `createTransfers()`: the request methods the Vault can call, approvals, persona and World Info read/write, interrupted-update backups. |
| `card.js` | `prepareCard()`: card data, live World Info rebuilt into `character_book`, avatar with card metadata stripped. |
| `styles.css` | Settings panel styles. |

## How it works with CharacterVault

1. Connect opens `<vault>/#/companion?origin=…&session=…` and frames `<vault>/companion-relay.html`. The user approves in the Vault.
2. The relay bridges this page's `MessagePort` to a `BroadcastChannel` in the Vault origin. That only works when both apps use the same scheme and hostname (ports may differ; `localhost` ≠ `127.0.0.1`). Otherwise the invitation carries a secret `key` and both sides use the encrypted relay at `<vault>/companion-room/` (`room.js`).
3. `ready` carries `profile` (`<origin>/<user handle>`), `version`, `resume` and the fast-transfer setting. The pairing `{resume, profile, url}` is saved in `localStorage` `cv.companion.pair` and resumes on the next load with no timeout.
4. One SillyTavern tab acts at a time (Web Lock `cv.companion.pair`); others show "Open in another SillyTavern tab."

Requests from the Vault arrive as `{id, method, payload, fastTransfers}`; answer `{id, result}` or `{id, error}`:

| Method | Does |
|--------|------|
| `personas.list` | Returns all personas with thumbnails and metadata. |
| `personas.get` | `{key}` → one full persona, after an approved `personas.list`. |
| `personas.save` | Creates a persona, or updates the linked one when `key` + `digest` are given. Rejects stale digests. |
| `character.get` | Returns the open character as a card package. |
| `character.add` | Imports a Vault card as a new SillyTavern character. |
| `lorebooks.list` | Returns `{names}` of the World Info files. |
| `lorebooks.get` | `{names}` → `{items: [{name, data}], warnings}`, `data` as SillyTavern stores it. |
| `lorebooks.save` | `{name, data, clash?}` → `{name}`. When the name is taken and `clash` is missing, writes nothing and returns `{exists}`; `clash` is `replace` or `copy`. |

Pushed to the Vault: `{type:'card', id, payload}` from Send to CharacterVault; the Vault replies `{type:'card-result', id, name|error}`. `{type:'persona', id, payload:{persona, replace}}` (persona shaped like a `personas.list` item) gets `{type:'card-result', id, status|error}` with status `added`, `updated`, `unchanged` or `conflict`; on `conflict` the Vault wrote nothing, so ask before resending with `replace: true`. `{type:'lorebook', id, payload:{name, data, clash?}}` works the same, resent with `clash` `replace` or `copy`. Lifecycle: `pause` when this page hides, `disconnect` (with optional `reason`) forgets the pairing on both sides, `preferences` when the fast-transfer toggle changes.

## Rules

- Every write to SillyTavern goes through `approve()`: a confirmation popup unless fast transfers are on in both apps for this origin. Re-check the user session (`verifyAccount`) before writing.
- Treat Vault payloads as untrusted: validate filenames, image types and sizes, and field types in `transfers.js`.
- Before overwriting a persona, keep the interrupted-update backup so a failed write can be restored.
- Never overwrite a World Info file without `clash: 'replace'`. Save through SillyTavern's `saveWorldInfo` so its cache and editor stay current, then read the file back: it does not report failed writes.
- Cards sent to the Vault must stay SillyTavern V2 (`chara_card_v2`) compatible.
- Never disconnect a saved pairing on page hide; only an explicit disconnect or a refused version forgets it.

## Testing

- Local unit tests (untracked): `npm install`, then `npm test` for `transfers.test.js`.
- Live: copy the shipped files into an isolated SillyTavern install, serve the Vault on the same hostname (direct) or another one (relay), and use test data only. Never test against a user's real SillyTavern data or clear its storage.
