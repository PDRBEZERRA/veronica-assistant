const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { test, beforeEach, afterEach } = require('node:test');
const { extractPlaylistId, findPlaylist, PLAYLIST_SEARCH_FILTER } = require('../electron/pear-playlists');

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'veronica-pear-playlists-'));
const playlistId = 'PLTreino1234';
const token = 'pear-test-token';
const originalFetch = global.fetch;
const originalLoad = Module._load;

fs.writeFileSync(path.join(profile, 'pear-auth.bin'), Buffer.from(token));
Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
        return {
            app: { getPath: () => profile },
            safeStorage: {
                decryptString: value => value.toString(),
                encryptString: value => Buffer.from(value),
            },
        };
    }
    if (request === 'node:timers/promises') {
        return {
            ...originalLoad.call(this, request, parent, isMain),
            setTimeout: async () => {},
        };
    }
    return originalLoad.call(this, request, parent, isMain);
};
const { playMusic, playPlaylist } = require('../electron/pear');
Module._load = originalLoad;

function response(data, status = 200) {
    return new Response(data === '' ? '' : JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

function playlistSearch(title, id = 'VL' + playlistId) {
    return {
        contents: {
            sectionListRenderer: {
                contents: [{
                    musicResponsiveListItemRenderer: {
                        flexColumns: [{
                            musicResponsiveListItemFlexColumnRenderer: {
                                text: { runs: [{
                                    text: title,
                                    navigationEndpoint: {
                                        browseEndpoint: {
                                            browseId: id,
                                            browseEndpointContextSupportedConfigs: {
                                                browseEndpointContextMusicConfig: {
                                                    pageType: 'MUSIC_PAGE_TYPE_PLAYLIST',
                                                },
                                            },
                                        },
                                    },
                                }] },
                            },
                        }],
                    },
                }],
            },
        },
    };
}

function songSearch(title, artist, videoId) {
    return {
        contents: {
            sectionListRenderer: {
                contents: [{
                    musicResponsiveListItemRenderer: {
                        flexColumns: [
                            {
                                musicResponsiveListItemFlexColumnRenderer: {
                                    text: { runs: [{
                                        text: title,
                                        navigationEndpoint: { watchEndpoint: { videoId } },
                                    }] },
                                },
                            },
                            {
                                musicResponsiveListItemFlexColumnRenderer: {
                                    text: { runs: [{
                                        text: artist,
                                        navigationEndpoint: {
                                            browseEndpoint: {
                                                browseEndpointContextSupportedConfigs: {
                                                    browseEndpointContextMusicConfig: {
                                                        pageType: 'MUSIC_PAGE_TYPE_ARTIST',
                                                    },
                                                },
                                            },
                                        },
                                    }] },
                                },
                            },
                        ],
                    },
                }],
            },
        },
    };
}

function mockMusicPlayback(currentSong) {
    global.fetch = async (url, options = {}) => {
        if (url.endsWith('/doc')) return response('');
        if (url.endsWith('/api/v1/search')) {
            assert.deepEqual(JSON.parse(options.body), {
                query: 'Back in Black do ACDC',
                params: 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D',
            });
            return response(songSearch('Back in Black', 'AC/DC', 'song1234567'));
        }
        if (url.endsWith('/api/v1/play-song')) {
            assert.deepEqual(JSON.parse(options.body), { videoId: 'song1234567' });
            return currentSong.isPaused === false
                ? response(currentSong)
                : response({ error: 'O Pear abriu a faixa, mas ainda não confirmou a reprodução.' }, 502);
        }
        throw new Error('Unexpected Pear request: ' + url);
    };
}

beforeEach(() => {
    global.fetch = async (url, options = {}) => {
        if (url.endsWith('/doc')) return response('');
        if (url.endsWith('/api/v1/playlists')) {
            assert.equal(options.headers.Authorization, 'Bearer ' + token);
            return response({ playlists: [{ id: playlistId, title: 'Treino' }] });
        }
        if (url.endsWith('/api/v1/search')) {
            assert.equal(options.headers.Authorization, 'Bearer ' + token);
            assert.deepEqual(JSON.parse(options.body), {
                query: 'Treino',
                params: PLAYLIST_SEARCH_FILTER,
            });
            return response(playlistSearch('Treino'));
        }
        if (url.endsWith('/api/v1/playlist')) {
            assert.equal(options.headers.Authorization, 'Bearer ' + token);
            assert.deepEqual(JSON.parse(options.body), { playlistId });
            return response({ playlistId, title: 'Treino', isPaused: false });
        }
        throw new Error('Unexpected Pear request: ' + url);
    };
});

afterEach(() => {
    global.fetch = originalFetch;
});

test.after(() => fs.rmSync(profile, { recursive: true, force: true }));

test('extrai o ID somente de IDs ou links válidos do YouTube', () => {
    assert.equal(extractPlaylistId(playlistId), playlistId);
    assert.equal(extractPlaylistId('Treino'), null);
    assert.equal(extractPlaylistId('Flowers'), null);
    assert.equal(extractPlaylistId('Playlist'), null);
    assert.equal(extractPlaylistId('VL' + playlistId), playlistId);
    assert.equal(extractPlaylistId('https://music.youtube.com/playlist?list=' + playlistId), playlistId);
    assert.equal(extractPlaylistId('https://www.youtube.com/watch?v=abc&list=' + playlistId), playlistId);
    assert.equal(extractPlaylistId('https://youtube.com.evil.example/playlist?list=' + playlistId), null);
    assert.equal(extractPlaylistId('não é um link'), null);
});

test('resolve a playlist pelo título sem remover o prefixo de browse incorretamente', () => {
    assert.deepEqual(findPlaylist(playlistSearch('Treino'), 'treino'), {
        id: playlistId,
        title: 'Treino',
    });
    assert.equal(findPlaylist(playlistSearch('Músicas para Treino'), 'musicas treino').title, 'Músicas para Treino');
});

test('sugere uma correspondência pública parcial sem tocar uma lista diferente', () => {
    assert.throws(() => findPlaylist(playlistSearch('Anatolian Rock Classics'), 'Rock Classics', { publicSearch: true }), /Você quis dizer Anatolian Rock Classics/);
});

test('pede desambiguação em vez de escolher entre playlists parecidas', () => {
    const results = playlistSearch('Corrida Matinal', 'VLCorrida1234');
    results.contents.sectionListRenderer.contents.push(
        playlistSearch('Corrida Noturna', 'VLCorrida5678').contents.sectionListRenderer.contents[0],
    );
    assert.throws(() => findPlaylist(results, 'corrida'), /mais de uma playlist/i);
});

test('procura a playlist, chama o endpoint Pear e só confirma estado ativo', async () => {
    const result = await playPlaylist({ playlist: 'Treino' });
    assert.equal(result.titulo, 'Treino', result.error);
    assert.equal(result.mensagem, 'Tocando a playlist Treino.');
});

test('confirma o nome da lista mesmo quando um Pear antigo retorna o nome da faixa', async () => {
    const original = global.fetch;
    global.fetch = (url, options) => url.endsWith('/api/v1/playlist')
        ? response({ playlistId, title: 'Primeira faixa', isPaused: false })
        : original(url, options);
    assert.equal((await playPlaylist({ playlist: 'Treino' })).titulo, 'Treino');
});

test('recorre à busca pública apenas quando a biblioteca não contém a playlist', async () => {
    let searched = false;
    global.fetch = async (url, options = {}) => {
        if (url.endsWith('/doc')) return response('');
        if (url.endsWith('/api/v1/playlists')) return response({ playlists: [] });
        if (url.endsWith('/api/v1/search')) {
            searched = true;
            assert.deepEqual(JSON.parse(options.body), {
                query: 'Treino',
                params: PLAYLIST_SEARCH_FILTER,
            });
            return response(playlistSearch('Treino'));
        }
        if (url.endsWith('/api/v1/playlist'))
            return response({ playlistId, title: 'Treino', isPaused: false });
        throw new Error('Unexpected Pear request: ' + url);
    };
    assert.equal((await playPlaylist({ playlist: 'Treino' })).titulo, 'Treino');
    assert.equal(searched, true);
});

test('aceita link direto e rejeita URL externa', async () => {
    let playlistRequest;
    global.fetch = async (url, options = {}) => {
        if (url.endsWith('/doc')) return response('');
        if (url.endsWith('/api/v1/playlist')) {
            playlistRequest = JSON.parse(options.body);
            return response({ playlistId, title: 'Treino', isPaused: false });
        }
        throw new Error('Unexpected Pear request: ' + url);
    };
    assert.equal((await playPlaylist({
        playlist: 'https://music.youtube.com/playlist?list=' + playlistId,
    })).titulo, 'Treino');
    assert.deepEqual(playlistRequest, { playlistId });
    assert.match((await playPlaylist({
        playlist: 'https://example.com/playlist?list=' + playlistId,
    })).error, /link válido/i);
});

test('não anuncia reprodução quando o Pear não tem o endpoint instalado', async () => {
    global.fetch = async url => {
        if (url.endsWith('/doc')) return response('');
        if (url.endsWith('/api/v1/playlist')) return response({ error: 'Not found' }, 404);
        throw new Error('Unexpected Pear request: ' + url);
    };
    assert.match((await playPlaylist({ playlist: playlistId })).error, /suporte de playlists/i);
});

test('encontra música mesmo com partículas da fala e nome do artista sem pontuação', async () => {
    mockMusicPlayback({
        videoId: 'song1234567',
        title: 'Back in Black',
        artist: 'AC/DC',
        isPaused: false,
    });
    const result = await playMusic({ titulo: 'Back in Black do', artista: 'ACDC' });
    assert.equal(result.titulo, 'Back in Black', result.error);
    assert.equal(result.mensagem, 'Tocando Back in Black — AC/DC.');
});

test('não confirma reprodução quando o estado de pausa é desconhecido', async () => {
    mockMusicPlayback({
        videoId: 'song1234567',
        title: 'Back in Black',
        artist: 'AC/DC',
        elapsedSeconds: 12,
    });
    const result = await playMusic({ titulo: 'Back in Black do', artista: 'ACDC' });
    assert.match(result.error, /ainda não confirmou a reprodução/i);
});

test('o modo aleatório pertence ao pedido e não ao nome da playlist', async () => {
    const { parseMusicCommand } = await import('../src/musicCommand.mjs');
    for (const text of ['Verônica, toca a playlist PDR no modo aleatório', 'embaralhe minha playlist PDR', 'toque em ordem aleatória a playlist PDR']) {
        assert.deepEqual(parseMusicCommand(text).args, { playlist: 'PDR', aleatorio: true });
    }
    assert.deepEqual(parseMusicCommand('toca minha playlist PDR').args, { playlist: 'PDR', aleatorio: false });
    assert.deepEqual(parseMusicCommand('toca a música Aleatório').args, { titulo: 'Aleatório' });
});

for (const initial of [false, true]) {
    test('confirma o embaralhamento com estado inicial ' + initial, async () => {
        const original = global.fetch;
        let state = initial, toggles = 0;
        global.fetch = async (url, options) => {
            if (url.endsWith('/playlist')) {
                assert.deepEqual(JSON.parse(options.body), { playlistId, shuffle: true });
                return response({ playlistId, isPaused: false });
            }
            if (url.endsWith('/shuffle')) {
                if (options.method === 'POST') { toggles++; state = !state; }
                return response({ state });
            }
            return original(url, options);
        };
        assert.match((await playPlaylist({ playlist: 'Treino', aleatorio: true })).mensagem, /modo aleatório/);
        assert.equal(toggles, initial ? 0 : 1);
    });
}
