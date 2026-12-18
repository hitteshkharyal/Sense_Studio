import base64
import json
from email.message import EmailMessage
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


class EmailDeliveryError(RuntimeError):
    pass


def _post(url: str, data: bytes, headers: dict[str, str]) -> bytes:
    request = Request(url, data=data, headers=headers, method="POST")
    try:
        with urlopen(request, timeout=15) as response:
            return response.read()
    except HTTPError as error:
        detail = error.read().decode("utf-8", errors="replace")
        raise EmailDeliveryError(
            f"Email API returned HTTP {error.code}: {detail}"
        ) from error
    except URLError as error:
        raise EmailDeliveryError(f"Could not reach email API: {error.reason}") from error


def send_via_gmail_api(
    message: EmailMessage,
    client_id: str,
    client_secret: str,
    refresh_token: str,
) -> None:
    token_response = _post(
        "https://oauth2.googleapis.com/token",
        urlencode(
            {
                "client_id": client_id,
                "client_secret": client_secret,
                "refresh_token": refresh_token,
                "grant_type": "refresh_token",
            }
        ).encode("utf-8"),
        {"Content-Type": "application/x-www-form-urlencoded"},
    )
    try:
        token_data = json.loads(token_response)
    except json.JSONDecodeError as error:
        raise EmailDeliveryError("Google OAuth returned invalid JSON") from error
    access_token = token_data.get("access_token") if isinstance(token_data, dict) else None
    if not isinstance(access_token, str) or not access_token:
        raise EmailDeliveryError("Google OAuth response did not include an access token")

    raw_message = base64.urlsafe_b64encode(message.as_bytes()).decode("ascii")
    _post(
        "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
        json.dumps({"raw": raw_message}).encode("utf-8"),
        {
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json",
        },
    )
