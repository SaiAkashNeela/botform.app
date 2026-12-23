// A template page: the form itself, playable. Nothing is sent from here.
import { createChat } from './chat.js';

const form = JSON.parse(document.querySelector('#form').textContent);
createChat(document.querySelector('#chat'), form).restart();
