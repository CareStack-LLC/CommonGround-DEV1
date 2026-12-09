'use client';

import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/protected-route';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  casesAPI,
  courtFormsAPI,
  Case,
  CourtFormSubmission,
  CourtFormType,
  CourtFormStatus,
} from '@/lib/api';
import {
  FileText,
  ArrowLeft,
  AlertCircle,
  CheckCircle,
  Clock,
  Send,
  Save,
  Edit,
  Scale,
  FileCheck,
  Eye,
  XCircle,
  Download,
  ExternalLink,
  Sparkles,
  Users,
  Calendar,
  Gavel,
  Home,
  BookOpen,
  Printer,
} from 'lucide-react';
import FL311Wizard from '@/components/court-forms/FL311Wizard';
import FL311Summary from '@/components/court-forms/FL311Summary';
import { generateFL311PDF } from '@/components/court-forms/FL311PDFGenerator';
import FL300Wizard from '@/components/court-forms/FL300Wizard';
import FL300Summary from '@/components/court-forms/FL300Summary';
import FL320Wizard from '@/components/court-forms/FL320Wizard';
import FL320Summary from '@/components/court-forms/FL320Summary';
import FL340Wizard from '@/components/court-forms/FL340Wizard';
import FL340Summary from '@/components/court-forms/FL340Summary';
import FL341Wizard from '@/components/court-forms/FL341Wizard';
import FL341Summary from '@/components/court-forms/FL341Summary';
import FL342Wizard from '@/components/court-forms/FL342Wizard';
import FL342Summary from '@/components/court-forms/FL342Summary';

// The API types form_data loosely; this alias keeps that contract in one place.
type FormDataRecord = NonNullable<CourtFormSubmission['form_data']>;

// Some FL-320 responses include the FL-300 data they answer.
type FormWithResponse = CourtFormSubmission & { responds_to_form_data?: FormDataRecord };

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

// Escape values before writing them into the printable HTML document.
function escapeHtml(value: unknown): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Form field definitions for each form type
const FL300_FIELDS = [
  { key: 'request_type', label: 'Type of request', type: 'select', options: ['custody', 'visitation', 'support', 'other'] },
  { key: 'hearing_date_requested', label: 'Requested hearing date', type: 'date' },
  { key: 'facts_in_support', label: 'Facts in support of request', type: 'textarea', rows: 6 },
  { key: 'current_custody', label: 'Current custody arrangement', type: 'textarea', rows: 3 },
  { key: 'requested_orders', label: 'Orders requested', type: 'textarea', rows: 4 },
  { key: 'emergency_reasons', label: 'Reasons for emergency (if applicable)', type: 'textarea', rows: 3 },
];

const FL311_FIELDS = [
  { key: 'legal_custody_request', label: 'Legal custody request', type: 'select', options: ['sole_mother', 'sole_father', 'joint'] },
  { key: 'physical_custody_request', label: 'Physical custody request', type: 'select', options: ['sole_mother', 'sole_father', 'joint'] },
  { key: 'regular_schedule', label: 'Regular parenting schedule', type: 'textarea', rows: 6 },
  { key: 'holiday_schedule', label: 'Holiday schedule', type: 'textarea', rows: 4 },
  { key: 'vacation_schedule', label: 'Vacation schedule', type: 'textarea', rows: 3 },
  { key: 'transportation', label: 'Transportation arrangements', type: 'textarea', rows: 3 },
  { key: 'special_provisions', label: 'Special provisions', type: 'textarea', rows: 3 },
];

const FL320_FIELDS = [
  { key: 'response_type', label: 'Response type', type: 'select', options: ['agree', 'partially_agree', 'disagree'] },
  { key: 'agrees_to_items', label: 'Items you agree with', type: 'textarea', rows: 3 },
  { key: 'disagrees_with_items', label: 'Items you disagree with', type: 'textarea', rows: 3 },
  { key: 'counter_proposal', label: 'Your counter-proposal', type: 'textarea', rows: 6 },
  { key: 'facts_in_support', label: 'Facts in support', type: 'textarea', rows: 4 },
  { key: 'requested_orders', label: 'Orders you request', type: 'textarea', rows: 4 },
];

const FORM_FIELDS: Record<CourtFormType, typeof FL300_FIELDS> = {
  'FL-300': FL300_FIELDS,
  'FL-311': FL311_FIELDS,
  'FL-320': FL320_FIELDS,
  'FL-340': [], // Court-entered
  'FL-341': [], // Court-entered
  'FL-342': [], // Court-entered
};

const FORM_LABELS: Record<CourtFormType, { name: string; description: string }> = {
  'FL-300': { name: 'Request for Order', description: 'Initial request to the court' },
  'FL-311': { name: 'Child Custody Application', description: 'Detailed custody proposal' },
  'FL-320': { name: 'Responsive Declaration', description: 'Response to FL-300' },
  'FL-340': { name: 'Findings and Order After Hearing', description: 'Court order' },
  'FL-341': { name: 'Custody Order Attachment', description: 'Custody details' },
  'FL-342': { name: 'Child Support Attachment', description: 'Support details' },
};

const STATUS_CONFIG: Record<
  CourtFormStatus,
  { label: string; variant: 'default' | 'success' | 'warning' | 'error' | 'secondary'; icon: typeof Clock; canEdit: boolean }
> = {
  draft: { label: 'Draft', variant: 'secondary', icon: Edit, canEdit: true },
  pending_submission: { label: 'Ready to submit', variant: 'warning', icon: Send, canEdit: true },
  submitted: { label: 'Submitted', variant: 'default', icon: Clock, canEdit: false },
  under_court_review: { label: 'Under review', variant: 'warning', icon: Eye, canEdit: false },
  approved: { label: 'Approved', variant: 'success', icon: CheckCircle, canEdit: false },
  rejected: { label: 'Rejected', variant: 'error', icon: XCircle, canEdit: false },
  resubmit_required: { label: 'Needs resubmission', variant: 'error', icon: AlertCircle, canEdit: true },
  served: { label: 'Served', variant: 'success', icon: CheckCircle, canEdit: false },
  entered: { label: 'Entered', variant: 'success', icon: Scale, canEdit: false },
  withdrawn: { label: 'Withdrawn', variant: 'secondary', icon: XCircle, canEdit: false },
};

// Helper function to check if editing is allowed (either by status or by court permission)
function canEditForm(form: CourtFormSubmission): boolean {
  const statusConfig = STATUS_CONFIG[form.status];
  // Can edit if: status allows editing OR court has allowed edits
  return statusConfig.canEdit || form.edits_allowed === true;
}

