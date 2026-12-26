import json
from email.utils import parseaddr
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from django.conf import settings
from django.core.mail import EmailMessage
from django.core.mail.backends.base import BaseEmailBackend


BREVO_EMAIL_URL = "https://api.brevo.com/v3/smtp/email"


class BrevoTemplateEmailMessage(EmailMessage):
    def __init__(self, *args, template_id, template_params, **kwargs):
        super().__init__(*args, **kwargs)
        self.template_id = template_id
        self.template_params = template_params


def _address_payload(address):
    name, email = parseaddr(address)
    if not email:
        raise ValueError("An email sender or recipient address is required.")

    payload = {"email": email}
    if name:
        payload["name"] = name
    return payload


class BrevoEmailBackend(BaseEmailBackend):
    def send_messages(self, email_messages):
        if not email_messages:
            return 0

        api_key = settings.BREVO_API_KEY
        if not api_key:
            raise RuntimeError("BREVO_API_KEY is not configured.")

        sent_count = 0
        for message in email_messages:
            recipients = message.recipients()
            if not recipients:
                continue

            sender = message.from_email or settings.DEFAULT_FROM_EMAIL
            sender_payload = _address_payload(sender)
            if not sender_payload.get("name"):
                sender_payload["name"] = settings.DEFAULT_FROM_NAME

            payload = {
                "sender": sender_payload,
                "to": [_address_payload(address) for address in message.to],
                "subject": message.subject or "",
            }

            if message.cc:
                payload["cc"] = [
                    _address_payload(address) for address in message.cc
                ]
            if message.bcc:
                payload["bcc"] = [
                    _address_payload(address) for address in message.bcc
                ]
            if message.reply_to:
                payload["replyTo"] = _address_payload(message.reply_to[0])

            template_id = getattr(message, "template_id", None)
            if template_id is not None:
                payload["templateId"] = template_id
                payload["params"] = message.template_params
            else:
                if message.content_subtype == "html":
                    payload["htmlContent"] = message.body
                else:
                    payload["textContent"] = message.body

                for content, mimetype in message.alternatives:
                    if mimetype == "text/html":
                        payload["htmlContent"] = content
                    elif mimetype == "text/plain" and "textContent" not in payload:
                        payload["textContent"] = content

            request = Request(
                BREVO_EMAIL_URL,
                data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                headers={
                    "accept": "application/json",
                    "api-key": api_key,
                    "content-type": "application/json",
                },
                method="POST",
            )

            try:
                with urlopen(request, timeout=settings.EMAIL_TIMEOUT):
                    sent_count += 1
            except HTTPError as error:
                response_body = error.read().decode("utf-8", errors="replace")
                if not self.fail_silently:
                    raise RuntimeError(
                        f"Brevo rejected the email (HTTP {error.code}): "
                        f"{response_body}"
                    ) from error
            except (URLError, TimeoutError) as error:
                if not self.fail_silently:
                    raise RuntimeError(
                        f"Could not reach the Brevo email API: {error}"
                    ) from error

        return sent_count
