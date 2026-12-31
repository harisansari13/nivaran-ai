"""Generate the deterministic PNG, PDF, and PPTX submission artifacts."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from xml.sax.saxutils import escape
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "02_Documentation"
TESTS = ROOT / "04_Test_Cases"
PRES = ROOT / "05_Presentation"
BG, PANEL, FG, MUTED, ACCENT = "#0b1020", "#151d33", "#f3f6ff", "#aebbd5", "#58d6c4"
TRACE_URL = "https://cloud.langfuse.com/project/cmx9x7bi900dlad0kpn3gzjnp/traces"

def font(size, bold=False):
    return ImageFont.load_default()

def page(title, subtitle, sections, size=(1600, 900)):
    im = Image.new("RGB", size, BG); d = ImageDraw.Draw(im)
    d.rectangle((0, 0, size[0], 12), fill=ACCENT)
    d.text((72, 58), title, fill=FG, font=font(48, True))
    d.text((74, 120), subtitle, fill=MUTED, font=font(24))
    y = 190
    for head, body in sections:
        d.rounded_rectangle((72, y, 1528, y + 112), 16, fill=PANEL, outline="#2a3a60", width=2)
        d.text((100, y + 20), head, fill=ACCENT, font=font(26, True))
        d.text((100, y + 59), body, fill=FG, font=font(21))
        y += 142
    return im

def save_pdf(path, pages):
    pages[0].save(path, "PDF", resolution=144, save_all=True, append_images=pages[1:])

def diagram():
    im = Image.new("RGB", (1920, 1080), BG); d = ImageDraw.Draw(im)
    d.text((70, 45), "NivaranAI production architecture", fill=FG, font=font(48, True))
    d.text((74, 105), "Nanded District civic grievance redressal | resilient by default", fill=MUTED, font=font(25))
    boxes = [(70,220,390,410,"React Frontend\nEN / MR / HI"), (500,220,820,410,"Nginx Load Balancer\nleast_conn"), (930,160,1450,470,"FastAPI replicas ×3\n\nintake_node → rag_cluster_node\n→ policy_gate_node → sla_predictor_node\n→ action_node"), (1560,140,1850,330,"Supabase\nPostgreSQL\n10 tables"), (1560,390,1850,580,"SQLite\nFallback"), (1560,640,1850,830,"Redis cache / queue\n+ Langfuse tracing")]
    for x1,y1,x2,y2,label in boxes:
        d.rounded_rectangle((x1,y1,x2,y2), 20, fill=PANEL, outline=ACCENT, width=3)
        lines=label.split("\n"); yy=(y1+y2)//2-len(lines)*18
        for line in lines: d.text(((x1+x2)//2,yy), line, fill=FG, font=font(26, True), anchor="mm"); yy+=38
    for a,b in [((390,315),(500,315)),((820,315),(930,315)),((1450,250),(1560,235)),((1450,350),(1560,485)),((1450,410),(1560,735))]:
        d.line((*a,*b), fill=ACCENT, width=6); d.polygon([b,(b[0]-18,b[1]-10),(b[0]-18,b[1]+10)], fill=ACCENT)
    d.text((70, 930), "Bounded caches • SQLite/in-memory fallback • audit hash chain • human-review safe degradation", fill=MUTED, font=font(25))
    im.save(DOCS / "Architecture_Diagram.png")

def pdfs():
    overview = [
        page("NivaranAI", "Project Overview | HackFusion 4.0", [("Mission", "Reliable, multilingual civic grievance redressal for Nanded District."), ("Outcome", "Citizens submit and track cases; officers receive explainable, policy-aware actions."), ("Core promise", "Graceful fallback, bounded resources, and an immutable audit trail under load.")]),
        page("Five-agent workflow", "LangGraph pipeline | Langfuse: " + TRACE_URL, [("1 · Intake", "Normalizes multilingual complaint text and extracts structured fields."), ("2 · RAG + cluster", "Retrieves policy/catalog context and identifies recurring incidents."), ("3 · Policy gate", "Applies safety, confidence, sensitivity, and human-review rules."), ("4 · SLA predictor", "Calculates deadlines, breach risk, and escalation level."), ("5 · Action", "Persists grievance, work order, and SHA-256 audit evidence.")]),
        page("Seven extensions", "Implementation overview", [("01–02", "Policy versioning plus governance, RBAC, prompt-injection and sensitive-case guardrails."), ("03–04", "Task orchestration and hardened field-evidence upload/verification."), ("05–06", "Silent-citizen follow-up and recurring hotspot analytics."), ("07", "One-level escalation ladder, dispute reopen, and verifiable hash-chain ledger.")]),
        page("Fault tolerance", "Fresh-machine and external-failure behavior", [("Optional services", "Supabase, Redis, LLM, and Langfuse can be absent or unreachable at startup."), ("Safe modes", "SQLite, bounded in-memory cache, no-op tracing, and deterministic human-review triage."), ("Protection", "10 MB body limit, strict validation, upload magic-byte checks, request IDs, clean 4xx/503 responses.")]),
        page("Database schema", "Primary Supabase tables with SQLite mirror", [("Core", "grievances, work_orders, audit_logs, agent_traces."), ("Catalog and analytics", "department_directory, grievance_category_master, mock_grievance_history, incident_clusters."), ("Reliability", "idempotency_keys and dead_letter_jobs; indexes in migrations/004_indexes.sql.")]),
        page("Verification", "Evidence from the repository audit", [("Regression", "37/37 pytest tests passed."), ("Live cross-check", "222 requests, zero unhandled 500/599 responses."), ("Race", "15 identical idempotent POSTs converged on one ticket."), ("Scale", "10,000-request verifier completed with zero 500/599 responses and intentional rate backpressure.")]),
    ]
    save_pdf(DOCS / "Project_Overview.pdf", overview)
    test_pages = [
        page("Judge test cases", "Functional, security, concurrency, and fuzz coverage", [("F-01", "Health/readiness, multilingual intake, tracking, dashboard and work-order reads."), ("F-02", "Policy apply/reapply, evidence verification, hotspot approval, escalation timeline."), ("S-01", "SQLi/XSS strings are treated as untrusted text; sensitive closure is guarded."), ("S-02", "Corrupt uploads, invalid MIME, zero-byte files and oversized bodies return clean errors.")]),
        page("Concurrency matrix", "Race and burst behavior", [("C-01", "200 mixed concurrent requests across health, tracking, dashboard, and idempotent bursts."), ("C-02", "15 simultaneous identical POSTs with one Idempotency-Key create exactly one ticket."), ("C-03", "Audit-chain writes serialize safely and `/audit/verify` remains valid."), ("Expected", "No unhandled 500/599; bounded 429/503 are explicit backpressure or dependency responses.")]),
        page("Fuzz and edge cases", "Expected clean status codes", [("Input", "Empty text and 25,000-character text → 400/422; malformed JSON → 400/422."), ("Identifiers", "GRV-FAKE-999 → 404; SQLi/XSS payloads → validation or safe processing."), ("Payload", "Over 10 MB → 413 before application body processing."), ("Evidence", "Corrupt image/non-image/zero-byte → 400; valid bounded image → verified response.")]),
        page("Actual audit results", "Submission evidence", [("pytest", "37/37 passed."), ("Judge cross-check", "222 total requests; zero unhandled 500/599; 15-request idempotency convergence."), ("Latency", "The live audit records p50/p95/p99 and X-Served-By distribution in its console summary."), ("Script", "04_Test_Cases/Sample_Test_Data/judge_stress_audit.py.")]),
    ]
    save_pdf(TESTS / "Test_Cases.pdf", test_pages)

def pptx():
    slides = [("NivaranAI — Team APEX_PROTOCOL", "Nanded District civic grievance redressal"), ("The problem", "Slow, fragmented grievance handling erodes trust and hides recurring civic issues."), ("The solution", "A multilingual citizen workspace paired with a policy-aware officer command center."), ("Live demo flow", "EN / MR / HI → intake → ticket tracking → officer action → citizen update."), ("Five-agent architecture", "Intake → RAG/cluster → policy gate → SLA predictor → action. Langfuse: " + TRACE_URL), ("Extensions 01–07", "Policy, governance, tasks, evidence, silent citizens, hotspots, escalation/audit."), ("Resilience", "Supabase/Redis/LLM/Langfuse are optional; SQLite, memory, no-op tracing and rule-based review keep service usable."), ("Scale design", "Nginx least_conn, three API replicas, shared HTTP clients, bounded caches, pool protection."), ("Stress audit", "37/37 pytest; 222-request live cross-check; zero unhandled 500/599; idempotency race converged."), ("Civic impact", "Faster ownership, explainable decisions, proactive follow-up, and accountable resolution."), ("Submission", "APEX_PROTOCOL contains source, documentation, test evidence, demo checklist, presentation and setup.")]
    def xml(tag, attrs, body=""): return f"<{tag} " + " ".join(f'{k}="{v}"' for k,v in attrs.items()) + f">{body}</{tag}>"
    ns="http://schemas.openxmlformats.org/presentationml/2006/main"; rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    files={"[Content_Types].xml":'''<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>''' + ''.join(f'<Override PartName="/ppt/slides/slide{i}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>' for i in range(1,len(slides)+1)) + '</Types>', "_rels/.rels":'''<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>''', "ppt/presentation.xml":f'''<?xml version="1.0"?><p:presentation xmlns:p="{ns}" xmlns:r="{rel}"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>{''.join(f'<p:sldId id="{255+i}" r:id="rId{i+2}"/>' for i in range(len(slides)))}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>''', "ppt/_rels/presentation.xml.rels":f'''<?xml version="1.0"?><Relationships xmlns="{rel}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>{''.join(f'<Relationship Id="rId{i+2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide{i+1}.xml"/>' for i in range(len(slides)))}</Relationships>'''}
    files["ppt/slideMasters/slideMaster1.xml"]=f'''<?xml version="1.0"?><p:sldMaster xmlns:p="{ns}" xmlns:r="{rel}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:sldLayoutIdLst><p:sldLayoutId id="1" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>'''
    files["ppt/slideMasters/_rels/slideMaster1.xml.rels"]=f'''<?xml version="1.0"?><Relationships xmlns="{rel}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>'''
    files["ppt/slideLayouts/slideLayout1.xml"]=f'''<?xml version="1.0"?><p:sldLayout xmlns:p="{ns}" xmlns:r="{rel}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMapOvr/></p:sldLayout>'''
    for i,(title,body) in enumerate(slides,1):
        tx=lambda text,size,color: f'<a:r><a:rPr lang="en-US" sz="{size}"/><a:solidFill><a:srgbClr val="{color}"/></a:solidFill><a:t>{escape(text)}</a:t></a:r>'
        sp=lambda id,x,y,cx,cy,text,size,color: f'<p:sp><p:nvSpPr><p:cNvPr id="{id}" name="Text {id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p>{tx(text,size,color)}</a:p></p:txBody></p:sp>'
        files[f"ppt/slides/slide{i}.xml"]=f'''<?xml version="1.0"?><p:sld xmlns:p="{ns}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="{rel}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>{sp(2,900000,1100000,10500000,1000000,title,3600,"F3F6FF")}{sp(3,900000,2700000,10500000,1700000,body,2200,"58D6C4")}</p:spTree></p:cSld><p:clrMapOvr/></p:sld>'''
        files[f"ppt/slides/_rels/slide{i}.xml.rels"]=f'''<?xml version="1.0"?><Relationships xmlns="{rel}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>'''
    with ZipFile(PRES / "Project_Presentation.pptx", "w", ZIP_DEFLATED) as z:
        for name,data in files.items(): z.writestr(name,data)

if __name__ == "__main__":
    diagram(); pdfs(); pptx(); print("Generated PNG, PDFs, and PPTX under APEX_PROTOCOL.")
