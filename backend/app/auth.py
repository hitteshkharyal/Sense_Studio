import hashlib
import hmac
import logging
import os
import secrets
import smtplib
import ssl
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from dotenv import dotenv_values
from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import DateTime, Integer, String, UniqueConstraint, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Mapped, Session, mapped_column

from .email_delivery import EmailDeliveryError, send_via_gmail_api
from .main import Base, User, db_session

router = APIRouter(prefix="/api/auth", tags=["authentication"])
logger = logging.getLogger(__name__)
SECRET = os.getenv("JWT_SECRET", "local-development-secret-change-before-deploy")
if os.getenv("ENVIRONMENT") == "production" and SECRET == "local-development-secret-change-before-deploy":
    raise RuntimeError("Set JWT_SECRET in production")

SUPERADMIN_EMAIL = os.getenv("SUPERADMIN_EMAIL", "").strip().casefold()
OTP_SECRET = os.getenv("OTP_SECRET", SECRET).encode("utf-8")
if os.getenv("ENVIRONMENT") == "production" and len(OTP_SECRET) < 32:
    raise RuntimeError("Set OTP_SECRET or use a JWT_SECRET of at least 32 characters")

try:
    SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
except ValueError as error:
    raise RuntimeError("SMTP_PORT must be a valid port number") from error

SMTP_HOST = os.getenv("SMTP_HOST", "").strip()
SMTP_USER = os.getenv("SMTP_USER", "").strip()
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "").strip().replace(" ", "")
SMTP_FROM = os.getenv("SMTP_FROM", "").strip() or SMTP_USER
SMTP_USE_TLS = os.getenv("SMTP_USE_TLS", "true").strip().casefold() in {"1", "true", "yes"}
EMAIL_PROVIDER = os.getenv("EMAIL_PROVIDER", "smtp").strip().lower()
EMAIL_FROM = os.getenv("EMAIL_FROM", SMTP_FROM).strip() or SMTP_USER
GMAIL_CLIENT_ID = os.getenv("GMAIL_CLIENT_ID", "").strip()
GMAIL_CLIENT_SECRET = os.getenv("GMAIL_CLIENT_SECRET", "").strip()
GMAIL_REFRESH_TOKEN = os.getenv("GMAIL_REFRESH_TOKEN", "").strip()
if EMAIL_PROVIDER not in {"smtp", "gmail_api"}:
    raise RuntimeError("EMAIL_PROVIDER must be 'smtp' or 'gmail_api'")
OTP_TTL = timedelta(minutes=10)
OTP_SEND_WINDOW = timedelta(hours=1)
OTP_SEND_LIMIT = 3
OTP_VERIFY_LIMIT = 5

hasher = PasswordHasher()
oauth = OAuth2PasswordBearer(tokenUrl="/api/auth/login")


class AuthChallenge(Base):
    __tablename__ = "auth_challenges"
    __table_args__ = (
        UniqueConstraint("email", "purpose", name="uq_auth_challenges_email_purpose"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(255), index=True)
    purpose: Mapped[str] = mapped_column(String(32))
    code_digest: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    window_started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    sends_in_window: Mapped[int] = mapped_column(Integer, default=0)
    name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    password_hash: Mapped[str | None] = mapped_column(String(512), nullable=True)


class LoginData(BaseModel):
    email: EmailStr
    password: str


class RegisterData(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=10, max_length=128)


class EmailData(BaseModel):
    email: EmailStr


class OtpData(BaseModel):
    email: EmailStr
    otp: str = Field(pattern=r"^\d{6}$")


class ResetPasswordData(OtpData):
    new_password: str = Field(min_length=10, max_length=128)


def is_superadmin(user: User) -> bool:
    return bool(SUPERADMIN_EMAIL) and user.email.casefold() == SUPERADMIN_EMAIL


def token_for(user: User) -> dict:
    expiry = datetime.now(timezone.utc) + timedelta(hours=12)
    token = jwt.encode({"sub": str(user.id), "exp": expiry}, SECRET, algorithm="HS256")
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "is_superadmin": is_superadmin(user),
        },
    }


def require_user(
    token: str = Depends(oauth), db: Session = Depends(db_session)
) -> User:
    try:
        user_id = int(jwt.decode(token, SECRET, algorithms=["HS256"])["sub"])
    except (JWTError, ValueError, KeyError) as error:
        raise HTTPException(
            401, "Invalid or expired token", headers={"WWW-Authenticate": "Bearer"}
        ) from error
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(
            401, "User not found", headers={"WWW-Authenticate": "Bearer"}
        )
    return user


