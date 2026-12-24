import { mount } from 'svelte';
import '../../core/base.css';
import Acsta from './Acsta.svelte';
import { registerServiceWorker } from '../../pwa/shared';

mount(Acsta, { target: document.getElementById('app')! });
registerServiceWorker();
