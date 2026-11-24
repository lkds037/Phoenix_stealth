const { YtDlp } = require('ytdlp-nodejs');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { validateMediaUrl, safeMediaTitle, downloadMediaToFile } = require('../core/mediaDownload');
const ytdlp = new YtDlp();

module.exports = {
    name: 'dlaudio',
    description: 'Télécharge l’audio depuis une URL compatible avec yt-dlp',
    async execute(sock, msg, botState, ctx) {
        let url;
        let tempDir;
        try {
            url = validateMediaUrl((ctx.args || [])[0]);
        } catch (err) {
            await sock.sendMessage(ctx.from, {
                text: `⚠️ ${err.message}\nUtilise : !dlaudio <URL>`
            }, { quoted: msg });
            return;
        }

        try {
            await sock.sendMessage(ctx.from, { text: '⏳ Extraction audio démarrée…' });
            tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'phoenix-dlaudio-'));
            const filePath = path.join(tempDir, 'audio.m4a');
            const result = await downloadMediaToFile(ytdlp, url, filePath, 'audio');
            const title = safeMediaTitle(result.title, 'audio');
            const sizeMb = (result.bytes / (1024 * 1024)).toFixed(1);
            await sock.sendMessage(ctx.from, { text: `📤 Envoi de « ${title} » (${sizeMb} Mo)…` });
            await sock.sendMessage(ctx.from, {
                audio: { url: filePath },
                mimetype: 'audio/mp4',
                ptt: false
            });
        } catch (err) {
            console.error('❌ [DL-AUDIO] Échec du téléchargement :', err.message);
            await sock.sendMessage(ctx.from, {
                text: `⚠️ Le téléchargement audio a échoué.\n_Raison : ${err.message}_`
            });
        } finally {
            if (tempDir) await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
        }
    }
};
