import express from 'express';
import { startBot } from './index.js';

const app = express();
const PORT = process.env.PORT || 3000;

// Health check endpoint - Render pings this to keep your bot alive
app.get('/health', (req, res) => {
    res.send('Bot is running!');
});

// Start the Express server
app.listen(PORT, () => {
    console.log(`✅ Web server running on port ${PORT}`);
    // Start your WhatsApp bot
    startBot();
});