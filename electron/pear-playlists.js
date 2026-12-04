const PLAYLIST_SEARCH_FILTER = 'Eg-KAQwIABAAGAAgACgB';
const PLAYLIST_ID = /^[A-Za-z0-9_-]{5,128}$/;
const RAW_PLAYLIST_ID = /^(?:PL|UU|LL|RD|OLAK5|MPREb|FL|WL|PU)[A-Za-z0-9_-]{3,}$/;
const YOUTUBE_HOSTS = new Set([
    'music.youtube.com',
    'youtube.com',
    'www.youtube.com',
    'm.youtube.com',
    'youtu.be',
]);

function extractPlaylistId(value) {
    if (typeof value !== 'string') return null;
    const input = value.trim();
    const rawId = input.replace(/^VL(?=(?:PL|UU|LL|RD|OLAK5|MPREb|FL|WL|PU))/i, '');
    if (PLAYLIST_ID.test(rawId) && RAW_PLAYLIST_ID.test(rawId)) return rawId;

    let url;
    try { url = new URL(input); } catch { return null; }
    if (!YOUTUBE_HOSTS.has(url.hostname.toLowerCase())) return null;

    const id = url.searchParams.get('list');
    return id && PLAYLIST_ID.test(id) ? id : null;
}

function* playlistRows(node) {
    if (!node || typeof node !== 'object') return;
    if (node.musicResponsiveListItemRenderer) {
        yield node.musicResponsiveListItemRenderer;
        return;
    }
    if (node.musicTwoRowItemRenderer || node.playlistRenderer) {
        yield node.musicTwoRowItemRenderer || node.playlistRenderer;
        return;
    }
    for (const value of Object.values(node)) yield* playlistRows(value);
}

function textValue(value) {
    if (typeof value === 'string') return value;
    if (value?.simpleText) return value.simpleText;
    return value?.runs?.map(run => run.text || '').join('') || '';
}

function playlistFromRow(row) {
    const firstColumn = row.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text;
    const title = textValue(row.title) || textValue(firstColumn);
    const endpoints = [
        row.navigationEndpoint,
        row.title?.runs?.[0]?.navigationEndpoint,
        firstColumn?.runs?.[0]?.navigationEndpoint,
    ];

    for (const endpoint of endpoints) {
        const directId = endpoint?.watchPlaylistEndpoint?.playlistId ||
            endpoint?.watchEndpoint?.playlistId;
        const browse = endpoint?.browseEndpoint;
        const pageType = browse?.browseEndpointContextSupportedConfigs
            ?.browseEndpointContextMusicConfig?.pageType;
        const browseId = browse?.browseId;
        const id = directId || (
            pageType === 'MUSIC_PAGE_TYPE_PLAYLIST' || browseId?.startsWith('VL')
                ? browseId?.replace(/^VL/, '')
                : null
        );
        if (id && PLAYLIST_ID.test(id) && title) return { id, title };
    }
    return null;
}

function words(value) {
    return value.normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .match(/[\p{L}\p{N}]+/gu) || [];
}

function findPlaylist(results, requestedName, { publicSearch = false } = {}) {
    const queryWords = words(requestedName);
    if (!queryWords.length) {
        const error = new Error('Diga o nome ou envie o link da playlist.');
        error.code = 'PLAYLIST_NAME_REQUIRED';
        throw error;
    }

    const candidates = new Map();
    for (const item of results?.playlists || []) {
        if (item && PLAYLIST_ID.test(item.id) && typeof item.title === 'string')
            candidates.set(item.id, { id: item.id, title: item.title });
    }
    for (const row of playlistRows(results?.contents)) {
        const playlist = playlistFromRow(row);
        if (playlist) candidates.set(playlist.id, playlist);
    }

    const entries = [...candidates.values()];
    const normalizedQuery = queryWords.join(' ');
    const exact = entries.filter(item => words(item.title).join(' ') === normalizedQuery);
    const matches = exact.length ? exact : entries.filter(item => {
        const titleWords = words(item.title);
        return queryWords.every(word => titleWords.includes(word));
    });

    if (publicSearch && !exact.length && matches.length) {
        throw new Error('A busca pública não encontrou o título exato. Você quis dizer ' +
            matches.slice(0, 3).map(item => item.title).join(' ou ') + '?');
    }
    if (matches.length === 1) return matches[0];
    if (matches.length > 1) {
        const error = new Error('Encontrei mais de uma playlist: ' +
            matches.slice(0, 5).map(item => item.title).join(', ') +
            '. Diga o nome completo ou envie o link se tiverem o mesmo nome.');
        error.code = 'PLAYLIST_AMBIGUOUS';
        throw error;
    }
    const error = new Error('Não encontrei essa playlist no YouTube Music. Confira o nome ou envie o link.');
    error.code = 'PLAYLIST_NOT_FOUND';
    throw error;
}

module.exports = { PLAYLIST_SEARCH_FILTER, extractPlaylistId, findPlaylist };
