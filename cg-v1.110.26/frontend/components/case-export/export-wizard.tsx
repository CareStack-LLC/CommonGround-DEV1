'use client';

import { useState, type KeyboardEvent } from 'react';
import { Scale, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { exportsAPI, PackageType, ClaimType, RedactionLevel } from '@/lib/api';

interface ExportWizardProps {
  caseId: string;
  caseName: string;
  onSuccess?: () => void;
  onCancel?: () => void;
}

type WizardStep = 'type' | 'details' | 'sections' | 'review';

export function ExportWizard({ caseId, caseName, onSuccess, onCancel }: ExportWizardProps) {
  const router = useRouter();
  const [currentStep, setCurrentStep] = useState<WizardStep>('type');
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form state
  const [packageType, setPackageType] = useState<PackageType>('court');
  const [claimType, setClaimType] = useState<ClaimType | undefined>();
  const [claimDescription, setClaimDescription] = useState('');
  const [dateStart, setDateStart] = useState(() => {
    const date = new Date();
    date.setMonth(date.getMonth() - 3);
    return date.toISOString().split('T')[0];
  });
  const [dateEnd, setDateEnd] = useState(() => new Date().toISOString().split('T')[0]);
  const [redactionLevel, setRedactionLevel] = useState<RedactionLevel>('standard');
  const [messageContentRedacted, setMessageContentRedacted] = useState(false);
  const [selectedSections, setSelectedSections] = useState<string[]>([]);

  const sectionTypes = exportsAPI.getSectionTypes();
  const claimTypes = exportsAPI.getClaimTypes();

  const handleSectionToggle = (sectionValue: string) => {
    setSelectedSections(prev =>
      prev.includes(sectionValue)
        ? prev.filter(s => s !== sectionValue)
        : [...prev, sectionValue]
    );
  };

  const selectAllSections = () => {
    setSelectedSections(sectionTypes.map(s => s.value));
  };

  const clearAllSections = () => {
    setSelectedSections([]);
  };

  const handleCardKeyDown = (e: KeyboardEvent<HTMLDivElement>, value: PackageType) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setPackageType(value);
    }
  };

  const handleGenerate = async () => {
    setIsGenerating(true);
    setError(null);

    try {
      await exportsAPI.create({
        case_id: caseId,
        package_type: packageType,
        date_start: dateStart,
        date_end: dateEnd,
        claim_type: packageType === 'investigation' ? claimType : undefined,
        claim_description: packageType === 'investigation' ? claimDescription : undefined,
        redaction_level: redactionLevel,
        sections: selectedSections.length > 0 ? selectedSections : undefined,
        message_content_redacted: messageContentRedacted,
      });

      if (onSuccess) {
        onSuccess();
      } else {
        router.push(`/cases/${caseId}/exports`);
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "We couldn't create this export. Check your connection and try again."
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const renderStepIndicator = () => {
    const steps = [
      { key: 'type', label: 'Package type' },
      { key: 'details', label: 'Details' },
      { key: 'sections', label: 'Sections' },
      { key: 'review', label: 'Review' },
    ];

    const currentIndex = steps.findIndex(s => s.key === currentStep);

    return (
      <ol className="flex items-center justify-between mb-8" aria-label="Export steps">
        {steps.map((step, index) => (
          <li
            key={step.key}
            className="flex items-center"
            aria-current={index === currentIndex ? 'step' : undefined}
          >
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                index <= currentIndex
                  ? 'bg-cg-slate text-white'
                  : 'bg-muted text-muted-foreground'
              }`}
              aria-hidden="true"
            >
              {index + 1}
            </div>
            <span
              className={`ml-2 text-sm ${
                index <= currentIndex ? 'text-foreground' : 'text-muted-foreground'
              }`}
            >
              {step.label}
            </span>
            {index < steps.length - 1 && (
              <div
                className={`w-12 h-0.5 mx-4 ${
                  index < currentIndex ? 'bg-cg-slate' : 'bg-muted'
                }`}
                aria-hidden="true"
              />
            )}
          </li>
        ))}
      </ol>
    );
  };

  const renderTypeStep = () => (
    <div className="space-y-6">
      <div>
        <h3 id="export-type-heading" className="text-lg font-medium mb-4">What type of export do you need?</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4" role="radiogroup" aria-labelledby="export-type-heading">
          <Card
            role="radio"
            aria-checked={packageType === 'court'}
            tabIndex={0}
            className={`cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-slate ${
              packageType === 'court'
                ? 'ring-2 ring-cg-slate bg-cg-slate-subtle'
                : 'hover:bg-muted'
            }`}
            onClick={() => setPackageType('court')}
            onKeyDown={(e) => handleCardKeyDown(e, 'court')}
          >
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <Scale className="h-6 w-6 text-cg-slate" aria-hidden="true" />
                Court filing package
              </CardTitle>
              <CardDescription>
                Comprehensive summary of all case data for legal filings
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="text-sm text-muted-foreground space-y-1">
                <li>&#x2022; All 8 standard sections included</li>
                <li>&#x2022; Complete compliance overview</li>
                <li>&#x2022; Full date range coverage</li>
                <li>&#x2022; SHA-256 integrity verification</li>
              </ul>
            </CardContent>
          </Card>

          <Card
            role="radio"
            aria-checked={packageType === 'investigation'}
            tabIndex={0}
            className={`cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-slate ${
              packageType === 'investigation'
                ? 'ring-2 ring-cg-slate bg-cg-slate-subtle'
                : 'hover:bg-muted'
            }`}
            onClick={() => setPackageType('investigation')}
            onKeyDown={(e) => handleCardKeyDown(e, 'investigation')}
          >
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <Search className="h-6 w-6 text-cg-slate" aria-hidden="true" />
                Investigation package
              </CardTitle>
              <CardDescription>
                Focused report for a specific concern or claim
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="text-sm text-muted-foreground space-y-1">
                <li>&#x2022; Targeted to specific claim type</li>
                <li>&#x2022; Relevant sections only</li>
                <li>&#x2022; Does not determine fault</li>
                <li>&#x2022; Includes neutral disclaimer</li>
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>

      <div className="flex justify-between pt-4">
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button onClick={() => setCurrentStep('details')}>
          Continue
        </Button>
      </div>
    </div>
  );

  const renderDetailsStep = () => (
    <div className="space-y-6">
      <h3 className="text-lg font-medium">Export details</h3>

      {packageType === 'investigation' && (
        <div className="space-y-4 p-4 bg-cg-amber-subtle rounded-lg border border-cg-amber-subtle">
          <div>
            <Label htmlFor="claimType">Claim type (required)</Label>
            <select
              id="claimType"
              className="mt-1 block w-full h-11 rounded-md border border-input bg-card px-3 py-2"
              value={claimType || ''}
              onChange={(e) => setClaimType(e.target.value as ClaimType)}
            >
              <option value="">Choose a claim type</option>
              {claimTypes.map(ct => (
                <option key={ct.value} value={ct.value}>{ct.label}</option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="claimDescription">Describe your concern</Label>
            <textarea
              id="claimDescription"
              className="mt-1 block w-full rounded-md border border-input px-3 py-2"
              rows={3}
              placeholder="Briefly describe what you want to look into"
              aria-describedby="claimDescriptionCount"
              value={claimDescription}
              onChange={(e) => setClaimDescription(e.target.value)}
              maxLength={1000}
            />
            <p id="claimDescriptionCount" className="mt-1 text-sm text-muted-foreground">{claimDescription.length}/1000 characters</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <Label htmlFor="dateStart">Start date (required)</Label>
          <Input
            id="dateStart"
            type="date"
            value={dateStart}
            onChange={(e) => setDateStart(e.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="dateEnd">End date (required)</Label>
          <Input
            id="dateEnd"
            type="date"
            value={dateEnd}
            onChange={(e) => setDateEnd(e.target.value)}
          />
        </div>
      </div>

      <fieldset>
        <legend className="text-sm font-medium leading-none">Redaction level</legend>
        <div className="mt-2 space-y-2">
          {[
            { value: 'none', label: 'None', desc: 'No PII redaction (full disclosure)' },
            { value: 'standard', label: 'Standard (recommended)', desc: 'SSN and addresses redacted' },
            { value: 'enhanced', label: 'Enhanced', desc: 'All PII including phone/email redacted' },
          ].map(option => (
            <label
              key={option.value}
              className={`flex items-start p-3 border rounded-lg cursor-pointer ${
                redactionLevel === option.value ? 'border-cg-slate bg-cg-slate-subtle' : 'border-border'
              }`}
            >
              <input
                type="radio"
                name="redactionLevel"
                value={option.value}
                checked={redactionLevel === option.value}
                onChange={(e) => setRedactionLevel(e.target.value as RedactionLevel)}
                className="mt-1"
              />
              <div className="ml-3">
                <span className="font-medium">{option.label}</span>
                <p className="text-sm text-muted-foreground">{option.desc}</p>
              </div>
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={messageContentRedacted}
            onChange={(e) => setMessageContentRedacted(e.target.checked)}
            className="rounded"
            aria-describedby="messageRedactionHint"
          />
          <span className="text-sm">Redact message content (show metadata only)</span>
        </label>
        <p id="messageRedactionHint" className="mt-1 text-sm text-muted-foreground ml-6">
          When this is on, message text is replaced with &ldquo;[Content redacted]&rdquo;.
        </p>
      </div>

      <div className="flex justify-between pt-4">
        <Button variant="outline" onClick={() => setCurrentStep('type')}>
          Back
        </Button>
        <Button
          onClick={() => setCurrentStep('sections')}
          disabled={packageType === 'investigation' && !claimType}
        >
          Continue
        </Button>
      </div>
    </div>
  );

  const renderSectionsStep = () => (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-medium">Choose sections to include</h3>
        <div className="space-x-2">
          <Button variant="outline" size="sm" onClick={selectAllSections}>
            Select all sections
          </Button>
          <Button variant="outline" size="sm" onClick={clearAllSections}>
            Clear all sections
          </Button>
        </div>
      </div>

      <p className="text-sm text-muted-foreground">
        {packageType === 'court'
          ? 'Court packages include all sections by default. Customize if needed.'
          : 'Select the sections relevant to your investigation.'}
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {sectionTypes.map(section => (
          <label
            key={section.value}
            className={`flex items-start p-3 border rounded-lg cursor-pointer ${
              selectedSections.includes(section.value)
                ? 'border-cg-slate bg-cg-slate-subtle'
                : 'border-border hover:bg-muted'
            }`}
          >
            <input
              type="checkbox"
              checked={selectedSections.includes(section.value)}
              onChange={() => handleSectionToggle(section.value)}
              className="mt-1"
            />
            <div className="ml-3">
              <span className="font-medium text-sm">{section.label}</span>
              <p className="text-sm text-muted-foreground">{section.description}</p>
            </div>
          </label>
        ))}
      </div>

      {selectedSections.length === 0 && (
        <p className="text-sm text-muted-foreground italic">
          No sections selected. All default sections for {packageType} packages will be included.
        </p>
      )}

      <div className="flex justify-between pt-4">
        <Button variant="outline" onClick={() => setCurrentStep('details')}>
          Back
        </Button>
        <Button onClick={() => setCurrentStep('review')}>
          Continue
        </Button>
      </div>
    </div>
  );

  const renderReviewStep = () => (
    <div className="space-y-6">
      <h3 className="text-lg font-medium">Review and create</h3>

      <Card>
        <CardContent className="pt-6">
          <dl className="space-y-4">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Case</dt>
              <dd className="font-medium">{caseName}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Package type</dt>
              <dd className="font-medium capitalize">{packageType}</dd>
            </div>
            {packageType === 'investigation' && claimType && (
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Claim type</dt>
                <dd className="font-medium">{claimTypes.find(c => c.value === claimType)?.label}</dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Date range</dt>
              <dd className="font-medium">{dateStart} to {dateEnd}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Redaction level</dt>
              <dd className="font-medium capitalize">{redactionLevel}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Message content</dt>
              <dd className="font-medium">{messageContentRedacted ? 'Redacted' : 'Included'}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Sections</dt>
              <dd className="font-medium">
                {selectedSections.length > 0
                  ? `${selectedSections.length} selected`
                  : `All (${sectionTypes.length} sections)`}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <Card className="bg-cg-slate-subtle border-cg-slate-subtle">
        <CardContent className="pt-6">
          <h4 className="font-medium text-foreground mb-2">What happens next?</h4>
          <ul className="text-sm text-cg-slate-dark space-y-1">
            <li>&#x2022; We create your export (this can take a moment)</li>
            <li>&#x2022; A PDF will be created with all selected sections</li>
            <li>&#x2022; The document will include SHA-256 verification</li>
            <li>&#x2022; You can download and share with legal professionals</li>
          </ul>
        </CardContent>
      </Card>

      {error && (
        <Card className="bg-cg-error-subtle border-cg-error-subtle">
          <CardContent className="pt-6">
            <p className="text-cg-error-dark" role="alert">{error}</p>
          </CardContent>
        </Card>
      )}

      <div className="flex justify-between pt-4">
        <Button variant="outline" onClick={() => setCurrentStep('sections')}>
          Back
        </Button>
        <Button onClick={handleGenerate} disabled={isGenerating}>
          {isGenerating ? 'Creating export…' : 'Create export'}
        </Button>
      </div>
    </div>
  );

  return (
    <div className="max-w-3xl mx-auto">
      <Card>
        <CardHeader>
          <CardTitle>Create a case export</CardTitle>
          <CardDescription>
            Build an organized record you can export of your case to download and share
          </CardDescription>
        </CardHeader>
        <CardContent>
          {renderStepIndicator()}

          {currentStep === 'type' && renderTypeStep()}
          {currentStep === 'details' && renderDetailsStep()}
          {currentStep === 'sections' && renderSectionsStep()}
          {currentStep === 'review' && renderReviewStep()}
        </CardContent>
      </Card>
    </div>
  );
}
