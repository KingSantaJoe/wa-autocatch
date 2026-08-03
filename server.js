import express from 'express';
import { startBot } from './index.js';

const app = express();
const PORT = process.env.PORT || 3000;

app.get('/health', (req, res) => {
    res.send('✅ Korra C2 is alive!');
});

app.listen(PORT, () => {
    console.log(`🌐 Web server running on port ${PORT}`);
    setTimeout(startBot, 3000);
});

process.on('uncaughtException', (err) => {
    console.error('💥 Uncaught Exception:', err.message);
});
process.on('unhandledRejection', (reason) => {
    console.error('💥 Unhandled Rejection:', reason);
});