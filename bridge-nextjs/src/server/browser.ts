/**
 * What a browser build gets for `@nebulr-group/bridge-nextjs/server`: it holds the app key's server, so a client
 * component that imports it fails the build at once instead of shipping the key.
 */
throw new Error('@nebulr-group/bridge-nextjs/server runs only on the server: it was imported into a client component. Import it from route handlers, server components, server actions, instrumentation.ts or middleware.ts / proxy.ts only.');
export {};
