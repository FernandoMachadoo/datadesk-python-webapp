// Páginas só de texto (privacidade e 404): não precisam acordar a API
import { setupPage } from './ui.js';

setupPage({ wakeApi: false });
