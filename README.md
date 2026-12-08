# Sense Studio

A no-code machine-learning workspace with Image, Audio, Pose and NLP studios.

## Current capabilities

- React + TypeScript dashboard with project creation, listing, opening and deletion.
- JWT registration/login with Argon2 password hashing.
- **Per-user project ownership:** project lists are scoped to the signed-in user; project reads, updates, deletes, sample collection, training, model listing and predictions require a valid bearer token and ownership of the project. Other users receive a 404 for projects they do not own.
- NLP training using TF-IDF with Logistic Regression, Naive Bayes, Linear SVM, Random Forest or KNN.
- Image baseline: JPG/PNG/WEBP resized to 32×32 grayscale features.
- Audio baseline: MFCC summary features.
- Pose baseline: 99- or 132-value landmark vectors supplied by the client.
- Model artifact persistence and prediction endpoints.
- Render Blueprint, Netlify configuration, SPA fallback and CI workflow.

These are baseline classifiers, not a full Teachable Machine parity release. MobileNet/transfer learning, YAMNet, live MediaPipe capture, background workers, collaborative roles and model export UI remain future improvements.

## Local development

### Backend

```bash
cd backend
python -m venv .venv
# Activate the virtual environment, then:
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload
```

The API is available at http://localhost:8000 and Swagger docs at http://localhost:8000/docs.

### Frontend

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Set `VITE_API_URL=http://localhost:8000` in `frontend/.env`. Vite exposes only variables prefixed with `VITE_`; never put secrets in frontend environment variables.

A combined variable reference is available in the repository root as `example.env`.

## Netlify deployment

1. Import the GitHub repository into Netlify.
2. Keep the root `netlify.toml`; it configures `frontend` as the base directory, `npm install && npm run build` as the build command and `dist` as the publish directory.
3. Set the Netlify environment variable `VITE_API_URL` to the public HTTPS origin of the Render API, for example `https://sense-studio-api.onrender.com` (no trailing slash).
4. Deploy. The `frontend/public/_redirects` file provides the SPA fallback for client-side routes.

## Render deployment

The root `render.yaml` is the Render Blueprint for the FastAPI web service.

1. In Render, create a Blueprint instance from this repository.
2. Provide `DATABASE_URL` using a managed PostgreSQL connection string.
3. Set `JWT_SECRET` to a long, random secret (at least 32 random bytes is a good baseline).
4. Set `CORS_ORIGINS` to the exact Netlify origin, such as `https://your-site.netlify.app`. For a custom domain, include that exact origin too.
5. Keep `ENVIRONMENT=production` and `STORAGE_DIR=/var/data`. The Blueprint mounts persistent storage at `/var/data`; confirm the selected Render plan supports persistent disks.
6. After the service is live, set Netlify's `VITE_API_URL` to the Render service URL and redeploy the frontend.

Do not commit real `.env` files, database URLs, JWT secrets or credentials. Use Render/Netlify dashboard environment settings for production values.

## Existing database upgrade

The ownership schema adds a non-null `projects.owner_id` foreign key. A fresh database creates the current schema automatically. For an existing database created before ownership was introduced, back it up and follow `backend/migrations/001_project_ownership.sql`: register the account that should own legacy projects, replace the placeholder email in the migration, assign those projects, and enforce the NOT NULL constraint using your database's migration process. Existing unowned projects are intentionally not visible to any account.

## API overview

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- `GET/POST /api/projects`, `GET/DELETE /api/projects/{id}`
- `POST /api/projects/{id}/classes`, `POST /api/projects/{id}/samples/bulk`
- `POST /api/projects/{id}/train`, `POST /api/projects/{id}/predict`, `GET /api/projects/{id}/models`
- Image/audio/pose sample, training, summary and prediction routes under `/api/projects/{id}`

All project routes require `Authorization: Bearer <token>`. Authentication does not currently implement project sharing, team membership or granular collaborator roles: the owner is the only authorized user.

## Security and operational notes

- Use HTTPS in production and keep secrets only in the hosting provider's secret environment settings.
- Configure a durable PostgreSQL database and persistent disk before relying on trained model artifacts.
- Apply the ownership migration before deploying this code against an older database.
- Add rate limiting, monitoring, database backups, malware scanning and stronger resource quotas before operating this as a public service.
