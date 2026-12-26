import json
from io import BytesIO
from types import SimpleNamespace
from urllib.error import HTTPError
from unittest.mock import patch

from django.core.mail import EmailMultiAlternatives
from django.test import SimpleTestCase, override_settings

from members.email_backend import (
    BREVO_EMAIL_URL,
    BrevoEmailBackend,
    BrevoTemplateEmailMessage,
)
from members.email_notifications import send_admin_account_created_email


class BrevoEmailBackendTests(SimpleTestCase):
    @override_settings(
        BREVO_API_KEY="test-api-key",
        DEFAULT_FROM_EMAIL="verified@example.com",
        DEFAULT_FROM_NAME="FGC Olugoke",
        EMAIL_TIMEOUT=7,
    )
    @patch("members.email_backend.urlopen")
    def test_sends_text_and_html_content_via_brevo(self, mock_urlopen):
        mock_urlopen.return_value.__enter__.return_value = BytesIO(b"{}")
        message = EmailMultiAlternatives(
            subject="Reset password",
            body="Plain text reset link",
            from_email="FGC Olugoke <verified@example.com>",
            to=["Member <member@example.com>"],
            cc=["leader@example.com"],
            reply_to=["support@example.com"],
        )
        message.attach_alternative("<p>Reset link</p>", "text/html")

        sent = BrevoEmailBackend().send_messages([message])

        self.assertEqual(sent, 1)
        request = mock_urlopen.call_args.args[0]
        self.assertEqual(request.full_url, BREVO_EMAIL_URL)
        self.assertEqual(request.get_header("Api-key"), "test-api-key")
        self.assertEqual(mock_urlopen.call_args.kwargs["timeout"], 7)
        self.assertEqual(
            json.loads(request.data),
            {
                "sender": {
                    "email": "verified@example.com",
                    "name": "FGC Olugoke",
                },
                "to": [
                    {"email": "member@example.com", "name": "Member"},
                ],
                "cc": [{"email": "leader@example.com"}],
                "replyTo": {"email": "support@example.com"},
                "subject": "Reset password",
                "textContent": "Plain text reset link",
                "htmlContent": "<p>Reset link</p>",
            },
        )

    @override_settings(BREVO_API_KEY="")
    def test_missing_api_key_fails_explicitly(self):
        message = EmailMultiAlternatives(
            "Subject",
            "Body",
            "verified@example.com",
            ["member@example.com"],
        )

        with self.assertRaisesMessage(RuntimeError, "BREVO_API_KEY is not configured"):
            BrevoEmailBackend().send_messages([message])

    @override_settings(
        BREVO_API_KEY="test-api-key",
        DEFAULT_FROM_EMAIL="verified@example.com",
        DEFAULT_FROM_NAME="FGC Olugoke",
        EMAIL_TIMEOUT=7,
    )
    @patch("members.email_backend.urlopen")
    def test_sends_password_reset_template_and_parameters(self, mock_urlopen):
        mock_urlopen.return_value.__enter__.return_value = BytesIO(b"{}")
        message = BrevoTemplateEmailMessage(
            subject="Reset your password",
            body="Local terminal fallback with the reset URL",
            from_email="verified@example.com",
            to=["member@example.com"],
            template_id=3,
            template_params={
                "FIRSTNAME": "Ada",
                "RESET_URL": "https://example.com/reset-password/token",
            },
        )

        sent = BrevoEmailBackend().send_messages([message])

        self.assertEqual(sent, 1)
        request = mock_urlopen.call_args.args[0]
        payload = json.loads(request.data)
        self.assertEqual(payload["templateId"], 3)
        self.assertEqual(
            payload["params"],
            {
                "FIRSTNAME": "Ada",
                "RESET_URL": "https://example.com/reset-password/token",
            },
        )
        self.assertNotIn("textContent", payload)
        self.assertNotIn("htmlContent", payload)

    @override_settings(
        EMAIL_BACKEND="members.email_backend.BrevoEmailBackend",
        BREVO_API_KEY="test-api-key",
        DEFAULT_FROM_EMAIL="verified@example.com",
        DEFAULT_FROM_NAME="FGC Olugoke",
        EMAIL_TIMEOUT=7,
        FRONTEND_URL="https://fgc.example.com/",
    )
    @patch("members.email_backend.urlopen")
    def test_admin_account_email_uses_template_four(self, mock_urlopen):
        mock_urlopen.return_value.__enter__.return_value = BytesIO(b"{}")
        user = SimpleNamespace(first_name="Ada", email="ada@example.com")

        sent = send_admin_account_created_email(user, "temporary-password")

        self.assertEqual(sent, 1)
        request = mock_urlopen.call_args.args[0]
        payload = json.loads(request.data)
        self.assertEqual(payload["templateId"], 4)
        self.assertEqual(
            payload["params"],
            {
                "FIRSTNAME": "Ada",
                "EMAIL": "ada@example.com",
                "TEMPORARY_PASSWORD": "temporary-password",
                "LOGIN_URL": "https://fgc.example.com",
            },
        )

    @override_settings(
        BREVO_API_KEY="test-api-key",
        DEFAULT_FROM_EMAIL="verified@example.com",
        DEFAULT_FROM_NAME="FGC Olugoke",
        EMAIL_TIMEOUT=7,
    )
    @patch(
        "members.email_backend.urlopen",
        side_effect=HTTPError(
            BREVO_EMAIL_URL,
            401,
            "Unauthorized",
            {},
            BytesIO(b'{"message":"Invalid API key"}'),
        ),
    )
    def test_provider_errors_are_reported_without_hiding_failure(self, _mock_urlopen):
        message = EmailMultiAlternatives(
            "Subject",
            "Body",
            "verified@example.com",
            ["member@example.com"],
        )

        with self.assertRaisesRegex(
            RuntimeError,
            r"Brevo rejected the email \(HTTP 401\):.*Invalid API key",
        ):
            BrevoEmailBackend().send_messages([message])

    @patch("members.email_backend.urlopen")
    def test_empty_message_list_does_not_require_api_key(self, mock_urlopen):
        self.assertEqual(BrevoEmailBackend().send_messages([]), 0)
        mock_urlopen.assert_not_called()
