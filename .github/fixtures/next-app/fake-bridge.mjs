// A fake Bridge for the smoke test: auth-core's own test issuer (`@nebulr-group/bridge-auth-core/testing`), served over
// HTTP on localhost so the built app (in the browser and on its server) can reach it. Two apps: `app-test` (sign-in in
// the app's own pages) and `app-hosted`, which registered the app's return, so its metadata names a hosted sign-in
// page. No stage app, no secret.
import { createServer } from 'node:http';
import { createFakeIssuer } from '@nebulr-group/bridge-auth-core/testing';

const port = Number(process.env.FAKE_BRIDGE_PORT ?? 4799);
const appPort = Number(process.env.APP_PORT ?? 4310);
const origin = `http://localhost:${port}`;
// app-test registered the server session's callback, so the app's server can start a sign-in.
const main = createFakeIssuer({ origin, appId: 'app-test', returns: [`http://localhost:${appPort}/auth/session/callback`] });
const hosted = createFakeIssuer({ origin, appId: 'app-hosted', returns: [`http://localhost:${appPort}/hosted/auth/callback`] });

createServer(async (req, res) => {
	const cors = {
		'access-control-allow-origin': req.headers.origin ?? '*',
		'access-control-allow-credentials': 'true',
		'access-control-allow-headers': req.headers['access-control-request-headers'] ?? '*',
		'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
		'access-control-expose-headers': '*',
		vary: 'origin',
	};
	if (req.method === 'OPTIONS') {
		res.writeHead(204, cors).end();
		return;
	}
	// The hosted sign-in page itself: the smoke test only checks the browser was sent here.
	if (req.url?.startsWith('/sign-in/')) {
		res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>Hosted sign-in</title><h1 data-testid="hosted-page">Hosted sign-in</h1>');
		return;
	}
	const chunks = [];
	for await (const chunk of req) chunks.push(chunk);
	const body = chunks.length > 0 && req.method !== 'GET' && req.method !== 'HEAD' ? Buffer.concat(chunks) : undefined;
	const headers = new Headers();
	for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(name, value);
	const issuer = req.url?.includes('app-hosted') ? hosted : main;
	try {
		const answer = await issuer.fetch(new Request(`${origin}${req.url}`, { method: req.method, headers, body }));
		const out = { ...cors };
		answer.headers.forEach((value, name) => {
			if (!name.startsWith('access-control-')) out[name] = value;
		});
		res.writeHead(answer.status, out).end(Buffer.from(await answer.arrayBuffer()));
	} catch (error) {
		res.writeHead(500, cors).end(String(error));
	}
}).listen(port, '127.0.0.1', () => console.log(`fake Bridge on ${origin}`));
