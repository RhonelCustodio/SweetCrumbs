// Serves the static site from the Assets binding.
//
// Two jobs the platform leaves to us: long-lived caching for the images and the
// sample PDF, and a small set of security headers. Everything else is untouched.

const IMMUTABLE = /^\/(images|downloads)\//;

const HEADERS = {
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=()',
    'strict-transport-security': 'max-age=31536000'
};

export default {
    async fetch(request, env) {
        const response = await env.ASSETS.fetch(request);
        const headers = new Headers(response.headers);

        Object.keys(HEADERS).forEach(function (name) {
            headers.set(name, HEADERS[name]);
        });

        const path = new URL(request.url).pathname;
        headers.set(
            'cache-control',
            IMMUTABLE.test(path)
                ? 'public, max-age=31536000, immutable'
                : 'public, max-age=0, must-revalidate'
        );

        // 304 and 204 responses must not carry a body.
        const empty = response.status === 304 || response.status === 204;

        return new Response(empty ? null : response.body, {
            status: response.status,
            statusText: response.statusText,
            headers: headers
        });
    }
};
