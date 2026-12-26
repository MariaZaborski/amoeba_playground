import { mount } from 'svelte';
import '../../core/base.css';
import Cel from './Cel.svelte';
import { registerServiceWorker } from '../../pwa/shared';

mount(Cel, { target: document.getElementById('app')! });
registerServiceWorker();
