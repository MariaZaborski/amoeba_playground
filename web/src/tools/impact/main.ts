import { mount } from 'svelte';
import '../../core/base.css';
import Impact from './Impact.svelte';
import { registerServiceWorker } from '../../pwa/shared';

mount(Impact, { target: document.getElementById('app')! });
registerServiceWorker();
