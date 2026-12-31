# NivaranAI scalability handover

The production edge is `nginx/load-balancer.conf`: Nginx uses least-connections routing to three stateless FastAPI replicas, 64 upstream keep-alives, passive failover, bounded public/AI token buckets, gzip, and immutable Vite asset caching. A practical starting point is three API replicas with five database connections plus ten overflow slots each, one Redis instance (or managed Redis), and Supabase Transaction Pooler. Scale replicas horizontally to six when p95 latency or the AI semaphore queue remains above target; do not increase database connections per replica without checking the pooler's global limit.

Run the zero-dependency verifier with:

```bash
python 04_Test_Cases/Sample_Test_Data/verify_scalability.py --base-url http://127.0.0.1:8080 --users 10000
```

Use `locust -f load_tests/locustfile.py --users 10000 --spawn-rate 250` for the stepped production profile. `X-Served-By` in the verifier output proves edge distribution; 429 is intentional backpressure, while 500/599 is a failed run.
