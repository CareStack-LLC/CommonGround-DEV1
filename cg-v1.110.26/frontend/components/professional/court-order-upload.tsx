"use client";

import { useState } from "react";
import { Upload, FileText, AlertCircle, CheckCircle2, Lock } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

interface CourtOrderUploadProps {
  open: boolean;
  onClose: () => void;
  onComplete: (data: ExtractedCourtOrderData) => void;
  token: string;
}

interface ExtractedCourtOrderData {
  parent_a_name?: string;
  parent_b_name?: string;
  children?: Array<{
    name: string;
    birthdate?: string;
    confidence: "high" | "medium" | "low";
  }>;
  case_number?: string;
  jurisdiction?: string;
  custody_split?: string;
  schedule?: unknown;
  child_support_amount?: number;
  child_support_frequency?: string;
  restrictions?: string[];
  confidence_scores?: Record<string, number>;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const formatDollars = (amount: number) =>
  `$${Math.abs(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Show a YYYY-MM-DD date as "March 4, 2026"; anything else is shown as written. */
const formatFullDate = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).toLocaleDateString(
    "en-US",
    { month: "long", day: "numeric", year: "numeric" }
  );
};

export function CourtOrderUpload({
  open,
  onClose,
  onComplete,
  token,
}: CourtOrderUploadProps) {
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [extractedData, setExtractedData] = useState<ExtractedCourtOrderData | null>(null);
  const [step, setStep] = useState<"upload" | "review" | "confirm">("upload");
  const [error, setError] = useState<string | null>(null);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile && selectedFile.type === "application/pdf") {
      setFile(selectedFile);
      setError(null);
    } else {
      setError("That file isn't a PDF. Choose a PDF file to continue.");
    }
  };

  const handleUploadAndExtract = async () => {
    if (!file) return;

    setUploading(true);
    setError(null);

    try {
      // Step 1: Upload file
      const formData = new FormData();
      formData.append("file", file);

      const uploadResponse = await fetch(
        `${API_BASE}/api/v1/documents/upload-court-order`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
          },
          body: formData,
        }
      );

      if (!uploadResponse.ok) {
        throw new Error("We couldn't upload this document. Try again in a moment.");
      }

      const uploadData = await uploadResponse.json();
      const documentId = uploadData.document_id;

      setUploading(false);
      setExtracting(true);

      // Step 2: OCR Extraction
      const extractResponse = await fetch(
        `${API_BASE}/api/v1/documents/${documentId}/extract-court-order`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        }
      );

      if (!extractResponse.ok) {
        throw new Error(
          "We uploaded the document but couldn't read its details. Try again, or enter the details by hand."
        );
      }

      const data = await extractResponse.json();
      setExtractedData(data);
      setExtracting(false);
      setStep("review");
    } catch (err) {
      setError(
        err instanceof Error && err.message.startsWith("We ")
          ? err.message
          : "We couldn't process this document. Check your connection and try again."
      );
      setUploading(false);
      setExtracting(false);
    }
  };

  const handleConfirm = () => {
    if (extractedData) {
      onComplete(extractedData);
      handleReset();
    }
  };

  const handleReset = () => {
    setFile(null);
    setExtractedData(null);
    setStep("upload");
    setError(null);
    setUploading(false);
    setExtracting(false);
    onClose();
  };

  const getConfidenceBadge = (confidence: number) => {
    if (confidence >= 0.95) {
      return (
        <Badge className="bg-cg-sage-subtle text-cg-sage-dark border border-cg-sage-tint">
          <CheckCircle2 className="h-3 w-3 mr-1" aria-hidden="true" />
          High confidence
        </Badge>
      );
    } else if (confidence >= 0.75) {
      return (
        <Badge className="bg-cg-amber-subtle text-cg-amber-dark border border-cg-amber-tint">
          <AlertCircle className="h-3 w-3 mr-1" aria-hidden="true" />
          Medium confidence — check this
        </Badge>
      );
    } else {
      return (
        <Badge className="bg-cg-amber-subtle text-cg-amber-dark border border-cg-amber">
          <AlertCircle className="h-3 w-3 mr-1" aria-hidden="true" />
          Low confidence — review required
        </Badge>
      );
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleReset}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl font-semibold text-foreground">
            <FileText className="h-6 w-6 text-cg-sage" aria-hidden="true" />
            Import a court order
          </DialogTitle>
          <DialogDescription>
            Upload a court order or agreement as a PDF. We read the custody schedule, child
            support and case details from it for you to check.
          </DialogDescription>
        </DialogHeader>

        {step === "upload" && (
          <div className="space-y-4">
            {/* File Upload Area */}
            <div className="border-2 border-dashed border-border rounded-2xl p-8 text-center hover:border-cg-sage/40 transition-colors focus-within:ring-2 focus-within:ring-cg-sage focus-within:ring-offset-2">
              <input
                type="file"
                id="court-order-file"
                accept=".pdf,application/pdf"
                onChange={handleFileSelect}
                className="sr-only"
                aria-describedby="court-order-file-help"
                disabled={uploading || extracting}
              />
              <label
                htmlFor="court-order-file"
                className="cursor-pointer flex flex-col items-center gap-3"
              >
                <Upload className="h-8 w-8 text-cg-sage" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-foreground mb-1">
                    Choose a PDF file
                  </p>
                  <p id="court-order-file-help" className="text-sm text-muted-foreground">
                    PDF files only, up to 10 MB
                  </p>
                </div>
              </label>
            </div>

            {file && (
              <Card className="border border-cg-sage/20 bg-cg-sage-subtle rounded-xl">
                <CardContent className="py-3 flex items-center gap-3">
                  <FileText className="h-5 w-5 text-cg-sage" aria-hidden="true" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">
                      {file.name}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {(file.size / 1024 / 1024).toFixed(2)} MB
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setFile(null)}
                    disabled={uploading || extracting}
                    aria-label={`Remove ${file.name}`}
                  >
                    Remove file
                  </Button>
                </CardContent>
              </Card>
            )}

            {(uploading || extracting) && (
              <div className="space-y-2" role="status">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-foreground">
                    {uploading ? "Uploading the court order…" : "Reading the court order…"}
                  </span>
                  <span className="text-muted-foreground">
                    {uploading ? "Step 1 of 2" : "Step 2 of 2"}
                  </span>
                </div>
                <Progress value={uploading ? 50 : 100} className="h-2" aria-label="Import progress" />
              </div>
            )}

            {error && (
              <div role="alert" className="p-3 bg-cg-error-subtle border border-cg-error-subtle rounded-xl flex items-start gap-2">
                <AlertCircle className="h-5 w-5 text-cg-error shrink-0 mt-0.5" aria-hidden="true" />
                <p className="text-sm text-cg-error-dark">{error}</p>
              </div>
            )}
          </div>
        )}

        {step === "review" && extractedData && (
          <div className="space-y-4">
            <div className="p-3 bg-cg-slate-subtle border border-border rounded-xl">
              <p className="text-sm text-foreground">
                <strong>Check the details we read from the document.</strong> Each field shows
                how confident the reading is. Check every field marked medium or low against
                the original order.
              </p>
            </div>

            <div className="space-y-3">
              {/* Case information */}
              <Card>
                <CardContent className="py-4 space-y-3">
                  <h3 className="font-semibold text-sm text-foreground">Case information</h3>

                  {extractedData.case_number && (
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="text-sm text-muted-foreground">Case number</p>
                        <p className="text-sm font-medium text-foreground">
                          {extractedData.case_number}
                        </p>
                      </div>
                      {getConfidenceBadge(extractedData.confidence_scores?.case_number || 1)}
                    </div>
                  )}

                  {extractedData.jurisdiction && (
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="text-sm text-muted-foreground">Jurisdiction</p>
                        <p className="text-sm font-medium text-foreground">
                          {extractedData.jurisdiction}
                        </p>
                      </div>
                      {getConfidenceBadge(extractedData.confidence_scores?.jurisdiction || 1)}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Parents */}
              <Card>
                <CardContent className="py-4 space-y-3">
                  <h3 className="font-semibold text-sm text-foreground">Parents</h3>

                  {extractedData.parent_a_name && (
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="text-sm text-muted-foreground">Parent A (Petitioner)</p>
                        <p className="text-sm font-medium text-foreground">
                          {extractedData.parent_a_name}
                        </p>
                      </div>
                      {getConfidenceBadge(extractedData.confidence_scores?.parent_a_name || 1)}
                    </div>
                  )}

                  {extractedData.parent_b_name && (
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="text-sm text-muted-foreground">Parent B (Respondent)</p>
                        <p className="text-sm font-medium text-foreground">
                          {extractedData.parent_b_name}
                        </p>
                      </div>
                      {getConfidenceBadge(extractedData.confidence_scores?.parent_b_name || 1)}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Children */}
              {extractedData.children && extractedData.children.length > 0 && (
                <Card>
                  <CardContent className="py-4 space-y-3">
                    <h3 className="font-semibold text-sm text-foreground">Children</h3>
                    {extractedData.children.map((child, index) => (
                      <div key={index} className="flex items-start justify-between gap-4">
                        <div>
                          <p className="text-sm text-muted-foreground">Child {index + 1}</p>
                          <p className="text-sm font-medium text-foreground">
                            {child.name}
                            {child.birthdate && (
                              <span className="text-muted-foreground ml-2">
                                (born {formatFullDate(child.birthdate)})
                              </span>
                            )}
                          </p>
                        </div>
                        {getConfidenceBadge(
                          child.confidence === "high" ? 0.95 :
                          child.confidence === "medium" ? 0.80 : 0.60
                        )}
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}

              {/* Court-Ordered Terms */}
              <Card className="border border-cg-slate/20 bg-cg-slate/5 rounded-xl">
                <CardContent className="py-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <Lock className="h-4 w-4 text-cg-slate" aria-hidden="true" />
                    <h3 className="font-semibold text-sm text-foreground">
                      Court-ordered terms
                    </h3>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    These fields are locked once the case is created. To change them,
                    import a new court order.
                  </p>

                  {extractedData.custody_split && (
                    <div>
                      <p className="text-sm text-muted-foreground">Custody split</p>
                      <p className="text-sm font-medium text-foreground">
                        {extractedData.custody_split}
                      </p>
                    </div>
                  )}

                  {extractedData.child_support_amount && (
                    <div>
                      <p className="text-sm text-muted-foreground">Child support</p>
                      <p className="text-sm font-medium text-foreground">
                        {formatDollars(extractedData.child_support_amount)}
                        {extractedData.child_support_frequency &&
                          ` / ${extractedData.child_support_frequency}`}
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={handleReset} disabled={uploading || extracting}>
            Cancel
          </Button>

          {step === "upload" && (
            <Button
              onClick={handleUploadAndExtract}
              disabled={!file || uploading || extracting}
            >
              {uploading || extracting ? (
                <>Importing court order…</>
              ) : (
                <>
                  <Upload className="h-4 w-4 mr-2" aria-hidden="true" />
                  Upload and read document
                </>
              )}
            </Button>
          )}

          {step === "review" && (
            <Button
              onClick={handleConfirm}
            >
              <CheckCircle2 className="h-4 w-4 mr-2" aria-hidden="true" />
              Confirm and create case
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
