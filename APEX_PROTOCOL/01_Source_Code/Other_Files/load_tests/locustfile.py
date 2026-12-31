"""Production-shaped Locust profile: 80% reads, 15% operations, 5% intake."""
import random
import uuid
from locust import HttpUser, between, task


class NivaranCitizen(HttpUser):
    wait_time = between(1, 4)

    @task(80)
    def tracking_and_reads(self):
        self.client.get("/healthz", name="health")
        self.client.get("/api/categories", name="categories")
        self.client.get("/api/departments", name="departments")
        self.client.get("/api/grievances/GRV-FAKE-999/status", name="tracking")

    @task(15)
    def dashboard_reads(self):
        self.client.get("/api/analytics", name="analytics")
        self.client.get("/api/gis/centroids", name="gis")

    @task(5)
    def idempotent_intake(self):
        key = f"load-{uuid.uuid4()}"
        self.client.post("/api/grievances", json={
            "complaint_text": random.choice(["Streetlight is not working", "पाणी पुरवठा बंद आहे", "रस्ता खराब आहे"]),
            "original_language": "auto", "confirmed_category_id": "C001",
            "confirmed_taluka": "Nanded", "confirmed_locality": "Load Test",
            "confirmed_urgency": "Medium", "confirmed_summary": "Load test complaint",
            "idempotency_key": key,
        }, headers={"Idempotency-Key": key}, name="idempotent-intake")
