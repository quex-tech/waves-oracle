import { base58Encode } from "@waves/ts-lib-crypto";
import assert from "node:assert/strict";
import test from "node:test";
import { NetworkConfig } from "../src/lib/config.js";

const dApps = {
  attestedPools: "",
  attestedWhitelistPools: "",
  privatePools: "",
  quotes: "",
  requests: "",
  responses: "",
};

function network(pools: ConstructorParameters<typeof NetworkConfig>[3]) {
  return new NetworkConfig("T", [], dApps, pools);
}

test("requestKeyFilter matches only requests of configured pools", () => {
  const id = "0154a4f8d19a20b1ff24151e1b9264c847486c3c56a643eb467c";
  const encoded = base58Encode(Buffer.from(id, "hex"));
  const filter = network({ poolA: { [id]: { addresses: {} } } }).requestKeyFilter();

  assert.ok(filter);
  const re = new RegExp(`^(?:${filter})$`);
  assert.ok(re.test(`res:poolA:${encoded}:act:tx:action`));
  assert.ok(!re.test(`res:poolB:${encoded}:act:tx:action`));
  assert.ok(!re.test(`res:poolA:other:act:tx:action`));
});

test("requestKeyFilter covers every configured pool", () => {
  const a = "01";
  const b = "02";
  const filter = network({
    poolA: { [a]: { addresses: {} } },
    poolB: { [b]: { addresses: {} } },
  }).requestKeyFilter();

  assert.ok(filter);
  const re = new RegExp(`^(?:${filter})$`);
  assert.ok(re.test(`res:poolA:${base58Encode(Buffer.from(a, "hex"))}:x`));
  assert.ok(re.test(`res:poolB:${base58Encode(Buffer.from(b, "hex"))}:x`));
});

test("requestKeyFilter is null without configured pools", () => {
  assert.equal(network({}).requestKeyFilter(), null);
});
