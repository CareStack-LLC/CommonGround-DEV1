'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { QrCode, Camera, CheckCircle, Loader2, Copy, Check, Keyboard, AlertTriangle } from 'lucide-react';
import { exchangesAPI, CustodyExchangeInstance, QRTokenResponse } from '@/lib/api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { QRCodeSVG } from 'qrcode.react';

interface QRConfirmationProps {
  instance: CustodyExchangeInstance;
  onConfirmComplete?: (instance: CustodyExchangeInstance) => void;
  onClose: () => void;
}

type Mode = 'display' | 'scan';
type ScanMode = 'camera' | 'manual';

/** Minimal surface of html5-qrcode's Html5Qrcode instance that we use. */
interface QrScanner {
  stop: () => Promise<void>;
  clear: () => void;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

/**
 * QR Camera Scanner component using html5-qrcode
 * Dynamically imports the library to avoid SSR issues
 */
function QRCameraScanner({
  onScanSuccess,
  onScanError
}: {
  onScanSuccess: (decodedText: string) => void;
  onScanError?: (error: string) => void;
}) {
  const scannerRef = useRef<QrScanner | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [isStarting, setIsStarting] = useState(true);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    let html5QrCode: import('html5-qrcode').Html5Qrcode | null = null;

    const startScanner = async () => {
      try {
        // Dynamic import to avoid SSR issues
        const { Html5Qrcode } = await import('html5-qrcode');

        if (!mountedRef.current) return;

        const scanner = new Html5Qrcode('qr-scanner-container');
        html5QrCode = scanner;
        scannerRef.current = scanner;

        await scanner.start(
          { facingMode: 'environment' },
          {
            fps: 10,
            qrbox: { width: 200, height: 200 },
            aspectRatio: 1.0,
          },
          (decodedText: string) => {
            if (mountedRef.current) {
              onScanSuccess(decodedText);
            }
          },
          () => {
            // QR scan failure per frame - ignore (this fires constantly while scanning)
          }
        );

        if (mountedRef.current) {
          setIsStarting(false);
        }
      } catch (err: unknown) {
        if (!mountedRef.current) return;

        const errorMsg = errorMessage(err, 'Camera access denied');
        setCameraError(
          errorMsg.includes('NotAllowedError') || errorMsg.includes('Permission')
            ? "We couldn't use your camera because permission was denied. Allow camera access, or enter the code by hand."
            : "We couldn't start your camera. Enter the code by hand instead."
        );
        setIsStarting(false);
        onScanError?.(errorMsg);
      }
    };

    startScanner();

    return () => {
      mountedRef.current = false;
      const scanner = html5QrCode;
      if (scanner) {
        scanner.stop().catch(() => {}).finally(() => scanner.clear());
      }
    };
  }, [onScanSuccess, onScanError]);

  if (cameraError) {
    return (
      <div role="alert" className="bg-cg-amber-subtle border border-cg-amber-subtle rounded-lg p-4 mb-4">
        <div className="flex items-start gap-2">
          <AlertTriangle className="h-5 w-5 text-cg-amber-dark mt-0.5 shrink-0" aria-hidden="true" />
          <p className="text-sm text-cg-amber-dark">{cameraError}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="mb-4">
      <div className="relative rounded-lg overflow-hidden bg-black surface-dark">
        {isStarting && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/80 z-10" role="status">
            <div className="text-center">
              <Loader2 className="h-8 w-8 animate-spin text-white mx-auto mb-2" aria-hidden="true" />
              <p className="text-sm text-white">Starting your camera…</p>
            </div>
          </div>
        )}
        <div id="qr-scanner-container" ref={containerRef} className="w-full" />
      </div>
      <p className="text-sm text-muted-foreground text-center mt-2">
        Point your camera at the QR code on the other parent&apos;s device
      </p>
    </div>
  );
}

