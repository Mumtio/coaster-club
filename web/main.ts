import '../src/client/game/style.css';
// Standalone original release of Coaster Club (no Reddit dependencies).
import { App } from '../src/client/game/app';
import { createLocalPlatform } from '../src/client/platform/local';

const root = document.getElementById('root');
if (root) void new App(createLocalPlatform(), root).start();
