// Retired integration. Deploy this inert endpoint before publishing clients;
// it cannot read data, access secrets, or send messages, including old PWA calls.
Deno.serve((request) => new Response(null, {
  status: request.method === 'OPTIONS' ? 204 : 410,
  headers: { 'Cache-Control': 'no-store' }
}));