export default function QRConfirmation({
  instance,
  onConfirmComplete,
  onClose,
}: QRConfirmationProps) {
  const [mode, setMode] = useState<Mode>('display');
  const [qrToken, setQrToken] = useState<QRTokenResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scanToken, setScanToken] = useState('');
  const [isConfirming, setIsConfirming] = useState(false);
  const [confirmSuccess, setConfirmSuccess] = useState(false);
  const [copied, setCopied] = useState(false);
  const [scanMode, setScanMode] = useState<ScanMode>('camera');

  useEffect(() => {
    let cancelled = false;
    const loadQRToken = async () => {
      try {
        const token = await exchangesAPI.getQRToken(instance.id);
        if (!cancelled) {
          setQrToken(token);
          setError(null);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(errorMessage(err, "We couldn't load the confirmation code. Close this and try again."));
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    loadQRToken();
    return () => {
      cancelled = true;
    };
  }, [instance.id]);

  const handleConfirmQR = useCallback(async (token?: string) => {
    const tokenToUse = token || scanToken.trim();
    if (!tokenToUse) {
      setError('Enter the confirmation code from the other parent’s device.');
      return;
    }

    setIsConfirming(true);
    setError(null);

    try {
      const result = await exchangesAPI.confirmQR(instance.id, tokenToUse);
      setConfirmSuccess(true);
      onConfirmComplete?.(result);
    } catch (err: unknown) {
      setError(errorMessage(err, "That code didn't match. Check it and try again."));
    } finally {
      setIsConfirming(false);
    }
  }, [instance.id, scanToken, onConfirmComplete]);

  const handleScanSuccess = useCallback((decodedText: string) => {
    setScanToken(decodedText);
    // Auto-confirm when QR is scanned
    handleConfirmQR(decodedText);
  }, [handleConfirmQR]);

  const handleScanError = useCallback(() => setScanMode('manual'), []);

  const copyToken = async () => {
    if (qrToken) {
      try {
        await navigator.clipboard.writeText(qrToken.token);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch (err) {
        console.error('Failed to copy:', err);
      }
    }
  };

  const handleOpenChange = (open: boolean) => {
    if (!open) onClose();
  };

  // Success state
  if (confirmSuccess) {
    return (
      <Dialog open onOpenChange={handleOpenChange}>
        <DialogContent className="max-w-md bg-background">
          <div className="text-center">
            <div className="mx-auto w-16 h-16 rounded-full bg-cg-sage-subtle flex items-center justify-center mb-4">
              <CheckCircle className="h-8 w-8 text-cg-sage-dark" aria-hidden="true" />
            </div>

            <DialogHeader className="sm:text-center">
              <DialogTitle className="text-xl font-semibold text-foreground mb-2 text-center">
                Handoff confirmed
              </DialogTitle>
              <DialogDescription className="text-muted-foreground mb-6 text-center">
                Both parents confirmed the handoff. It&apos;s now part of your record.
              </DialogDescription>
            </DialogHeader>

            <Button onClick={onClose} className="w-full">
              Close
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md bg-background max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2 pr-8">
            <QrCode className="h-6 w-6 text-cg-slate" aria-hidden="true" />
            <DialogTitle className="text-xl font-semibold text-foreground">Confirm with a QR code</DialogTitle>
          </div>
          <DialogDescription className="text-muted-foreground">
            Show your code, or scan the other parent&apos;s, to confirm you were both at the handoff.
          </DialogDescription>
        </DialogHeader>

        {/* Mode Toggle */}
        <div className="flex gap-2" role="group" aria-label="Confirmation method">
          <Button
            variant={mode === 'display' ? 'default' : 'outline'}
            onClick={() => setMode('display')}
            aria-pressed={mode === 'display'}
            className="flex-1"
          >
            <QrCode className="h-4 w-4 mr-2" aria-hidden="true" />
            Show my code
          </Button>
          <Button
            variant={mode === 'scan' ? 'default' : 'outline'}
            onClick={() => setMode('scan')}
            aria-pressed={mode === 'scan'}
            className="flex-1"
          >
            <Camera className="h-4 w-4 mr-2" aria-hidden="true" />
            Scan their code
          </Button>
        </div>

        {/* Loading */}
        {isLoading && (
          <div className="flex flex-col items-center justify-center py-12 gap-2" role="status">
            <Loader2 className="h-8 w-8 animate-spin text-cg-slate" aria-hidden="true" />
            <p className="text-sm text-muted-foreground">Loading your confirmation code…</p>
          </div>
        )}

        {/* Error */}
        {error && !isLoading && (
          <div role="alert" className="flex items-start gap-2 bg-cg-error-subtle border border-cg-error-light rounded-lg p-4">
            <AlertTriangle className="h-5 w-5 text-cg-error-dark mt-0.5 shrink-0" aria-hidden="true" />
            <p className="text-cg-error-dark">{error}</p>
          </div>
        )}

        {/* Display Mode - Show Real QR Code */}
        {mode === 'display' && qrToken && !isLoading && (
          <div className="text-center">
            <p className="text-muted-foreground mb-4">
              Show this code to the other parent to confirm the handoff.
            </p>

            {/* Real QR Code via qrcode.react */}
            <div className="bg-card p-6 rounded-lg inline-block mb-4 border border-border">
              <QRCodeSVG
                value={qrToken.token}
                size={192}
                level="M"
                includeMargin={false}
                title="Handoff confirmation QR code"
              />
            </div>

            <p className="text-sm text-muted-foreground mb-2">
              Or share this confirmation code:
            </p>

            <div className="flex items-center gap-2 justify-center">
              <code className="px-3 py-2 bg-secondary rounded text-sm font-mono break-all">
                {qrToken.token.substring(0, 20)}...
              </code>
              <Button
                aria-label={copied ? 'Code copied' : 'Copy confirmation code'}
                variant="outline"
                size="icon"
                onClick={copyToken}
              >
                {copied ? (
                  <Check className="h-4 w-4 text-cg-sage-dark" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden="true" />
                )}
              </Button>
            </div>
          </div>
        )}

        {/* Scan Mode - Camera or Manual Entry */}
        {mode === 'scan' && !isLoading && (
          <div>
            {/* Scan mode toggle */}
            <div className="flex gap-2 mb-4" role="group" aria-label="Scan method">
              <button
                type="button"
                onClick={() => setScanMode('camera')}
                aria-pressed={scanMode === 'camera'}
                className={`flex-1 flex items-center justify-center gap-1.5 px-3 min-h-11 rounded-md text-sm font-medium transition-colors ${
                  scanMode === 'camera'
                    ? 'bg-cg-slate-subtle text-cg-slate-dark border border-cg-slate-light'
                    : 'bg-secondary text-muted-foreground hover:text-foreground'
                }`}
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
                Scan with camera
              </button>
              <button
                type="button"
                onClick={() => setScanMode('manual')}
                aria-pressed={scanMode === 'manual'}
                className={`flex-1 flex items-center justify-center gap-1.5 px-3 min-h-11 rounded-md text-sm font-medium transition-colors ${
                  scanMode === 'manual'
                    ? 'bg-cg-slate-subtle text-cg-slate-dark border border-cg-slate-light'
                    : 'bg-secondary text-muted-foreground hover:text-foreground'
                }`}
              >
                <Keyboard className="h-4 w-4" aria-hidden="true" />
                Enter the code
              </button>
            </div>

            {/* Camera Scanner */}
            {scanMode === 'camera' && (
              <QRCameraScanner
                onScanSuccess={handleScanSuccess}
                onScanError={handleScanError}
              />
            )}

            {/* Manual Entry */}
            {scanMode === 'manual' && (
              <div>
                <p className="text-muted-foreground mb-4">
                  Enter the confirmation code shown on the other parent&apos;s device.
                </p>

                <div className="mb-4">
                  <label htmlFor="qr-confirmation-code" className="block text-sm font-medium text-foreground mb-1">
                    Confirmation code
                  </label>
                  <input
                    id="qr-confirmation-code"
                    type="text"
                    value={scanToken}
                    onChange={(e) => setScanToken(e.target.value)}
                    placeholder="Paste or type the code"
                    className="w-full px-3 min-h-11 border border-input rounded-md bg-background text-foreground placeholder:text-muted-foreground font-mono"
                  />
                </div>
              </div>
            )}

            <Button
              onClick={() => handleConfirmQR()}
              disabled={isConfirming || (!scanToken.trim() && scanMode === 'manual')}
              variant="secondary"
              className="w-full"
            >
              {isConfirming ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                  Confirming handoff…
                </>
              ) : (
                <>
                  <CheckCircle className="h-4 w-4 mr-2" aria-hidden="true" />
                  Confirm handoff
                </>
              )}
            </Button>
          </div>
        )}

        {/* Info */}
        <div className="pt-4 border-t border-border">
          <p className="text-sm text-muted-foreground text-center">
            A QR confirmation shows that both parents were at the handoff.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
