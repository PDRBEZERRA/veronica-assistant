const { app, safeStorage } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { setTimeout: wait } = require('node:timers/promises');
const { PLAYLIST_SEARCH_FILTER, extractPlaylistId, findPlaylist } = require('./pear-playlists');

const base = 'http://127.0.0.1:26538';
const songsFilter = 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D';
let busy = false;

async function request(route, method = 'GET', body, token, timeout = 8000) {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + route, {
        method, headers, body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(timeout), redirect: 'error',
    });
    if (!response.ok) {
        const content = await response.text();
        let detail;
        try { detail = JSON.parse(content)?.error; } catch {}
        const error = new Error(detail || 'O Pear respondeu com o código ' + response.status + '.');
        error.status = response.status;
        throw error;
    }
    const content = await response.text();
    return content ? JSON.parse(content) : null;
}

async function openPlayer() {
    try {
        await request('/doc', 'GET', undefined, undefined, 1500);
        return;
    } catch {
        const customExe = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'youtube-music-veronica', 'YouTube Music.exe');
        const standardExe = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'youtube-music', 'YouTube Music.exe');
        let exe = standardExe;
        try { await fs.access(customExe); exe = customExe; } catch {}
        try {
            await fs.access(exe);
            const child = spawn(exe, [], { detached: true, stdio: 'ignore' });
            await new Promise((resolve, reject) => child.once('spawn', resolve).once('error', reject));
            child.unref();
        } catch {
            throw new Error('Abra o Pear Desktop e ative Plugins → API Server na porta 26538.');
        }
        for (let i = 0; i < 18; i++) {
            await wait(500);
            try { await request('/doc', 'GET', undefined, undefined, 1200); return; } catch {}
        }
        throw new Error('O Pear abriu, mas a API local ainda não respondeu na porta 26538.');
    }
}

// A resposta da busca contém listas de faixas, álbuns e menus aninhados.
function* songRows(node) {
    if (!node || typeof node !== 'object') return;
    if (node.musicResponsiveListItemRenderer) {
        yield node.musicResponsiveListItemRenderer;
        return;
    }
    for (const value of Object.values(node)) yield* songRows(value);
}

function words(text) {
    return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
}

const titleParticles = new Set(['de', 'do', 'da', 'dos', 'das']);

function findSong(results, title, artist) {
    const titleWords = words(title);
    const artistWords = words(artist);
    const significant = titleWords.filter(word => !titleParticles.has(word));
    const requiredTitleWords = significant.length ? significant : titleWords;
    let fallback;
    for (const row of songRows(results.contents)) {
        const columns = row.flexColumns?.map(c => c.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []);
        const first = columns?.[0]?.[0];
        const id = first?.navigationEndpoint?.watchEndpoint?.videoId || row.playlistItemData?.videoId;
        if (!id || !first?.text) continue;
        const artists = (columns[1] || []).filter(run =>
            run.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType === 'MUSIC_PAGE_TYPE_ARTIST'
        ).map(run => run.text).join(', ');
        const credits = words(artists);
        const name = words(first.text);
        const terms = artist ? name : [...name, ...credits];
        const artistMatches = artistWords.length === 0 ||
            artistWords.every(word => credits.includes(word)) ||
            credits.join('').includes(artistWords.join(''));
        if (artistMatches &&
            requiredTitleWords.some(word => name.includes(word)) &&
            requiredTitleWords.every(word => terms.includes(word))) {
            const match = { id, title: first.text, artist: artists };
            if (name.join(' ') === titleWords.join(' ')) return match;
            fallback ??= match;
        }
    }
    if (fallback) return fallback;
    throw new Error('Não encontrei essa faixa com esse título e artista no YouTube Music.');
}

async function authorizedRequest(route, method, body, timeout = 12000) {
    const file = path.join(app.getPath('userData'), 'pear-auth.bin');
    let token;
    try { token = safeStorage.decryptString(await fs.readFile(file)); } catch {}
    try {
        return { result: await request(route, method, body, token, timeout), token };
    } catch (err) {
        if (![401, 403].includes(err.status)) throw err;
        const auth = await request('/auth/Veronica', 'POST', undefined, undefined, 60000)
            .catch(() => { throw new Error('Autorize a conexão da Veronica na janela do Pear Desktop.'); });
        token = auth?.accessToken;
        if (!token) throw new Error('O Pear não concedeu acesso à Veronica.');
        const result = await request(route, method, body, token, timeout);
        await fs.writeFile(file, safeStorage.encryptString(token));
        return { result, token };
    }
}

