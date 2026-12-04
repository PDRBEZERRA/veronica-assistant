const mode = /(?:no|em)\s+(?:modo\s+)?aleat[oó]rio|em\s+ordem\s+aleat[oó]ria|no\s+shuffle/i;
const leadingMode = new RegExp('^(?:' + mode.source + ')\\s+', 'i');
const trailingMode = new RegExp('\\s+(?:' + mode.source + ')[.!?]*$', 'i');

export function parseMusicCommand(text) {
    const command = text.trim().match(/^(?:ver[oô]nica[,!]?\s+)?(toca|toque|reproduz|reproduza|embaralha|embaralhe)\s+(.+)$/i);
    if (!command || /\bspotify\b/i.test(text)) return null;
    const query = command[2].replace(/^no\s+youtube\s*music\s+/i, '')
        .replace(/\s+no\s+youtube\s*music[.!]?$/i, '').trim();
    const target = query.replace(leadingMode, '').replace(trailingMode, '').trim();
    const list = target.match(/^(?:(?:a|as|uma|minha|minhas)\s+)*(?:playlists?|listas? de reprodu[cç][aã]o)\b\s*(?:(?:de|do|da|chamada)\s+)?(.*)$/i);
    const shuffleVerb = /^embaralh/i.test(command[1]);
    if (list || /^https?:\/\/\S+[?&]list=/i.test(target)) {
        const playlist = list ? list[1].replace(/[.!?]+$/, '').trim() : target;
        return { channel: 'tocar-playlist', args: { playlist, aleatorio: shuffleVerb || target !== query } };
    }
    if (shuffleVerb) return null;
    return { channel: 'tocar-musica', args: { titulo: query.replace(/^a\s+m[uú]sica\s+/i, '') } };
}
