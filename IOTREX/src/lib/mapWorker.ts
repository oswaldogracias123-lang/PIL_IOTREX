/**
 * The map draws in a background worker, which is a file of its own. The build does not find that
 * file by itself, and without it maps stay empty in production.
 */
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

setWorkerUrl(workerUrl);
