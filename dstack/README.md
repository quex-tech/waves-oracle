---
purpose: Run the Quex signer in Intel TDX on a dstack CVM (Phala Cloud) with the Waves relayer attached
---

# Waves oracle on dstack

`docker-compose.yml` runs two containers in one CVM:

- `signer`: [quex-v1-signer](https://github.com/quex-tech/quex-v1-signer). It makes the HTTP request, decrypts the private patch and signs the result. Its key is generated inside the CVM on first start.
- `relayer`: this repo. On start it adds the signer to the private pool owned by its wallet, then fulfills requests of that pool every 15 s.

Request, response and pool dApps are the ones in `config.json` (network `T`, Waves testnet).

## Deploy

1. Create a Waves wallet and fund it. A fulfill costs 0.005 WAVES and is paid back by the request reward.

   ```sh
   npm ci && npm run build
   node dist/wallet.js generate                    # prints SEED="..."
   SEED="..." node dist/wallet.js show --chain T   # the address to fund
   ```

2. Put the seed into an env file. The CLI encrypts it to the CVM.

   ```sh
   echo 'SEED=your seed phrase here' > .env
   ```

3. Deploy:

   ```sh
   npx phala login
   npx phala deploy -n waves-oracle -c dstack/docker-compose.yml -e .env --wait
   ```

   The first start takes a couple of minutes: the containers fetch and build the sources. Update later with `npx phala deploy --cvm-id <id> -c dstack/docker-compose.yml -e .env`.

4. The signer is published at `https://<app-id>-8080.<gateway-domain>` (both shown by `npx phala cvms get <id>`). The relayer log (`npx phala logs --cvm-id <id> dstack-relayer-1`) prints what consumers need:

   ```
   relayer wallet and pool owner: 3M...
   pool address: 3Myyf...
   pool id (hex): 0154...
   signer tdAddress: 0x...
   signer public key: 0x...
   ```

## Use from a consumer

In the `add` call of the requests dApp pass the pool address and pool id from the log. A request with a private patch (API keys) must be encrypted to the signer public key and carry its `tdAddress`; a request without secrets may keep the zero `tdAddress`. From this repo:

```sh
SEED="..." node dist/requests.js add --chain T --oracle-url https://<app-id>-8080.<gateway-domain>/ \
  --ttl 300 --reward 0.01 "https://api.binance.com/api/v3/avgPrice?symbol=BTCUSDT" "string" -f ".price" --apply
```

Signer routes:

| Route | Returns |
|-------|---------|
| `/address` | signer `tdAddress` |
| `/pubkey` | signer secp256k1 public key, the encryption key for private patches |
| `/attestation` | hex TDX `quote`, RTMR3 `event_log`, `report_data` |
| `/quote` | the same quote parsed into fields |
| `/query` | signs a request (used by the relayer) |

## Attestation

`report_data` of the quote is the 64-byte signer public key, so a verified quote proves that the key lives in this CVM. The event log replays into RTMR3 and names the `compose-hash` and `app-id` of the deployment. Any DCAP verifier accepts the quote, for example `dcap-qvl`.

The compose pins the sources by commit, but base images and dependencies are fetched at start, so the measurement does not cover every byte that runs. Build images and pin them by digest if you need that.

## Key lifetime

The signer key lives on the `signerkey` volume: it survives restarts and compose updates and changes when the CVM is created anew. After a change the relayer registers the new key by itself; consumers must fetch the new `/pubkey` and `/address`.

## Relayer settings

Environment of the `relayer` service: `SEED` (required), `CHAIN` (default `T`), `APPLY` (`1` to broadcast, otherwise transactions are only printed), `MIN_REWARD` (WAVES, default `0.001`), `INTERVAL_S` (default 15), `PASS_TIMEOUT_S` (default 45), `NODE_URL`, `SIGNER_URL`.
