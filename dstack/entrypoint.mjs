// Container entrypoint: registers the signer in the private pool owned by SEED, then fulfills requests in a loop.
import { base58Decode, base58Encode } from "@waves/ts-lib-crypto";
import { spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { SignerClient } from "../dist/lib/signer.js";
import { RootWallet } from "../dist/lib/wallets.js";

const signerUrl = process.env.SIGNER_URL ?? "http://signer:8080/";
const chain = process.env.CHAIN ?? "T";
const minReward = process.env.MIN_REWARD ?? "0.001";
const intervalMs = Number(process.env.INTERVAL_S ?? "15") * 1000;
const passTimeoutMs = Number(process.env.PASS_TIMEOUT_S ?? "45") * 1000;
// Without APPLY=1 transactions are printed, not broadcast.
const apply = process.env.APPLY === "1" ? ["--apply"] : [];
const configPath = "/tmp/config.json";

async function waitForSigner() {
  const client = new SignerClient(signerUrl);
  for (;;) {
    try {
      return { address: await client.address(), publicKey: await client.publicKey() };
    } catch (e) {
      console.log(`waiting for signer at ${signerUrl}: ${e.message}`);
      await sleep(3000);
    }
  }
}

function run(script, args, timeout) {
  const res = spawnSync("node", [`dist/${script}`, ...args, "--config", configPath, ...apply], {
    stdio: "inherit",
    timeout,
    killSignal: "SIGKILL",
  });
  return res.status === 0;
}

const signer = await waitForSigner();
if (!process.env.SEED) throw new Error("Missing env var: SEED");
const owner = new RootWallet(process.env.SEED).address(chain);

const base = JSON.parse(await readFile("config.json", "utf8")).networks[chain];
if (!base) throw new Error(`No network ${chain} in config.json`);
if (process.env.NODE_URL) base.nodeUrls = [process.env.NODE_URL];
const poolId = Buffer.from(base58Decode(owner)).toString("hex");
base.pools = {
  [base.dApps.privatePools]: { [poolId]: { addresses: { [signer.address]: { urls: [signerUrl] } } } },
};
await writeFile(configPath, JSON.stringify({ networks: { [chain]: base } }, null, 2));

console.log(`relayer wallet and pool owner: ${owner}`);
console.log(`pool address: ${base.dApps.privatePools}`);
console.log(`pool id (hex): ${poolId}`);
console.log(`signer tdAddress: ${signer.address}`);
console.log(`signer public key: 0x${signer.publicKey.toString("hex")}`);

const poolKey = `${owner}::${base58Encode(signer.publicKey)}`;
const entryUrl = new URL(`addresses/data/${base.dApps.privatePools}/${encodeURIComponent(poolKey)}`, base.nodeUrls[0]);
const registered = (await fetch(entryUrl)).ok;
if (registered) {
  console.log("signer is already in the pool");
} else if (!run("privatePools.js", ["add", signerUrl, "--chain", chain], 120_000)) {
  throw new Error("failed to add the signer to the private pool (is the wallet funded?)");
}

for (;;) {
  run("relayer.js", ["--chain", chain, "--min-reward", minReward], passTimeoutMs);
  await sleep(intervalMs);
}
