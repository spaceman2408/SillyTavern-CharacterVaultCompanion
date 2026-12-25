# CharacterVault Companion for SillyTavern

Pairs [SillyTavern](https://github.com/SillyTavern/SillyTavern) with [CharacterVault](https://vault.charactervault.app/) to exchange character cards, personas and lorebooks, without saving files.

**Needs CharacterVault 2.0 or newer.** Until 2.0 is released on `vault.charactervault.app`, set the CharacterVault URL to `https://staging.charactervault.app/`.

## Features

- **Send to CharacterVault** in SillyTavern's character export menu. The card arrives in your Vault as a new character, with its full-size avatar and its linked lorebook as it is now in World Info.
- **Send to CharacterVault** in Persona Management sends the current persona. It is added once, then updated only when it changed. If you also edited it in the Vault, you are asked before those edits are replaced.
- **Send to CharacterVault** in World Info (the paper plane next to Export) sends the open lorebook the same way. If the Vault has its own edits or another lorebook with that name, you choose to replace it or keep both.
- **Export to SillyTavern** in CharacterVault adds a Vault card to SillyTavern as a new character.
- Import SillyTavern personas into CharacterVault, edit them there and send them back.
- Import World Info files into CharacterVault's lorebook library, and export Vault lorebooks to World Info.
- Approve the pairing once. Both apps reconnect on their own when you open them again.

Replaces the clipboard-based [CharacterVault Export](https://github.com/spaceman2408/SillyTavern-CharacterVaultExport) extension. The two can be installed side by side.

## Installation

Open SillyTavern → Extensions → Install Extension, paste `https://github.com/spaceman2408/SillyTavern-CharacterVaultCompanion` and reload SillyTavern.

Requires SillyTavern 1.12.12 or newer. **Export to SillyTavern** for cards needs 1.20.0 or newer. Syncing linked lorebooks needs 1.18.0 or newer; older versions send the lorebook stored in the card.

## Connecting

1. Open Extensions → CharacterVault Companion.
2. Leave CharacterVault URL empty for `vault.charactervault.app`, or enter your own Vault. For a self-hosted Vault that is usually `http://localhost:3000/`, or `http://localhost:8484/` with Docker.
3. Choose **Connect to CharacterVault** and approve in the Vault tab that opens. If it shows a code, check that SillyTavern shows the same one.

The pairing is remembered in this browser. Choose **Disconnect** in either app to forget it. Only one SillyTavern tab talks to the Vault at a time.

SillyTavern itself must be open over HTTPS or on `localhost`/`127.0.0.1`.

**On phones:** works, with limits. Phones put background tabs to sleep, so if a transfer doesn't go through, open the other tab for a moment and try again. For regular use, a computer is more reliable.

When the two apps have different hostnames, transfers pass through a small relay on the Vault's own address. They are encrypted in your browser with a key only your two apps have; the relay cannot read them and does not store them.

## Fast transfers (YOLO)

By default each transfer the Vault asks for needs approval in SillyTavern. Enable fast transfers in both apps only for a Vault you trust: the paired Vault can then read your personas, World Info and the open character, add cards, and add or update personas and World Info without another prompt. Changing the URL turns it off. Account, profile and conflict checks still apply. Send to CharacterVault never needs this approval, since you start it in SillyTavern.

## Personas

A persona sent back from CharacterVault updates the one it came from. If that one changed in SillyTavern in the meantime, nothing is overwritten. New personas without a portrait use the default SillyTavern image. Updating without a portrait keeps the old one. SillyTavern re-encodes uploaded portraits.

If a persona update fails, inspect Persona Management before retrying. **View interrupted updates** lets you download the previous metadata and portrait from this browser for manual recovery. Keep an independent backup.

## Lorebooks

World Info files are matched by name. If a name is already taken, CharacterVault asks whether to replace the file or keep both. Replacing overwrites the entries in SillyTavern, so export a copy first if you may need them.

## Updating

In SillyTavern, open Extensions → Manage extensions, update CharacterVault Companion and reload. If CharacterVault says it needs a newer Companion, this is the fix.

## Development

Clone this repository into a test SillyTavern's `public/scripts/extensions/third-party` folder and reload SillyTavern after each change. The repository tracks only the files SillyTavern loads; `.gitignore` lists them.

The Vault side of the connection lives in [CharacterVault](https://github.com/spaceman2408/CharacterVault). CharacterVault refuses Companion versions older than the minimum it supports, so bump `version` in `manifest.json` with each release.

## License

MIT

## Author

[spaceman2408](https://github.com/spaceman2408)
