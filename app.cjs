/**
 * Phusion Passenger / cPanel "Setup Node.js App" production entrypoint for ORLIVA.
 * Works on both Node.js 22.18+ (native TypeScript) and Node.js 20.x (via tsx/esm/api).
 */
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'production';
}

const nodeParts = process.versions.node.split('.').map((n) => Number(n) || 0);
const supportsNativeTs = nodeParts[0] > 22 || (nodeParts[0] === 22 && nodeParts[1] >= 18);

if (supportsNativeTs) {
  import('./server.ts').catch((err) => {
    console.error('Failed to start ORLIVA server natively:', err);
    process.exit(1);
  });
} else {
  import('tsx/esm/api')
    .then(({ register }) => {
      register();
      return import('./server.ts');
    })
    .catch((err) => {
      console.error('Failed to start ORLIVA server via tsx:', err);
      process.exit(1);
    });
}
