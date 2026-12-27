
import { useRef, useState } from "react";
import { Camera, Loader2, X } from "lucide-react";
import Avatar from "./Avatar";
import { apiRequest } from "../../lib/apiClient";

const MAX_FILE_SIZE_MB = 3;

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

export default function PhotoUpload({
  firstName,
  lastName,
  value,
  onChange,
  photoType,
  isLoading = false,
}) {
  const inputRef = useRef(null);
  const [error, setError] = useState("");
  const [isUploading, setIsUploading] = useState(false);

  const busy = isLoading || isUploading;

  async function handleFileSelect(event) {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) return;

    if (!ALLOWED_TYPES.includes(file.type)) {
      setError("Please choose a JPEG, PNG, or WebP image.");
      return;
    }

    if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
      setError(`Image must not exceed ${MAX_FILE_SIZE_MB}MB.`);
      return;
    }

    if (!photoType || !["member", "admin"].includes(photoType)) {
      setError("Invalid photo upload type.");
      return;
    }

    setError("");
    setIsUploading(true);

    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("type", photoType);

      const result = await apiRequest("/photos/upload/", {
        method: "POST",
        body: formData,
      });

      if (!result?.photoUrl) {
        throw new Error("The server did not return a photo URL.");
      }

      onChange(result.photoUrl);
    } catch (err) {
      setError(err.message || "Unable to upload photo. Please try again.");
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <div className="flex items-center gap-4">
      <Avatar
        firstName={firstName}
        lastName={lastName}
        photoUrl={value}
        className="h-16 w-16 text-lg"
      />

      <div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Camera className="h-3.5 w-3.5" />
            )}
            {busy
              ? "Uploading..."
              : value
                ? "Change Photo"
                : "Upload Photo"}
          </button>

          {value && (
            <button
              type="button"
              onClick={() => {
                setError("");
                onChange("");
              }}
              disabled={busy}
              aria-label="Remove photo"
              className="inline-flex items-center justify-center rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-[#9e263b] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <p className="mt-1 text-xs text-gray-400">
          JPG, PNG or WebP, up to {MAX_FILE_SIZE_MB}MB.
        </p>

        {error && (
          <p className="mt-1 text-xs text-[#9e263b]">{error}</p>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleFileSelect}
        className="hidden"
      />
    </div>
  );
}
