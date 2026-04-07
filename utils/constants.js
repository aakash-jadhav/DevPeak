/* Shared across background (importScripts), content script, popup. */
var INSPECTOR = {
  MAX_LOGS: 200,
  MAX_REQUESTS: 200,
  MAX_CAPTURE_BYTES: 51200,
  /** Must match injected.js bridge marker */
  BRIDGE_TYPE: 'INSPECTOR_BRIDGE_V1',
  NOISE_PREFIX: '[Inspector]'
};
