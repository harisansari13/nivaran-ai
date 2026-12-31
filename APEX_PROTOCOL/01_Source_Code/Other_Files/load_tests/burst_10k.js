import http from "k6/http";
import { check, sleep } from "k6";
import { Rate, Trend } from "k6/metrics";

/**
 * NivaranAI Day 2 Burst Load Test (Grafana k6)
 * Simulates burst citizen reads + non-blocking HTTP 202 async grievance submissions.
 * IMPORTANT: Start backend with LLM_BENCHMARK_MODE=mock before running burst tests
 * so real HTTP + DB + Queue throughput is measured without burning paid Gemini API quota.
 */

const BASE_URL = __ENV.BASE_URL || "http://127.0.0.1:8000";

const submit202Rate = new Rate("submit_202_accepted");
const readOkRate = new Rate("read_200_ok");
const submitLatency = new Trend("submit_202_duration_ms", true);

export const options = {
  scenarios: {
    burst_reads: {
      executor: "ramping-vus",
      exec: "citizenReads",
      startVUs: 10,
      stages: [
        { duration: "10s", target: 100 },
        { duration: "20s", target: 300 },
        { duration: "10s", target: 0 },
      ],
      gracefulRampDown: "5s",
    },
    burst_async_submissions: {
      executor: "ramping-vus",
      exec: "asyncSubmissions",
      startVUs: 5,
      stages: [
        { duration: "10s", target: 100 },
        { duration: "20s", target: 250 },
        { duration: "10s", target: 0 },
      ],
      gracefulRampDown: "5s",
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.02"],
    http_req_duration: ["p(95)<500", "p(99)<1200"],
    submit_202_accepted: ["rate>0.98"],
    read_200_ok: ["rate>0.99"],
  },
};

const TALUKAS = ["Nanded", "Degloor", "Mukhed", "Kinwat", "Bhokar", "Hadgaon"];
const CATEGORIES = ["C001", "C003", "C009", "C011"];

export function citizenReads() {
  const healthRes = http.get(`${BASE_URL}/healthz`);
  const catsRes = http.get(`${BASE_URL}/api/categories`);
  const gisRes = http.get(`${BASE_URL}/api/gis/centroids`);
  const analyticsRes = http.get(`${BASE_URL}/api/analytics`);

  const ok = check(
    { healthRes, catsRes, gisRes, analyticsRes },
    {
      "healthz 200": (r) => r.healthRes.status === 200,
      "categories 200": (r) => r.catsRes.status === 200,
      "gis centroids 200": (r) => r.gisRes.status === 200,
      "analytics 200": (r) => r.analyticsRes.status === 200,
    }
  );
  readOkRate.add(ok);
  sleep(0.1);
}

export function asyncSubmissions() {
  const idx = (__VU * 100000 + __ITER) % 1000000;
  const taluka = TALUKAS[idx % TALUKAS.length];
  const categoryId = CATEGORIES[idx % CATEGORIES.length];
  const idemKey = `k6-${__VU}-${__ITER}-${Date.now()}`;

  const payload = JSON.stringify({
    complaint_text: `Load test civic grievance #${idx}: street infrastructure repair required near Ward ${
      (idx % 20) + 1
    }, ${taluka}.`,
    original_language: "en",
    confirmed_category_id: categoryId,
    confirmed_taluka: taluka,
    confirmed_locality: `Ward ${(idx % 20) + 1}`,
    confirmed_urgency: "Medium",
  });

  const res = http.post(`${BASE_URL}/api/grievances`, payload, {
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idemKey,
    },
  });

  submitLatency.add(res.timings.duration);

  let body = {};
  try {
    body = res.json() || {};
  } catch (_e) {
    body = {};
  }

  const accepted = check(res, {
    "status is 202": (r) => r.status === 202,
    "has GRV-2026 ticket_id": () =>
      typeof body.ticket_id === "string" && body.ticket_id.startsWith("GRV-2026-"),
    "status is QUEUED": () => body.status === "QUEUED",
  });
  submit202Rate.add(accepted);

  if (body.ticket_id) {
    const pollRes = http.get(`${BASE_URL}/api/grievances/${body.ticket_id}/status`);
    check(pollRes, {
      "poll status 200": (r) => r.status === 200,
    });
  }

  sleep(0.15);
}
