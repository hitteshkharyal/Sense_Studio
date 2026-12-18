# Sense Studio - Complete Project Documentation

## 1. Project overview

Sense Studio is a private, no-code machine-learning workspace. It lets a signed-in user create image, audio, pose, and text projects; collect training examples; train baseline classifiers; test predictions; and export model files.

It also includes browser-local computer-vision tools:

- YOLOX-nano object detection for 80 COCO classes
- Person detection
- Crowd counting with local visitor analytics
- Camera-triggered voice greetings

The backend stores projects and model metadata in PostgreSQL. Model artifacts use local storage in development and a private Supabase Storage bucket in the free Render production configuration. Image, audio, pose, text, authentication, and ownership data are isolated per account.

## 2. How the project was built

### Technology stack

| Area | Technology | Purpose |
|---|---|---|
| Frontend | React, TypeScript, Vite | Dashboard, studios, live tools, and account UI |
| UI icons | Lucide React | Consistent interface icons |
| Backend | Python, FastAPI | REST API and authentication |
| Database | PostgreSQL / SQLAlchemy | Accounts, projects, samples, and model records |
| NLP | scikit-learn TF-IDF + classifiers | Text feature extraction and model training |
| Image features | Pillow, 32 x 32 grayscale | Baseline image vectors |
| Audio features | Librosa, MFCC summaries | Baseline audio vectors |
| Pose | MediaPipe Tasks Vision | Browser-side pose landmarks |
| Object detection | ONNX Runtime Web + YOLOX-nano | Browser-local image and camera detection |
| Authentication | JWT + Argon2 | Sessions and password security |
| Email OTP | SMTP + keyed HMAC | Registration and password recovery |
| Deployment | Render + Netlify | API and frontend hosting |

### Architecture

```text
Browser / React
  |  HTTPS / REST + Bearer JWT
  v
FastAPI
  |-- Authentication and OTP
  |-- Project ownership checks
  |-- Text training and prediction
  |-- Image, audio, and pose training
  |-- Model export
  v
PostgreSQL                 +  Local/persistent model storage

Browser-only tools:
  Camera / image -> ONNX Runtime Web -> YOLOX-nano
  Camera -> MediaPipe Pose Landmarker
  SpeechSynthesis API -> installed browser voices
```

### Development steps

1. Create a React + TypeScript + Vite frontend.
2. Create a FastAPI backend with PostgreSQL support.
3. Implement account registration, login, JWT sessions, OTP verification, and password reset.
4. Add project ownership at the database and API layers.
5. Implement project creation and the image, audio, pose, and text studios.
6. Add scikit-learn training, prediction, metrics, and model export.
7. Add MediaPipe pose capture and browser-side camera/microphone capture.
8. Add ONNX Runtime Web with a pinned YOLOX-nano model.
9. Add visitor analytics, CSV export, camera detection, and voice greeting.
10. Configure Netlify and Render deployment.
11. Build, test, document, and capture screenshots.

## 3. Interface guide

### Public landing page

![Sense Studio public landing page](screenshots/01-overview.png)

The landing page introduces the workspace and provides **Create your account** and **I already have an account** actions.

### Account creation

![Sense Studio account creation dialog](screenshots/01-create-account.png)

1. Select **Create account** or **Create your account**.
2. Enter a name, email address, and password of at least 10 characters.
3. Submit **Email me a verification code**.
4. Enter the six-digit code sent to the email address.
5. The verified account is created and the user is signed in.

Existing accounts use **Sign in**, the registered email, and password.

Password reset:

1. Open the sign-in dialog.
2. Select **Forgot password**.
3. Enter the registered email.
4. Enter the emailed code and a new password.

### API documentation

![FastAPI Swagger API documentation](screenshots/02-swagger-api.png)

Open `http://localhost:8001/docs` for interactive API documentation, or `http://localhost:8001/redoc` for ReDoc.

## 4. Creating and using projects

### Create a project

1. Sign in.
2. Open **My projects** or the overview.
3. Select **New project** or **Create a project**.
4. Enter a project name and optional description.
5. Choose **Image Studio**, **Audio Studio**, **Pose Studio**, or **Text Studio**.
6. Select **Create project**.

### Text project workflow