async function searchAuthorized(title, artist) {
    const { result, token } = await authorizedRequest('/api/v1/search', 'POST', {
        query: [title, artist].filter(Boolean).join(' '),
        params: songsFilter,
    });
    return { song: findSong(result, title, artist), token };
}

async function playMusic({ titulo, artista = '' } = {}) {
    const title = typeof titulo === 'string' && titulo.trim();
    if (!title || typeof artista !== 'string') return { error: 'Qual é o nome da música?' };
    if (busy) return { error: 'Já estou atendendo outro pedido de música.' };
    busy = true;
    try {
        await openPlayer();
        const { song, token } = await searchAuthorized(title, artista.trim());
        const current = await request(
            '/api/v1/play-song',
            'POST',
            { videoId: song.id },
            token,
            30000,
        );
        if (current?.videoId !== song.id || current.isPaused !== false)
            throw new Error('O Pear carregou a faixa, mas ainda não confirmou a reprodução.');
        return {
            titulo: current.title || song.title,
            artista: current.artist || song.artist,
            mensagem: 'Tocando ' + (current.title || song.title) + ' — ' +
                (current.artist || song.artist) + '.',
        };
    } catch (err) {
        if (err.status === 404)
            return { error: 'A API aberta não tem suporte para abrir a faixa. Feche o Pear padrão e repita o pedido para iniciar a versão personalizada.' };
        return { error: ['TimeoutError', 'TypeError'].includes(err.name) ? 'O Pear não respondeu. Confira a conexão do player e tente novamente.' : err.message };
    } finally {
        busy = false;
    }
}

async function enableShuffle(token) {
    const route = '/api/v1/shuffle';
    const read = async () => (await request(route, 'GET', undefined, token, 2500))?.state;
    const initial = await read();
    if (initial === true) return true;
    if (initial !== false) return false;
    await request(route, 'POST', undefined, token, 2500);
    for (let attempt = 0; attempt < 6; attempt++) {
        if (await read() === true) return true;
        await wait(150);
    }
    return false;
}

async function playPlaylist({ playlist, aleatorio = false } = {}) {
    const name = typeof playlist === 'string' && playlist.trim();
    if (!name) return { error: 'Diga o nome ou envie o link da playlist.' };
    if (busy) return { error: 'Já estou atendendo outro pedido de música.' };
    busy = true;
    try {
        await openPlayer();
        let playlistId = extractPlaylistId(name);
        let title = playlistId ? '' : name;
        if (/^https?:\/\//i.test(name) && !playlistId)
            throw new Error('Envie um link válido de playlist do YouTube Music.');

        if (!playlistId) {
            const { result: library } = await authorizedRequest('/api/v1/playlists', 'GET', undefined, 40000);
            let match;
            try {
                match = findPlaylist(library, name);
            } catch (error) {
                if (error.code !== 'PLAYLIST_NOT_FOUND') throw error;
                const { result } = await authorizedRequest('/api/v1/search', 'POST', {
                    query: name,
                    params: PLAYLIST_SEARCH_FILTER,
                });
                match = findPlaylist(result, name, { publicSearch: true });
            }
            playlistId = match.id;
            title = match.title;
        }

        const { result, token } = await authorizedRequest(
            '/api/v1/playlist',
            'POST',
            aleatorio === true ? { playlistId, shuffle: true } : { playlistId },
            45000,
        );
        if (result?.playlistId !== playlistId || result?.isPaused !== false)
            throw new Error('O Pear não confirmou a reprodução dessa playlist.');
        if (aleatorio === true && !await enableShuffle(token).catch(() => false)) {
            return { error: 'A playlist começou a tocar, mas o Pear não confirmou o modo aleatório.' };
        }
        const label = title || result.title;
        return {
            playlistId,
            titulo: title || result.title || playlistId,
            mensagem: 'Tocando a playlist ' + (label || 'solicitada') + (aleatorio === true ? ' no modo aleatório.' : '.'),
        };
    } catch (err) {
        if (err.status === 404)
            return { error: 'A API aberta não tem o suporte de playlists da Veronica. Feche o Pear padrão e repita o pedido para iniciar a versão personalizada.' };
        return { error: ['TimeoutError', 'TypeError'].includes(err.name)
            ? 'O Pear não respondeu. Confira o player e tente novamente.'
            : err.message };
    } finally {
        busy = false;
    }
}

module.exports = { playMusic, playPlaylist, openPlayer };
