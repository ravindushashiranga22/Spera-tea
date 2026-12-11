/**
 * Prints a new VAPID key pair for Web Push. Run once per environment and put the output in the API's
 * environment (apps/api/.env locally, deploy/.env in production):
 *
 *   npm run push:keys -w @spera-tea/api
 *
 * Keep the private key secret. Changing the keys later invalidates every saved subscription: people then
 * turn phone notifications on again.
 */
import { generateVAPIDKeys } from 'web-push';

const { publicKey, privateKey } = generateVAPIDKeys();
process.stdout.write(
  [
    '# Web Push keys. Keep VAPID_PRIVATE_KEY secret; never commit it.',
    `VAPID_PUBLIC_KEY=${publicKey}`,
    `VAPID_PRIVATE_KEY=${privateKey}`,
    '# Who push services can contact about this app:',
    'VAPID_SUBJECT=mailto:it@example.com',
    '',
  ].join('\n'),
);
