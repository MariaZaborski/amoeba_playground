import { mount } from 'svelte';
import '../core/base.css';
import Home from './Home.svelte';
import { registerServiceWorker } from '../pwa/shared';

mount(Home, { target: document.getElementById('app')! });
registerServiceWorker();
