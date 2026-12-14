import base64
import re
import uuid
from io import BytesIO

from django.conf import settings
from django.db import transaction
from PIL import Image
from supabase import create_client

from members.models import Member, AdminAccount


FORMAT_MAP = {
    "PNG": ("png", "image/png"),
    "JPEG": ("jpg", "image/jpeg"),
    "WEBP": ("webp", "image/webp"),
    "AVIF": ("avif", "image/avif"),
}

client = create_client(
    settings.SUPABASE_URL,
    settings.SUPABASE_SERVICE_ROLE_KEY,
)
bucket = client.storage.from_(settings.SUPABASE_BUCKET_NAME)

records = []

for obj in Member.objects.exclude(photo_url=""):
    if obj.photo_url.startswith("data:"):
        records.append((obj, "photo_url", "members"))

for obj in AdminAccount.objects.exclude(profile_photo_url=""):
    if obj.profile_photo_url.startswith("data:"):
        records.append((obj, "profile_photo_url", "admins"))

backup = []

for obj, field, folder in records:
    backup.append({
        "model": obj.__class__.__name__,
        "id": obj.pk,
        "field": field,
        "value": getattr(obj, field),
    })

backup_path = __import__("os").path.join(
    __import__("tempfile").gettempdir(),
    "fgc-legacy-photo-backup.json",
)

import json

with open(backup_path, "w", encoding="utf-8") as file:
    json.dump(backup, file)

print(f"Backup created: {backup_path}")
print(f"Photos to migrate: {len(records)}")

if not records:
    print("No Base64 photos found. Nothing to migrate.")
    raise SystemExit

successful = 0
failed = 0

for obj, field, folder in records:
    try:
        original = getattr(obj, field)
        match = re.fullmatch(
            r"data:[^;,]+;base64,(.+)",
            original,
            re.DOTALL,
        )

        if not match:
            raise ValueError("Invalid Base64 data URL.")

        image_bytes = base64.b64decode(match.group(1), validate=True)

        image = Image.open(BytesIO(image_bytes))
        image_format = image.format
        image.verify()

        if image_format not in FORMAT_MAP:
            raise ValueError(f"Unsupported format: {image_format}")

        extension, content_type = FORMAT_MAP[image_format]
        filename = f"{obj.pk}-{uuid.uuid4().hex}.{extension}"
        storage_path = f"legacy/{folder}/{filename}"

        bucket.upload(
            storage_path,
            image_bytes,
            {
                "content-type": content_type,
                "cache-control": "3600",
                "upsert": "false",
            },
        )

        public_url = bucket.get_public_url(storage_path)

        with transaction.atomic():
            setattr(obj, field, public_url)
            obj.save(update_fields=[field])

        successful += 1
        print(f"SUCCESS: {folder} ID {obj.pk} ({image_format})")

    except Exception as exc:
        failed += 1
        print(f"FAILED: {folder} ID {obj.pk}: {exc}")

print(f"\nMigration complete: {successful} successful, {failed} failed.")
print(f"Original backup: {backup_path}")
