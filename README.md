# Sense Studio

No-code machine-learning workspace with Image, Audio, Pose and NLP studios.

## Included in this MVP
- Responsive React + TypeScript dashboard and four studio entry points.
- Project create/list/open/delete backed by FastAPI and SQLAlchemy.
- NLP text examples by class; TF-IDF + Logistic Regression, Naive Bayes, Linear SVM, Random Forest and KNN training.
- Model artifact storage, metrics and text prediction API.
- Netlify and Render deployment configuration.

Image, Audio and Pose are currently UI/project scaffolds; their model training pipelines are not yet implemented. Authentication, user ownership, background jobs, upload management and production model export are future milestones. This starter is not a production-ready multi-user service.

## Local run
Backend: `cd backend && python -m venv .venv`; activate the environment; `pip install -r requirements.txt`; `uvicorn app.main:app --reload`. API docs: http://localhost:8000/docs.

Frontend: `cd frontend && npm install`; copy `.env.example` to `.env`; `npm run dev`. Set `VITE_API_URL=http://localhost:8000`.

## Netlify
Import the repo. Root `netlify.toml` sets base directory `frontend`, build and publish settings. Add environment variable `VITE_API_URL` pointing to the deployed Render service origin, then deploy.

## Render
Create a Web Service from this repository or use the Blueprint. It uses `backend` as root, installs `requirements.txt`, runs `uvicorn app.main:app --host 0.0.0.0 --port $PORT`, and checks `/health`. Set `CORS_ORIGINS` to the exact Netlify site origin and `DATABASE_URL` to managed PostgreSQL. A persistent disk is configured at `/var/data` for model artifacts; confirm your Render plan supports disks. SQLite is the local default only. Configure durable database and storage before production.

## API
`GET /health`, `GET/POST /api/projects`, `GET/DELETE /api/projects/{id}`, `POST /api/projects/{id}/classes`, `POST /api/projects/{id}/samples/bulk`, `POST /api/projects/{id}/train`, `POST /api/projects/{id}/predict`, `GET /api/projects/{id}/models`.

## Security warning
No authentication or project ownership checks are implemented. Do not expose this demo to untrusted users or upload sensitive data. Before public multi-user use, add authentication, authorization, upload validation, rate limiting, tenant-isolated storage, background workers, monitoring and backups.
