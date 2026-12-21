import assert from "node:assert/strict";
import { forecast, formatTime } from "../app/campaignTiming.ts";
const t = Date.parse("2030-01-01T00:00:00Z");
const iso = (minutes) => new Date(t + minutes * 60000).toISOString();
const job = (id, channel, pending, start = 0) => ({
  id,
  channel,
  pending,
  due: iso(start),
});
const email = { daily: 20, monthly: 500, gap: 5, attempts: [] };
const wa = { daily: 50, monthly: null, gap: 10, attempts: [] };
const status = {
  as_of: iso(0),
  email: true,
  whatsapp: true,
  online: true,
  provider: {
    daily: { limit: 100, used: 6 },
    monthly: { limit: 3000, used: 8 },
  },
  channels: { Email: email, WhatsApp: wa },
  items: [
    job(1, "Email", 2),
    job(2, "WhatsApp", 51),
    job(3, "Email", 1, 5),
    job(4, "Email", 1, 200),
  ],
};
const get = (ch = "Email") => forecast(status, ch);
assert.equal(get().reserve, 19);
assert.equal(get().finishes.get(1), Date.parse(iso(7)));
assert.equal(get().finishes.get(3), Date.parse(iso(13)));
assert.equal(get().finishes.get(4), Date.parse(iso(200)));
assert.equal(get("WhatsApp").finishes.get(2), Date.parse(iso(1442)));
assert.match(formatTime(iso(0)), /5:30.*IST/);
wa.attempts = [iso(-3)];
assert.equal(get("WhatsApp").next, Date.parse(iso(8)));
assert.equal(get("WhatsApp").daily, 49);
email.attempts = Array.from({ length: 20 }, (_, i) => iso(-1200 + i * 6));
assert.equal(get().daily, 0);
assert.equal(get().next, Date.parse(iso(241)));
email.attempts = Array.from({ length: 500 }, (_, i) => iso(-41000 + i * 76));
assert.equal(get().monthly, 0);
assert.equal(get().next, Date.parse(iso(2201)));
status.provider.daily.used = 25;
assert.equal(get().finishes.size, 0);
status.whatsapp = false;
assert.match(get("WhatsApp").paused, /disconnected/);
status.online = false;
assert.match(get().paused, /offline/);
console.log("Queue order, scheduling, IST, rolling windows and pauses passed");
