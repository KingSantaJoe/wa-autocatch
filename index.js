import { 
    makeWASocket, 
    useMultiFileAuthState, 
    downloadMediaMessage, 
    DisconnectReason 
} from '@whiskeysockets/baileys';
import fs from 'fs';
import sharp from 'sharp';

// ============================================================
//  CONFIGURATION
// ============================================================

const MAIN_PHONE = '2349162089285';            // Your main phone number (without '+')
const BOT_PHONE = '2349011730200';             // The bot's phone number (without '+')
const TARGET_USER = `${MAIN_PHONE}@s.whatsapp.net`;
const DEFAULT_GIVE_AMOUNT = 1000;
const VIP_ANIME = [
    "naruto", "one piece", "bleach", "jujutsu kaisen", 
    "demon slayer", "haikyuu!!", "nisekoi", "blue lock", "attack on titan"
];

// ============================================================
//  STATE MANAGEMENT
// ============================================================

let state = {};
const stateFile = './state.json';
if (fs.existsSync(stateFile)) {
    try { state = JSON.parse(fs.readFileSync(stateFile)); } catch (e) { state = {}; }
}
if (!state.cardMode) state.cardMode = 'manual';
if (!state.pausedUntil) state.pausedUntil = 0;

function saveState() {
    fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
}

// ============================================================
//  POKEMON HASH DB
// ============================================================

let pokemonHashes = {};
if (fs.existsSync('./pokemon_hashes.json')) {
    try { pokemonHashes = JSON.parse(fs.readFileSync('./pokemon_hashes.json')); } catch (e) { pokemonHashes = {}; }
}
function saveHashes() {
    fs.writeFileSync('./pokemon_hashes.json', JSON.stringify(pokemonHashes, null, 2));
}

// ============================================================
//  D-HASH ENGINE
// ============================================================

async function getDHash(imageBuffer) {
    try {
        const { data } = await sharp(imageBuffer).resize(9, 8, { fit: 'fill' }).grayscale().raw().toBuffer({ resolveWithObject: true });
        let hash = "";
        for (let row = 0; row < 8; row++) {
            for (let col = 0; col < 8; col++) {
                hash += data[row * 9 + col] > data[row * 9 + col + 1] ? "1" : "0";
            }
        }
        return BigInt("0b" + hash).toString(16).padStart(16, '0');
    } catch (e) { 
        return null; 
    }
}

// ============================================================
//  HELPERS & MEMORY
// ============================================================

let targetGroupId = state.targetGroupId || null;
let sockInstance = null;  // Keep a reference to the socket

async function sendCommand(sock, cmd, remoteJid) {
    if (!remoteJid) return;
    try { await sock.sendMessage(remoteJid, { text: cmd }); console.log(`📤 Sent to Group: ${cmd}`); } catch (err) {}
}

async function sendDM(sock, jid, message) {
    try { await sock.sendMessage(jid, { text: message }); console.log(`📨 DM Sent: ${message}`); } catch (err) {}
}

// ============================================================
//  SCHEDULER
// ============================================================

async function runScheduler(sock, remoteJid) {
    if (!remoteJid || (state.pausedUntil && Date.now() < state.pausedUntil)) return;

    const now = Date.now();
    if (!state.nextDaily) { state.nextDaily = now + 22 * 3600000 + Math.random() * 4 * 3600000; saveState(); }
    if (now >= state.nextDaily) {
        await sendCommand(sock, '#daily', remoteJid);
        state.nextDaily = now + (22 + Math.random() * 4) * 3600000; saveState();
    }

    if (!state.nextWeekly) { state.nextWeekly = now + (6.5 + Math.random()) * 86400000; saveState(); }
    if (now >= state.nextWeekly) {
        await sendCommand(sock, '#weekly', remoteJid);
        state.nextWeekly = now + (6.5 + Math.random()) * 86400000; saveState();
    }
}

// ============================================================
//  MAIN BOT (KORRA) – with PAIRING CODE
// ============================================================

