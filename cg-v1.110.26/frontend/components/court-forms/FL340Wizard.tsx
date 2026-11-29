'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  ArrowLeft,
  ArrowRight,
  Save,
  Send,
  CheckCircle,
  FileText,
  Users,
  Gavel,
  Calendar,
  Scale,
  DollarSign,
  Home,
  Clock,
  Loader2,
  LucideIcon,
} from 'lucide-react';
import {
  ErrorSummary,
  FieldError,
  RequiredMark,
  focusFieldById,
  useFormA11y,
  type FormFieldError,
  type RequiredField,
} from './form-a11y';

// Wizard section definition
interface WizardSection {
  id: string;
  title: string;
  icon: LucideIcon;
  items: string[];
}

const WIZARD_SECTIONS: WizardSection[] = [
  { id: 'header', title: 'Case information', icon: FileText, items: ['Header'] },
  { id: 'hearing', title: '1. Hearing information', icon: Calendar, items: ['1'] },
  { id: 'attendance', title: 'Attendance', icon: Users, items: ['1a-c'] },
  { id: 'custody', title: '2. Custody and parenting time', icon: Users, items: ['2'] },
  { id: 'child_support', title: '3. Child support', icon: DollarSign, items: ['3'] },
  { id: 'spousal_support', title: '4. Spousal support', icon: DollarSign, items: ['4'] },
  { id: 'property', title: '5. Property orders', icon: Home, items: ['5'] },
  { id: 'attorney_fees', title: '6. Attorney fees', icon: Scale, items: ['6'] },
  { id: 'other_orders', title: '7-8. Other orders', icon: Gavel, items: ['7-8'] },
  { id: 'reschedule', title: '9. Rescheduled hearing', icon: Clock, items: ['9'] },
  { id: 'signatures', title: 'Signatures', icon: FileText, items: ['Signatures'] },
];

// Fields the form marks with *. Checked before the order is entered.
const REQUIRED_FIELDS: RequiredField<keyof FL340FormData & string>[] = [
  { field: 'hearing_date', label: 'Hearing date', section: 1, message: 'Hearing date is missing. Enter the date the hearing took place.' },
];

interface FL340FormData {
  // Header
  party_name?: string;
  firm_name?: string;
  street_address?: string;
  city?: string;
  state?: string;
  zip_code?: string;
  telephone?: string;
  fax?: string;
  email?: string;
  attorney_for?: string;
  state_bar_number?: string;
  court_county?: string;
  petitioner_name?: string;
  respondent_name?: string;
  other_parent_party_name?: string;
  case_number?: string;

  // Hearing info
  hearing_date?: string;
  hearing_time?: string;
  hearing_dept?: string;
  hearing_room?: string;
  judge_name?: string;
  is_temporary_judge?: boolean;
  motion_filed_date?: string;
  motion_filed_by?: string;

  // Attendance
  petitioner_present?: boolean;
  petitioner_attorney_present?: boolean;
  petitioner_attorney_name?: string;
  respondent_present?: boolean;
  respondent_attorney_present?: boolean;
  respondent_attorney_name?: string;
  other_parent_present?: boolean;
  other_parent_attorney_present?: boolean;
  other_parent_attorney_name?: string;

  // Court Orders
  custody_as_attached?: boolean;
  custody_attachment_form?: string;
  custody_other?: boolean;
  custody_other_details?: string;
  custody_not_applicable?: boolean;

  child_support_as_attached?: boolean;
  child_support_attachment_form?: string;
  child_support_other?: boolean;
  child_support_other_details?: string;
  child_support_not_applicable?: boolean;

  spousal_support_as_attached?: boolean;
  spousal_support_attachment_form?: string;
  spousal_support_other?: boolean;
  spousal_support_other_details?: string;
  spousal_support_not_applicable?: boolean;

  property_as_attached?: boolean;
  property_attachment_form?: string;
  property_other?: boolean;
  property_other_details?: string;
  property_not_applicable?: boolean;

  attorney_fees_as_attached?: boolean;
  attorney_fees_attachment_form?: string;
  attorney_fees_other?: boolean;
  attorney_fees_other_details?: string;
  attorney_fees_not_applicable?: boolean;

