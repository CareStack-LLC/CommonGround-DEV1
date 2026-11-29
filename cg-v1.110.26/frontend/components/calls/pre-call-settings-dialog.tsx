"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { SensitivityLevel } from "./aria-sensitivity-slider";
import { Loader2, Phone, Video } from "lucide-react";

interface PreCallSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStartCall: (settings: { callType: "video" | "audio"; ariaSensitivity: SensitivityLevel }) => void;
  recipientName: string;
  defaultCallType?: "video" | "audio";
  isLoading?: boolean;
}

export function PreCallSettingsDialog({
  open,
  onOpenChange,
  onStartCall,
  recipientName,
  defaultCallType = "video",
  isLoading = false,
}: PreCallSettingsDialogProps) {
  const [callType, setCallType] = useState<"video" | "audio">(defaultCallType);

  const handleStartCall = () => {
    onStartCall({ callType, ariaSensitivity: "moderate" as SensitivityLevel });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {callType === "video" ? (
              <Video className="w-5 h-5 text-cg-slate" aria-hidden="true" />
            ) : (
              <Phone className="w-5 h-5 text-cg-slate" aria-hidden="true" />
            )}
            Call settings
          </DialogTitle>
          <DialogDescription>
            Choose how you want to call {recipientName}.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-4">
          {/* Call Type Selection */}
          <div className="space-y-2">
            <p id="pre-call-type-label" className="text-sm font-medium text-foreground">
              Call type
            </p>
            <div className="flex gap-2" role="group" aria-labelledby="pre-call-type-label">
              <Button
                type="button"
                variant={callType === "video" ? "default" : "outline"}
                aria-pressed={callType === "video"}
                onClick={() => setCallType("video")}
                className={callType === "video" ? "bg-cg-slate hover:bg-cg-slate-dark" : ""}
              >
                <Video className="w-4 h-4 mr-2" aria-hidden="true" />
                Video
              </Button>
              <Button
                type="button"
                variant={callType === "audio" ? "default" : "outline"}
                aria-pressed={callType === "audio"}
                onClick={() => setCallType("audio")}
                className={callType === "audio" ? "bg-cg-slate hover:bg-cg-slate-dark" : ""}
              >
                <Phone className="w-4 h-4 mr-2" aria-hidden="true" />
                Audio only
              </Button>
            </div>
          </div>

          {/* Recording Notice */}
          <div className="bg-muted border border-border rounded-lg p-3">
            <p className="text-sm text-muted-foreground">
              <span className="font-medium">Recording notice:</span> This call will be recorded
              and transcribed for court documentation purposes. Both participants will be
              notified when the call starts.
            </p>
          </div>
        </div>

        <DialogFooter className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isLoading}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleStartCall}
            disabled={isLoading}
            className="bg-cg-slate hover:bg-cg-slate-dark text-white"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" aria-hidden="true" />
                Connecting…
              </>
            ) : (
              <>
                {callType === "video" ? (
                  <Video className="w-4 h-4 mr-2" aria-hidden="true" />
                ) : (
                  <Phone className="w-4 h-4 mr-2" aria-hidden="true" />
                )}
                {callType === "video" ? "Start video call" : "Start audio call"}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
