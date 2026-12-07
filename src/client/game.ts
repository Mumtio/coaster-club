import './game/style.css';
import { App } from './game/app';
import { createRedditPlatform } from './platform/reddit';

const root = document.getElementById('root');
if (root) void new App(createRedditPlatform(), root).start();
