import { PrimusCoreTLS } from '@primuslabs/zktls-core-sdk';
import { isVenue, MARKETS, marketRules } from '../shared/markets.ts';
import { verifyAttestation } from '../shared/proof.ts';

async function run() {
  const venue = process.argv[2];
  const { PRIMUS_APP_ID: appId, PRIMUS_APP_SECRET: appSecret } = process.env;
  if (!isVenue(venue) || !appId || !appSecret) throw new Error('Capture worker inputs unavailable.');
  const sdk = new PrimusCoreTLS();
  try {
    const initialized = await sdk.init(appId, appSecret, { backend: 'native', logLevel: 'error' });
    if (initialized !== true && (typeof initialized !== 'string' || JSON.parse(initialized)?.retcode !== '0')) {
      throw new Error('Native SDK initialization failed.');
    }
    const market = MARKETS[venue];
    const request = { url: market.url, method: 'GET', header: { Accept: 'application/json' }, body: '' };
    const data = sdk.generateRequestParams(request, marketRules(venue, market.captureLevels), {
      attMode: { algorithmType: 'mpctls', resultType: 'plain' },
    });
    const before = Date.now();
    const result = await sdk.startAttestation(data, { timeout: 85_000 });
    const after = Date.now();
    if (!sdk.verifyAttestation(result)) throw new Error('Primus rejected the hosted signature.');
    const { snapshot, proof } = verifyAttestation(result);
    if (snapshot.venue !== venue || snapshot.signedAttestationTimeMs < before - 5_000 ||
        snapshot.signedAttestationTimeMs > after + 5_000) throw new Error('Unexpected attestation source or time.');
    const output = JSON.stringify(proof);
    const privateValues = [appId, appSecret, appSecret.replace(/^0x/, '')];
    if (privateValues.some((value) => output.toLowerCase().includes(value.toLowerCase()))) {
      throw new Error('Credential scan rejected the attestation.');
    }
    return output;
  } finally {
    await sdk.close();
  }
}

void run().then((proof) => {
  process.stdout.write('routewitness-proof ' + proof + '\n', () => { process.exit(0); });
}, () => {
  process.stderr.write('Capture worker did not return verified evidence.\n', () => { process.exit(1); });
});
