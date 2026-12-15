
import json
import urllib.request
import urllib.error

from django.conf import settings
from django.core.mail.backends.base import BaseEmailBackend


class GoogleAppsScriptEmailBackend(BaseEmailBackend):
    def send_messages(self, email_messages):
        if not email_messages:
            return 0

        endpoint = settings.EMAIL_APPS_SCRIPT_URL
        secret = settings.EMAIL_APPS_SCRIPT_SECRET

        if not endpoint or not secret:
            raise RuntimeError(
                "Google Apps Script email settings are missing."
            )

        sent_count = 0

        for message in email_messages:
            recipients = message.recipients()

            if not recipients:
                continue

            payload = {
                "secret": secret,
                "to": ",".join(recipients),
                "subject": message.subject or "",
                "body": message.body or "",
            }

            request = urllib.request.Request(
                endpoint,
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )

            try:
                with urllib.request.urlopen(request, timeout=30) as response:
                    result = json.loads(
                        response.read().decode("utf-8")
                    )

                if not result.get("ok"):
                    raise RuntimeError(
                        result.get("error", "Email sending failed.")
                    )

                sent_count += 1

            except urllib.error.URLError as error:
                raise RuntimeError(
                    f"Could not reach Google Apps Script: {error}"
                ) from error

        return sent_count
