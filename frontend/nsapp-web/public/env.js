(function () {
    var host = typeof window !== 'undefined' ? window.location.hostname : '';
    var isStaging = host.indexOf('staging') !== -1 || host === 'localhost' || host === '127.0.0.1';

    window.__API_BASE_URL__ = isStaging
        ? 'https://staging-api.neighborservices.app/api/v1'
        : 'https://api.neighborservices.app/api/v1';
    window.__WS_BASE_URL__ = isStaging
        ? 'wss://staging-api.neighborservices.app'
        : 'wss://api.neighborservices.app';
    window.__STRIPE_PUBLISHABLE_KEY__ = isStaging
        ? 'pk_test_51IRndSI0ekOomV6UcU5douX59Z5nF98L7iXw4Sy6cI7PNL9skvBLz70afWtJZHNsh22Z2sq91nkn3gMx3ldiA4WI00fXQegZ9Q'
        : 'pk_live_51IRndSI0ekOomV6U91rfw6GTYXnYWBZNEQ0t98gpKwKnOazyt4Xm6JJNBm4rzN1s07zRk9qq3tjecDagV4njsuI400BKO7CBg7';
    window.__GOSTORE_BUCKET__ = isStaging ? 'neighborservice-stage' : 'neighborservice';
    window.__GOSTORE_BUCKET__ = isStaging ? 'neighborservice-stage' : 'neighborservice';
    window.__GOOGLE_CLIENT_ID__ =
        '681650672596-bgg8vijk18f48mo3jp1r92odkbd44id3.apps.googleusercontent.com';
})();
