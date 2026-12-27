import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { rateNames } from "../src/data/rateNames.ts";
import { rights } from "../src/data/rights.ts";
import { packages } from "../src/data/packages.ts";
import { regularFrom } from "../src/lib/christmas.mjs";
import { estimate } from "../src/lib/booking.ts";

test("every dated rate and every package has Marathi and Hindi text", () => {
  const rates = JSON.parse(readFileSync(new URL("../src/data/rates-2026-12-27.json",import.meta.url),"utf8"));
  assert.equal(rates.length,89);
  assert.equal(new Set(rates.map(r=>r.code)).size,rates.length);
  assert.ok(rates.every(r=>r.price_inr>0));
  for (const id of [...rates.map(r=>r.code), ...packages.map(p=>p.slug)]) {
    assert.ok(rateNames[id]?.length===2 && rateNames[id].every(v=>/\p{Script=Devanagari}/u.test(v)),id);
  }
  assert.equal(rights.length,11);
  assert.ok(rights.every(row=>row.length===3 && row.every(Boolean)));
});
test("the six website packages retain their IST cutoff and distinct offer and regular rates", () => {
  assert.equal(new Date(regularFrom).toISOString(),"2027-01-03T18:30:00.000Z");
  assert.deepEqual(packages.map(p=>[p.christmasPrice,p.packagePrice]),[[500,800],[2500,3000],[500,600],[500,600],[2900,3500],[800,1200]]);
});
test("walk-in, lab discounts and home collection do not compound",()=>{
  const quote=(amount,mode)=>estimate([{code:"EX",name:"Example",price_inr:amount}],mode);
  assert.equal(quote(499,"lab").total,499);
  assert.equal(quote(500,"lab").total,475);
  assert.equal(quote(3000,"lab").total,2900);
  assert.equal(quote(500,"home").total,500);
  assert.equal(quote(500,"home").collection_fee,0);
});