// PDF Generation function - uses browser print functionality
function generateFormPDF(form: CourtFormSubmission, caseData: Case) {
  const formInfo = FORM_LABELS[form.form_type];
  const statusConfig = STATUS_CONFIG[form.status];
  const county = (caseData as Case & { county?: string | null }).county;

  // Format field label helper
  const formatLabel = (key: string) => {
    return key
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (l) => l.toUpperCase());
  };

  // Render value helper
  const renderValue = (value: unknown): string => {
    if (value === null || value === undefined) return '<span class="text-gray">Not provided</span>';
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    if (Array.isArray(value)) {
      if (value.length === 0) return '<span class="text-gray">None</span>';
      return '<ul>' + value.map((item) => `<li>${escapeHtml(typeof item === 'object' ? JSON.stringify(item) : String(item))}</li>`).join('') + '</ul>';
    }
    if (typeof value === 'object') {
      return '<div class="nested">' + Object.entries(value as Record<string, unknown>)
        .map(([k, v]) => `<div><strong>${escapeHtml(formatLabel(k))}:</strong> ${renderValue(v)}</div>`)
        .join('') + '</div>';
    }
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) {
      return new Date(value).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    }
    return escapeHtml(value);
  };

  // Build form data HTML
  let formDataHtml = '';
  if (form.form_data && Object.keys(form.form_data).length > 0) {
    formDataHtml = Object.entries(form.form_data)
      .map(([key, value]) => `
        <div class="field">
          <div class="field-label">${escapeHtml(formatLabel(key))}</div>
          <div class="field-value">${renderValue(value)}</div>
        </div>
      `).join('');
  }

  // Build the printable HTML
  const printContent = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>${escapeHtml(form.form_type)} - ${escapeHtml(caseData.case_name)}</title>
      <style>
        :root { --cg-slate: #2D6A8F; --cg-slate-dark: #1E4E6B; --cg-slate-subtle: #E0EFF8; --cg-sage-subtle: #E8F4F0; --cg-sage-dark: #16614C; --cg-amber-subtle: #FEF7ED; --cg-amber-dark: #7F3A0C; --cg-error-subtle: #FEE2E2; --cg-error-dark: #9B2C2C; }
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 40px; color: #1f2937; line-height: 1.5; }
        .header { background: var(--cg-slate-dark); color: white; padding: 24px 32px; margin: -40px -40px 32px -40px; }
        .header h1 { font-size: 28px; font-weight: bold; margin-bottom: 4px; }
        .header .subtitle { opacity: 0.9; font-size: 14px; }
        .header .form-type { float: right; font-size: 18px; font-weight: 600; margin-top: -36px; }
        .section { background: #f9fafb; border-radius: 8px; padding: 20px; margin-bottom: 24px; }
        .section-title { font-size: 16px; font-weight: 600; color: #374151; margin-bottom: 16px; display: flex; align-items: center; gap: 8px; }
        .section-title::before { content: ''; width: 4px; height: 20px; background: var(--cg-slate); border-radius: 2px; }
        .info-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px; }
        .info-item { font-size: 14px; }
        .info-item label { color: #6b7280; display: block; margin-bottom: 2px; }
        .info-item span { color: #1f2937; font-weight: 500; }
        .field { border-bottom: 1px solid #e5e7eb; padding: 12px 0; }
        .field:last-child { border-bottom: none; }
        .field-label { font-weight: 600; color: #374151; margin-bottom: 4px; }
        .field-value { color: #4b5563; }
        .field-value ul { margin-left: 20px; margin-top: 4px; }
        .nested { margin-left: 16px; padding-left: 12px; border-left: 2px solid #e5e7eb; margin-top: 8px; }
        .text-gray { color: #4E6775; font-style: italic; }
        .alert { padding: 16px; border-radius: 8px; margin-bottom: 24px; }
        .alert-indigo { background: var(--cg-slate-subtle); border: 1px solid var(--cg-slate-subtle); }
        .alert-red { background: var(--cg-error-subtle); border: 1px solid var(--cg-error-subtle); }
        .alert-title { font-weight: 600; margin-bottom: 8px; }
        .alert-indigo .alert-title { color: var(--cg-slate-dark); }
        .alert-red .alert-title { color: var(--cg-error-dark); }
        .status-badge { display: inline-block; padding: 4px 12px; border-radius: 9999px; font-size: 12px; font-weight: 600; }
        .status-success { background: var(--cg-sage-subtle); color: var(--cg-sage-dark); }
        .status-warning { background: var(--cg-amber-subtle); color: var(--cg-amber-dark); }
        .status-error { background: var(--cg-error-subtle); color: var(--cg-error-dark); }
        .status-default { background: #e5e7eb; color: #374151; }
        .footer { margin-top: 40px; padding-top: 20px; border-top: 1px solid #e5e7eb; font-size: 12px; color: #6b7280; display: flex; justify-content: space-between; }
        @media print {
          body { padding: 20px; }
          .header { margin: -20px -20px 24px -20px; }
          @page { margin: 0.5in; }
        }
      </style>
    </head>
    <body>
      <div class="header">
        <h1>CommonGround</h1>
        <div class="subtitle">Court Form Report</div>
        <div class="form-type">${escapeHtml(form.form_type)} - ${escapeHtml(formInfo?.name || 'Form')}</div>
      </div>

      <div class="section">
        <div class="section-title">Case Information</div>
        <div class="info-grid">
          <div class="info-item">
            <label>Case Name</label>
            <span>${escapeHtml(caseData.case_name)}</span>
          </div>
          <div class="info-item">
            <label>Case Number</label>
            <span>${escapeHtml(caseData.case_number || 'Not assigned')}</span>
          </div>
          <div class="info-item">
            <label>State</label>
            <span>${escapeHtml(caseData.state)}${county ? `, ${escapeHtml(county)} County` : ''}</span>
          </div>
          <div class="info-item">
            <label>Status</label>
            <span class="status-badge status-${statusConfig?.variant === 'success' ? 'success' : statusConfig?.variant === 'warning' ? 'warning' : statusConfig?.variant === 'error' ? 'error' : 'default'}">${statusConfig?.label || form.status}</span>
          </div>
        </div>
      </div>

      <div class="section">
        <div class="section-title">Form Status</div>
        <div class="info-grid">
          <div class="info-item">
            <label>Form Type</label>
            <span>${form.form_type}</span>
          </div>
          <div class="info-item">
            <label>Source</label>
            <span>${form.submission_source?.replace(/_/g, ' ').replace(/\b\w/g, (l: string) => l.toUpperCase()) || 'Platform'}${form.aria_assisted ? ' (ARIA Assisted)' : ''}</span>
          </div>
          <div class="info-item">
            <label>Created</label>
            <span>${new Date(form.created_at).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</span>
          </div>
          ${form.submitted_at ? `
          <div class="info-item">
            <label>Submitted</label>
            <span>${new Date(form.submitted_at).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</span>
          </div>
          ` : ''}
          ${form.approved_at ? `
          <div class="info-item">
            <label>Approved</label>
            <span>${new Date(form.approved_at).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</span>
          </div>
          ` : ''}
        </div>
      </div>

      ${form.court_notes ? `
      <div class="alert alert-indigo">
        <div class="alert-title">Court Notes</div>
        <div>${escapeHtml(form.court_notes)}</div>
      </div>
      ` : ''}

      ${form.resubmission_issues && form.resubmission_issues.length > 0 ? `
      <div class="alert alert-red">
        <div class="alert-title">Issues to Address</div>
        <ul style="margin-left: 20px;">
          ${form.resubmission_issues.map((issue: string) => `<li>${escapeHtml(issue)}</li>`).join('')}
        </ul>
      </div>
      ` : ''}

      ${formDataHtml ? `
      <div class="section">
        <div class="section-title">Form Data</div>
        ${formDataHtml}
      </div>
      ` : ''}

      <div class="footer">
        <div>Generated by CommonGround on ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
        <div>Form ID: ${form.id.slice(0, 8)}...</div>
      </div>
    </body>
    </html>
  `;

  // Open print window
  const printWindow = window.open('', '_blank');
  if (printWindow) {
    printWindow.document.write(printContent);
    printWindow.document.close();
    printWindow.onload = () => {
      printWindow.print();
    };
  }
}

// Separate component for PDF display to avoid TypeScript issues with null
function PDFDocumentCard({ pdfUrl, formType, formId }: { pdfUrl: string; formType: string; formId: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileText className="h-5 w-5 text-cg-slate" aria-hidden="true" />
          Official court document
        </CardTitle>
        <CardDescription>
          View or download the official PDF filed with the court
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* PDF Preview (iframe) */}
        <div className="border rounded-lg overflow-hidden bg-muted">
          <iframe
            src={pdfUrl}
            className="w-full h-[500px]"
            title="Court order PDF"
          />
        </div>

        {/* Action Buttons */}
        <div className="flex gap-3">
          <Button
            variant="outline"
            onClick={() => window.open(pdfUrl, '_blank')}
          >
            <ExternalLink className="h-4 w-4 mr-2" aria-hidden="true" />
            Open in new tab
          </Button>
          <Button
            onClick={() => {
              const link = document.createElement('a');
              link.href = pdfUrl;
              link.download = `${formType}-${formId}.pdf`;
              link.click();
            }}
          >
            <Download className="h-4 w-4 mr-2" aria-hidden="true" />
            Download PDF
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// Fields this view reads from a court-entered order's form_data.
interface CourtOrderFormData {
  case_number?: string;
  hearing_date?: string;
  judge_name?: string;
  order_date?: string;
  effective_date?: string;
  petitioner_present?: boolean;
  respondent_present?: boolean;
  findings?: string[];
  orders?: {
    legal_custody?: string;
    physical_custody?: string;
    parenting_schedule?: string;
    child_support?: string;
    other_orders?: string[];
  };
}

// Component for displaying court-entered orders (FL-340, FL-341, FL-342)
function CourtOrderDisplay({ form }: { form: CourtFormSubmission }) {
  const data = (form.form_data || {}) as CourtOrderFormData;

  // Generate AI-style summary from form data
  const generateSummary = () => {
    const parts: string[] = [];

    if (data.case_number) {
      parts.push(`This court order pertains to case **${data.case_number}**.`);
    }

    if (data.hearing_date) {
      parts.push(`Following a hearing on **${new Date(data.hearing_date).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}**${data.judge_name ? ` before the Honorable **${data.judge_name}**` : ''}, the court has issued the following findings and orders.`);
    }

    if (data.petitioner_present !== undefined || data.respondent_present !== undefined) {
      const attendance: string[] = [];
      if (data.petitioner_present) attendance.push('Petitioner was present');
      if (data.respondent_present) attendance.push('Respondent was present');
      if (attendance.length > 0) {
        parts.push(attendance.join(' and ') + ' at the hearing.');
      }
    }

    if (data.findings && data.findings.length > 0) {
      parts.push(`\n**Key Findings:**\n${data.findings.map((f: string) => `- ${f}`).join('\n')}`);
    }

    if (data.orders?.legal_custody) {
      parts.push(`\n**Legal Custody:** ${data.orders.legal_custody.replace(/_/g, ' ')}`);
    }

    if (data.orders?.physical_custody) {
      parts.push(`**Physical Custody:** ${data.orders.physical_custody.replace(/_/g, ' ')}`);
    }

    if (data.orders?.parenting_schedule) {
      parts.push(`**Parenting Schedule:** ${data.orders.parenting_schedule}`);
    }

    if (data.orders?.child_support) {
      parts.push(`**Child Support:** ${data.orders.child_support}`);
    }

    if (data.orders?.other_orders && data.orders.other_orders.length > 0) {
      parts.push(`\n**Additional Orders:**\n${data.orders.other_orders.map((o: string) => `- ${o}`).join('\n')}`);
    }

    if (data.effective_date) {
      parts.push(`\nThis order is effective as of **${new Date(data.effective_date).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}**.`);
    }

    return parts.join('\n\n') || 'No summary available for this court order.';
  };

  const summary = generateSummary();

  return (
    <div className="space-y-6">
      {/* AI Summary Card */}
      <Card className="border-cg-slate-subtle bg-cg-slate-subtle">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-foreground">
            <Sparkles className="h-5 w-5 text-cg-slate" aria-hidden="true" />
            Order summary
          </CardTitle>
          <CardDescription>
            A plain-language summary built from this court order. The signed order is the official record.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="prose prose-sm max-w-none">
            {summary.split('\n').map((line, idx) => {
              if (line.startsWith('**') && line.endsWith('**')) {
                return (
                  <h4 key={idx} className="font-semibold text-foreground mt-4 mb-2">
                    {line.replace(/\*\*/g, '')}
                  </h4>
                );
              }
              if (line.startsWith('- ')) {
                return (
                  <p key={idx} className="text-foreground ml-4 my-1">
                    {line}
                  </p>
                );
              }
              if (line.trim()) {
                // Parse bold text within the line
                const parts = line.split(/(\*\*[^*]+\*\*)/);
                return (
                  <p key={idx} className="text-foreground my-2">
                    {parts.map((part, i) =>
                      part.startsWith('**') && part.endsWith('**') ? (
                        <strong key={i} className="text-foreground">
                          {part.replace(/\*\*/g, '')}
                        </strong>
                      ) : (
                        <span key={i}>{part}</span>
                      )
                    )}
                  </p>
                );
              }
              return null;
            })}
          </div>
        </CardContent>
      </Card>

      {/* PDF Document Card */}
      {form.pdf_url && (
        <PDFDocumentCard pdfUrl={form.pdf_url} formType={form.form_type} formId={form.id} />
      )}

      {/* Detailed Order Information */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Gavel className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            Order details
          </CardTitle>
          <CardDescription>
            Detailed breakdown of the court&apos;s findings and orders
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Case Information */}
          {(data.case_number || data.hearing_date || data.judge_name) && (
            <div className="border-b pb-4">
              <h4 className="font-medium text-foreground flex items-center gap-2 mb-3">
                <BookOpen className="h-4 w-4" aria-hidden="true" />
                Case information
              </h4>
              <dl className="grid grid-cols-2 gap-4 text-sm">
                {data.case_number && (
                  <div>
                    <dt className="text-muted-foreground">Case number</dt>
                    <dd className="font-medium text-foreground">{data.case_number}</dd>
                  </div>
                )}
                {data.hearing_date && (
                  <div>
                    <dt className="text-muted-foreground">Hearing date</dt>
                    <dd className="font-medium text-foreground">
                      {new Date(data.hearing_date).toLocaleDateString()}
                    </dd>
                  </div>
                )}
                {data.judge_name && (
                  <div>
                    <dt className="text-muted-foreground">Judge</dt>
                    <dd className="font-medium text-foreground">{data.judge_name}</dd>
                  </div>
                )}
                {data.order_date && (
                  <div>
                    <dt className="text-muted-foreground">Order date</dt>
                    <dd className="font-medium text-foreground">
                      {new Date(data.order_date).toLocaleDateString()}
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          )}

          {/* Findings */}
          {data.findings && data.findings.length > 0 && (
            <div className="border-b pb-4">
              <h4 className="font-medium text-foreground flex items-center gap-2 mb-3">
                <Scale className="h-4 w-4" aria-hidden="true" />
                Court findings
              </h4>
              <ul className="space-y-2">
                {data.findings.map((finding: string, idx: number) => (
                  <li key={idx} className="flex items-start gap-2 text-sm text-foreground">
                    <CheckCircle className="h-4 w-4 text-cg-sage mt-0.5 flex-shrink-0" aria-hidden="true" />
                    {finding}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Custody Orders */}
          {data.orders && (
            <div className="border-b pb-4">
              <h4 className="font-medium text-foreground flex items-center gap-2 mb-3">
                <Users className="h-4 w-4" aria-hidden="true" />
                Custody orders
              </h4>
              <dl className="space-y-3 text-sm">
                {data.orders.legal_custody && (
                  <div className="flex justify-between items-center py-2 border-b border-border">
                    <dt className="text-muted-foreground">Legal custody</dt>
                    <dd className="font-medium text-foreground bg-cg-slate-subtle px-3 py-1 rounded">
                      {data.orders.legal_custody.replace(/_/g, ' ').replace(/\b\w/g, (l: string) => l.toUpperCase())}
                    </dd>
                  </div>
                )}
                {data.orders.physical_custody && (
                  <div className="flex justify-between items-center py-2 border-b border-border">
                    <dt className="text-muted-foreground">Physical custody</dt>
                    <dd className="font-medium text-foreground bg-cg-slate-subtle px-3 py-1 rounded">
                      {data.orders.physical_custody.replace(/_/g, ' ').replace(/\b\w/g, (l: string) => l.toUpperCase())}
                    </dd>
                  </div>
                )}
                {data.orders.parenting_schedule && (
                  <div className="py-2">
                    <dt className="text-muted-foreground mb-1">Parenting schedule</dt>
                    <dd className="text-foreground bg-background p-3 rounded">
                      {data.orders.parenting_schedule}
                    </dd>
                  </div>
                )}
                {data.orders.child_support && (
                  <div className="py-2">
                    <dt className="text-muted-foreground mb-1">Child support</dt>
                    <dd className="text-foreground bg-background p-3 rounded">
                      {data.orders.child_support}
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          )}

          {/* Additional Orders */}
          {data.orders?.other_orders && data.orders.other_orders.length > 0 && (
            <div>
              <h4 className="font-medium text-foreground flex items-center gap-2 mb-3">
                <FileCheck className="h-4 w-4" aria-hidden="true" />
                Additional orders
              </h4>
              <ul className="space-y-2">
                {data.orders.other_orders.map((order: string, idx: number) => (
                  <li key={idx} className="flex items-start gap-2 text-sm text-foreground">
                    <div className="w-5 h-5 rounded-full bg-cg-slate-subtle text-cg-slate-dark flex items-center justify-center text-sm flex-shrink-0" aria-hidden="true">
                      {idx + 1}
                    </div>
                    {order}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Effective Date */}
          {data.effective_date && (
            <div className="bg-cg-sage-subtle p-4 rounded-lg border border-cg-sage-subtle">
              <div className="flex items-center gap-2 text-foreground">
                <Calendar className="h-5 w-5" aria-hidden="true" />
                <span className="font-medium">
                  Effective date: {new Date(data.effective_date).toLocaleDateString('en-US', {
                    weekday: 'long',
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric'
                  })}
                </span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// Read-only view for submitted FL-311 forms
function FL311ReadOnlyView({ formData }: { formData: FormDataRecord }) {
  const formatLabel = (key: string) => {
    return key.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
  };

  const renderValue = (value: unknown): React.ReactNode => {
    if (value === null || value === undefined || value === '') {
      return <span className="text-muted-foreground italic">Not provided</span>;
    }
    if (typeof value === 'boolean') {
      return value ? 'Yes' : 'No';
    }
    if (Array.isArray(value)) {
      if (value.length === 0) return <span className="text-muted-foreground italic">None</span>;
      return (
        <ul className="list-disc list-inside ml-2">
          {value.map((item, idx) => (
            <li key={idx}>
              {typeof item === 'object' ? JSON.stringify(item) : String(item)}
            </li>
          ))}
        </ul>
      );
    }
    if (typeof value === 'object') {
      return (
        <div className="ml-4 border-l-2 border-border pl-4 space-y-1">
          {Object.entries(value as Record<string, unknown>).map(([k, v]) => (
            <div key={k}>
              <span className="font-medium text-foreground">{formatLabel(k)}:</span>{' '}
              {renderValue(v)}
            </div>
          ))}
        </div>
      );
    }
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) {
      return new Date(value).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });
    }
    return String(value);
  };

  // Group FL-311 sections for display
  const sections = [
    {
      title: 'Case Information',
      icon: FileText,
      fields: ['petitioner_name', 'respondent_name', 'other_parent_party_name', 'case_number', 'attachment_type'],
    },
    {
      title: 'Minor Children',
      icon: Users,
      fields: ['children'],
    },
    {
      title: 'Custody Request',
      icon: Scale,
      fields: ['physical_custody_to', 'legal_custody_to', 'has_abuse_allegations', 'other_custody_details'],
    },
    {
      title: 'Visitation Type',
      icon: Calendar,
      fields: ['visitation_type', 'visitation_attached_pages', 'visitation_attached_date'],
    },
    {
      title: 'Visitation Schedule',
      icon: Calendar,
      fields: ['schedule_for_party', 'alternate_weekends', 'alternate_weekends_start', 'weekdays_enabled', 'weekday_days', 'weekday_times', 'weekends_enabled', 'weekend_schedule', 'virtual_visitation_enabled', 'virtual_visitation_description', 'other_schedule_details'],
    },
    {
      title: 'Abuse/Substance Abuse',
      icon: AlertCircle,
      fields: ['abuse_alleged_against', 'substance_abuse_alleged_against', 'request_no_custody_due_to_allegations', 'custody_despite_allegations', 'custody_despite_allegations_reasons', 'request_supervised_visitation', 'request_unsupervised_despite_allegations', 'unsupervised_reasons'],
    },
    {
      title: 'Supervised Visitation',
      icon: Eye,
      fields: ['supervised_party', 'supervised_reasons', 'supervisor_name', 'supervisor_phone', 'supervisor_type', 'supervised_location', 'supervised_location_other', 'supervised_frequency', 'supervised_hours_per_visit'],
    },
    {
      title: 'Transportation',
      icon: Home,
      fields: ['transport_to_visits_by', 'transport_from_visits_by', 'exchange_point_start', 'exchange_point_end', 'curbside_exchange', 'other_transport_details'],
    },
    {
      title: 'Travel Restrictions',
      icon: FileCheck,
      fields: ['travel_restrictions_enabled', 'restrict_out_of_state', 'restrict_counties', 'allowed_counties', 'other_travel_restrictions', 'abduction_prevention_enabled'],
    },
    {
      title: 'Mediation',
      icon: Users,
      fields: ['mediation_requested', 'mediation_date', 'mediation_time', 'mediation_location'],
    },
    {
      title: 'Additional Items',
      icon: FileText,
      fields: ['holiday_schedule_enabled', 'holiday_schedule_in_form', 'holiday_schedule_on_fl341c', 'holiday_details', 'additional_provisions_enabled', 'additional_provisions', 'other_requests'],
    },
  ];

  return (
    <div className="space-y-6">
      {sections.map((section) => {
        const Icon = section.icon;
        const sectionData = section.fields
          .map((field) => ({ field, value: formData[field] }))
          .filter(({ value }) => value !== undefined && value !== null && value !== '' && value !== false);

        if (sectionData.length === 0) return null;

        return (
          <Card key={section.title}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Icon className="h-5 w-5 text-cg-slate" aria-hidden="true" />
                {section.title}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {sectionData.map(({ field, value }) => (
                <div key={field} className="border-b border-border pb-3 last:border-0">
                  <dt className="text-sm font-medium text-muted-foreground">{formatLabel(field)}</dt>
                  <dd className="mt-1 text-foreground">{renderValue(value)}</dd>
                </div>
              ))}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

function CourtFormDetailContent() {
  const params = useParams();
  const caseId = params.id as string;
  const formId = params.formId as string;

  const [caseData, setCaseData] = useState<Case | null>(null);
  const [form, setForm] = useState<CourtFormSubmission | null>(null);
  const [formData, setFormData] = useState<FormDataRecord>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  // FL-311 Section editing mode: null = summary view, number = editing specific section
  const [editingSection, setEditingSection] = useState<number | null>(null);

  const loadData = async () => {
    try {
      setIsLoading(true);
      setError(null);

      const [caseResult, formResult] = await Promise.all([
        casesAPI.get(caseId),
        courtFormsAPI.getForm(formId),
      ]);

      setCaseData(caseResult);
      setForm(formResult);
      setFormData(formResult.form_data || {});
    } catch (err: unknown) {
      console.error('Failed to load form:', err);
      setError("We couldn't load this form. Check your connection and try again.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const run = async () => {
      await loadData();
    };
    void run();
  }, [caseId, formId]);

  const handleFieldChange = (key: string, value: string) => {
    setFormData((prev) => ({ ...prev, [key]: value }));
    setSaveSuccess(false);
  };

  const handleSave = async () => {
    try {
      setIsSaving(true);
      setError(null);
      setSaveSuccess(false);

      const updated = await courtFormsAPI.updateForm(formId, formData);
      setForm(updated);
      setSaveSuccess(true);

      // Clear success message after 3 seconds
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err: unknown) {
      console.error('Failed to save form:', err);
      setError(errorText(err, "We couldn't save the form. Check your connection and try again."));
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmit = async () => {
    if (!confirm('Submit this form to the court? You won\'t be able to edit it after it\'s submitted.')) {
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);

      // Save first
      await courtFormsAPI.updateForm(formId, formData);

      // Then submit
      const updated = await courtFormsAPI.submitForm(formId);
      setForm(updated);
    } catch (err: unknown) {
      console.error('Failed to submit form:', err);
      setError(errorText(err, "We couldn't submit the form. Check your connection and try again."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-3" role="status">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-cg-slate" aria-hidden="true" />
        <p className="text-muted-foreground">Loading this form…</p>
      </div>
    );
  }

  if (error && (!form || !caseData)) {
    return (
      <div className="min-h-screen bg-background p-8">
        <Card className="max-w-lg mx-auto bg-cg-error-subtle border-cg-error-subtle">
          <CardContent className="pt-6">
            <p className="text-cg-error-dark" role="alert">{error || "We couldn't find this form. Go back to court forms and open it again."}</p>
            <Link
              href={`/cases/${caseId}/court-forms`}
              className={buttonVariants({ variant: 'outline', className: 'mt-4' })}
            >
              Back to court forms
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!form || !caseData) return null;

  const formInfo = FORM_LABELS[form.form_type];
  const statusConfig = STATUS_CONFIG[form.status];
  const StatusIcon = statusConfig.icon;
  const fields = FORM_FIELDS[form.form_type] || [];
  // Use helper function that also checks edits_allowed flag
  const canEdit = canEditForm(form);
  // Check if court allowed edits (for showing special indicator and resubmit button)
  const editsAllowedByCourt = form.edits_allowed === true;

  // Handle resubmit (when edits were allowed by court)
  const handleResubmit = async () => {
    if (!confirm('Resubmit this form? The court will review your corrections.')) {
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);

      // Save first
      await courtFormsAPI.updateForm(formId, formData);

      // Then resubmit
      const updated = await courtFormsAPI.resubmitForm(formId);
      setForm(updated);
    } catch (err: unknown) {
      console.error('Failed to resubmit form:', err);
      setError(errorText(err, "We couldn't resubmit the form. Check your connection and try again."));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="bg-card border-b border-border">
        <div className="max-w-7xl mx-auto px-4 py-4">
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm text-muted-foreground mb-2">
            <Link href="/cases" className="hover:text-cg-slate">Cases</Link>
            <span aria-hidden="true">/</span>
            <Link href={`/cases/${caseId}`} className="hover:text-cg-slate">{caseData.case_name}</Link>
            <span aria-hidden="true">/</span>
            <Link href={`/cases/${caseId}/court-forms`} className="hover:text-cg-slate">Court forms</Link>
            <span aria-hidden="true">/</span>
            <span className="text-foreground" aria-current="page">{form.form_type}</span>
          </nav>
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-2xl font-bold text-foreground">{form.form_type}</h1>
                <Badge variant={statusConfig.variant} className="flex items-center gap-1">
                  <StatusIcon className="h-3 w-3" aria-hidden="true" />
                  {statusConfig.label}
                </Badge>
              </div>
              <p className="text-muted-foreground">{formInfo.name} - {formInfo.description}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {/* PDF buttons - show official format for supported forms */}
              {form.form_type === 'FL-311' && (
                <Button
                  variant="default"
                  onClick={() => generateFL311PDF(formData, caseData)}
                >
                  <FileText className="h-4 w-4 mr-2" aria-hidden="true" />
                  Create official FL-311 PDF
                </Button>
              )}
              {form.form_type === 'FL-300' && (
                <Button
                  variant="default"
                  onClick={() => generateFormPDF(form, caseData)}
                >
                  <FileText className="h-4 w-4 mr-2" aria-hidden="true" />
                  Create FL-300 report
                </Button>
              )}
              {form.form_type === 'FL-320' && (
                <Button
                  variant="default"
                  onClick={() => generateFormPDF(form, caseData)}
                >
                  <FileText className="h-4 w-4 mr-2" aria-hidden="true" />
                  Create FL-320 report
                </Button>
              )}
              {form.form_type === 'FL-340' && (
                <Button
                  variant="default"
                  onClick={() => generateFormPDF(form, caseData)}
                  className="bg-cg-amber-dark hover:bg-cg-amber-dark"
                >
                  <FileText className="h-4 w-4 mr-2" aria-hidden="true" />
                  Create FL-340 report
                </Button>
              )}
              {form.form_type === 'FL-341' && (
                <Button
                  variant="default"
                  onClick={() => generateFormPDF(form, caseData)}
                  className="bg-cg-sage-dark hover:bg-cg-sage-dark"
                >
                  <FileText className="h-4 w-4 mr-2" aria-hidden="true" />
                  Create FL-341 report
                </Button>
              )}
              {form.form_type === 'FL-342' && (
                <Button
                  variant="default"
                  onClick={() => generateFormPDF(form, caseData)}
                  className="bg-cg-slate hover:bg-cg-slate-dark"
                >
                  <FileText className="h-4 w-4 mr-2" aria-hidden="true" />
                  Create FL-342 report
                </Button>
              )}
              <Button
                variant="outline"
                onClick={() => generateFormPDF(form, caseData)}
              >
                <Printer className="h-4 w-4 mr-2" aria-hidden="true" />
                {form.form_type === 'FL-311' ? 'Print summary report' : 'Print PDF report'}
              </Button>

              {/* For wizard-based forms, show edit/save/submit in section editing mode only */}
              {canEdit && (form.form_type === 'FL-311' || form.form_type === 'FL-300' || form.form_type === 'FL-320' || form.form_type === 'FL-340' || form.form_type === 'FL-341' || form.form_type === 'FL-342') && editingSection !== null && (
                <>
                  <Button
                    variant="outline"
                    onClick={handleSave}
                    disabled={isSaving}
                  >
                    {isSaving ? (
                      <div className="animate-spin rounded-full h-4 w-4 border-2 border-current border-t-transparent mr-2" aria-hidden="true" />
                    ) : (
                      <Save className="h-4 w-4 mr-2" aria-hidden="true" />
                    )}
                    Save form
                  </Button>
                </>
              )}

              {/* For other forms (not wizard-based), show save/submit buttons */}
              {canEdit && form.form_type !== 'FL-311' && form.form_type !== 'FL-300' && form.form_type !== 'FL-320' && form.form_type !== 'FL-340' && form.form_type !== 'FL-341' && form.form_type !== 'FL-342' && (
                <>
                  <Button
                    variant="outline"
                    onClick={handleSave}
                    disabled={isSaving}
                  >
                    {isSaving ? (
                      <div className="animate-spin rounded-full h-4 w-4 border-2 border-current border-t-transparent mr-2" aria-hidden="true" />
                    ) : (
                      <Save className="h-4 w-4 mr-2" aria-hidden="true" />
                    )}
                    Save draft
                  </Button>
                  <Button onClick={handleSubmit} disabled={isSubmitting}>
                    {isSubmitting ? (
                      <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent mr-2" aria-hidden="true" />
                    ) : (
                      <Send className="h-4 w-4 mr-2" aria-hidden="true" />
                    )}
                    Submit to court
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        {/* Error/Success Messages */}
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertCircle className="h-4 w-4" aria-hidden="true" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {saveSuccess && (
          <Alert className="bg-cg-sage-subtle border-cg-sage-subtle" role="status">
            <CheckCircle className="h-4 w-4 text-cg-sage-dark" aria-hidden="true" />
            <AlertDescription className="text-cg-sage-dark">
              Form saved.
            </AlertDescription>
          </Alert>
        )}

        {/* Status Info */}
        {!canEdit && (
          <Card className="bg-cg-amber-subtle border-cg-amber-subtle">
            <CardContent className="pt-6">
              <div className="flex items-start gap-3">
                <StatusIcon className="h-5 w-5 text-cg-amber-dark mt-0.5" aria-hidden="true" />
                <div>
                  <h3 className="font-medium text-foreground mb-1">
                    This form can&apos;t be edited now
                  </h3>
                  <p className="text-sm text-cg-amber-dark">
                    {form.status === 'submitted' && 'This form has been submitted and is awaiting court review.'}
                    {form.status === 'under_court_review' && 'This form is currently under review by court staff.'}
                    {form.status === 'approved' && 'This form has been approved by the court.'}
                    {form.status === 'rejected' && 'This form was rejected. The court’s feedback is below.'}
                    {form.status === 'served' && 'This form has been served to the other party.'}
                    {form.status === 'entered' && 'This is an official court order.'}
                    {form.status === 'withdrawn' && 'This form has been withdrawn.'}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Court Notes (if any) */}
        {form.court_notes && (
          <Card className="bg-cg-slate-subtle border-cg-slate-subtle">
            <CardHeader>
              <CardTitle className="text-foreground flex items-center gap-2">
                <Scale className="h-5 w-5" aria-hidden="true" />
                Court notes
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-cg-slate-dark">{form.court_notes}</p>
            </CardContent>
          </Card>
        )}

        {/* Resubmission Issues (if any) */}
        {form.status === 'resubmit_required' && form.resubmission_issues && form.resubmission_issues.length > 0 && (
          <Card className="bg-cg-error-subtle border-cg-error-subtle">
            <CardHeader>
              <CardTitle className="text-cg-error-deep flex items-center gap-2">
                <AlertCircle className="h-5 w-5" aria-hidden="true" />
                Issues to address
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="list-disc list-inside space-y-1 text-cg-error-dark">
                {form.resubmission_issues.map((issue: string, idx: number) => (
                  <li key={idx}>{issue}</li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}

        {/* Edits Allowed by Court - Parent can make corrections */}
        {editsAllowedByCourt && (
          <Card className="bg-cg-amber-subtle border-cg-amber-subtle">
            <CardHeader>
              <CardTitle className="text-foreground flex items-center gap-2">
                <Edit className="h-5 w-5" aria-hidden="true" />
                Edits requested by the court
              </CardTitle>
              <p className="text-sm text-cg-amber-dark mt-1">
                The court has reviewed your form and requested corrections. You can now edit and resubmit.
              </p>
            </CardHeader>
            <CardContent className="space-y-3">
              {form.edits_allowed_notes && (
                <div className="bg-card rounded-lg p-4 border border-cg-amber-subtle">
                  <h4 className="font-medium text-foreground mb-2">What needs to be corrected</h4>
                  <p className="text-cg-amber-dark">{form.edits_allowed_notes}</p>
                </div>
              )}
              {form.edits_allowed_at && (
                <p className="text-sm text-cg-amber-dark">
                  Request received on {new Date(form.edits_allowed_at).toLocaleDateString('en-US', {
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
              )}
              <div className="flex gap-3 pt-2">
                <Button
                  onClick={() => setEditingSection(0)}
                  className="bg-cg-amber-dark hover:bg-cg-amber-dark"
                >
                  <Edit className="h-4 w-4 mr-2" aria-hidden="true" />
                  Make corrections
                </Button>
                <Button
                  variant="outline"
                  onClick={handleResubmit}
                  disabled={isSubmitting}
                  className="border-cg-amber text-cg-amber-dark hover:bg-cg-amber-subtle"
                >
                  {isSubmitting ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-2 border-cg-amber-dark border-t-transparent mr-2" aria-hidden="true" />
                      Resubmitting…
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4 mr-2" aria-hidden="true" />
                      Resubmit to court
                    </>
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Form Fields - Use specialized summary/wizard for FL-311 and FL-300 */}
        {form.form_type === 'FL-311' && canEdit ? (
          editingSection !== null ? (
            // Editing a specific section
            <FL311Wizard
              key={`edit-section-${editingSection}`}
              initialData={formData}
              caseData={{
                petitioner_name: caseData.case_name.split(' v. ')[0] || '',
                respondent_name: caseData.case_name.split(' v. ')[1] || '',
                case_number: caseData.case_number || '',
                children: caseData.children?.map((c) => ({
                  first_name: c.first_name,
                  last_name: c.last_name,
                  date_of_birth: c.date_of_birth,
                })),
              }}
              onSave={async (data) => {
                try {
                  setFormData({ ...data });
                  setError(null);
                  await courtFormsAPI.updateForm(formId, data);
                  setSaveSuccess(true);
                  setTimeout(() => setSaveSuccess(false), 3000);
                } catch (err: unknown) {
                  console.error('Failed to save form:', err);
                  setError(errorText(err, "We couldn't save the form. Check your connection and try again."));
                }
              }}
              onSubmit={async (data) => {
                if (!confirm('Submit this FL-311 to the court? You won\'t be able to edit it after it\'s submitted.')) {
                  return;
                }
                try {
                  setError(null);
                  await courtFormsAPI.updateForm(formId, data);
                  const updated = await courtFormsAPI.submitForm(formId);
                  setForm(updated);
                } catch (err: unknown) {
                  console.error('Failed to submit form:', err);
                  setError(errorText(err, "We couldn't submit the form. Check your connection and try again."));
                }
              }}
              isLoading={isSaving || isSubmitting}
              startSection={editingSection}
              onBack={() => setEditingSection(null)}
            />
          ) : (
            // Summary view with section cards
            <>
              <FL311Summary
                formData={formData}
                canEdit={canEdit}
                onEditSection={(sectionIndex) => setEditingSection(sectionIndex)}
              />

              {/* Action Buttons */}
              <Card className="mt-6">
                <CardHeader>
                  <CardTitle>Actions</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Button
                    className="w-full"
                    onClick={() => setEditingSection(0)}
                  >
                    <Edit className="h-4 w-4 mr-2" aria-hidden="true" />
                    Edit full form
                  </Button>
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => generateFL311PDF(formData, caseData)}
                  >
                    <FileText className="h-4 w-4 mr-2" aria-hidden="true" />
                    Preview official FL-311 PDF
                  </Button>
                  <Button
                    className="w-full bg-cg-sage-dark hover:bg-cg-sage-dark"
                    onClick={handleSubmit}
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent mr-2" aria-hidden="true" />
                        Submitting…
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4 mr-2" aria-hidden="true" />
                        Submit to court
                      </>
                    )}
                  </Button>
                </CardContent>
              </Card>
            </>
          )
        ) : form.form_type === 'FL-311' && !canEdit ? (
          // Read-only FL-311 summary for submitted forms
          <FL311Summary
            formData={formData}
            canEdit={false}
            onEditSection={() => {}}
          />
        ) : form.form_type === 'FL-300' && canEdit ? (
          editingSection !== null ? (
            // Editing a specific section
            <FL300Wizard
              key={`edit-section-${editingSection}`}
              initialData={formData}
              caseData={{
                petitioner_name: caseData.case_name.split(' v. ')[0] || '',
                respondent_name: caseData.case_name.split(' v. ')[1] || '',
                case_number: caseData.case_number || '',
                children: caseData.children?.map((c) => ({
                  first_name: c.first_name,
                  last_name: c.last_name,
                  date_of_birth: c.date_of_birth,
                })),
              }}
              onSave={async (data) => {
                try {
                  setFormData({ ...data });
                  setError(null);
                  await courtFormsAPI.updateForm(formId, data);
                  setSaveSuccess(true);
                  setTimeout(() => setSaveSuccess(false), 3000);
                } catch (err: unknown) {
                  console.error('Failed to save form:', err);
                  setError(errorText(err, "We couldn't save the form. Check your connection and try again."));
                }
              }}
              onSubmit={async (data) => {
                if (!confirm('Submit this FL-300 to the court? You won\'t be able to edit it after it\'s submitted.')) {
                  return;
                }
                try {
                  setError(null);
                  await courtFormsAPI.updateForm(formId, data);
                  const updated = await courtFormsAPI.submitForm(formId);
                  setForm(updated);
                } catch (err: unknown) {
                  console.error('Failed to submit form:', err);
                  setError(errorText(err, "We couldn't submit the form. Check your connection and try again."));
                }
              }}
              isLoading={isSaving || isSubmitting}
              startSection={editingSection}
              onBack={() => setEditingSection(null)}
            />
          ) : (
            // Summary view with section cards
            <>
              <FL300Summary
                formData={formData}
                canEdit={canEdit}
                onEditSection={(sectionIndex) => setEditingSection(sectionIndex)}
              />

              {/* Action Buttons */}
              <Card className="mt-6">
                <CardHeader>
                  <CardTitle>Actions</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Button
                    className="w-full"
                    onClick={() => setEditingSection(0)}
                  >
                    <Edit className="h-4 w-4 mr-2" aria-hidden="true" />
                    Edit full form
                  </Button>
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => generateFormPDF(form, caseData)}
                  >
                    <FileText className="h-4 w-4 mr-2" aria-hidden="true" />
                    Preview FL-300 report
                  </Button>
                  <Button
                    className="w-full bg-cg-sage-dark hover:bg-cg-sage-dark"
                    onClick={handleSubmit}
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent mr-2" aria-hidden="true" />
                        Submitting…
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4 mr-2" aria-hidden="true" />
                        Submit to court
                      </>
                    )}
                  </Button>
                </CardContent>
              </Card>
            </>
          )
        ) : form.form_type === 'FL-300' && !canEdit ? (
          // Read-only FL-300 summary for submitted forms
          <FL300Summary
            formData={formData}
            canEdit={false}
            onEditSection={() => {}}
          />
        ) : form.form_type === 'FL-320' && canEdit ? (
          editingSection !== null ? (
            // Editing a specific section
            <FL320Wizard
              key={`edit-section-${editingSection}`}
              initialData={formData}
              caseData={{
                petitioner_name: caseData.case_name.split(' v. ')[0] || '',
                respondent_name: caseData.case_name.split(' v. ')[1] || '',
                case_number: caseData.case_number || '',
              }}
              fl300Data={(form as FormWithResponse).responds_to_form_data || {}}
              onSave={async (data) => {
                try {
                  setFormData({ ...data });
                  setError(null);
                  await courtFormsAPI.updateForm(formId, data);
                  setSaveSuccess(true);
                  setTimeout(() => setSaveSuccess(false), 3000);
                } catch (err: unknown) {
                  console.error('Failed to save form:', err);
                  setError(errorText(err, "We couldn't save the form. Check your connection and try again."));
                }
              }}
              onSubmit={async (data) => {
                if (!confirm('Submit this FL-320 to the court? You won\'t be able to edit it after it\'s submitted.')) {
                  return;
                }
                try {
                  setError(null);
                  await courtFormsAPI.updateForm(formId, data);
                  const updated = await courtFormsAPI.submitForm(formId);
                  setForm(updated);
                } catch (err: unknown) {
                  console.error('Failed to submit form:', err);
                  setError(errorText(err, "We couldn't submit the form. Check your connection and try again."));
                }
              }}
              isLoading={isSaving || isSubmitting}
              startSection={editingSection}
              onBack={() => setEditingSection(null)}
            />
          ) : (
            // Summary view with section cards
            <>
              <FL320Summary
                formData={formData}
                fl300Data={(form as FormWithResponse).responds_to_form_data || {}}
                canEdit={canEdit}
                onEditSection={(sectionIndex) => setEditingSection(sectionIndex)}
              />

              {/* Action Buttons */}
              <Card className="mt-6">
                <CardHeader>
                  <CardTitle>Actions</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Button
                    className="w-full"
                    onClick={() => setEditingSection(0)}
                  >
                    <Edit className="h-4 w-4 mr-2" aria-hidden="true" />
                    Edit full form
                  </Button>
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => generateFormPDF(form, caseData)}
                  >
                    <FileText className="h-4 w-4 mr-2" aria-hidden="true" />
                    Preview FL-320 report
                  </Button>
                  <Button
                    className="w-full bg-cg-sage-dark hover:bg-cg-sage-dark"
                    onClick={handleSubmit}
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent mr-2" aria-hidden="true" />
                        Submitting…
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4 mr-2" aria-hidden="true" />
                        Submit to court
                      </>
                    )}
                  </Button>
                </CardContent>
              </Card>
            </>
          )
        ) : form.form_type === 'FL-320' && !canEdit ? (
          // Read-only FL-320 summary for submitted forms
          <FL320Summary
            formData={formData}
            fl300Data={(form as FormWithResponse).responds_to_form_data || {}}
            canEdit={false}
            onEditSection={() => {}}
          />
        ) : form.form_type === 'FL-340' && canEdit ? (
          editingSection !== null ? (
            // Editing FL-340
            <FL340Wizard
              key={`edit-section-${editingSection}`}
              initialData={formData}
              caseData={{
                petitioner_name: caseData.case_name.split(' v. ')[0] || '',
                respondent_name: caseData.case_name.split(' v. ')[1] || '',
                case_number: caseData.case_number || '',
              }}
              onSave={async (data) => {
                setFormData({ ...data });
                await courtFormsAPI.updateForm(formId, data);
                setSaveSuccess(true);
                setTimeout(() => setSaveSuccess(false), 3000);
              }}
              onSubmit={async (data) => {
                if (!confirm('Enter this FL-340 order? It becomes an official court order.')) {
                  return;
                }
                await courtFormsAPI.updateForm(formId, data);
                const updated = await courtFormsAPI.submitForm(formId);
                setForm(updated);
              }}
              isLoading={isSaving || isSubmitting}
              startSection={editingSection}
              onBack={() => setEditingSection(null)}
            />
          ) : (
            // FL-340 Summary view
            <>
              <FL340Summary
                formData={formData}
                canEdit={canEdit}
                onEditSection={(sectionIndex) => setEditingSection(sectionIndex)}
              />

              {/* Action Buttons */}
              <Card className="mt-6">
                <CardHeader>
                  <CardTitle>Actions</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Button
                    className="w-full bg-cg-amber-dark hover:bg-cg-amber-dark"
                    onClick={() => setEditingSection(0)}
                  >
                    <Edit className="h-4 w-4 mr-2" aria-hidden="true" />
                    Edit court order
                  </Button>
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => generateFormPDF(form, caseData)}
                  >
                    <FileText className="h-4 w-4 mr-2" aria-hidden="true" />
                    Preview FL-340 report
                  </Button>
                  <Button
                    className="w-full bg-cg-sage-dark hover:bg-cg-sage-dark"
                    onClick={handleSubmit}
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent mr-2" aria-hidden="true" />
                        Entering order…
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4 mr-2" aria-hidden="true" />
                        Enter court order
                      </>
                    )}
                  </Button>
                </CardContent>
              </Card>
            </>
          )
        ) : form.form_type === 'FL-340' && !canEdit ? (
          // Read-only FL-340 summary for entered orders
          <FL340Summary
            formData={formData}
            canEdit={false}
            onEditSection={() => {}}
          />
        ) : form.form_type === 'FL-341' && canEdit ? (
          editingSection !== null ? (
            // Editing FL-341
            <FL341Wizard
              key={`edit-section-${editingSection}`}
              initialData={formData}
              caseData={{
                petitioner_name: caseData.case_name.split(' v. ')[0] || '',
                respondent_name: caseData.case_name.split(' v. ')[1] || '',
                case_number: caseData.case_number || '',
                children: caseData.children?.map((c) => ({
                  first_name: c.first_name,
                  last_name: c.last_name,
                  date_of_birth: c.date_of_birth,
                })),
              }}
              onSave={async (data) => {
                setFormData({ ...data });
                await courtFormsAPI.updateForm(formId, data);
                setSaveSuccess(true);
                setTimeout(() => setSaveSuccess(false), 3000);
              }}
              onSubmit={async (data) => {
                if (!confirm('Enter this FL-341 custody order? It will be attached to the parent order.')) {
                  return;
                }
                await courtFormsAPI.updateForm(formId, data);
                const updated = await courtFormsAPI.submitForm(formId);
                setForm(updated);
              }}
              isLoading={isSaving || isSubmitting}
              startSection={editingSection}
              onBack={() => setEditingSection(null)}
            />
          ) : (
            // FL-341 Summary view
            <>
              <FL341Summary
                formData={formData}
                canEdit={canEdit}
                onEditSection={(sectionIndex) => setEditingSection(sectionIndex)}
              />

              {/* Action Buttons */}
              <Card className="mt-6">
                <CardHeader>
                  <CardTitle>Actions</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Button
                    className="w-full bg-cg-sage-dark hover:bg-cg-sage-dark"
                    onClick={() => setEditingSection(0)}
                  >
                    <Edit className="h-4 w-4 mr-2" aria-hidden="true" />
                    Edit custody order
                  </Button>
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => generateFormPDF(form, caseData)}
                  >
                    <FileText className="h-4 w-4 mr-2" aria-hidden="true" />
                    Preview FL-341 report
                  </Button>
                  <Button
                    className="w-full bg-cg-slate hover:bg-cg-slate-dark"
                    onClick={handleSubmit}
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent mr-2" aria-hidden="true" />
                        Entering custody order…
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4 mr-2" aria-hidden="true" />
                        Enter custody order
                      </>
                    )}
                  </Button>
                </CardContent>
              </Card>
            </>
          )
        ) : form.form_type === 'FL-341' && !canEdit ? (
          // Read-only FL-341 summary for entered orders
          <FL341Summary
            formData={formData}
            canEdit={false}
            onEditSection={() => {}}
          />
        ) : form.form_type === 'FL-342' && canEdit ? (
          editingSection !== null ? (
            // Editing FL-342
            <FL342Wizard
              key={`edit-section-${editingSection}`}
              initialData={formData}
              caseData={{
                petitioner_name: caseData.case_name.split(' v. ')[0] || '',
                respondent_name: caseData.case_name.split(' v. ')[1] || '',
                case_number: caseData.case_number || '',
                children: caseData.children?.map((c) => ({
                  first_name: c.first_name,
                  last_name: c.last_name,
                  date_of_birth: c.date_of_birth,
                })),
              }}
              onSave={async (data) => {
                setFormData({ ...data });
                await courtFormsAPI.updateForm(formId, data);
                setSaveSuccess(true);
                setTimeout(() => setSaveSuccess(false), 3000);
              }}
              onSubmit={async (data) => {
                if (!confirm('Enter this FL-342 child support order? It will be attached to the parent order.')) {
                  return;
                }
                await courtFormsAPI.updateForm(formId, data);
                const updated = await courtFormsAPI.submitForm(formId);
                setForm(updated);
              }}
              isLoading={isSaving || isSubmitting}
              startSection={editingSection}
              onBack={() => setEditingSection(null)}
            />
          ) : (
            // FL-342 Summary view
            <>
              <FL342Summary
                formData={formData}
                canEdit={canEdit}
                onEditSection={(sectionIndex) => setEditingSection(sectionIndex)}
              />

              {/* Action Buttons */}
              <Card className="mt-6">
                <CardHeader>
                  <CardTitle>Actions</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Button
                    className="w-full bg-cg-slate hover:bg-cg-slate-dark"
                    onClick={() => setEditingSection(0)}
                  >
                    <Edit className="h-4 w-4 mr-2" aria-hidden="true" />
                    Edit support order
                  </Button>
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => generateFormPDF(form, caseData)}
                  >
                    <FileText className="h-4 w-4 mr-2" aria-hidden="true" />
                    Preview FL-342 report
                  </Button>
                  <Button
                    className="w-full bg-cg-sage-dark hover:bg-cg-sage-dark"
                    onClick={handleSubmit}
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent mr-2" aria-hidden="true" />
                        Entering support order…
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4 mr-2" aria-hidden="true" />
                        Enter support order
                      </>
                    )}
                  </Button>
                </CardContent>
              </Card>
            </>
          )
        ) : form.form_type === 'FL-342' && !canEdit ? (
          // Read-only FL-342 summary for entered orders
          <FL342Summary
            formData={formData}
            canEdit={false}
            onEditSection={() => {}}
          />
        ) : fields.length > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle>Form details</CardTitle>
              <CardDescription>
                {canEdit
                  ? 'Fill out the fields below. Save your progress at any time.'
                  : 'These are the details you submitted.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {fields.map((field) => (
                <div key={field.key}>
                  <Label htmlFor={field.key}>{field.label}</Label>
                  {field.type === 'textarea' ? (
                    <Textarea
                      id={field.key}
                      value={(formData[field.key] as string | undefined) || ''}
                      onChange={(e) => handleFieldChange(field.key, e.target.value)}
                      rows={field.rows || 4}
                      className="mt-1"
                      disabled={!canEdit}
                    />
                  ) : field.type === 'select' ? (
                    <select
                      id={field.key}
                      value={(formData[field.key] as string | undefined) || ''}
                      onChange={(e) => handleFieldChange(field.key, e.target.value)}
                      className="mt-1 w-full h-11 rounded-md border border-input bg-background px-3 py-2 text-base disabled:opacity-50"
                      disabled={!canEdit}
                    >
                      <option value="">Choose an option</option>
                      {field.options?.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Input
                      id={field.key}
                      type={field.type || 'text'}
                      value={(formData[field.key] as string | undefined) || ''}
                      onChange={(e) => handleFieldChange(field.key, e.target.value)}
                      className="mt-1"
                      disabled={!canEdit}
                    />
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        ) : (
          /* Court-entered forms (FL-340, FL-341, FL-342) get special formatting */
          <CourtOrderDisplay form={form} />
        )}

        {/* Form Metadata */}
        <Card>
          <CardHeader>
            <CardTitle>Form information</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-muted-foreground">Form ID</dt>
                <dd className="font-mono text-foreground">{form.id}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Form type</dt>
                <dd className="text-foreground">{form.form_type}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Status</dt>
                <dd>
                  <Badge variant={statusConfig.variant}>{statusConfig.label}</Badge>
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Source</dt>
                <dd className="text-foreground">
                  {form.submission_source?.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase()) || 'Platform'}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Created</dt>
                <dd className="text-foreground">{formatDate(form.created_at)}</dd>
              </div>
              {form.submitted_at && (
                <div>
                  <dt className="text-muted-foreground">Submitted</dt>
                  <dd className="text-foreground">{formatDate(form.submitted_at)}</dd>
                </div>
              )}
              {form.approved_at && (
                <div>
                  <dt className="text-muted-foreground">Approved</dt>
                  <dd className="text-foreground">{formatDate(form.approved_at)}</dd>
                </div>
              )}
              {form.aria_assisted && (
                <div>
                  <dt className="text-muted-foreground">ARIA assisted</dt>
                  <dd className="text-cg-sage-dark">Yes</dd>
                </div>
              )}
            </dl>
          </CardContent>
        </Card>

        {/* Back Link */}
        <div className="pt-4">
          <Link href={`/cases/${caseId}/court-forms`} className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'min-h-11' })}>
            <ArrowLeft className="h-4 w-4 mr-2" aria-hidden="true" />
            Back to court forms
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function CourtFormDetailPage() {
  return (
    <ProtectedRoute>
      <CourtFormDetailContent />
    </ProtectedRoute>
  );
}
