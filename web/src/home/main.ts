import { mount } from 'svelte';
import '../core/base.css';
import Home from './Home.svelte';

mount(Home, { target: document.getElementById('app')! });
