// ============================================================================
// A new key for contact requests (private/services/push.js). Prints the value
// of the PUSH_KEY secret and nothing else, so it can go straight in without
// being shown:
//   node private/tools/new-push-key.mjs | npx wrangler pages secret put PUSH_KEY --project-name mz-portfolio
// Do it once per environment. A new key ends every device's subscription: the
// owners who switched contact requests on would have to do it again.
// ============================================================================

const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const { kty, crv, x, y, d } = await crypto.subtle.exportKey("jwk", pair.privateKey);
process.stdout.write(JSON.stringify({ kty, crv, x, y, d }));
