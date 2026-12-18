import base64
import json
import unittest
from email.message import EmailMessage
from unittest.mock import MagicMock, patch
from urllib.parse import parse_qs

from app import email_delivery


class GmailApiDeliveryTests(unittest.TestCase):
    def test_refreshes_access_token_and_sends_encoded_message(self):
        token_response = MagicMock()
        token_response.__enter__.return_value.read.return_value = b'{"access_token":"access-token"}'
        send_response = MagicMock()
        send_response.__enter__.return_value.read.return_value = b"{}"
        message = EmailMessage()
        message["From"] = "sender@example.com"
        message["To"] = "recipient@example.com"
        message["Subject"] = "Reset code"
        message.set_content("Your code is 123456")

        with patch.object(
            email_delivery,
            "urlopen",
            side_effect=[token_response, send_response],
        ) as urlopen:
            email_delivery.send_via_gmail_api(
                message, "client-id", "client-secret", "refresh-token"
            )

        token_request = urlopen.call_args_list[0].args[0]
        self.assertEqual(
            parse_qs(token_request.data.decode("utf-8"))["refresh_token"],
            ["refresh-token"],
        )

        send_request = urlopen.call_args_list[1].args[0]
        self.assertEqual(
            send_request.get_header("Authorization"),
            "Bearer access-token",
        )
        raw_message = json.loads(send_request.data)["raw"]
        decoded_message = base64.urlsafe_b64decode(raw_message).decode("utf-8")
        self.assertIn("recipient@example.com", decoded_message)
        self.assertIn("Your code is 123456", decoded_message)


if __name__ == "__main__":
    unittest.main()
