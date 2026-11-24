const { isIP } = require('node:net');
const fs = require('node:fs');

function isPrivateAddress(hostname) {
    const host = String(hostname || '').replace(/^\[|\]$/g, '').toLowerCase();
    const version = isIP(host);
    if (version === 4) {
        const octets = host.split('.').map(Number);
        const [a, b] = octets;
        return a === 0 || a === 10 || a === 127
            || (a === 169 && b === 254)
            || (a === 172 && b >= 16 && b <= 31)
            || (a === 192 && b === 168)
            || a >= 224;
    }
    if (version === 6) {
        return host === '::' || host === '::1'
            || /^f[cd]/i.test(host)
            || /^fe[89ab]/i.test(host)
            || /^ff/i.test(host)
            || /^::ffff:(?:\d{1,3}\.){3}\d{1,3}$/i.test(host);
    }
    return false;
}

function validateMediaUrl(value) {
    const raw = String(value || '').trim();
    if (!raw) throw new Error('Indique une URL après la commande.');

    let url;
    try {
        url = new URL(raw);
    } catch (_) {
        throw new Error('URL invalide. Exemple : https://www.youtube.com/watch?v=…');
    }
    if (!['https:', 'http:'].includes(url.protocol)) {
        throw new Error('Seules les URL HTTP ou HTTPS sont acceptées.');
    }
    if (url.username || url.password) {
        throw new Error('Les URL avec identifiants intégrés ne sont pas acceptées.');
    }
    const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (!hostname || hostname === 'localhost' || hostname.endsWith('.localhost')
        || hostname.endsWith('.local') || hostname.endsWith('.internal')
        || isPrivateAddress(hostname)) {
        throw new Error('Cette adresse locale ou privée n’est pas autorisée.');
    }
    return url.toString();
}

function safeMediaTitle(value, fallback = 'media') {
    let title = String(value || '')
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .replace(/[<>:"/\\|?*]/g, '_')
        .replace(/\s+/g, ' ')
        .replace(/[. ]+$/g, '')
        .trim()
        .slice(0, 120)
        .replace(/[. ]+$/g, '');
    if (!title || title === '.' || title === '..') title = fallback;
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(title)) title = `_${title}`;
    return title;
}

async function downloadMediaToFile(ytdlp, url, filePath, kind) {
    if (!['video', 'audio'].includes(kind)) {
        throw new Error(`Type de téléchargement inconnu : ${kind}`);
    }

    let title = '';
    let stream = ytdlp.stream(url);
    if (kind === 'video') {
        stream = stream.filter('mergevideo').quality('720p').type('mp4');
    } else {
        stream = stream.filter('audioonly').type('m4a');
    }
    stream.on('beforeDownload', (info) => { title = String(info?.title || ''); });
    await stream.pipeAsync(fs.createWriteStream(filePath));

    const stats = await fs.promises.stat(filePath);
    if (!stats.isFile() || stats.size === 0) {
        throw new Error(`yt-dlp n’a produit aucun fichier ${kind === 'video' ? 'vidéo' : 'audio'}.`);
    }
    return { title, bytes: stats.size };
}

module.exports = { validateMediaUrl, safeMediaTitle, isPrivateAddress, downloadMediaToFile };
