const runtimeConfig = window.__PLANBOARD_CONFIG__ || {};

export const API_BASE_URL = (runtimeConfig.apiBaseUrl || '').replace(/\/+$/, '');
