import { createApp } from './app.js';
import { config } from './core/config.js';

const { httpServer } = createApp();

httpServer.listen(config.port, () => {
  console.log(
    `[Carto Server] running on http://localhost:${config.port} (AI provider: ${config.aiProvider})`
  );
});
