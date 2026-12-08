# Sense Studio

A no-code machine-learning workspace with four studios: Image, Audio, Pose, and NLP.

## Deployment

This repository is configured as a two-service application:

- **Netlify** serves the Vite/React frontend from `frontend/`.
- **Render** runs the FastAPI backend from `backend/`.

### Netlify

1. Import this GitHub repository into Netlify.
2. Set the base directory to `frontend`.
3. Build command: `npm ci && npm run build`
4. Publish directory: `dist`
5. Add `VITE_API_URL` with your Render backend URL, for example `https://sense-studio-api.onrender.com`.
6. Deploy.

The root `netlify.toml` also contains the build and SPA redirect configuration.

### Render

1. Create a new **Web Service** from this repository.
2. Runtime: Python.
3. Root directory: `backend`.
4. Build command: `pip install -r requirements.txt`
5. Start command: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
6. Set environment variables:
   - `APP_ENV=production`
   - `CORS_ORIGINS=https://YOUR-NETLIFY-SITE.netlify.app`
   - `DATABASE_URL` (optional; defaults to local SQLite for a quick demo)
   - `STORAGE_DIR=/var/data` (recommended with a persistent disk)
7. Attach a persistent disk mounted at `/var/data` if you want local uploads to survive service restarts/redeploys. For production, use managed object storage and a managed PostgreSQL/MySQL database.

A starter `render.yaml` is included. Review and configure the database and disk plan before deploying.

## Local development

### Backend

```bash
cd backend
python -m venv .venv
# Windows: .venv\\Scripts\\activate
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

API docs: http://localhost:8000/docs

### Frontend

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Frontend: http://localhost:5173

## Current implementation status

- Responsive dashboard and all four studio entry points.
- Project creation/listing backed by FastAPI and SQLAlchemy.
- Dataset/class/sample metadata APIs.
- Text classification training with TF-IDF and selectable Naive Bayes, Logistic Regression, Linear SVM, Random Forest, and KNN baselines.
- Model metrics and text prediction endpoint.
- Upload endpoint for dataset samples.
- Render and Netlify deployment configuration.

Image, audio, and pose interfaces are product scaffolds. Their full model training pipelines, production authentication, background job workers, object storage, and export adapters are not yet implemented. Do not treat this starter as a production-ready multi-user training service.

## Security notes

Set a restrictive CORS allowlist before public deployment. The starter intentionally has no public account system; before enabling multi-user access, implement authentication, project ownership checks, upload quotas, file scanning, storage isolation, and rate limits. Avoid uploading sensitive or personal data to a public demo.
