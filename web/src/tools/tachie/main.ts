import { mount } from 'svelte';
import '../../core/base.css';
import Tachie from './Tachie.svelte';
import { registerServiceWorker } from '../../pwa/shared';

mount(Tachie, { target: document.getElementById('app')! });
registerServiceWorker();