  other_orders_as_attached?: boolean;
  other_orders_not_applicable?: boolean;
  other_orders_details?: string;

  all_other_issues_reserved?: boolean;

  // Rescheduled hearing
  rescheduled_hearing_enabled?: boolean;
  rescheduled_date?: string;
  rescheduled_time?: string;
  rescheduled_dept?: string;
  rescheduled_issues?: string;

  // Signatures
  judicial_officer_date?: string;
  order_prepared_by?: string;
  order_approved_as_conforming?: boolean;
  attorney_signature_1_date?: string;
  attorney_signature_1_for?: string;
  attorney_signature_2_date?: string;
  attorney_signature_2_for?: string;
}

interface FL340WizardProps {
  initialData?: Partial<FL340FormData>;
  caseData?: {
    petitioner_name?: string;
    respondent_name?: string;
    case_number?: string;
    court_county?: string;
  };
  onSave?: (data: FL340FormData) => Promise<void>;
  onSubmit?: (data: FL340FormData) => Promise<void>;
  isLoading?: boolean;
  startSection?: number;
  onBack?: () => void;
}

export default function FL340Wizard({
  initialData = {},
  caseData,
  onSave,
  onSubmit,
  isLoading = false,
  startSection = 0,
  onBack,
}: FL340WizardProps) {
  const [currentSection, setCurrentSection] = useState(startSection);
  const [formData, setFormData] = useState<FL340FormData>({
    // Pre-fill from case data
    petitioner_name: caseData?.petitioner_name || '',
    respondent_name: caseData?.respondent_name || '',
    case_number: caseData?.case_number || '',
    court_county: caseData?.court_county || '',
    state: 'CA',
    ...initialData,
  });

  const a = useFormA11y('fl340');

  const updateField = <K extends keyof FL340FormData>(field: K, value: FL340FormData[K]) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    a.clearError(field);
  };

  const goToError = (err: FormFieldError) => {
    setCurrentSection(err.section);
    focusFieldById(a.id(err.field));
  };

  const handleNext = async () => {
    if (onSave) {
      await onSave(formData);
    }
    if (currentSection < WIZARD_SECTIONS.length - 1) {
      setCurrentSection(currentSection + 1);
    }
  };

  const handlePrevious = () => {
    if (currentSection > 0) {
      setCurrentSection(currentSection - 1);
    } else if (onBack) {
      onBack();
    }
  };

  const handleSubmit = async () => {
    if (!a.validate(REQUIRED_FIELDS, formData)) return;
    if (onSubmit) {
      await onSubmit(formData);
    }
  };

  const section = WIZARD_SECTIONS[currentSection];
  const SectionIcon = section.icon;
  const progress = ((currentSection + 1) / WIZARD_SECTIONS.length) * 100;

  // Render order item section (custody, support, etc.)
  const renderOrderItem = (
    prefix: string,
    title: string,
    defaultAttachment: string
  ) => {
    const asAttachedKey = `${prefix}_as_attached` as keyof FL340FormData;
    const attachmentFormKey = `${prefix}_attachment_form` as keyof FL340FormData;
    const otherKey = `${prefix}_other` as keyof FL340FormData;
    const otherDetailsKey = `${prefix}_other_details` as keyof FL340FormData;
    const notApplicableKey = `${prefix}_not_applicable` as keyof FL340FormData;

    return (
      <fieldset className="space-y-4">
        <legend className="font-medium text-foreground">{title}</legend>

        <div className="space-y-3">
          <div className="p-3 border rounded-lg hover:bg-muted/50">
            <label className="flex items-start gap-3 min-h-[44px] cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(formData[asAttachedKey])}
                onChange={(e) => {
                  updateField(asAttachedKey, e.target.checked);
                  if (e.target.checked) {
                    updateField(attachmentFormKey, defaultAttachment);
                    updateField(otherKey, false);
                    updateField(notApplicableKey, false);
                  }
                }}
                className="mt-1 h-5 w-5"
              />
              <span className="font-medium">As attached</span>
            </label>
            {formData[asAttachedKey] && (
              <div className="mt-2 ml-8">
                <Label htmlFor={a.id(attachmentFormKey)} className="text-sm">On form</Label>
                <Input {...a.field(attachmentFormKey)}
                  value={(formData[attachmentFormKey] as string) || ''}
                  onChange={(e) => updateField(attachmentFormKey, e.target.value)}
                  placeholder={defaultAttachment}
                  className="mt-1 w-32"
                />
              </div>
            )}
          </div>

          <div className="p-3 border rounded-lg hover:bg-muted/50">
            <label className="flex items-start gap-3 min-h-[44px] cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(formData[otherKey])}
                onChange={(e) => {
                  updateField(otherKey, e.target.checked);
                  if (e.target.checked) {
                    updateField(asAttachedKey, false);
                    updateField(notApplicableKey, false);
                  }
                }}
                className="mt-1 h-5 w-5"
              />
              <span className="font-medium">Other</span>
            </label>
            {formData[otherKey] && (
              <div className="mt-2 ml-8">
                <Label htmlFor={a.id(otherDetailsKey)} className="text-sm">Order details</Label>
                <Textarea {...a.field(otherDetailsKey)}
                  value={(formData[otherDetailsKey] as string) || ''}
                  onChange={(e) => updateField(otherDetailsKey, e.target.value)}
                  placeholder="Describe the order"
                  rows={3}
                  className="mt-1"
                />
              </div>
            )}
          </div>

          <label className="flex items-center gap-3 p-3 min-h-[44px] border rounded-lg cursor-pointer hover:bg-muted/50">
            <input
              type="checkbox"
              checked={Boolean(formData[notApplicableKey])}
              onChange={(e) => {
                updateField(notApplicableKey, e.target.checked);
                if (e.target.checked) {
                  updateField(asAttachedKey, false);
                  updateField(otherKey, false);
                }
              }}
              className="h-5 w-5"
            />
            <span className="font-medium">Not applicable</span>
          </label>
        </div>
      </fieldset>
    );
  };

  // Render section content
  const renderSectionContent = () => {
    switch (section.id) {
      case 'header':
        return (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor={a.id('petitioner_name')}>Petitioner/Plaintiff</Label>
                <Input {...a.field('petitioner_name')}
                  value={formData.petitioner_name || ''}
                  onChange={(e) => updateField('petitioner_name', e.target.value)}
                  className="mt-1"
                />
              </div>
              <div>
                <Label htmlFor={a.id('respondent_name')}>Respondent/Defendant</Label>
                <Input {...a.field('respondent_name')}
                  value={formData.respondent_name || ''}
                  onChange={(e) => updateField('respondent_name', e.target.value)}
                  className="mt-1"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor={a.id('other_parent_party_name')}>Other parent/party (if applicable)</Label>
                <Input {...a.field('other_parent_party_name')}
                  value={formData.other_parent_party_name || ''}
                  onChange={(e) => updateField('other_parent_party_name', e.target.value)}
                  className="mt-1"
                />
              </div>
              <div>
                <Label htmlFor={a.id('case_number')}>Case number</Label>
                <Input {...a.field('case_number')}
                  value={formData.case_number || ''}
                  onChange={(e) => updateField('case_number', e.target.value)}
                  className="mt-1"
                />
              </div>
            </div>

            <div>
              <Label htmlFor={a.id('court_county')}>County</Label>
              <Input {...a.field('court_county')}
                value={formData.court_county || ''}
                onChange={(e) => updateField('court_county', e.target.value)}
                placeholder="e.g., Los Angeles"
                className="mt-1"
              />
            </div>

            <div className="border-t pt-4 mt-4">
              <h4 className="font-medium mb-3">Order prepared by (optional)</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor={a.id('party_name')}>Name</Label>
                  <Input {...a.field('party_name')}
                    value={formData.party_name || ''}
                    onChange={(e) => updateField('party_name', e.target.value)}
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor={a.id('state_bar_number')}>State bar number</Label>
                  <Input {...a.field('state_bar_number')}
                    value={formData.state_bar_number || ''}
                    onChange={(e) => updateField('state_bar_number', e.target.value)}
                    className="mt-1"
                  />
                </div>
              </div>
            </div>
          </div>
        );

      case 'hearing':
        return (
          <div className="space-y-6">
            <div className="bg-cg-amber-subtle border border-cg-amber-subtle rounded-lg p-4">
              <p className="text-cg-amber-dark text-sm">
                <strong>Item 1:</strong> This proceeding was heard on the date, time, and location specified below.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor={a.id('hearing_date')}>Hearing date <RequiredMark /></Label>
                <Input {...a.field('hearing_date', { required: true })}
                  type="date"
                  value={formData.hearing_date || ''}
                  onChange={(e) => updateField('hearing_date', e.target.value)}
                  className="mt-1"
                />
                <FieldError id={a.errorId('hearing_date')} message={a.errorFor('hearing_date')?.message} />
              </div>
              <div>
                <Label htmlFor={a.id('hearing_time')}>Hearing time</Label>
                <Input {...a.field('hearing_time')}
                  type="time"
                  value={formData.hearing_time || ''}
                  onChange={(e) => updateField('hearing_time', e.target.value)}
                  className="mt-1"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor={a.id('hearing_dept')}>Department</Label>
                <Input {...a.field('hearing_dept')}
                  value={formData.hearing_dept || ''}
                  onChange={(e) => updateField('hearing_dept', e.target.value)}
                  className="mt-1"
                />
              </div>
              <div>
                <Label htmlFor={a.id('hearing_room')}>Room</Label>
                <Input {...a.field('hearing_room')}
                  value={formData.hearing_room || ''}
                  onChange={(e) => updateField('hearing_room', e.target.value)}
                  className="mt-1"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor={a.id('judge_name')}>Judge name</Label>
                <Input {...a.field('judge_name')}
                  value={formData.judge_name || ''}
                  onChange={(e) => updateField('judge_name', e.target.value)}
                  className="mt-1"
                />
              </div>
              <div className="flex items-end">
                <label className="flex items-center gap-2 p-3 border rounded-lg cursor-pointer hover:bg-muted/50">
                  <input
                    type="checkbox"
                    checked={formData.is_temporary_judge || false}
                    onChange={(e) => updateField('is_temporary_judge', e.target.checked)}
                  />
                  <span>Temporary judge</span>
                </label>
              </div>
            </div>

            <div className="border-t pt-4">
              <h4 className="font-medium mb-3">On the order to show cause, notice of motion or request for order</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor={a.id('motion_filed_date')}>Filed (date)</Label>
                  <Input {...a.field('motion_filed_date')}
                    type="date"
                    value={formData.motion_filed_date || ''}
                    onChange={(e) => updateField('motion_filed_date', e.target.value)}
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor={a.id('motion_filed_by')}>By (name)</Label>
                  <Input {...a.field('motion_filed_by')}
                    value={formData.motion_filed_by || ''}
                    onChange={(e) => updateField('motion_filed_by', e.target.value)}
                    className="mt-1"
                  />
                </div>
              </div>
            </div>
          </div>
        );

      case 'attendance':
        return (
          <div className="space-y-6">
            <div className="bg-cg-amber-subtle border border-cg-amber-subtle rounded-lg p-4">
              <p className="text-cg-amber-dark text-sm">
                <strong>Items 1a-c:</strong> Record attendance at the hearing.
              </p>
            </div>

            {/* Petitioner */}
            <div className="border rounded-lg p-4 space-y-3">
              <h4 className="font-medium">1a. Petitioner/Plaintiff</h4>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-2 min-h-[44px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.petitioner_present || false}
                    onChange={(e) => updateField('petitioner_present', e.target.checked)}
                  />
                  <span>Present</span>
                </label>
                <label className="flex items-center gap-2 min-h-[44px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.petitioner_attorney_present || false}
                    onChange={(e) => updateField('petitioner_attorney_present', e.target.checked)}
                  />
                  <span>Attorney present</span>
                </label>
              </div>
              {formData.petitioner_attorney_present && (
                <div>
                  <Label htmlFor={a.id('petitioner_attorney_name')} className="text-sm">Attorney name</Label>
                  <Input {...a.field('petitioner_attorney_name')}
                    value={formData.petitioner_attorney_name || ''}
                    onChange={(e) => updateField('petitioner_attorney_name', e.target.value)}
                    className="mt-1"
                  />
                </div>
              )}
            </div>

            {/* Respondent */}
            <div className="border rounded-lg p-4 space-y-3">
              <h4 className="font-medium">1b. Respondent/Defendant</h4>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-2 min-h-[44px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.respondent_present || false}
                    onChange={(e) => updateField('respondent_present', e.target.checked)}
                  />
                  <span>Present</span>
                </label>
                <label className="flex items-center gap-2 min-h-[44px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.respondent_attorney_present || false}
                    onChange={(e) => updateField('respondent_attorney_present', e.target.checked)}
                  />
                  <span>Attorney present</span>
                </label>
              </div>
              {formData.respondent_attorney_present && (
                <div>
                  <Label htmlFor={a.id('respondent_attorney_name')} className="text-sm">Attorney name</Label>
                  <Input {...a.field('respondent_attorney_name')}
                    value={formData.respondent_attorney_name || ''}
                    onChange={(e) => updateField('respondent_attorney_name', e.target.value)}
                    className="mt-1"
                  />
                </div>
              )}
            </div>

            {/* Other Parent */}
            <div className="border rounded-lg p-4 space-y-3">
              <h4 className="font-medium">1c. Other parent/party</h4>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-2 min-h-[44px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.other_parent_present || false}
                    onChange={(e) => updateField('other_parent_present', e.target.checked)}
                  />
                  <span>Present</span>
                </label>
                <label className="flex items-center gap-2 min-h-[44px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.other_parent_attorney_present || false}
                    onChange={(e) => updateField('other_parent_attorney_present', e.target.checked)}
                  />
                  <span>Attorney present</span>
                </label>
              </div>
              {formData.other_parent_attorney_present && (
                <div>
                  <Label htmlFor={a.id('other_parent_attorney_name')} className="text-sm">Attorney name</Label>
                  <Input {...a.field('other_parent_attorney_name')}
                    value={formData.other_parent_attorney_name || ''}
                    onChange={(e) => updateField('other_parent_attorney_name', e.target.value)}
                    className="mt-1"
                  />
                </div>
              )}
            </div>
          </div>
        );

      case 'custody':
        return (
          <div className="space-y-6">
            <div className="bg-cg-amber-subtle border border-cg-amber-subtle rounded-lg p-4">
              <p className="text-cg-amber-dark text-sm">
                <strong>Item 2:</strong> Custody and visitation/parenting time orders.
              </p>
            </div>
            {renderOrderItem('custody', 'Custody and visitation/parenting time', 'FL-341')}
          </div>
        );

      case 'child_support':
        return (
          <div className="space-y-6">
            <div className="bg-cg-amber-subtle border border-cg-amber-subtle rounded-lg p-4">
              <p className="text-cg-amber-dark text-sm">
                <strong>Item 3:</strong> Child support orders.
              </p>
            </div>
            {renderOrderItem('child_support', 'Child support', 'FL-342')}
          </div>
        );

      case 'spousal_support':
        return (
          <div className="space-y-6">
            <div className="bg-cg-amber-subtle border border-cg-amber-subtle rounded-lg p-4">
              <p className="text-cg-amber-dark text-sm">
                <strong>Item 4:</strong> Spousal or family support orders.
              </p>
            </div>
            {renderOrderItem('spousal_support', 'Spousal or family support', 'FL-343')}
          </div>
        );

      case 'property':
        return (
          <div className="space-y-6">
            <div className="bg-cg-amber-subtle border border-cg-amber-subtle rounded-lg p-4">
              <p className="text-cg-amber-dark text-sm">
                <strong>Item 5:</strong> Property orders.
              </p>
            </div>
            {renderOrderItem('property', 'Property orders', 'FL-344')}
          </div>
        );

      case 'attorney_fees':
        return (
          <div className="space-y-6">
            <div className="bg-cg-amber-subtle border border-cg-amber-subtle rounded-lg p-4">
              <p className="text-cg-amber-dark text-sm">
                <strong>Item 6:</strong> Attorney&apos;s fees orders.
              </p>
            </div>
            {renderOrderItem('attorney_fees', "Attorney's fees", 'FL-346')}
          </div>
        );

      case 'other_orders':
        return (
          <div className="space-y-6">
            <div className="bg-cg-amber-subtle border border-cg-amber-subtle rounded-lg p-4">
              <p className="text-cg-amber-dark text-sm">
                <strong>Items 7-8:</strong> Other orders and reserved issues.
              </p>
            </div>

            {/* Item 7 */}
            <div className="space-y-4">
              <h4 className="font-medium text-foreground">7. Other orders</h4>
              <div className="space-y-3">
                <div className="p-3 border rounded-lg hover:bg-muted/50">
                  <label className="flex items-start gap-3 min-h-[44px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.other_orders_as_attached || false}
                      onChange={(e) => {
                        updateField('other_orders_as_attached', e.target.checked);
                        if (e.target.checked) {
                          updateField('other_orders_not_applicable', false);
                        }
                      }}
                      className="mt-1 h-5 w-5"
                    />
                    <span className="font-medium">As attached</span>
                  </label>
                  {formData.other_orders_as_attached && (
                    <div className="mt-2 ml-8">
                      <Label htmlFor={a.id('other_orders_details')} className="text-sm">Attached orders</Label>
                      <Textarea {...a.field('other_orders_details')}
                        value={formData.other_orders_details || ''}
                        onChange={(e) => updateField('other_orders_details', e.target.value)}
                        placeholder="Describe the attached orders"
                        rows={3}
                        className="mt-1"
                      />
                    </div>
                  )}
                </div>

                <label className="flex items-center gap-3 p-3 border rounded-lg cursor-pointer hover:bg-muted/50">
                  <input
                    type="checkbox"
                    checked={formData.other_orders_not_applicable || false}
                    onChange={(e) => {
                      updateField('other_orders_not_applicable', e.target.checked);
                      if (e.target.checked) {
                        updateField('other_orders_as_attached', false);
                      }
                    }}
                  />
                  <span className="font-medium">Not applicable</span>
                </label>
              </div>
            </div>

            {/* Item 8 */}
            <div className="border-t pt-4">
              <h4 className="font-medium text-foreground mb-3">8. All other issues</h4>
              <label className="flex items-center gap-3 p-3 border rounded-lg cursor-pointer hover:bg-muted/50">
                <input
                  type="checkbox"
                  checked={formData.all_other_issues_reserved || false}
                  onChange={(e) => updateField('all_other_issues_reserved', e.target.checked)}
                />
                <span className="font-medium">All other issues are reserved until further order of court</span>
              </label>
            </div>
          </div>
        );

      case 'reschedule':
        return (
          <div className="space-y-6">
            <div className="bg-cg-amber-subtle border border-cg-amber-subtle rounded-lg p-4">
              <p className="text-cg-amber-dark text-sm">
                <strong>Item 9:</strong> If the matter is rescheduled for further hearing.
              </p>
            </div>

            <label className="flex items-center gap-3 p-3 border rounded-lg cursor-pointer hover:bg-muted/50">
              <input
                type="checkbox"
                checked={formData.rescheduled_hearing_enabled || false}
                onChange={(e) => updateField('rescheduled_hearing_enabled', e.target.checked)}
              />
              <span className="font-medium">This matter is rescheduled for further hearing</span>
            </label>

            {formData.rescheduled_hearing_enabled && (
              <div className="space-y-4 p-4 bg-muted/50 rounded-lg">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <Label htmlFor={a.id('rescheduled_date')}>Date</Label>
                    <Input {...a.field('rescheduled_date')}
                      type="date"
                      value={formData.rescheduled_date || ''}
                      onChange={(e) => updateField('rescheduled_date', e.target.value)}
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <Label htmlFor={a.id('rescheduled_time')}>Time</Label>
                    <Input {...a.field('rescheduled_time')}
                      type="time"
                      value={formData.rescheduled_time || ''}
                      onChange={(e) => updateField('rescheduled_time', e.target.value)}
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <Label htmlFor={a.id('rescheduled_dept')}>Department</Label>
                    <Input {...a.field('rescheduled_dept')}
                      value={formData.rescheduled_dept || ''}
                      onChange={(e) => updateField('rescheduled_dept', e.target.value)}
                      className="mt-1"
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor={a.id('rescheduled_issues')}>On the following issues</Label>
                  <Textarea {...a.field('rescheduled_issues')}
                    value={formData.rescheduled_issues || ''}
                    onChange={(e) => updateField('rescheduled_issues', e.target.value)}
                    placeholder="List the issues for the rescheduled hearing"
                    rows={3}
                    className="mt-1"
                  />
                </div>
              </div>
            )}
          </div>
        );

      case 'signatures':
        return (
          <div className="space-y-6">
            <div className="bg-cg-amber-subtle border border-cg-amber-subtle rounded-lg p-4">
              <p className="text-cg-amber-dark text-sm">
                <strong>Signatures:</strong> Judicial officer and attorney signatures.
              </p>
            </div>

            {/* Judicial Officer */}
            <div className="border rounded-lg p-4 space-y-3">
              <h4 className="font-medium">Judicial officer</h4>
              <div>
                <Label htmlFor={a.id('judicial_officer_date')}>Date</Label>
                <Input {...a.field('judicial_officer_date')}
                  type="date"
                  value={formData.judicial_officer_date || ''}
                  onChange={(e) => updateField('judicial_officer_date', e.target.value)}
                  className="mt-1 w-48"
                />
              </div>
            </div>

            {/* Order Prepared By */}
            <div className="border rounded-lg p-4 space-y-3">
              <h4 className="font-medium">Order prepared by</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor={a.id('order_prepared_by')}>Prepared by (name)</Label>
                  <Input {...a.field('order_prepared_by')}
                    value={formData.order_prepared_by || ''}
                    onChange={(e) => updateField('order_prepared_by', e.target.value)}
                    className="mt-1"
                  />
                </div>
                <div className="flex items-end">
                  <label className="flex items-center gap-2 p-3 border rounded-lg cursor-pointer hover:bg-muted/50">
                    <input
                      type="checkbox"
                      checked={formData.order_approved_as_conforming || false}
                      onChange={(e) => updateField('order_approved_as_conforming', e.target.checked)}
                    />
                    <span>Approved as conforming to the court order</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Attorney Signatures */}
            <div className="border rounded-lg p-4 space-y-3">
              <h4 className="font-medium">Attorney signatures</h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor={a.id('attorney_signature_1_date')}>Attorney 1: date</Label>
                  <Input {...a.field('attorney_signature_1_date')}
                    type="date"
                    value={formData.attorney_signature_1_date || ''}
                    onChange={(e) => updateField('attorney_signature_1_date', e.target.value)}
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor={a.id('attorney_signature_1_for')}>Attorney for</Label>
                  <select {...a.field('attorney_signature_1_for')}
                    value={formData.attorney_signature_1_for || ''}
                    onChange={(e) => updateField('attorney_signature_1_for', e.target.value)}
                    className="mt-1 w-full h-10 rounded-md border border-input bg-background px-3 py-2 text-sm"
                  >
                    <option value="">Select a party</option>
                    <option value="petitioner">Petitioner/Plaintiff</option>
                    <option value="respondent">Respondent/Defendant</option>
                    <option value="other_parent_party">Other parent/party</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor={a.id('attorney_signature_2_date')}>Attorney 2: date</Label>
                  <Input {...a.field('attorney_signature_2_date')}
                    type="date"
                    value={formData.attorney_signature_2_date || ''}
                    onChange={(e) => updateField('attorney_signature_2_date', e.target.value)}
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor={a.id('attorney_signature_2_for')}>Attorney for</Label>
                  <select {...a.field('attorney_signature_2_for')}
                    value={formData.attorney_signature_2_for || ''}
                    onChange={(e) => updateField('attorney_signature_2_for', e.target.value)}
                    className="mt-1 w-full h-10 rounded-md border border-input bg-background px-3 py-2 text-sm"
                  >
                    <option value="">Select a party</option>
                    <option value="petitioner">Petitioner/Plaintiff</option>
                    <option value="respondent">Respondent/Defendant</option>
                    <option value="other_parent_party">Other parent/party</option>
                  </select>
                </div>
              </div>
            </div>
          </div>
        );

      default:
        return <p>This section isn't available yet. Choose another section above.</p>;
    }
  };

  return (
    <div className="space-y-6">
      <ErrorSummary errors={a.errors} onSelect={goToError} focusKey={a.summaryFocusKey} />

      {/* Progress Header */}
      <Card className="border-cg-amber-subtle bg-cg-amber-subtle">
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Scale className="h-5 w-5 text-cg-amber-dark" aria-hidden="true" />
              <CardTitle className="text-lg">FL-340: Findings and order after hearing</CardTitle>
            </div>
            <Badge variant="outline" className="text-cg-amber-dark border-cg-amber">
              Court form
            </Badge>
          </div>
          <CardDescription>California Judicial Council Form [Rev. July 1, 2025]</CardDescription>
        </CardHeader>
        <CardContent>
          {/* Progress Bar */}
          <div className="space-y-2">
            <div className="flex justify-between text-sm text-muted-foreground">
              <span id="fl340-progress-label">Progress</span>
              <span>
                Section {currentSection + 1} of {WIZARD_SECTIONS.length}
              </span>
            </div>
            <div
              className="h-2 bg-muted rounded-full overflow-hidden"
              role="progressbar"
              aria-labelledby="fl340-progress-label"
              aria-valuemin={1}
              aria-valuemax={WIZARD_SECTIONS.length}
              aria-valuenow={currentSection + 1}
              aria-valuetext={`Section ${currentSection + 1} of ${WIZARD_SECTIONS.length}: ${section.title}`}
            >
              <div
                className="h-full bg-cg-amber-dark rounded-full transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>

          {/* Section Breadcrumbs */}
          <nav aria-label="Form sections" className="mt-4">
            <ol className="flex flex-wrap gap-1">
              {WIZARD_SECTIONS.map((s, idx) => {
                const Icon = s.icon;
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => setCurrentSection(idx)}
                      aria-current={idx === currentSection ? 'step' : undefined}
                      aria-label={`${s.title}${idx < currentSection ? ' (visited)' : ''}`}
                      className={`flex items-center gap-1 px-3 min-h-[44px] rounded text-sm transition-colors ${
                        idx === currentSection
                          ? 'bg-white text-cg-amber-dark font-medium'
                          : idx < currentSection
                          ? 'bg-cg-sage-subtle text-cg-sage-dark'
                          : 'bg-white/70 text-muted-foreground hover:bg-white'
                      }`}
                    >
                      {idx < currentSection && <CheckCircle className="h-4 w-4" aria-hidden="true" />}
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      <span className="hidden sm:inline">{s.title}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>
        </CardContent>
      </Card>

      {/* Current Section */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <SectionIcon className="h-5 w-5 text-cg-amber-dark" aria-hidden="true" />
            <CardTitle>{section.title}</CardTitle>
          </div>
          <CardDescription>
            Form items: {section.items.join(', ')}
          </CardDescription>
        </CardHeader>
        <CardContent>{renderSectionContent()}</CardContent>
      </Card>

      {/* Navigation */}
      <div className="flex flex-wrap justify-between gap-2">
        <Button type="button" variant="outline" onClick={handlePrevious} disabled={isLoading}>
          <ArrowLeft className="h-4 w-4 mr-2" aria-hidden="true" />
          {currentSection === 0 && onBack ? 'Back to summary' : 'Previous section'}
        </Button>

        <div className="flex flex-wrap gap-2">
          {onSave && (
            <Button type="button" variant="outline" onClick={() => onSave(formData)} disabled={isLoading}>
              <Save className="h-4 w-4 mr-2" aria-hidden="true" />
              Save draft
            </Button>
          )}

          {currentSection < WIZARD_SECTIONS.length - 1 ? (
            <Button type="button" onClick={handleNext} disabled={isLoading}>
              Next section
              <ArrowRight className="h-4 w-4 ml-2" aria-hidden="true" />
            </Button>
          ) : (
            <Button type="button" variant="warning" onClick={handleSubmit} disabled={isLoading}>
              {isLoading ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                  Entering court order…
                </>
              ) : (
                <>
                  <Send className="h-4 w-4 mr-2" aria-hidden="true" />
                  Enter court order
                </>
              )}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
