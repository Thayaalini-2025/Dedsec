import { createApp, startScheduler } from './app.js';
import { allSessions } from './store.js';

const port = process.env.PORT || 3000;
createApp({ sessions: true }).listen(port, () => console.log(`Command Center on http://localhost:${port}`));
startScheduler({ dbs: allSessions });
