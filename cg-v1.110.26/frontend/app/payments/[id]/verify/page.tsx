'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter, useParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Upload,
  Camera,
  DollarSign,
  Store,
  Loader2,
  AlertCircle,
  CheckCircle,
  X,
  FileText,
  Receipt,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { clearfundAPI, Obligation } from '@/lib/api';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { Button, buttonVariants } from '@/components/ui/button';

function formatCurrency(amount: string | number): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : amount;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(num);
}

function VerifyReceiptContent() {
  const router = useRouter();
  const params = useParams();
  const { user } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [obligation, setObligation] = useState<Obligation | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  // Form state
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const [amount, setAmount] = useState<string>('');
  const [vendorName, setVendorName] = useState<string>('');

  const obligationId = params.id as string;

  useEffect(() => {
    if (!obligationId) return;
    let alive = true;
    clearfundAPI
      .getObligation(obligationId)
      .then((data) => {
        if (!alive) return;
        setObligation(data);
        // Pre-fill amount with total obligation amount
        setAmount(parseFloat(data.total_amount).toFixed(2));
      })
      .catch((err: unknown) => {
        console.error('Error loading obligation:', err);
        if (alive) setError("We couldn't load this expense. Check your connection and try again.");
      })
      .finally(() => {
        if (alive) setIsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [obligationId]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      // Validate file type
      const allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf'];
      if (!allowedTypes.includes(file.type)) {
        setError("That file type isn't supported. Upload a photo (JPEG, PNG, GIF or WebP) or a PDF.");
        return;
      }
      // Validate file size (max 10MB)
      if (file.size > 10 * 1024 * 1024) {
        setError('That file is over 10 MB. Upload a smaller photo or PDF.');
        return;
      }

      setReceiptFile(file);
      setError(null);

      // Create preview for images
      if (file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onloadend = () => {
          setReceiptPreview(reader.result as string);
        };
        reader.readAsDataURL(file);
      } else {
        // For PDFs, show a placeholder
        setReceiptPreview(null);
      }
    }
  };

  const removeFile = () => {
    setReceiptFile(null);
    setReceiptPreview(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleAmountChange = (value: string) => {
    // Only allow numbers and one decimal point
    const cleaned = value.replace(/[^0-9.]/g, '');
    const parts = cleaned.split('.');
    if (parts.length > 2) return;
    if (parts[1] && parts[1].length > 2) return;
    setAmount(cleaned);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!receiptFile) {
      setError('Choose a receipt photo or PDF to upload.');
      return;
    }

    const amountNum = parseFloat(amount);
    if (isNaN(amountNum) || amountNum <= 0) {
      setError('Enter an amount above $0.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      await clearfundAPI.uploadReceiptFile(
        obligationId,
        receiptFile,
        amountNum,
        vendorName || undefined
      );
      setSuccess(true);
      // Redirect back to obligation after short delay
      setTimeout(() => {
        router.push(`/payments/${obligationId}`);
      }, 2000);
    } catch (err: unknown) {
      console.error('Error uploading receipt:', err);
      setError("We couldn't upload this receipt. Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!user) {
    router.push('/login');
    return null;
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center" role="status">
        <div className="text-center">
          <div aria-hidden="true" className="w-12 h-12 border-2 border-cg-sage border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="mt-4 text-muted-foreground">Loading expense…</p>
        </div>
      </div>
    );
  }

  if (!obligation) {
    return (
      <div className="min-h-screen bg-background">
        <Navigation />
        <div className="max-w-2xl mx-auto p-4 sm:p-8">
          <div className="bg-card rounded-2xl border border-border p-8 text-center">
            <div aria-hidden="true" className="w-20 h-20 rounded-full bg-muted flex items-center justify-center mx-auto mb-4">
              <Receipt className="h-10 w-10 text-muted-foreground" />
            </div>
            <h2 className="text-2xl font-bold text-foreground mb-2">We couldn&apos;t find this expense</h2>
            <p className="text-muted-foreground mb-6">
              {error ?? "It may have been removed, or you don't have access to it."} Go back to ClearFund to see your expenses.
            </p>
            <Link href="/payments" className={buttonVariants()}>
              Back to ClearFund
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (success) {
    return (
      <div className="min-h-screen bg-background">
        <Navigation />
        <div className="max-w-2xl mx-auto p-4 sm:p-8">
          <div className="bg-card rounded-2xl border border-border p-8 text-center" role="status">
            <div aria-hidden="true" className="w-20 h-20 rounded-full bg-cg-sage-subtle flex items-center justify-center mx-auto mb-4">
              <CheckCircle className="h-10 w-10 text-cg-sage" />
            </div>
            <h2 className="text-2xl font-bold text-foreground mb-2">Receipt uploaded</h2>
            <p className="text-muted-foreground mb-6">
              The other parent can now review it.
            </p>
            <p className="text-sm text-muted-foreground">Taking you back to the expense…</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-24 lg:pb-8">
      <Navigation />

      {/* Header */}
      <header className="bg-card border-b border-border">
        <div className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <Link
            href={`/payments/${obligationId}`}
            className="inline-flex min-h-11 items-center text-muted-foreground hover:text-foreground mb-2 transition-smooth"
          >
            <ArrowLeft className="h-4 w-4 mr-1" aria-hidden="true" />
            Back to expense
          </Link>

          <h1 className="text-2xl font-bold text-foreground">Upload receipt</h1>
          <p className="text-sm text-muted-foreground truncate max-w-[300px]">
            {obligation.title}
          </p>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Obligation Summary */}
          <div className="bg-card rounded-2xl border border-border p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Total amount</p>
                <p className="text-xl font-bold font-mono text-foreground">
                  {formatCurrency(obligation.total_amount)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-sm text-muted-foreground">Already verified</p>
                <p className="text-lg font-medium font-mono text-cg-sage-dark">
                  {formatCurrency(obligation.amount_verified)}
                </p>
              </div>
            </div>
          </div>

          {/* Receipt Upload */}
          <div className="bg-card rounded-2xl border border-border p-4 sm:p-6">
            <h2 className="font-semibold text-foreground mb-4 flex items-center gap-2">
              <Camera className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              Receipt photo or PDF
            </h2>

            <div className="space-y-4">
              {/* The real file input stays keyboard-focusable; the label is the visible drop area. */}
              <input
                ref={fileInputRef}
                id="receipt-file"
                type="file"
                accept="image/jpeg,image/png,image/gif,image/webp,application/pdf"
                onChange={handleFileChange}
                aria-describedby="receipt-file-help"
                className="peer sr-only"
              />
              {receiptFile ? (
                <div className="border-2 border-dashed rounded-xl p-6 text-center border-cg-sage bg-cg-sage-subtle/30">
                  {receiptPreview ? (
                    <img
                      src={receiptPreview}
                      alt="Preview of the receipt you chose"
                      className="max-h-64 mx-auto rounded-lg object-contain"
                    />
                  ) : (
                    <div className="py-4">
                      <div aria-hidden="true" className="w-16 h-16 rounded-xl bg-cg-slate-subtle flex items-center justify-center mx-auto mb-3">
                        <FileText className="h-8 w-8 text-cg-slate" />
                      </div>
                      <p className="font-medium text-foreground">{receiptFile.name}</p>
                      <p className="text-sm text-muted-foreground mt-1">
                        {(receiptFile.size / 1024).toFixed(1)} KB
                      </p>
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap justify-center gap-2">
                    <label
                      htmlFor="receipt-file"
                      className={buttonVariants({ variant: 'outline', size: 'sm', className: 'min-h-11 cursor-pointer' })}
                    >
                      Choose a different file
                    </label>
                    <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={removeFile}>
                      <X className="h-4 w-4" aria-hidden="true" />
                      Remove file
                    </Button>
                  </div>
                </div>
              ) : (
                <label
                  htmlFor="receipt-file"
                  className="block border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-colors border-border hover:border-cg-sage/50 hover:bg-muted/50 peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--portal-primary)]"
                >
                  <span className="block py-8">
                    <span aria-hidden="true" className="w-16 h-16 rounded-xl bg-muted flex items-center justify-center mx-auto mb-3">
                      <Upload className="h-8 w-8 text-muted-foreground" />
                    </span>
                    <span className="block font-medium text-foreground">Choose a receipt to upload</span>
                  </span>
                </label>
              )}
              <p id="receipt-file-help" className="text-sm text-muted-foreground text-center">
                JPEG, PNG, GIF, WebP, or PDF (max 10 MB)
              </p>
            </div>
          </div>

          {/* Receipt Details */}
          <div className="bg-card rounded-2xl border border-border p-4 sm:p-6">
            <h2 className="font-semibold text-foreground mb-4 flex items-center gap-2">
              <Receipt className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              Receipt details
            </h2>

            <div className="space-y-4">
              {/* Amount */}
              <div>
                <label htmlFor="receipt-amount" className="block text-sm font-medium text-foreground mb-2">
                  Receipt amount in dollars <span className="text-muted-foreground">(required)</span>
                </label>
                <div className="relative">
                  <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  <input
                    id="receipt-amount"
                    aria-describedby="receipt-amount-help"
                    type="text"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => handleAmountChange(e.target.value)}
                    placeholder="0.00"
                    className="w-full min-h-11 pl-10 pr-4 py-3 text-lg font-mono bg-card border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-cg-sage focus:border-cg-sage"
                    required
                  />
                </div>
                <p id="receipt-amount-help" className="text-sm text-muted-foreground mt-1">
                  Enter the total amount shown on the receipt
                </p>
              </div>

              {/* Vendor Name */}
              <div>
                <label htmlFor="receipt-vendor" className="block text-sm font-medium text-foreground mb-2">
                  Store or business name <span className="text-muted-foreground">(optional)</span>
                </label>
                <div className="relative">
                  <Store className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  <input
                    id="receipt-vendor"
                    type="text"
                    value={vendorName}
                    onChange={(e) => setVendorName(e.target.value)}
                    placeholder="e.g., Target, Amazon, CVS"
                    className="w-full min-h-11 pl-10 pr-4 py-3 bg-card border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-cg-sage focus:border-cg-sage"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Error Message */}
          {error && (
            <div role="alert" className="flex items-center gap-3 p-4 bg-cg-error-subtle border border-cg-error/20 rounded-xl">
              <AlertCircle className="h-5 w-5 text-cg-error flex-shrink-0" aria-hidden="true" />
              <p className="text-sm text-cg-error-dark">{error}</p>
            </div>
          )}

          {/* Actions */}
          <div className="flex gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => router.push(`/payments/${obligationId}`)}
              className="flex-1"
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="flex-1"
              disabled={isSubmitting || !receiptFile}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Uploading receipt…
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  Upload receipt
                </>
              )}
            </Button>
          </div>
        </form>
      </main>
    </div>
  );
}

export default function VerifyReceiptPage() {
  return (
    <ProtectedRoute>
      <VerifyReceiptContent />
    </ProtectedRoute>
  );
}
