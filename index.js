// CharacterVault Companion for SillyTavern
// Pairs SillyTavern with CharacterVault to exchange character cards, personas and lorebooks, and adds
// "Send to CharacterVault" to the character export menu, Persona Management and World Info.

import { installCompanion } from './connection.js';

const EXTENSION_NAME = 'CharacterVaultCompanion';
const SETTINGS_KEY = 'CharacterVaultCompanion';
const TOAST_TITLE = 'CharacterVault Companion';
const DEFAULT_VAULT_URL = 'https://vault.charactervault.app/';
const EXPORT_FORMAT = 'cvc-send';

/**
 * @returns {{ vaultUrl: string, fastTransfersOrigin?: string }} Settings object
 */
function getSettings() {
    const { extensionSettings } = SillyTavern.getContext();
    const settings = extensionSettings[SETTINGS_KEY] ??= {};
    // Empty means the hosted CharacterVault
    settings.vaultUrl ??= '';
    return settings;
}

/**
 * @returns {string} CharacterVault base URL
 */
function getVaultBaseUrl() {
    return getSettings().vaultUrl || DEFAULT_VAULT_URL;
}

/**
 * @returns {number|string|null} Index of the character open in the editor, or null
 */
function getSelectedCharacterId() {
    const { characterId } = SillyTavern.getContext();
    return characterId === undefined || characterId === null ? null : characterId;
}

let companion;

async function waitForVault(timeout) {
    const end = Date.now() + timeout;
    while (!companion.connected()) {
        if (Date.now() > end) return false;
        await new Promise(resolve => setTimeout(resolve, 250));
    }
    return true;
}

async function openVault() {
    if (companion.connected()) return true;
    const url = companion.pairedUrl();
    if (!url) {
        toastr.warning('Click here to connect to CharacterVault, then send again.', TOAST_TITLE, {
            onclick: () => document.getElementById('cvc_connect')?.click(),
        });
        return false;
    }
    const reconnectTime = companion.reconnectTime();
    if (reconnectTime) {
        const waiting = toastr.info('Reconnecting to CharacterVault…', TOAST_TITLE, { timeOut: 0, extendedTimeOut: 0 });
        const back = await waitForVault(reconnectTime);
        toastr.clear(waiting);
        if (back) return true;
    }
    if (!window.open(url, '_blank')) {
        toastr.warning('Click here to open CharacterVault, then send again.', TOAST_TITLE, {
            onclick: () => window.open(url, '_blank'),
        });
        return false;
    }
    const opening = toastr.info('Opening CharacterVault…', TOAST_TITLE, { timeOut: 0, extendedTimeOut: 0 });
    const ready = await waitForVault(20000);
    toastr.clear(opening);
    if (!ready) toastr.warning('CharacterVault did not connect. Send again once it is open.', TOAST_TITLE);
    return ready;
}

/**
 * @template T
 * @param {() => Promise<T>} send
 * @returns {Promise<T|undefined>} The result, or undefined after a failure the user was told about
 */
async function withSendingToast(send) {
    const sending = toastr.info('Sending to CharacterVault…', TOAST_TITLE, { timeOut: 0, extendedTimeOut: 0 });
    try {
        return await send();
    } catch (error) {
        console.error(`[${EXTENSION_NAME}] Send failed:`, error);
        toastr.error(error.message, TOAST_TITLE);
    } finally {
        toastr.clear(sending);
    }
}

async function sendToCharacterVault() {
    const characterId = getSelectedCharacterId();
    if (characterId === null || !SillyTavern.getContext().characters[characterId]) {
        toastr.warning('Open a character first.', TOAST_TITLE);
        return;
    }
    if (!await openVault()) return;
    const name = await withSendingToast(() => companion.sendCard(characterId));
    if (name) toastr.success(`Added ${name} to CharacterVault.`, TOAST_TITLE);
}

async function sendPersonaToCharacterVault() {
    const { user_avatar: key } = await import('/scripts/personas.js');
    const { powerUserSettings, Popup, POPUP_RESULT } = SillyTavern.getContext();
    const name = powerUserSettings.personas[key];
    if (typeof name !== 'string') {
        toastr.warning('Select a persona first.', TOAST_TITLE);
        return;
    }
    if (!await openVault()) return;
    let status = await withSendingToast(() => companion.sendPersona(key));
    if (status === 'conflict') {
        const answer = await Popup.show.confirm('Replace the persona in CharacterVault?',
            'It was edited there since the last transfer. Those edits will be lost.', { okButton: 'Replace', cancelButton: 'Cancel' });
        if (answer !== POPUP_RESULT.AFFIRMATIVE) return;
        status = await withSendingToast(() => companion.sendPersona(key, true));
    }
    showStatus(status, 'persona');
}

