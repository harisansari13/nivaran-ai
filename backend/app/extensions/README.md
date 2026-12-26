# NivaranAI Extension Hooks (Hackathon Live-Twist Ready)

Plug in new deterministic policy rules or post-submission webhooks without rewriting core LangGraph agents or FastAPI routes.

## 1. Register a Custom Policy Rule (`policy_rules.py`)

```python
from app.extensions import register_policy_rule

@register_policy_rule("NIGHT_EMERGENCY_ESCALATION")
def escalate_night_emergencies(state, category_row):
    if state.get("urgency") == "Critical" and "wire" in (state.get("complaint_text") or "").lower():
        return {
            "force_human_review": True,
            "rule_id": "NIGHT_EMERGENCY_ESCALATION",
            "reason": "Critical electrical hazard escalated for duty engineer review.",
        }
    return None
```

## 2. Register a Post-Submission / Post-Resolution Hook (`post_hooks.py`)

```python
from app.extensions import register_post_hook

@register_post_hook(event="post_submission", name="whatsapp_notifier")
def send_whatsapp_stub(context):
    # Wrapped in try/except by NivaranAI: failures are logged and never drop a ticket
    ticket_id = context["grievance"]["grievance_id"]
    print(f"Dispatch SMS/WhatsApp stub for {ticket_id}")
```
