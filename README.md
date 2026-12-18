# Sense Studio

## Documentation

See [the complete project documentation](docs/PROJECT_DOCUMENTATION.md) for architecture,
screenshots, setup, account workflows, all studio tools, deployment, API overview,
testing, and troubleshooting.

Open the [HTML documentation page](docs/index.html) for the browser-friendly guide.

A no-code machine-learning workspace with Image, Audio, Pose and NLP studios.

## Current capabilities

- React + TypeScript dashboard with project creation, listing, opening and deletion.
- Public landing page with no project navigation until sign-in; verified email registration and JWT login with Argon2 password hashing.
- Configured super-admin account management with email OTP password resets.
- Persistent light/dark theme toggle, responsive hover motion and reduced-motion support.
- Searchable project and trained-model views, with debounced filtering and explicit loading/sign-in states.
- **Per-user project ownership:** project lists are scoped to the signed-in user; project reads, updates, deletes, sample collection, training, model listing and predictions require a valid bearer token and ownership of the project. Other users receive a 404 for projects they do not own.
- NLP training using TF-IDF with Logistic Regression, Naive Bayes, Linear SVM, Random Forest or KNN.
- Image baseline: JPG/PNG/WEBP resized to 32×32 grayscale features.
- Audio baseline: MFCC summary features.
- Live image capture from the camera and audio sample recording from the microphone.
- Live pose capture using browser-side MediaPipe detection, plus manual landmark entry.
- On-device YOLO object/person/crowd detection; local visitor totals, hourly charts and CSV export; a camera-triggered voice greeter with a configurable welcome message and fullscreen preview.
- Pose baseline: 99- or 132-value landmark vectors.
- Model artifact persistence and prediction endpoints.
- Multi-image batch collection and downloadable `.joblib` exports for trained models.
- Standalone browser-local YOLOX-nano object detection, person detection and crowd counting for images and live camera video.
- Render Blueprint, Netlify configuration, SPA fallback and CI workflow.

These are baseline classifiers, not a full Teachable Machine parity release. MobileNet/transfer learning, YAMNet, background workers and collaborative roles remain future improvements.

Live camera and microphone capture require user permission and HTTPS (or localhost during development). Pose detection runs in the browser; its MediaPipe runtime and model are downloaded from public CDNs when first used. Captured image/audio are uploaded to the API only when you add a training sample or run a prediction; pose landmarks are detected in the browser and only the landmark vector is uploaded.

