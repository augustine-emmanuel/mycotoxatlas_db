# MycoToxAtlas

Rebased project structure for the MycoToxAtlas platform.

## Structure

```text
mycotoxatlas/
├── backend/
│   ├── app/
│   ├── seeds/
│   ├── requirements.txt
│   └── settings.py
├── frontend/
│   ├── css/
│   ├── js/
│   └── assets/
├── sql/
│   ├── bootstrap.sql
│   └── migrations/
├── deploy/
│   ├── nginx.conf
│   └── Dockerfile
└── README.md
```

## What changed

- FastAPI code moved into `backend/app` and imports now use the `app.*` package path.
- SQL bootstrap and migrations moved under `sql/`.
- Deployment files now live under `deploy/`.
- Frontend now exposes dedicated public entry pages:
  - `index.html` for the landing page
  - `login.html` for auth
  - `explore.html` for browsing data
- Shared frontend layers were started in `frontend/css/` and `frontend/js/` so future page refactors can stop depending on single giant files.

## Run locally

```bash
cd backend
pip install -r requirements.txt
uvicorn app.main:app --reload
```

Then open `http://127.0.0.1:8000/`.
