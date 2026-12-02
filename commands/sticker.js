// commands/sticker.js
const { downloadMediaMessage } = require('@whiskeysockets/baileys');
const { Jimp } = require('jimp');
const pino = require('pino');
const { execSync, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const FONT_PATH = path.join(__dirname, '..', 'assets', 'Roboto-Regular.ttf');

module.exports = {
    name: 'sticker',
    aliases: ['s', 'stiker', 'stikervideo', 'sv'],
    description: 'Convertit image/vidéo en sticker (avec légende optionnelle)',
    async execute(sock, msg, botState, ctx) {
        console.log('🎨 [STICKER] args:', ctx.args);

        // Position du crop
        const argsCopy = [...ctx.args];
        let position = 'auto';
        if (['haut', 'centre', 'bas', 'centre-haut'].includes(argsCopy[0]?.toLowerCase())) {
            position = argsCopy.shift().toLowerCase();
        }
        const caption = argsCopy.join(' ').trim();

        // Détection média
        let mediaMsg = null;
        let mediaType = null;
        let sourceMsg = msg;

        const m = msg.message;
        if (m.imageMessage) {
            mediaMsg = m.imageMessage;
            mediaType = 'image';
        } else if (m.videoMessage) {
            mediaMsg = m.videoMessage;
            mediaType = 'video';
        } else if (m.extendedTextMessage?.contextInfo?.quotedMessage) {
            const quoted = m.extendedTextMessage.contextInfo.quotedMessage;
            if (quoted.imageMessage) {
                mediaMsg = quoted.imageMessage;
                mediaType = 'image';
            } else if (quoted.videoMessage) {
                mediaMsg = quoted.videoMessage;
                mediaType = 'video';
            }
            if (mediaMsg) {
                sourceMsg = {
                    key: {
                        remoteJid: ctx.from,
                        fromMe: false,
                        id: m.extendedTextMessage.contextInfo.stanzaId,
                        participant: m.extendedTextMessage.contextInfo.participant
                    },
                    message: quoted
                };
            }
        }

        if (!mediaMsg) {
            await sock.sendMessage(ctx.from, {
                text:
                    '╭━━━〔 🎨 STICKER 〕━━━╮\n' +
                    '┃ ⚠️ Envoie une image ou une vidéo\n' +
                    '┃ avec `!sticker [position] [texte]`\n' +
                    '┃ Positions : haut, centre, bas, centre-haut\n' +
                    '╰━━━━━━━━━━━━━━━━━━━╯'
            }, { quoted: msg });
            return;
        }

        const finalCaption = mediaType === 'video' ? '' : caption;

        const uid = crypto.randomUUID();
        const tmpPng = path.join(os.tmpdir(), `stick_${uid}.png`);
        const tmpPngCaption = path.join(os.tmpdir(), `stick_cap_${uid}.png`);
        const tmpWebp = path.join(os.tmpdir(), `stick_${uid}.webp`);
        const tmpVideo = path.join(os.tmpdir(), `stick_${uid}.mp4`);
        const tmpRecompressed = path.join(os.tmpdir(), `stick_recomp_${uid}.webp`);

        try {
            console.log('📥 Téléchargement...');
            const buffer = await downloadMediaMessage(
                sourceMsg, 'buffer', {},
                { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
            );

            if (mediaType === 'image') {
                console.log('🖼️ Traitement image...');
                const image = await Jimp.fromBuffer(buffer);

                const origW = image.bitmap.width;
                const origH = image.bitmap.height;
                const ratio = origW / origH;

                const side = Math.min(origW, origH);
                const cropX = Math.floor((origW - side) / 2);

                let cropY;
                let effectivePosition = position;
                if (position === 'auto') {
                    if (ratio < 0.7) effectivePosition = 'haut';
                    else if (ratio < 1) effectivePosition = 'centre-haut';
                    else effectivePosition = 'centre';
                }

                if (effectivePosition === 'haut') {
                    cropY = Math.floor((origH - side) * 0.05);
                } else if (effectivePosition === 'centre-haut') {
                    cropY = Math.floor((origH - side) * 0.3);
                } else if (effectivePosition === 'bas') {
                    cropY = Math.floor((origH - side) * 0.95);
                } else {
                    cropY = Math.floor((origH - side) / 2);
                }

                console.log(`📐 Crop: ${origW}x${origH} → ${side}x${side} [${effectivePosition}]`);

                image.crop({ x: cropX, y: cropY, w: side, h: side });
                image.resize({ w: 512, h: 512 });

                const pngBuffer = await image.getBuffer('image/png');
                fs.writeFileSync(tmpPng, pngBuffer);

                if (finalCaption) {
                    console.log('✏️ Légende :', finalCaption);
                    addWhatsAppStyleCaption(tmpPng, tmpPngCaption, finalCaption);
                    execSync(
                        `ffmpeg -y -i "${tmpPngCaption}" -vcodec libwebp -lossless 0 -q:v 80 -preset default -an "${tmpWebp}"`,
                        { stdio: 'ignore' }
                    );
                } else {
                    execSync(
                        `ffmpeg -y -i "${tmpPng}" -vcodec libwebp -lossless 0 -q:v 80 -preset default -an "${tmpWebp}"`,
                        { stdio: 'ignore' }
                    );
                }
            } else {
                console.log('🎬 Traitement vidéo...');
                fs.writeFileSync(tmpVideo, buffer);

                let cropExpr;
                if (position === 'haut') {
                    cropExpr = `(ih-min(iw\\,ih))*0.05`;
                } else if (position === 'bas') {
                    cropExpr = `(ih-min(iw\\,ih))*0.95`;
                } else if (position === 'centre-haut') {
                    cropExpr = `(ih-min(iw\\,ih))*0.3`;
                } else if (position === 'centre') {
                    cropExpr = `(ih-min(iw\\,ih))/2`;
                } else {
                    cropExpr = `if(lt(iw/ih\\,0.7)\\,(ih-min(iw\\,ih))*0.05\\,if(lt(iw/ih\\,1)\\,(ih-min(iw\\,ih))*0.3\\,(ih-min(iw\\,ih))/2))`;
                }

                const vfFilter = `fps=12,crop=min(iw\\,ih):min(iw\\,ih):(iw-min(iw\\,ih))/2:${cropExpr},scale=512:512`;

                console.log('🎞️ Conversion vidéo → WebP animé...');
                execSync(
                    `ffmpeg -y -i "${tmpVideo}" ` +
                    `-t 10 ` +
                    `-vf "${vfFilter}" ` +
                    `-vcodec libwebp -lossless 0 -q:v 50 -preset default -loop 0 -an ` +
                    `-s 512:512 "${tmpWebp}"`,
                    { stdio: 'ignore' }
                );

                // Recompression si > 1 Mo
                if (fs.statSync(tmpWebp).size > 1024 * 1024) {
                    console.log('⚠️ Sticker > 1 MB, recompression...');
                    for (const [fps, quality] of [[10, 35], [8, 25], [6, 15]]) {
                        const compressedFilter = vfFilter.replace('fps=12', `fps=${fps}`);
                        execSync(
                            `ffmpeg -y -i "${tmpVideo}" -t 10 -vf "${compressedFilter}" ` +
                            `-vcodec libwebp -lossless 0 -q:v ${quality} -preset default -loop 0 -an ` +
                            `-s 512:512 "${tmpRecompressed}"`,
                            { stdio: 'ignore' }
                        );
                        if (fs.statSync(tmpRecompressed).size <= 1024 * 1024) break;
                    }
                    if (fs.existsSync(tmpRecompressed)) {
                        fs.renameSync(tmpRecompressed, tmpWebp);
                    }
                }
            }

            const stickerBuffer = fs.readFileSync(tmpWebp);
            console.log(`📦 Taille : ${(stickerBuffer.length / 1024).toFixed(1)} KB`);

            if (stickerBuffer.length > 1024 * 1024) {
                await sock.sendMessage(ctx.from, {
                    text: `⚠️ Sticker trop volumineux (${(stickerBuffer.length / 1024).toFixed(0)} Ko).\n📦 Limite WhatsApp : 1 Mo.`
                }, { quoted: msg });
                return;
            }

            console.log('📤 Envoi...');
            await sock.sendMessage(ctx.from, { sticker: stickerBuffer }, { quoted: msg });
            console.log('✅ [STICKER] Envoyé');

        } catch (e) {
            console.error('❌ Erreur sticker:', e.message);
            await sock.sendMessage(ctx.from, {
                text: `⚠️ La création du sticker a échoué.\n_Raison : ${String(e.message).slice(0, 200)}_`
            }, { quoted: msg });
        } finally {
            for (const f of [tmpPng, tmpPngCaption, tmpWebp, tmpVideo, tmpRecompressed]) {
                try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch (_) {}
            }
        }
    }
};

function addWhatsAppStyleCaption(inputPng, outputPng, caption) {
    const fontSize = caption.length > 40 ? 20 : (caption.length > 25 ? 24 : 28);
    const boxBorder = 15;

    const txtFile = path.join(os.tmpdir(), `cap_${crypto.randomUUID()}.txt`);
    fs.writeFileSync(txtFile, caption, 'utf-8');

    const filter = [
        `drawtext=textfile='${txtFile.replace(/'/g, "'\\''")}'`,
        `fontfile='${FONT_PATH.replace(/'/g, "'\\''")}'`,
        `fontsize=${fontSize}`,
        `fontcolor=white`,
        `x=(w-text_w)/2`,
        `y=h-th-30`,
        `box=1`,
        `boxcolor=black@0.5`,
        `boxborderw=${boxBorder}`,
        `line_spacing=6`
    ].join(':');

    try {
        execFileSync('ffmpeg', ['-y', '-i', inputPng, '-vf', filter, outputPng], {
            stdio: 'ignore'
        });
    } finally {
        try { fs.unlinkSync(txtFile); } catch (_) {}
    }
}