The standalone object detector downloads a pinned YOLOX-nano ONNX model from
[Hugging Face](https://huggingface.co/skillsafe-ai/yolox-nano/tree/8e308810ede488f742901a4ac597dc7796798e46)
on first use and runs it with ONNX Runtime Web. The model is Apache-2.0 licensed and
recognizes the 80 COCO object classes. Separate person-detection and crowd-counting tools
reuse this model; crowd counts are estimates of visible people and may miss occluded people.
Uploaded images and live camera frames are processed locally in the browser and are not sent
to the backend. Camera use requires permission and HTTPS (or localhost during development).
The voice greeting tool uses the browser's installed speech voices; a feminine English
(India) voice is preferred when available, with the closest available English voice as a
fallback.

## Local development

### Backend

```bash
cd backend
python -m venv .venv
# Activate the virtual environment, then:
pip install -r requirements.txt
cp .env.example .env
# Set DATABASE_URL to the Supabase PostgreSQL connection URI and replace <DB_PASSWORD>.
uvicorn app.main:app --reload --port 8001
```

The API is available at http://localhost:8001 and Swagger docs at http://localhost:8001/docs.
The backend requires PostgreSQL; SQLite is not supported. Get the database connection URI
from Supabase Project Settings → Database. Use the session pooler URI if your network does
not support direct IPv6 connections, and keep `sslmode=require`.

Configure `SUPERADMIN_EMAIL` to the administrator’s registered email address. For local
development, configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and
`SMTP_FROM`; registration and password reset codes cannot be issued until email delivery is
configured. Keep SMTP credentials and `OTP_SECRET` only in backend environment settings. For Gmail, use
`smtp.gmail.com:587`, enable 2-Step Verification, and create a Google App Password for
`SMTP_PASSWORD`; do not use or share the account's normal password. Render Free blocks outbound
SMTP, so production uses the Gmail API over HTTPS instead; see the Render deployment steps.
Existing accounts remain usable; new accounts are created only after email-code verification.

Verification codes are random six-digit values, valid for 10 minutes and limited to three
sends per email and purpose per hour. Only a keyed HMAC digest is stored for verification,
not the code itself. Verification is limited to five attempts per code. The super-admin can
send a reset code to any registered account; the account owner enters it and chooses a new
password. Passwords are never emailed.

### Frontend

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Set `VITE_API_URL=http://localhost:8001` in `frontend/.env`. Vite exposes only variables prefixed with `VITE_`; never put secrets in frontend environment variables.

A combined variable reference is available in the repository root as `example.env`.

## Netlify deployment

1. Import the GitHub repository into Netlify.
2. Keep the root `netlify.toml`; it configures `frontend` as the base directory, `npm install && npm run build` as the build command and `dist` as the publish directory.
3. Set the Netlify environment variable `VITE_API_URL` to the public HTTPS origin of the Render API, for example `https://sense-studio-api.onrender.com` (no trailing slash). This is a build-time frontend setting, so redeploy after changing it.
4. Deploy. The `frontend/public/_redirects` file provides the SPA fallback for client-side routes.

## Render deployment

The root `render.yaml` is the Render Blueprint for the FastAPI web service.

1. In Render, create a Blueprint instance from this repository.
2. Provide `DATABASE_URL` using a PostgreSQL connection URI (for example, the Supabase session pooler URI).
3. Set `JWT_SECRET` to a long, random secret (at least 32 random bytes is a good baseline).
4. Set a separate random `OTP_SECRET` and configure the Gmail API OAuth credentials listed in `render.yaml`. Render Free blocks outbound SMTP ports 465 and 587, so Gmail SMTP/App Passwords will not work there.
5. Set `CORS_ORIGINS` to the exact Netlify origin, such as `https://your-site.netlify.app`. For a custom domain, include that exact origin too.
6. Keep `ENVIRONMENT=production`. The Blueprint configures Supabase Storage for model files, so a Render persistent disk is not required.
7. After the service is live, set Netlify's `VITE_API_URL` to the Render service URL and redeploy the frontend.

### Configure Gmail API email on Render Free

1. In Google Cloud Console, create a project and enable the Gmail API.
2. Configure the OAuth consent screen and add the Gmail sender account as a test user while testing. Create a **Web application** OAuth client and add `https://developers.google.com/oauthplayground` as an authorized redirect URI.
3. Use Google's OAuth 2.0 Playground with your own OAuth credentials and the `https://www.googleapis.com/auth/gmail.send` scope to authorize the sender account and obtain a refresh token. Set offline access and request consent so Google returns a refresh token.
4. In Render, set `EMAIL_PROVIDER=gmail_api`, `EMAIL_FROM` to the authorized Gmail account (or one of its configured send-as aliases), and set `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, and `GMAIL_REFRESH_TOKEN`.
5. Redeploy and test a password reset. Check the Render logs if delivery fails; the backend logs the Google API error while returning a generic message to the browser.

For ongoing production use, do not leave an external OAuth consent app in **Testing**: Google may expire its refresh tokens after seven days for Gmail scopes. Move the consent app to production and complete any Google verification required for the sensitive Gmail send scope. Keep OAuth credentials and the refresh token only in Render's backend environment settings.

### How model storage works in production

For local development, the backend defaults to `MODEL_STORAGE_BACKEND=local` and `STORAGE_DIR=./storage`. It creates a `models` subdirectory there. On Render Free, that local filesystem is ephemeral; model files can disappear after a restart or deploy, so it must not be used for production model persistence.

The Render Blueprint instead sets `MODEL_STORAGE_BACKEND=supabase`. The backend stores trained `.joblib` files in a private Supabase Storage bucket, and PostgreSQL stores model metadata plus the bucket/key reference. Create the bucket named by `MODEL_STORAGE_BUCKET` (default `sense-studio-models`) in the Supabase dashboard, then configure `SUPABASE_URL` and the backend-only `SUPABASE_SECRET_KEY` in Render's environment settings. Never expose the secret key through Vite or commit it.

This keeps artifacts outside Render's ephemeral filesystem and avoids requiring a paid Render disk. Supabase Free has storage and bandwidth limits and is not a substitute for backups; check current plan limits, keep the bucket private, and back up important model artifacts. Existing model records that point to files on a previous Render disk or local path will not be automatically migrated; retrain those models after configuring Supabase Storage.

Do not commit real `.env` files, database URLs, JWT secrets or credentials. Use Render/Netlify dashboard environment settings for production values.

## Existing database upgrade

The ownership schema adds a non-null `projects.owner_id` foreign key. A fresh database creates the current schema automatically. For an existing database created before ownership was introduced, back it up and follow `backend/migrations/001_project_ownership.sql`: register the account that should own legacy projects, replace the placeholder email in the migration, assign those projects, and enforce the NOT NULL constraint using your database's migration process. Existing unowned projects are intentionally not visible to any account.

## API overview

- `POST /api/auth/register/request-otp`, `POST /api/auth/register/verify-otp`
- `POST /api/auth/login`, `GET /api/auth/me`
- `POST /api/auth/password-reset/request-otp`, `POST /api/auth/password-reset/verify-otp`
- Super-admin only: `GET /api/admin/users`, `POST /api/admin/users/{user_id}/password-reset`
- `GET/POST /api/projects`, `GET/DELETE /api/projects/{id}`
- `GET/POST /api/projects/{id}/classes`, `GET /api/projects/{id}/nlp/summary`, `POST /api/projects/{id}/samples/bulk`
- `POST /api/projects/{id}/samples/image/bulk`
- Image batches accept up to 50 files, 8 MB per image and 40 MB total.
- `POST /api/projects/{id}/train`, `POST /api/projects/{id}/predict`, `GET /api/projects/{id}/models`
- Image/audio/pose sample, training, summary and prediction routes under `/api/projects/{id}`
- Download NLP models from `/api/projects/{id}/models/{model_id}/export`; download image/audio/pose models from `/api/projects/{id}/feature-models/{model_id}/export`.

All project routes require `Authorization: Bearer <token>`. Authentication does not currently implement project sharing, team membership or granular collaborator roles: the owner is the only authorized user.

The API applies per-client rate limits: 120 requests per minute generally, 10 login attempts per
minute, 10 registration/reset code requests per hour and 5 training requests per minute. Each
email address can still receive at most 3 codes per purpose per hour. The per-client limiter is
in-memory and local to each backend process; deployments with multiple workers or instances should
use a shared limiter such as Redis for consistent enforcement.

Model exports are Python `joblib` files and require a compatible Python/scikit-learn environment to load. Only load model files from trusted sources.

## Security and operational notes

- Use HTTPS in production and keep secrets only in the hosting provider's secret environment settings.
- Configure a durable PostgreSQL database and private Supabase Storage bucket before relying on trained model artifacts.
- Apply the ownership migration before deploying this code against an older database.
- Add rate limiting, monitoring, database backups, malware scanning and stronger resource quotas before operating this as a public service.