async function sendLorebookToCharacterVault() {
    const { world_names: names } = await import('/scripts/world-info.js');
    const selected = String($('#world_editor_select').val() ?? '');
    const name = selected && names?.[Number(selected)];
    if (!name) {
        toastr.warning('Open a lorebook first.', TOAST_TITLE);
        return;
    }
    if (!await openVault()) return;
    let status = await withSendingToast(() => companion.sendLorebook(name));
    if (status === 'conflict') {
        const { Popup, POPUP_RESULT } = SillyTavern.getContext();
        const answer = await Popup.show.confirm('Replace the lorebook in CharacterVault?',
            'CharacterVault has a different version. Replacing keeps the old one in its history.', {
                okButton: 'Replace', cancelButton: 'Cancel',
                customButtons: [{ text: 'Keep both', result: POPUP_RESULT.CUSTOM1 }],
            });
        const clash = { [POPUP_RESULT.AFFIRMATIVE]: 'replace', [POPUP_RESULT.CUSTOM1]: 'copy' }[answer];
        if (!clash) return;
        status = await withSendingToast(() => companion.sendLorebook(name, clash));
    }
    showStatus(status, 'lorebook');
}

function showStatus(status, item) {
    if (status === 'added') toastr.success(`Added this ${item} to CharacterVault.`, TOAST_TITLE);
    else if (status === 'updated') toastr.success(`Updated this ${item} in CharacterVault.`, TOAST_TITLE);
    else if (status === 'unchanged') toastr.info(`CharacterVault already has this ${item}.`, TOAST_TITLE);
}

/** Ignores clicks while a send is running. */
function onSendClick(button, send) {
    let sending = false;
    button.on('click', async () => {
        if (sending) return;
        sending = true;
        try {
            await send();
        } finally {
            sending = false;
        }
    });
}

function addLorebookButton() {
    if ($('#cvc_send_lorebook').length > 0) return;
    const button = $('<div id="cvc_send_lorebook" class="menu_button fa-solid fa-paper-plane" title="Send to CharacterVault"></div>');
    onSendClick(button, sendLorebookToCharacterVault);
    $('#world_popup_export').after(button);
}

function addPersonaButton() {
    if ($('#cvc_send_persona').length > 0) return;
    const button = $(`
        <div id="cvc_send_persona" class="menu_button menu_button_icon" title="Send the current persona to the paired CharacterVault">
            <i class="fa-solid fa-paper-plane"></i>
            <span>Send to CharacterVault</span>
        </div>`);
    onSendClick(button, sendPersonaToCharacterVault);
    $('#personas_backup').before(button);
}

function addExportOption() {
    const exportPopup = $('#export_format_popup');
    if (exportPopup.find(`[data-format="${EXPORT_FORMAT}"]`).length > 0) return;
    exportPopup.append(`
        <div class="export_format list-group-item" data-format="${EXPORT_FORMAT}" title="Send this character to the paired CharacterVault">Send to CharacterVault</div>`);
}

/**
 * Closes SillyTavern's export menu through its own toggle, so its open/closed flag stays in
 * sync. Hiding the menu directly leaves the flag set, and the next Export click does nothing.
 */
function closeExportMenu() {
    const exportPopup = $('#export_format_popup');
    if (exportPopup.is(':visible')) {
        $('#export_button').trigger('click');
    }
    exportPopup.hide();
}

function interceptExportClicks() {
    // SillyTavern's delegated .export_format handler saves the character before exporting,
    // which can fail with EPERM, and doesn't know this format. Catch the click in the capture
    // phase so its handler never runs for our option.
    const exportPopup = document.getElementById('export_format_popup');
    if (!exportPopup) return;
    if (exportPopup._cvcHandler) {
        exportPopup.removeEventListener('click', exportPopup._cvcHandler, true);
    }
    const handler = function (e) {
        const target = e.target.closest('.export_format');
        if (!target || target.dataset.format !== EXPORT_FORMAT) return;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        closeExportMenu();
        void sendToCharacterVault();
    };
    exportPopup._cvcHandler = handler;
    exportPopup.addEventListener('click', handler, true);
}

/**
 * Validates a user-entered CharacterVault URL
 * @param {string} value
 * @returns {string} Normalized URL, or '' for the default
 * @throws {Error} If the URL isn't a valid http(s) URL
 */
