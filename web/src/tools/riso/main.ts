import { mount } from 'svelte';
import '../../core/base.css';
import Riso from './Riso.svelte';
import { registerServiceWorker } from '../../pwa/shared';

mount(Riso, { target: document.getElementById('app')! });
registerServiceWorker();