export async function startBot() {
    const { state: authState, saveCreds } = await useMultiFileAuthState('auth_info_baileys');

    const sock = makeWASocket({
        auth: authState,
        // We won't use printQRInTerminal – we'll use pairing code
        printQRInTerminal: false,   // Set to false to avoid QR noise
        browser: ["Korra C2", "Chrome", "1.0.0"],
        keepAliveIntervalMs: 30000,
        connectTimeoutMs: 20000,
        defaultQueryTimeoutMs: undefined,
        // Adding a version might help with stability
        // version: [2, 3000, 1043857760],
    });

    sockInstance = sock;  // Store for later use if needed
    sock.ev.on('creds.update', saveCreds);

    // ---- PAIRING CODE ----
    // Request a pairing code as soon as the connection is established
    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        // If we have a QR code, we ignore it because we use pairing
        if (qr) {
            console.log('📲 QR code received, but we are using pairing code. Ignoring.');
        }

        if (connection === 'close') {
            const statusCode = lastDisconnect?.error?.output?.statusCode;
            if (statusCode !== DisconnectReason.loggedOut && statusCode !== 428) {
                console.log('🔁 Reconnecting in 5 seconds...');
                setTimeout(startBot, 5000);
            } else {
                console.log('❌ Session conflict or logged out. Please restart manually after clearing other sessions.');
            }
        } else if (connection === 'open') {
            console.log('⚡ Korra C2 Active on Windows 11.');
            // Now that we are open, request a pairing code
            try {
                const code = await sock.requestPairingCode(BOT_PHONE);
                console.log(`📱 Your pairing code is: ${code}`);
                console.log('👉 Open WhatsApp → Linked Devices → Link with phone number → enter this code.');
            } catch (err) {
                console.error('❌ Failed to get pairing code:', err.message);
            }
            // Start the scheduler
            setInterval(() => runScheduler(sock, targetGroupId), 2 * 3600000);
        }
    });

    // ---- MESSAGE HANDLING ----
    sock.ev.on('messages.upsert', async ({ messages }) => {
        const msg = messages[0];
        if (!msg.message) return;

        try {
            const remoteJid = msg.key.remoteJid;
            const senderJid = msg.key.participant || remoteJid;
            const isFromMe = msg.key.fromMe;

            // console.log(`📩 Incoming from: ${remoteJid} (sender: ${senderJid})`);

            const textBody = msg.message.conversation || msg.message.extendedTextMessage?.text || "";
            const caption = msg.message.imageMessage?.caption || "";

            // Auto-lock group ID and save to state
            if (!targetGroupId && remoteJid && remoteJid.endsWith('@g.us')) {
                targetGroupId = remoteJid;
                state.targetGroupId = targetGroupId;
                saveState();
                console.log(`🎯 Target group locked: ${targetGroupId}`);
            }

            const isPaused = state.pausedUntil && Date.now() < state.pausedUntil;

            // ============================================================
            //  MODULE 1: POKEMON & CARDS
            // ============================================================
            if (!isPaused) {
                // Wild Pokemon
                if (caption.includes("A Wild Pokemon Appeared!")) {
                    console.log("\n🚨 Wild Pokemon detected! Hashing...");
                    const buffer = await downloadMediaMessage(msg, 'buffer', {});
                    const hash = await getDHash(buffer);
                    
                    if (hash) {
                        const pokemonName = pokemonHashes[hash];
                        if (pokemonName) {
                            try { await sock.sendPresenceUpdate('composing', remoteJid); } catch (e) {}
                            await new Promise(r => setTimeout(r, Math.random() * 600 + 500));
                            await sock.sendMessage(remoteJid, { text: `#c ${pokemonName}` }, { quoted: msg });
                            console.log(`🔥 [SNIPED] Caught ${pokemonName}!`);
                        } else {
                            console.log(`❓ Unknown Hash: "${hash}" - Waiting to auto-learn...`);
                            sock.lastUnknownHash = hash;
                        }
                    }
                }

                // Auto-Seeder
                if (textBody.startsWith("#c ") && sock.lastUnknownHash) {
                    pokemonHashes[sock.lastUnknownHash] = textBody.replace("#c ", "").trim();
                    saveHashes();
                    console.log(`💡 AUTO-LEARNED: ${sock.lastUnknownHash} = "${pokemonHashes[sock.lastUnknownHash]}"`);
                    sock.lastUnknownHash = null;
                }

                // Anime Cards
                const cardContext = textBody || caption;
                if (cardContext.includes("A Collectable Card Appeared!")) {
                    console.log("\n🃏 Collectable Card detected! Parsing info...");
                    const tierMatch = cardContext.match(/Tier:\s*(\d+)/i);
                    const priceMatch = cardContext.match(/Price:\s*([\d,]+)/i);
                    const idMatch = cardContext.match(/Card ID:\s*(\d+)/i);
                    const descMatch = cardContext.match(/Description:\s*(.*)/i);

                    if (idMatch && tierMatch && priceMatch) {
                        const tier = parseInt(tierMatch[1]);
                        const price = parseInt(priceMatch[1].replace(/,/g, ''));
                        const cardId = idMatch[1];
                        const desc = descMatch ? descMatch[1].toLowerCase() : "";

                        const isVipAnime = VIP_ANIME.some(a => desc.includes(a));
                        const isHighTier = tier >= 4; 

                        console.log(`🃏 Card Info -> Tier: ${tier} | Price: ${price} | ID: ${cardId}`);

                        if (state.cardMode === 'auto') {
                            if (isHighTier || isVipAnime) {
                                await new Promise(r => setTimeout(r, Math.random() * 400 + 400));
                                await sendCommand(sock, `#collect ${cardId}`, targetGroupId);
                                await sendDM(sock, remoteJid, `✅ [AUTO-SWIPE] Sniped Tier ${tier} (ID: ${cardId})`);
                            } else {
                                console.log(`⏩ Ignored low tier card (Tier ${tier}).`);
                            }
                        } else if (state.cardMode === 'manual') {
                            if (isHighTier || isVipAnime) {
                                await sendDM(sock, remoteJid, `🚨 HIGH VALUE CARD DETECTED!\nTier: ${tier}\nInfo: ${desc}\nPrice: ${price}\nBuy: #collect ${cardId}`);
                            }
                        }
                    }
                }
            }

            // ============================================================
            //  MODULE 2: DM COMMANDS (from your main phone)
            // ============================================================
            const isDM = remoteJid && !remoteJid.endsWith('@g.us') && !remoteJid.endsWith('@broadcast');

            if (isDM && textBody.startsWith('#')) {
                const parts = textBody.trim().split(/\s+/);
                const cmd = parts[0]?.toLowerCase();

                if (cmd === '#give' || cmd === '#claim') {
                    const amount = parseInt(parts[1]) || DEFAULT_GIVE_AMOUNT;
                    if (!targetGroupId) return await sendDM(sock, remoteJid, '❌ No group detected yet.');
                    
                    await sock.sendMessage(targetGroupId, { 
                        text: `#give @${MAIN_PHONE} ${amount}`, 
                        mentions: [TARGET_USER] 
                    });
                    await sendDM(sock, remoteJid, `✅ Sent #give to group (Tagged @${MAIN_PHONE} for ${amount}).`);
                }
                
                else if (['#stats', '#exp', '#profile'].includes(cmd)) {
                    if (!targetGroupId) return await sendDM(sock, remoteJid, '❌ No group detected.');
                    await sendCommand(sock, cmd, targetGroupId);
                    state.profileRequest = { userJid: remoteJid, timestamp: Date.now(), pending: true };
                    saveState();
                    await sendDM(sock, remoteJid, `✅ Requested ${cmd} from the group.`);
                }
                
                else if (cmd === '#say') {
                    if (!targetGroupId) return await sendDM(sock, remoteJid, '❌ No group detected.');
                    
                    let delay = 0;
                    let sayText = textBody.substring(textBody.toLowerCase().indexOf('#say') + 4).trim();
                    
                    if (parts[1] && !isNaN(parts[1])) {
                        delay = parseInt(parts[1]);
                        sayText = sayText.substring(sayText.indexOf(parts[1]) + parts[1].length).trim();
                    }
                    
                    const mentionMatches = sayText.match(/@(\d+)/g) || [];
                    const mentions = mentionMatches.map(m => m.replace('@', '') + '@s.whatsapp.net');
                    
                    if (delay > 0) {
                        await sendDM(sock, remoteJid, `⏱️ Queued: Simulating "Typing..." for ${delay}s...`);
                        try { await sock.sendPresenceUpdate('composing', targetGroupId); } catch (e) {}
                        await new Promise(r => setTimeout(r, delay * 1000));
                        try { await sock.sendPresenceUpdate('paused', targetGroupId); } catch (e) {}
                    }
                    
                    await sock.sendMessage(targetGroupId, { text: sayText, mentions: mentions });
                    await sendDM(sock, remoteJid, `🗣️ Ghost message dropped.`);
                }

                else if (cmd === '#troll') {
                    if (!targetGroupId) return await sendDM(sock, remoteJid, '❌ No group detected.');
                    const trollType = parts[1]?.toLowerCase();
                    
                    if (trollType === 'card') {
                        const fakeCard = `⚡ A Collectable Card Appeared! ⚡\n\n🍃 Details 🍃\n\n🏷️ Name: Satoru Gojo\n📄 Description: Satoru Gojo from Jujutsu Kaisen\n⭐ Tier: 6\n💎 Price: 10,500\n🆔 Card ID: 99999\n\n[Use #collect <id> to get this card for yourself]`;
                        await sendCommand(sock, fakeCard, targetGroupId);
                        await sendDM(sock, remoteJid, `🃏 Dropped fake Gojo card in the group 💀`);
                    } else if (trollType === 'pokemon') {
                        const fakePoke = `A Wild Pokemon Appeared!\n\nGuess the Pokemon and type #c <pokemon_name> to catch it!`;
                        await sendCommand(sock, fakePoke, targetGroupId);
                        await sendDM(sock, remoteJid, `🐲 Dropped fake Pokemon spawn in the group 💀`);
                    } else {
                        await sendDM(sock, remoteJid, `❌ Use: #troll card OR #troll pokemon`);
                    }
                }

                else if (cmd === '#pause') {
                    const mins = parseInt(parts[1]);
                    if (mins) {
                        state.pausedUntil = Date.now() + (mins * 60000);
                        await sendDM(sock, remoteJid, `⏸️ Sleeping for ${mins} minutes.`);
                    } else {
                        state.pausedUntil = Infinity;
                        await sendDM(sock, remoteJid, `⏸️ Paused indefinitely. Send #resume to wake me up.`);
                    }
                    saveState();
                }
                
                else if (cmd === '#resume') {
                    state.pausedUntil = 0;
                    saveState();
                    await sendDM(sock, remoteJid, `▶️ Bot is BACK ONLINE.`);
                }
                
                else if (cmd === '#cardmode') {
                    const mode = parts[1]?.toLowerCase();
                    if (['auto', 'manual', 'off'].includes(mode)) {
                        state.cardMode = mode; saveState();
                        await sendDM(sock, remoteJid, `⚙️ Card Mode set to [${mode.toUpperCase()}]`);
                    } else {
                        await sendDM(sock, remoteJid, `❌ Invalid mode. Use: #cardmode auto | #cardmode manual | #cardmode off`);
                    }
                }
                
                else if (cmd === '#collect' && parts[1]) {
                    if (!targetGroupId) return await sendDM(sock, remoteJid, '❌ No group detected.');
                    await sendCommand(sock, `#collect ${parts[1]}`, targetGroupId);
                    await sendDM(sock, remoteJid, `📤 Sniping Card ID ${parts[1]}`);
                }

                else if (cmd === '#status') {
                    const now = Date.now();
                    const pauseStatus = state.pausedUntil ? (state.pausedUntil === Infinity ? "Indefinitely" : `${Math.max(0, Math.round((state.pausedUntil - now)/60000))} mins left`) : "Active";
                    const nextD = state.nextDaily ? `${Math.max(0, ((state.nextDaily - now)/3600000)).toFixed(1)}h` : "Ready";
                    const nextW = state.nextWeekly ? `${Math.max(0, ((state.nextWeekly - now)/86400000)).toFixed(1)}d` : "Ready";
                    
                    await sendDM(sock, remoteJid, `📊 *KORRA SYSTEM STATUS*\n\n🃏 Card Mode: ${state.cardMode.toUpperCase()}\n⏸️ Pause Status: ${pauseStatus}\n\n⏰ Next Daily: ${nextD}\n⏰ Next Weekly: ${nextW}`);
                }

                else if (cmd === '#ping') {
                    await sendDM(sock, remoteJid, `🏓 Pong! Korra is online and listening on the server.`);
                }

                else if (cmd === '#help' || cmd === '#hemp') {
                    const menu = `🤖 *KORRA C2 SYSTEM* 🤖
    
🎮 *Sniping*
• #cardmode [auto/manual/off] - Set card behavior
• #collect [id] - Remote buy

💰 *Economy*
• #give [amount] - Send shards to main
• #stats / #exp / #profile - Forward profile

⚙️ *System*
• #pause [mins] - Sleep bot
• #resume - Wake bot
• #status - View active modes/timers
• #say [seconds] [msg] - Ghost message with typing simulation
• #troll [card/pokemon] - Fake a drop 💀
• #ping - Check uptime
• #help - Show this menu`;
                    await sendDM(sock, remoteJid, menu);
                }
            }

            // ============================================================
            //  MODULE 3: FORWARD PROFILE REPLY
            // ============================================================
            if (state.profileRequest?.pending && remoteJid === targetGroupId) {
                const replyText = textBody || caption;
                if (replyText && (replyText.includes('Level') || replyText.includes('EXP') || replyText.includes('Shards') || replyText.includes('Rank'))) {
                    await sendDM(sock, state.profileRequest.userJid, `📊 Reply:\n${replyText}`);
                    state.profileRequest.pending = false; saveState();
                } else if (Date.now() - state.profileRequest.timestamp > 15000) {
                    state.profileRequest.pending = false; saveState();
                }
            }

        } catch (err) {
            console.error('❌ Error:', err.message);
        }
    });

    // ---- GLOBAL ERROR HANDLING ----
    // We handle uncaught exceptions here to prevent the process from dying
    process.on('uncaughtException', (err) => {
        console.error('💥 Uncaught Exception:', err.message);
    });
    process.on('unhandledRejection', (reason) => {
        console.error('💥 Unhandled Rejection:', reason);
    });

    return sock;
}