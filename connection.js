import { prepareCard } from './card.js';
import { openRoom, pairingCode } from './room.js';
import { createTransfers } from './transfers.js';

const version = fetch(new URL('./manifest.json', import.meta.url)).then(response => response.json()).then(manifest => manifest.version);

async function openBackups() {
    const { localforage } = await import('/lib.js');
    return localforage.createInstance({ name: 'CharacterVault_InterruptedUpdates' });
}

async function showBackups(container) {
    const user = await import('/scripts/user.js');
    const prefix = location.origin + '/' + encodeURIComponent(user.getCurrentUserHandle()) + '/';
    const backups = await openBackups();
    const keys = (await backups.keys()).filter(key => key.startsWith(prefix));
    container.textContent = keys.length ? 'Download the originals before retrying. Restore fields and portrait in Persona Management.' : 'No interrupted updates.';
    for (const id of keys) {
        const previous = await backups.getItem(id);
        if (!previous) continue;
        const { key, name, metadata, avatar } = previous;
        const row = document.createElement('div');
        row.className = 'cvc-actions';
        const label = document.createElement('b');
        label.textContent = name + ' (' + key + ')';
        row.append(label);
        function download(blob, label, filename) {
            const button = document.createElement('button');
            button.className = 'menu_button menu_button_icon';
            button.type = 'button';
            button.textContent = label;
            button.onclick = () => {
                const link = document.createElement('a');
                link.download = filename;
                link.href = URL.createObjectURL(blob);
                link.click();
                setTimeout(() => URL.revokeObjectURL(link.href), 30000);
            };
            row.append(button);
        }
        const json = JSON.stringify({ personas: { [key]: name }, persona_descriptions: { [key]: metadata } }, null, 2);
        download(new Blob([json], { type: 'application/json' }), 'Persona JSON', key + '.json');
        if (avatar) download(avatar, 'Portrait', key);
        container.append(row);
    }
}

const SETTLE_MS = 5000;

