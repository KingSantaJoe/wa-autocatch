import { 
    makeWASocket, 
    useMultiFileAuthState, 
    downloadMediaMessage, 
    DisconnectReason 
} from '@whiskeysockets/baileys';
import qrcode from 'qrcode-terminal';
import sharp from 'sharp';
import fs from 'fs';

let pokemonHashes = {};
if (fs.existsSync('./pokemon_hashes.json')) {
    pokemonHashes = JSON.parse(fs.readFileSync('./pokemon_hashes.json'));
}

function saveHashes() {
    fs.writeFileSync('./pokemon_hashes.json', JSON.stringify(pokemonHashes, null, 2));
}

// Ultra-fast dHash with sharp (~2ms execution)
async function getDHash(imageBuffer) {
    try {
        const { data } = await sharp(imageBuffer)
            .resize(9, 8, { fit: 'fill' })
            .grayscale()
            .raw()
            .toBuffer({ resolveWithObject: true });

        let hash = "";
        for (let row = 0; row < 8; row++) {
            for (let col = 0; col < 8; col++) {
                const left = data[row * 9 + col];
                const right = data[row * 9 + col + 1];
                hash += left > right ? "1" : "0";
            }
        }
        return BigInt("0b" + hash).toString(16).padStart(16, '0');
    } catch (e) {
        console.error("Hash Error:", e);
        return null;
    }
}

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys');

    const sock = makeWASocket({
        auth: state,
        printQRInTerminal: true,
        browser: ["WindowsSniper", "Chrome", "11.0.0"]
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect, qr } = update;
        if (qr) qrcode.generate(qr, { small: true });
        
        if (connection === 'close') {
            const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
            if (shouldReconnect) startBot();
        } else if (connection === 'open') {
            console.log('⚡ Pro Sniper Active on Windows 11! Waiting for spawns...');
        }
    });

    sock.ev.on('messages.upsert', async ({ messages }) => {
        const msg = messages[0];
        if (!msg.message || msg.key.fromMe) return;

        const textBody = msg.message.conversation || msg.message.extendedTextMessage?.text || "";
        const caption = msg.message.imageMessage?.caption || "";

        // --- MODULE 1: POKEMON AUTO-CATCHER (GHOST MODE) ---
        if (caption.includes("A Wild Pokemon Appeared!")) {
            const startTime = Date.now();
            console.log("\n🚨 Wild Pokemon detected! Hashing...");

            const buffer = await downloadMediaMessage(msg, 'buffer', {});
            const hash = await getDHash(buffer);

            if (!hash) return;

            const pokemonName = pokemonHashes[hash];

            if (pokemonName) {
                // Ghost Mode: Simulate "Typing..." state
                await sock.sendPresenceUpdate('composing', msg.key.remoteJid);
                
                // Wait 0.5s - 1.1s to look human and avoid ban risk
                await new Promise(r => setTimeout(r, Math.random() * 600 + 500)); 
                
                // Fire the catch command
                await sock.sendMessage(msg.key.remoteJid, { text: `#c ${pokemonName}` }, { quoted: msg });
                console.log(`🔥 [SNIPED] Caught ${pokemonName} in ${Date.now() - startTime}ms!`);
            } else {
                console.log(`❓ Unknown Hash: "${hash}" - Waiting to auto-learn...`);
                // Store the hash so we can learn it if someone else catches it
                sock.lastUnknownHash = hash;
            }
        }

        // --- MODULE 2: AUTO-SEEDER ---
        if (textBody.startsWith("#c ") && sock.lastUnknownHash) {
            const guessedName = textBody.replace("#c ", "").trim();
            pokemonHashes[sock.lastUnknownHash] = guessedName;
            saveHashes();
            console.log(`💡 AUTO-LEARNED: Hash ${sock.lastUnknownHash} = "${guessedName}"!`);
            sock.lastUnknownHash = null; // Reset it after learning
        }
    });
}

export { startBot };