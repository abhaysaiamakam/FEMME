/**
 * Two builds from one app. The web build serves the pages and the doorway to
 * the backend (app/api). The phone build (NATIVE=1) is plain files packed into
 * the APK; it has no server, so only the .tsx pages are built.
 */
const native = process.env.NATIVE === '1';

export default {
  reactStrictMode: false, // the 3D scene owns one WebGL context for the life of the page
  ...(native
    ? { output: 'export', pageExtensions: ['tsx'] }
    : {
        // The links in FEMME's emails point at these paths; the screens read the token from the address.
        async redirects() {
          return [
            { source: '/auth/verify-email', destination: '/?screen=verify', permanent: false },
            { source: '/auth/reset-password', destination: '/?screen=reset', permanent: false },
          ];
        },
      }),
};