1. Open the text project.
2. Add at least two classes.
3. Enter multiple examples for each class.
4. Choose an algorithm:
   - Logistic Regression
   - Naive Bayes
   - Linear SVM
   - Random Forest
   - KNN
5. Train the model.
6. Enter text in the test area and run prediction.
7. Download the trained model when required.

The text pipeline uses TF-IDF features and the selected classifier. Each class needs at least two samples. Holdout metrics appear when the dataset is large enough for a reliable split.

### Image project workflow

1. Create an Image Studio project.
2. Enter a class label.
3. Upload JPG, PNG, or WEBP files, or capture images from the camera.
4. Add at least two samples for each of two classes.
5. Train with SVM, Random Forest, or KNN.
6. Upload or capture a test image for prediction.

Images are converted to 32 x 32 grayscale vectors. An image batch supports up to 50 files, 8 MB per file, and 40 MB total.

### Audio project workflow

1. Create an Audio Studio project.
2. Enter a class label.
3. Upload or record audio.
4. Add samples for at least two classes.
5. Train with SVM, Random Forest, or KNN.
6. Upload or record test audio and run prediction.

Audio is converted to MFCC summary features. Uploaded audio is limited to 15 MB.

### Pose project workflow

1. Create a Pose Studio project.
2. Enter a class label.
3. Start the camera and let MediaPipe detect the pose, or enter 99/132 JSON landmark values manually.
4. Save samples for at least two classes.
5. Train with SVM, Random Forest, or KNN.
6. Detect or enter test landmarks and run prediction.

The browser downloads the MediaPipe runtime and pose model from public CDNs on first use.

## 5. Browser-local detection tools

### Object detection

Use **Object detection** to upload an image or start the camera. The YOLOX-nano model detects supported COCO objects and draws labeled confidence boxes.

Controls include:

- Upload image
- Start or stop camera
- Fullscreen preview
- Confidence threshold
- Detection result list

### Person detection

Use **Person detection** to isolate `person` detections. Other object classes are filtered out.

### Crowd counting

Use **Crowd counter** to estimate the number of visible people in the camera frame.

- Set a location name.
- Add manual visitor counts.
- Record camera counts.
- Review hourly totals.
- Export visitor records to CSV.
- Clear saved analytics.

Camera presence is re-armed after people leave the frame for at least 1.4 seconds.

### Voice greeter

Use **Greeter** to:

- Set an on-screen welcome message.
- Select an installed browser voice.
- Enable or disable automatic greeting.
- Test speech manually.
- Start fullscreen camera detection.

The greeting runs through the browser SpeechSynthesis API. The backend does not receive the greeting text or generated audio.

## 6. Local setup

### Requirements

- Windows 10/11 or another supported development OS
- Python 3.11 or newer
- Node.js 20 or newer
- PostgreSQL database, for example Supabase
- SMTP account for OTP email
- Modern browser

### Backend setup

```powershell
cd E:\Sense_Studio\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8001
```

Open `http://127.0.0.1:8001/docs`.

Configure at least:

- `DATABASE_URL`
- `JWT_SECRET`
- `OTP_SECRET`
- `SUPERADMIN_EMAIL`
- `EMAIL_PROVIDER` (`smtp` locally; `gmail_api` on Render Free)
- `EMAIL_FROM`
- `SMTP_HOST`
- `SMTP_PORT`
- `SMTP_USER`
- `SMTP_PASSWORD`
- `SMTP_FROM`
- `GMAIL_CLIENT_ID`
- `GMAIL_CLIENT_SECRET`
- `GMAIL_REFRESH_TOKEN`
- `CORS_ORIGINS`
- `STORAGE_DIR`

Do not commit real secrets or `.env` files.

### Frontend setup

```powershell
cd E:\Sense_Studio\frontend
npm install
Copy-Item .env.example .env
npm run dev
```

Set:

```env
VITE_API_URL=http://127.0.0.1:8001
```

Open `http://127.0.0.1:5173`.

### HTTPS and device permissions

- Camera and microphone work on HTTPS or localhost.
- The browser requests explicit permission.
- Browser-local image/video/pose processing stays on the device for the live YOLO and greeting tools.
- Training samples and text are sent to the backend only through project/API actions.

