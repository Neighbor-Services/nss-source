(function () {
  var host = typeof window !== 'undefined' ? window.location.hostname : '';
  var isStaging = host.indexOf('staging') !== -1;

  window.__API_BASE_URL__ = isStaging
    ? 'https://staging-api.neighborservice.com/api/v1'
    : 'https://api.neighborservice.com/api/v1';
  window.__WS_BASE_URL__ = isStaging
    ? 'wss://staging-api.neighborservice.com'
    : 'wss://api.neighborservice.com';
  window.__STRIPE_PUBLISHABLE_KEY__ =
    'pk_live_51IRndSI0ekOomV6U91rfw6GTYXnYWBZNEQ0t98gpKwKnOazyt4Xm6JJNBm4rzN1s07zRk9qq3tjecDagV4njsuI400BKO7CBg7';
  window.__GOOGLE_CLIENT_ID__ = '';
})();
