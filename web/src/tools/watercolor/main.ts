import { mount } from 'svelte';
import '../../core/base.css';
import Watercolor from './Watercolor.svelte';
import { registerServiceWorker } from '../../pwa/shared';

mount(Watercolor, { target: document.getElementById('app')! });
registerServiceWorker();