function normalizeVaultUrl(value) {
    const trimmed = value.trim();
    if (!trimmed) return '';

    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new Error('The URL must start with http:// or https://');
    }
    url.hash = '';
    return url.href === DEFAULT_VAULT_URL ? '' : url.href;
}

function injectSettings() {
    if ($('#cvc_settings').length > 0) return;

    const settings = getSettings();

    const settingsHtml = `
        <div id="cvc_settings">
            <div class="inline-drawer">
                <div class="inline-drawer-toggle inline-drawer-header">
                    <b>CharacterVault Companion</b>
                    <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
                </div>
                <div class="inline-drawer-content">
                    <div class="cvc-settings">
                        <section aria-label="CharacterVault connection">
                            <div class="cvc-state" role="status">
                                <i id="cvc_indicator" aria-hidden="true" class="fa-solid fa-circle"></i>
                                <b id="cvc_state">Disconnected</b>
                                <small id="cvc_connection">Connect to exchange character cards, personas and lorebooks.</small>
                            </div>
                            <label for="cvc_vault_url">CharacterVault URL</label>
                            <div class="cvc-settings-url">
                                <input id="cvc_vault_url" class="text_pole" type="url" inputmode="url"
                                    autocomplete="off" spellcheck="false" placeholder="${DEFAULT_VAULT_URL}">
                                <button type="button" id="cvc_vault_url_reset" class="menu_button"
                                    aria-label="Reset CharacterVault URL" title="Reset to ${DEFAULT_VAULT_URL}">
                                    <i class="fa-solid fa-rotate-left" aria-hidden="true"></i>
                                </button>
                            </div>
                            <div class="cvc-actions">
                                <button type="button" class="menu_button menu_button_icon" id="cvc_connect">
                                    <i class="fa-solid fa-link" aria-hidden="true"></i><span>Connect to CharacterVault</span>
                                </button>
                                <a id="cvc_url_link" class="menu_button menu_button_icon" target="_blank" rel="noopener" title="Open Vault without connecting" aria-label="Open Vault without connecting">
                                    <i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i>
                                </a>
                            </div>
                        </section>
                        <section aria-label="Transfer approval">
                            <label class="checkbox_label" for="cvc_fast">
                                <input id="cvc_fast" type="checkbox" aria-describedby="cvc_risk">
                                <b>Fast transfers (YOLO)</b>
                            </label>
                            <small id="cvc_risk">Enable in both apps to let Vault read personas, lorebooks and the open card, add cards, and add or update personas and lorebooks without prompting.</small>
                            <small>Only trust your own Vault at <strong id="cvc_trusted_origin"></strong>.</small>
                        </section>
                        <section aria-label="Persona recovery">
                            <button type="button" class="menu_button menu_button_icon" id="cvc_recover"
                                aria-expanded="false" aria-controls="cvc_recovery">
                                <i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i><span>View interrupted updates</span>
                            </button>
                            <div id="cvc_recovery" role="status" hidden></div>
                        </section>
                    </div>
                </div>
            </div>
        </div>
    `;

    $('#extensions_settings').append(settingsHtml);
    companion = installCompanion(getVaultBaseUrl, getSettings);

    const urlInput = $('#cvc_vault_url');
    const urlLink = $('#cvc_url_link');

    const showUrl = () => {
        urlInput.val(settings.vaultUrl);
        urlLink.attr('href', getVaultBaseUrl());
        const origin = new URL(getVaultBaseUrl()).origin;
        $('#cvc_trusted_origin').text(origin);
        $('#cvc_fast').prop('checked', settings.fastTransfersOrigin === origin);
    };

    const saveUrl = (value) => {
        try {
            const next = normalizeVaultUrl(value);
            if (next !== settings.vaultUrl) {
                companion.disconnect();
                delete settings.fastTransfersOrigin;
                settings.vaultUrl = next;
            }
        } catch (error) {
            toastr.warning(`Invalid CharacterVault URL: ${error.message}`, TOAST_TITLE);
        }
        showUrl();
        SillyTavern.getContext().saveSettingsDebounced();
    };

    showUrl();
    urlInput.on('change', () => saveUrl(String(urlInput.val())));
    $('#cvc_vault_url_reset').on('click', () => saveUrl(''));
}

function init() {
    injectSettings();
    addExportOption();
    interceptExportClicks();
    addPersonaButton();
    addLorebookButton();

    // Re-add our option if something rebuilds the export menu
    const exportPopup = document.getElementById('export_format_popup');
    if (exportPopup) {
        new MutationObserver(addExportOption).observe(exportPopup, { childList: true });
    }

    console.log(`[${EXTENSION_NAME}] Extension loaded`);
}

jQuery(init);