## 7. Project structure

```text
Sense_Studio/
  README.md
  example.env
  netlify.toml
  render.yaml
  docs/
    PROJECT_DOCUMENTATION.md
    screenshots/
  backend/
    requirements.txt
    app/
      __init__.py
      auth.py
      main.py
      multimodal.py
      rate_limit.py
    migrations/
      001_project_ownership.sql
    storage/models/
  frontend/
    package.json
    vite.config.ts
    public/_redirects
    src/
      App.tsx
      AuthPanel.tsx
      LiveCapture.tsx
      MultimodalStudio.tsx
      GreetingStudio.tsx
      YOLOObjectDetection.tsx
      VisitorAnalytics.tsx
      ModelExportButton.tsx
      style.css
```

## 8. API summary

All project and model routes require:

```text
Authorization: Bearer <JWT>
```

Main groups:

| Route group | Operations |
|---|---|
| `/api/auth/*` | Login, registration OTP, password reset OTP, current user |
| `/api/admin/*` | Super-admin user management |
| `/api/projects` | Create and list projects |
| `/api/projects/{id}` | Read and delete owned projects |
| `/api/projects/{id}/classes` | Create and list classes |
| `/api/projects/{id}/samples/bulk` | Add NLP text samples |
| `/api/projects/{id}/train` | Train NLP model |
| `/api/projects/{id}/predict` | Predict text |
| `/api/projects/{id}/models` | List/export NLP models |
| `/api/projects/{id}/samples/*` | Add image, audio, or pose samples |
| `/api/projects/{id}/train-multimodal` | Train image, audio, or pose model |
| `/api/projects/{id}/predict-upload` | Predict from image or audio upload |
| `/api/projects/{id}/predict-features` | Predict from pose features |

Rate limits include 120 general requests per minute, 10 login attempts per minute, 10 registration/reset code requests per hour, and 5 training requests per minute.

## 9. Database ownership

Projects are assigned a non-null `owner_id`. Every project read or mutation calls an ownership check. A different account receives HTTP 404 for another account's project.

For an existing database created before ownership was added:

1. Back up the database.
2. Register the account that should own legacy projects.
3. Replace the placeholder email in `backend/migrations/001_project_ownership.sql`.
4. Assign and protect legacy projects according to the migration.

## 10. Deployment

### Frontend on Netlify

1. Import the GitHub repository into Netlify.
2. Keep `netlify.toml` at the repository root. It sets `frontend` as the base directory, runs `npm install && npm run build`, and publishes `dist`.
3. Set the Netlify environment variable `VITE_API_URL` to the public HTTPS Render API origin, with no trailing slash (for example, `https://sense-studio-api.onrender.com`). This variable is embedded at build time; redeploy after changing it.
4. Deploy. The `frontend/public/_redirects` file supplies the SPA fallback for client-side routes.

Netlify serves static frontend files only. It does not host the API or persist trained model files.

### Backend on Render

1. Create a Render Blueprint from the repository's root `render.yaml`.
2. Configure `DATABASE_URL` with a PostgreSQL connection URI (for example, the Supabase session pooler URI).
3. Configure separate random `JWT_SECRET` and `OTP_SECRET` values.
4. Configure the Gmail API OAuth credentials listed in the Blueprint. Render Free blocks outbound SMTP ports 465 and 587, so Gmail SMTP and App Passwords cannot send from this service.
5. Set `CORS_ORIGINS` to the exact Netlify site origin, such as `https://your-site.netlify.app`. Add the exact custom-domain origin too if applicable.
6. Keep `ENVIRONMENT=production`. The Blueprint configures `MODEL_STORAGE_BACKEND=supabase`, `MODEL_STORAGE_BUCKET=sense-studio-models`, and the required Supabase environment variables.
7. In Supabase Storage, create a **private** bucket named `sense-studio-models`. Set `SUPABASE_URL` and the backend-only `SUPABASE_SECRET_KEY` in Render's environment settings. Do not expose the secret key to the frontend.
8. Once the API is live, set Netlify's `VITE_API_URL` to the Render service's public HTTPS URL and redeploy the frontend.

### Gmail API email on Render Free

