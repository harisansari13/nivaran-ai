# NivaranAI installation guide

## Local development

From the repository root:

```powershell
cd APEX_PROTOCOL/01_Source_Code/Backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
python scripts/ingest_csv.py
uvicorn app.main:app --reload --port 8000
```

In a second terminal:

```powershell
cd APEX_PROTOCOL/01_Source_Code/Frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

The API is at `http://127.0.0.1:8000`; Vite is at `http://127.0.0.1:5173`.

## Docker and Nginx load-balanced run

```powershell
cd APEX_PROTOCOL/01_Source_Code/Other_Files
Copy-Item ../Backend/.env.example ../Backend/.env
docker compose config
docker compose up --build
```

The Nginx edge is `http://localhost:8080`; the direct frontend is `http://localhost:5174`. Stop with `docker compose down` (Redis data is retained in the named volume).

## Verification

```powershell
cd APEX_PROTOCOL/01_Source_Code/Backend
pytest -q
cd ../Frontend
npm run build
```