def require_superadmin(user: User = Depends(require_user)) -> User:
    if not SUPERADMIN_EMAIL:
        raise HTTPException(503, "Super-admin email is not configured")
    if not is_superadmin(user):
        raise HTTPException(403, "Super-admin access required")
    return user


def ensure_mail_configured() -> None:
    if not EMAIL_FROM:
        raise HTTPException(503, "Email delivery is not configured on the server")
    if EMAIL_PROVIDER == "gmail_api":
        if not GMAIL_CLIENT_ID or not GMAIL_CLIENT_SECRET or not GMAIL_REFRESH_TOKEN:
            raise HTTPException(503, "Gmail API OAuth credentials are not configured")
        return
    if not SMTP_HOST:
        raise HTTPException(503, "SMTP email delivery is not configured on the server")
    if SMTP_USER and not smtp_password():
        raise HTTPException(503, "SMTP_PASSWORD is missing; configure the Gmail app password")


def smtp_password() -> str:
    password = SMTP_PASSWORD or os.getenv("SMTP_PASSWORD", "")
    if not password and os.getenv("ENVIRONMENT") != "production":
        local_env = os.path.join(os.path.dirname(os.path.dirname(__file__)), ".env")
        password = str(dotenv_values(local_env).get("SMTP_PASSWORD") or "")
    return password.strip().replace(" ", "")


def send_otp_email(email: str, purpose: str, code: str) -> None:
    ensure_mail_configured()
    message = EmailMessage()
    message["Subject"] = (
        "Verify your Sense Studio email"
        if purpose == "registration"
        else "Your Sense Studio password reset code"
    )
    message["From"] = EMAIL_FROM
    message["To"] = email
    message.set_content(
        f"Your Sense Studio one-time code is {code}.\n\n"
        "It expires in 10 minutes and can only be used once. "
        "If you did not request this code, you can ignore this email."
    )

    try:
        if EMAIL_PROVIDER == "gmail_api":
            send_via_gmail_api(
                message,
                GMAIL_CLIENT_ID,
                GMAIL_CLIENT_SECRET,
                GMAIL_REFRESH_TOKEN,
            )
        elif SMTP_PORT == 465:
            with smtplib.SMTP_SSL(
                SMTP_HOST, SMTP_PORT, timeout=10, context=ssl.create_default_context()
            ) as server:
                if SMTP_USER:
                    server.login(SMTP_USER, smtp_password())
                server.send_message(message)
        else:
            with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=10) as server:
                if SMTP_USE_TLS:
                    server.starttls(context=ssl.create_default_context())
                if SMTP_USER:
                    server.login(SMTP_USER, smtp_password())
                server.send_message(message)
    except (OSError, smtplib.SMTPException, EmailDeliveryError) as error:
        logger.exception("OTP email delivery failed using provider %s", EMAIL_PROVIDER)
        raise HTTPException(503, "Could not deliver the email code") from error


def digest_otp(email: str, purpose: str, otp: str) -> str:
    value = f"{purpose}:{email}:{otp}".encode("utf-8")
    return hmac.new(OTP_SECRET, value, hashlib.sha256).hexdigest()


def issue_otp(
    db: Session,
    email: str,
    purpose: str,
    name: str | None = None,
    password_hash: str | None = None,
) -> None:
    now = datetime.now(timezone.utc)
    challenge = db.scalar(
        select(AuthChallenge)
        .where(AuthChallenge.email == email, AuthChallenge.purpose == purpose)
        .with_for_update()
    )

    if challenge and now - challenge.window_started_at < OTP_SEND_WINDOW:
        if challenge.sends_in_window >= OTP_SEND_LIMIT:
            retry_after = max(
                1,
                int(
                    (challenge.window_started_at + OTP_SEND_WINDOW - now).total_seconds()
                ),
            )
            raise HTTPException(
                429,
                "Too many email-code requests. Try again later.",
                headers={"Retry-After": str(retry_after)},
            )
        challenge.sends_in_window += 1
    elif challenge:
        challenge.window_started_at = now
        challenge.sends_in_window = 1
    else:
        challenge = AuthChallenge(
            email=email,
            purpose=purpose,
            code_digest="",
            expires_at=now,
            window_started_at=now,
            sends_in_window=1,
        )
        db.add(challenge)

    otp = f"{secrets.randbelow(1_000_000):06d}"
    challenge.code_digest = digest_otp(email, purpose, otp)
    challenge.created_at = now
    challenge.expires_at = now + OTP_TTL
    challenge.attempts = 0
    if purpose == "registration":
        challenge.name = name
        challenge.password_hash = password_hash

    try:
        db.flush()
        send_otp_email(email, purpose, otp)
        db.commit()
    except HTTPException:
        db.rollback()
        raise


