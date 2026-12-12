/**
 * Main entry point (Imperative Shell Mount) for Zoom Faust FX Reference.
 */

import { createReferenceStore } from './studio/reference/store.js';
import { mountReferenceApp } from './studio/reference/view.js';

const root = document.getElementById('app-root');
const store = createReferenceStore();
mountReferenceApp(root, store);