1. In Google Cloud Console, create a project and enable the Gmail API.
2. Configure the OAuth consent screen and add the Gmail sender account as a test user while testing.
3. Create a **Web application** OAuth client and add `https://developers.google.com/oauthplayground` as an authorized redirect URI.
4. In Google's OAuth 2.0 Playground, enable **Use your own OAuth credentials**, enter that client ID and secret, select the `https://www.googleapis.com/auth/gmail.send` scope, use offline access, and authorize the sender account. Exchange the code and copy the refresh token.
5. In Render, set `EMAIL_PROVIDER=gmail_api`, `EMAIL_FROM` to the authorized Gmail mailbox or a configured send-as alias, plus `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, and `GMAIL_REFRESH_TOKEN`.
6. Redeploy and test an email-code request. The API logs detailed provider errors in Render while returning a generic delivery error to the browser.

Do not leave an external OAuth consent app in **Testing** for long-term use: Google may expire refresh tokens after seven days for Gmail scopes. For ongoing production use, move the consent app to production and complete any Google verification required for the sensitive Gmail send scope. Keep OAuth credentials and the refresh token only in Render's backend environment settings.

### Model storage and persistence

For local development, the backend defaults to `MODEL_STORAGE_BACKEND=local`, reads `STORAGE_DIR` (default `./storage`), and creates a `models` directory beneath it. Render Free has an ephemeral filesystem, so local model files may be lost after a restart or deploy; do not rely on it for production model persistence.

In production, the Blueprint uses Supabase Storage instead of Render's local filesystem. The app uploads model artifacts to the private bucket and records a `supabase://` bucket/key reference in PostgreSQL; inference and export download the artifact from that bucket. Supabase Free has storage and bandwidth limits that can change, so check the current quota and back up important artifacts. Existing model rows that point to local paths are not migrated automatically; retrain those models after configuring the bucket.

Keep the bucket private. The backend uses `SUPABASE_SECRET_KEY` server-side for object operations; never put it in `frontend/.env`, a `VITE_` variable, or source control. The Render Free web service can sleep when idle, but model files remain in Supabase Storage independently of the Render instance.

## 11. Testing and validation

### Build frontend

```powershell
cd E:\Sense_Studio\frontend
npm run build
```

### Start backend

```powershell
cd E:\Sense_Studio\backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --port 8001
```

### Checks

- `GET /health` returns a healthy status.
- `/docs` loads and lists project, auth, and multimodal routes.
- Registration OTP delivery works with SMTP.
- Sign-in creates a usable bearer token.
- Each account can see only its own projects.
- Text training works with at least two classes and two examples per class.
- Image/audio/pose uploads obey format and size limits.
- Model export downloads a trusted `.joblib` file.
- Camera tools work on localhost or HTTPS.

## 12. Troubleshooting

| Problem | Fix |
|---|---|
| Backend says `DATABASE_URL is required` | Create `backend/.env` and set a PostgreSQL psycopg URL |
| Placeholder password error | Replace `<DB_PASSWORD>` in `DATABASE_URL` |
| CORS error in browser | Add the frontend origin exactly to `CORS_ORIGINS` |
| OTP email not sent | Configure SMTP host, port, account, password, and sender |
| Camera or microphone blocked | Allow browser permissions and use HTTPS or localhost |
| YOLO model cannot load | Check internet access and Hugging Face availability |
| Pose model cannot load | Check public CDN access for MediaPipe runtime/model |
| Model artifact missing | Check Supabase bucket configuration and retrain if the file is absent |
| 404 on another user's project | This is intentional ownership isolation |
| `SQLite is not supported` | Use PostgreSQL, including the `postgresql+psycopg://` driver |
| Frontend cannot reach API | Verify `VITE_API_URL` and restart Vite after changing `.env` |

## 13. Security and limitations

- Keep secrets in environment variables.
- Use HTTPS in production.
- Back up PostgreSQL and persistent model storage.
- Limit public uploads and add malware scanning before public operation.
- The in-memory rate limiter is process-local; use Redis for multi-instance deployments.
- Baseline classifiers are not full Teachable Machine parity.
- YOLO crowd counts are estimates and can miss occluded people.
- Model exports are executable Python artifacts; load only trusted files.
- Project sharing and collaborator roles are not implemented.
