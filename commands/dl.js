const { YtDlp } = require('ytdlp-nodejs');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { validateMediaUrl, safeMediaTitle, downloadMediaToFile } = require('../core/mediaDownload');
const ytdlp = new YtDlp();

module.exports = {
    name: 'dl',
    description: 'Télécharge une vidéo depuis une URL compatible avec yt-dlp',
    async execute(sock, msg, botState, ctx) {
        let url;
        let tempDir;
        try {
            url = validateMediaUrl((ctx.args || [])[0]);
        } catch (err) {
            await sock.sendMessage(ctx.from, {
                text: `⚠️ ${err.message}\nUtilise : !dl <URL>`
            }, { quoted: msg });
            return;
        }

        try {
            await sock.sendMessage(ctx.from, { text: '⏳ Téléchargement vidéo démarré…' });
            tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'phoenix-dl-'));
            const filePath = path.join(tempDir, 'video.mp4');
            const result = await downloadMediaToFile(ytdlp, url, filePath, 'video');
            const title = safeMediaTitle(result.title, 'video');
            const sizeMb = (result.bytes / (1024 * 1024)).toFixed(1);
            await sock.sendMessage(ctx.from, { text: `📤 Envoi de « ${title} » (${sizeMb} Mo)…` });
            await sock.sendMessage(ctx.from, {
                video: { url: filePath },
                mimetype: 'video/mp4',
                caption: `✅ ${title}`
            });
        } catch (err) {
            console.error('❌ [DL] Échec du téléchargement :', err.message);
            await sock.sendMessage(ctx.from, {
                text: `⚠️ Le téléchargement vidéo a échoué.\n_Raison : ${err.message}_`
            });
        } finally {
            if (tempDir) await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
        }
    }
};
