"use client";

import { useId, useState } from "react";
import { Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

interface MediaUploadProps {
  label?: string;
  value: string;
  onChange: (url: string) => void;
  onUpload: (file: File) => Promise<string>;
  aspectRatio?: "square" | "video" | "landscape";
  placeholder?: string;
}

export function MediaUpload({
  label,
  value,
  onChange,
  onUpload,
  aspectRatio = "square",
  placeholder = "Upload image",
}: MediaUploadProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState("");
  const inputId = useId();

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset so choosing the same file again (after removing it) still fires onChange.
    e.target.value = "";
    if (!file) return;

    // Validate file type
    if (!file.type.startsWith("image/")) {
      setError("That file isn't an image. Choose a PNG or JPG file.");
      return;
    }

    // Validate file size (max 5MB)
    if (file.size > 5 * 1024 * 1024) {
      setError("That image is larger than 5 MB. Choose a smaller file.");
      return;
    }

    setError("");
    setIsUploading(true);

    try {
      const uploadedUrl = await onUpload(file);
      onChange(uploadedUrl);
    } catch (err) {
      setError("We couldn't upload this image. Try again in a moment.");
      console.error("Upload error:", err);
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemove = () => {
    onChange("");
  };

  const getAspectRatioClass = () => {
    switch (aspectRatio) {
      case "square":
        return "aspect-square";
      case "video":
        return "aspect-video";
      case "landscape":
        return "aspect-[16/10]";
      default:
        return "aspect-square";
    }
  };

  return (
    <div className="space-y-2">
      {label && (
        <Label htmlFor={value ? undefined : inputId} className="text-foreground font-semibold">
          {label}
        </Label>
      )}

      <div className={`relative ${getAspectRatioClass()} w-full max-w-md rounded-lg border-2 border-dashed border-border overflow-hidden focus-within:ring-2 focus-within:ring-cg-sage focus-within:ring-offset-2`}>
        {value ? (
          <>
            <img
              src={value.startsWith("http") ? value : `${process.env.NEXT_PUBLIC_API_URL || ""}${value}`}
              alt={label ? `${label} preview` : "Uploaded image preview"}
              className="w-full h-full object-cover"
            />
            <Button
              aria-label={label ? `Remove ${label.toLowerCase()}` : "Remove image"}
              type="button"
              variant="outline"
              size="icon"
              className="absolute top-2 right-2 bg-card"
              onClick={handleRemove}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </>
        ) : (
          <label
            htmlFor={inputId}
            className="flex flex-col items-center justify-center w-full h-full cursor-pointer hover:bg-muted transition-colors"
          >
            <input
              id={inputId}
              type="file"
              className="sr-only"
              accept="image/*"
              onChange={handleFileChange}
              disabled={isUploading}
            />
            <div className="flex flex-col items-center justify-center p-6 text-center">
              {isUploading ? (
                <div role="status" className="flex flex-col items-center">
                  <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-cg-sage mb-3" aria-hidden="true" />
                  <p className="text-sm text-muted-foreground">Uploading image…</p>
                </div>
              ) : (
                <>
                  <Upload className="h-10 w-10 text-muted-foreground mb-3" aria-hidden="true" />
                  <p className="text-sm font-medium text-foreground">{placeholder}</p>
                  <p className="text-sm text-muted-foreground mt-1">PNG or JPG, up to 5 MB</p>
                </>
              )}
            </div>
          </label>
        )}
      </div>

      {error && (
        <p role="alert" className="text-sm text-cg-error">{error}</p>
      )}
    </div>
  );
}