export function installCompanion(getVaultBaseUrl, getSettings) {
    const button = document.getElementById('cvc_connect');
    const status = document.getElementById('cvc_connection');
    const fast = document.getElementById('cvc_fast');
    const storageKey = 'cv.companion.pair';
    let current;
    let owner = !navigator.locks;
    const allowed = origin => new URL(getVaultBaseUrl()).origin === origin && getSettings().fastTransfersOrigin === origin;

    function showState(title, detail, action, icon) {
        document.getElementById('cvc_state').textContent = title;
        document.getElementById('cvc_indicator').dataset.state = title;
        status.textContent = detail;
        button.querySelector('span').textContent = action;
        button.querySelector('i').className = 'fa-solid fa-' + icon;
    }

    fast.addEventListener('change', () => {
        const settings = getSettings();
        if (fast.checked) settings.fastTransfersOrigin = new URL(getVaultBaseUrl()).origin;
        else delete settings.fastTransfersOrigin;
        SillyTavern.getContext().saveSettingsDebounced();
        if (current?.port) current.port.postMessage({ type: 'preferences', fastTransfers: allowed(current.origin) });
    });

    const recovery = document.getElementById('cvc_recover');
    recovery.addEventListener('click', async () => {
        const container = document.getElementById('cvc_recovery');
        container.hidden = !container.hidden;
        recovery.setAttribute('aria-expanded', String(!container.hidden));
        recovery.querySelector('span').textContent = container.hidden ? 'View interrupted updates' : 'Hide interrupted updates';
        if (container.hidden) return;
        container.textContent = 'Looking for local backups…';
        try {
            await showBackups(container);
        } catch {
            container.textContent = 'Could not open local recovery storage.';
        }
    });

    function disconnect(message = 'Connect to exchange character cards, personas and lorebooks.') {
        try { localStorage.removeItem(storageKey); } catch { /* Storage is optional. */ }
        if (!current) return;
        const { timer, frame, room, port, sending } = current;
        clearTimeout(timer);
        sending?.finish(new Error('Disconnected from CharacterVault.'));
        port?.postMessage({ type: 'disconnect' });
        (room ?? port)?.close();
        if (frame) setTimeout(() => frame.remove(), 100);
        current = null;
        showState('Disconnected', message, 'Connect to CharacterVault', 'link');
    }

    button.addEventListener('click', () => {
        if (current) return disconnect();
        if (!owner) {
            status.textContent = 'Use the SillyTavern tab that opened first.';
            return;
        }
        const url = new URL(getVaultBaseUrl());
        if (!window.isSecureContext || (url.protocol !== 'https:' &&
            !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) {
            status.textContent = 'Connect using HTTPS or localhost on both sites.';
            return;
        }
        const session = crypto.randomUUID();
        const params = new URLSearchParams({ origin: location.origin, session });
        // Browsers keep tabs of different sites apart, so those pair through the encrypted relay.
        const direct = url.hostname === location.hostname && url.protocol === location.protocol;
        const key = direct ? undefined
            : Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
        if (key) params.set('key', key);
        url.hash = '/companion?' + params;
        const popup = window.open(url.href, '_blank');
        if (!popup) {
            status.textContent = 'Allow popups for SillyTavern and try again.';
            return;
        }
        const approve = 'Approve the connection in ' + url.origin + '.';
        showState('Connecting', approve, 'Cancel connection', 'xmark');
        if (!key) return startRelay(url, session);
        startRoom(url, session, key);
        const link = current;
        void pairingCode(key).then(code => {
            if (current === link && !link.port) status.textContent = approve + ' Code: ' + code;
        });
    });

    function pairingTimer(message) {
        return setTimeout(() => disconnect(message), 120000);
    }

    function startRoom(url, session, key, saved) {
        const room = openRoom(getVaultBaseUrl(), key, 'st');
        const timer = saved ? undefined : pairingTimer('Connection timed out. Connect again.');
        const link = current = { session, origin: url.origin, timer, saved, key, room, waitingSince: Date.now() };
        room.onmessage = ({ data }) => {
            if (current !== link || !data) return;
            if (data.type === 'peer') room.postMessage({ type: 'relay-ready', origin: location.origin });
            else if (data.type !== 'cv-connect') link.receive?.(data);
            else if (data.session === session) {
                if (link.port) link.receive?.({ type: 'resume' });
                else void attach(link, room);
            }
        };
    }

    function startRelay(url, session, saved) {
        const params = new URLSearchParams({ origin: location.origin, session });
        const frame = document.createElement('iframe');
        frame.hidden = true;
        frame.title = 'CharacterVault connection';
        frame.src = new URL('companion-relay.html#' + params, url).href;
        const timer = saved ? undefined : pairingTimer('Connection timed out. Connect again.');
        current = { frame, session, origin: url.origin, timer, saved, waitingSince: Date.now() };
        document.body.append(frame);
    }

    window.addEventListener('message', event => {
        const link = current;
        if (!link?.frame || link.port || event.source !== link.frame.contentWindow || event.origin !== link.origin || event.data?.session !== link.session) return;
        if (event.data.type === 'cv-relay') {
            event.source.postMessage({ type: 'cv-relay-init', session: link.session, resume: link.saved?.resume }, link.origin);
            return;
        }
        if (event.data.type === 'cv-connect' && event.ports[0]) void attach(link, event.ports[0]);
    });

    async function attach(link, port) {
        link.port = port;
        clearTimeout(link.timer);
        try {
            const [app, personas, user, world, backups, extensionVersion] = await Promise.all([
                import('/script.js'), import('/scripts/personas.js'), import('/scripts/user.js'), import('/scripts/world-info.js'), openBackups(), version,
            ]);
            if (current !== link) return;
            const transfers = createTransfers({
                app, personas, user, world, backups, origin: link.origin, prepareCard,
                allowFastTransfers: allowed,
                context: () => SillyTavern.getContext(), connected: () => current === link,
            });
            link.transfers = transfers;
            if (link.saved && link.saved.profile !== transfers.profile) {
                return disconnect('Profile changed. Connect again to approve this profile.');
            }
            if (!link.saved) {
                const saved = { resume: link.key ? link.session : crypto.randomUUID(), profile: transfers.profile, url: getVaultBaseUrl(), key: link.key };
                try {
                    localStorage.setItem(storageKey, JSON.stringify(saved));
                    link.saved = saved;
                } catch { /* Keep a one-time connection if storage is blocked. */ }
            }
            function ready() {
                if (location.origin + '/' + encodeURIComponent(user.getCurrentUserHandle()) !== transfers.profile) {
                    return disconnect('Profile changed. Connect again.');
                }
                clearTimeout(link.timer);
                link.vaultOpen = true;
                showState('Connected', link.origin, 'Disconnect', 'link-slash');
                port.postMessage({ type: 'ready', origin: location.origin, profile: transfers.profile,
                    resume: link.saved?.resume, fastTransfers: allowed(link.origin), version: extensionVersion });
            }
            let busy = false;
            link.receive = async data => {
                if (current !== link) return;
                if (data?.type === 'progress') return link.sending?.keepWaiting();
                if (data?.type === 'disconnect') {
                    return disconnect(typeof data.reason === 'string' ? data.reason.slice(0, 200) : undefined);
                }
                if (data?.type === 'resume') return ready();
                if (data?.type === 'card-result') {
                    if (link.sending?.id === data.id) {
                        link.sending.finish(typeof data.error === 'string' ? new Error(data.error) : null, data);
                    }
                    return;
                }
                if (data?.type === 'pause') {
                    link.vaultOpen = false;
                    link.waitingSince = Date.now();
                    link.sending?.finish(new Error('CharacterVault closed. Check your Vault before sending again.'));
                    clearTimeout(link.timer);
                    if (!link.saved) link.timer = setTimeout(() => disconnect('Vault tab closed. Connect again.'), 120000);
                    showState('Connecting', 'Waiting for CharacterVault…', 'Disconnect', 'link-slash');
                    return;
                }
                if (typeof data?.id !== 'string') return;
                const { id, method, payload } = data;
                if (busy) return port.postMessage({ id, error: 'Another transfer is in progress.' });
                busy = true;
                try {
                    const result = await transfers.run(method, payload, data.fastTransfers);
                    if (current === link) port.postMessage({ id, result });
                } catch (error) {
                    port.postMessage({ id, error: error.message });
                } finally {
                    busy = false;
                }
            };
            if (!link.room) port.onmessage = ({ data }) => link.receive(data);
            ready();
        } catch {
            disconnect('Unable to load the SillyTavern companion functions. Check your version.');
        }
    }

    window.addEventListener('pagehide', () => {
        if (current && !current.saved) disconnect();
    });
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && current && !current.vaultOpen) current.waitingSince = Date.now();
    });

    /**
     * @returns {number} How long an open Vault tab may still need to answer, after a phone wakes up or a page reloads.
     * 0 means the Vault is most likely closed.
     */
    function reconnectTime() {
        return current?.saved && !current.vaultOpen ? Math.max(0, current.waitingSince + SETTLE_MS - Date.now()) : 0;
    }

    function restore() {
        owner = true;
        try {
            const saved = JSON.parse(localStorage.getItem(storageKey));
            if (saved?.resume && saved.url === getVaultBaseUrl()) {
                if (saved.key) startRoom(new URL(saved.url), saved.resume, saved.key, saved);
                else startRelay(new URL(saved.url), crypto.randomUUID(), saved);
                showState('Connecting', 'Waiting for CharacterVault…', 'Disconnect', 'link-slash');
            } else showState('Disconnected', 'Connect to exchange character cards, personas and lorebooks.', 'Connect to CharacterVault', 'link');
        } catch { /* Fall back to manual connection. */ }
    }
    if (navigator.locks) {
        showState('Disconnected', 'Open in another SillyTavern tab.', 'Connect to CharacterVault', 'link');
        // Holding the lock for the page's lifetime keeps one tab per profile answering the paired Vault.
        navigator.locks.request(storageKey, () => {
            restore();
            return new Promise(() => {});
        }).catch(restore);
    } else restore();
    async function send(type, prepare) {
        const link = current;
        if (!link?.port || !link.vaultOpen) throw new Error('Open CharacterVault first.');
        if (link.sending) throw new Error('Another transfer is still sending.');
        const id = crypto.randomUUID();
        const result = new Promise((resolve, reject) => {
            const wait = () => setTimeout(() => link.sending?.finish(new Error('CharacterVault did not respond. Check your Vault before sending again.')), 120000);
            let timeout = wait();
            link.sending = {
                id,
                keepWaiting() {
                    clearTimeout(timeout);
                    timeout = wait();
                },
                finish(error, data) {
                    clearTimeout(timeout);
                    link.sending = null;
                    if (error) reject(error);
                    else resolve(data);
                },
            };
        });
        try {
            const payload = await prepare(link);
            if (current !== link || !link.vaultOpen) throw new Error('CharacterVault disconnected. Send again.');
            link.port.postMessage({ type, id, payload });
        } catch (error) {
            link.sending?.finish(error);
        }
        return result;
    }

    async function sendCard(characterId) {
        const { name } = await send('card', () => prepareCard(characterId));
        return typeof name === 'string' && name ? name : 'the character';
    }

    /**
     * @returns {Promise<string>} 'added', 'updated', 'unchanged', or 'conflict' when the Vault copy has its own
     * edits; nothing is written on a conflict until it is sent again with `replace`.
     */
    async function sendPersona(key, replace = false) {
        const { status } = await send('persona', async link => ({ persona: await link.transfers.getPersona(key), replace }));
        return status;
    }

    /**
     * @param {string} name World Info file
     * @param {'replace'|'copy'} [clash] Answer to an earlier 'conflict'
     * @returns {Promise<string>} Same statuses as sendPersona
     */
    async function sendLorebook(name, clash) {
        const { status } = await send('lorebook', async link => ({ ...await link.transfers.getWorld(name), clash }));
        return status;
    }

    return { disconnect, sendCard, sendPersona, sendLorebook, reconnectTime, connected: () => !!current?.port && !!current.vaultOpen, pairedUrl: () => current?.saved?.url };
}