def challenge_for_verification(
    db: Session, email: str, purpose: str, otp: str
) -> AuthChallenge:
    challenge = db.scalar(
        select(AuthChallenge)
        .where(AuthChallenge.email == email, AuthChallenge.purpose == purpose)
        .with_for_update()
    )
    now = datetime.now(timezone.utc)
    if (
        not challenge
        or challenge.expires_at <= now
        or challenge.attempts >= OTP_VERIFY_LIMIT
    ):
        if challenge and challenge.expires_at <= now:
            db.delete(challenge)
            db.commit()
        raise HTTPException(400, "Invalid or expired email code")

    expected = digest_otp(email, purpose, otp)
    if not hmac.compare_digest(challenge.code_digest, expected):
        challenge.attempts += 1
        db.commit()
        raise HTTPException(400, "Invalid or expired email code")
    return challenge


@router.post("/register/request-otp", status_code=202)
def request_registration_code(
    data: RegisterData, db: Session = Depends(db_session)
) -> dict:
    ensure_mail_configured()
    email = str(data.email).strip().casefold()
    existing = db.scalar(select(User).where(User.email == email))
    if not existing:
        issue_otp(
            db,
            email,
            "registration",
            name=data.name.strip(),
            password_hash=hasher.hash(data.password),
        )
    return {"message": "If registration is available, a verification code was emailed."}


@router.post("/register/verify-otp", status_code=201)
def verify_registration_code(data: OtpData, db: Session = Depends(db_session)) -> dict:
    email = str(data.email).strip().casefold()
    challenge = challenge_for_verification(db, email, "registration", data.otp)
    if not challenge.name or not challenge.password_hash:
        raise HTTPException(400, "Invalid or expired email code")
    if db.scalar(select(User.id).where(User.email == email)):
        db.delete(challenge)
        db.commit()
        raise HTTPException(409, "Email is already registered")

    user = User(
        email=email,
        name=challenge.name,
        password_hash=challenge.password_hash,
    )
    db.add(user)
    db.delete(challenge)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(409, "Email is already registered") from error
    db.refresh(user)
    return token_for(user)


@router.post("/login")
def login(data: LoginData, db: Session = Depends(db_session)) -> dict:
    email = str(data.email).strip().casefold()
    user = db.scalar(select(User).where(User.email == email))
    if not user:
        raise HTTPException(401, "Invalid email or password")
    try:
        hasher.verify(user.password_hash, data.password)
    except VerifyMismatchError as error:
        raise HTTPException(401, "Invalid email or password") from error
    return token_for(user)


@router.post("/password-reset/request-otp", status_code=202)
def request_password_reset(
    data: EmailData, db: Session = Depends(db_session)
) -> dict:
    ensure_mail_configured()
    email = str(data.email).strip().casefold()
    user = db.scalar(select(User).where(User.email == email))
    if user:
        issue_otp(db, email, "password_reset")
    return {"message": "If the account exists, a password-reset code was emailed."}


@router.post("/password-reset/verify-otp")
def verify_password_reset(
    data: ResetPasswordData, db: Session = Depends(db_session)
) -> dict:
    email = str(data.email).strip().casefold()
    challenge = challenge_for_verification(db, email, "password_reset", data.otp)
    user = db.scalar(select(User).where(User.email == email))
    if not user:
        db.delete(challenge)
        db.commit()
        raise HTTPException(400, "Invalid or expired email code")

    user.password_hash = hasher.hash(data.new_password)
    db.delete(challenge)
    db.commit()
    return {"message": "Password updated. You can now sign in."}


@router.get("/me")
def me(user: User = Depends(require_user)) -> dict:
    return {
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "is_superadmin": is_superadmin(user),
    }
