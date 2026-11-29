'use client';

import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  DollarSign,
  Users,
  ArrowRight,
  ArrowLeft,
  Save,
  Send,
  CheckCircle,
  Heart,
  Briefcase,
  GraduationCap,
  Plane,
  FileText,
  Plus,
  Trash2,
  Calculator,
  CreditCard,
  Loader2,
} from 'lucide-react';
import { CheckboxField, useFormA11y } from './form-a11y';

interface FL342Child {
  child_name: string;
  birth_date?: string;
}

interface FL342IncomeInfo {
  gross_monthly_income?: number;
  hardship_deduction?: number;
  net_monthly_disposable_income?: number;
}

interface FL342FormData {
  petitioner_name?: string;
  respondent_name?: string;
  other_parent_party_name?: string;
  case_number?: string;
  attached_to_fl340?: boolean;
  attached_to_fl180?: boolean;
  attached_to_fl250?: boolean;
  attached_to_other?: boolean;
  attached_to_other_specify?: string;
  children?: FL342Child[];
  child_support_ordered?: boolean;
  support_payor?: string;
  support_payee?: string;
  monthly_child_support_amount?: number;
  support_payable_on_date?: number;
  support_effective_date?: string;
  support_terminates_per_statute?: boolean;
  support_terminates_on_date?: string;
  support_terminates_other?: string;
  guideline_amount_calculated?: boolean;
  guideline_monthly_amount?: number;
  order_below_guideline?: boolean;
  below_guideline_reason?: string;
  order_above_guideline?: boolean;
  above_guideline_reason?: string;
  non_guideline_agreed?: boolean;
  petitioner_income?: FL342IncomeInfo;
  respondent_income?: FL342IncomeInfo;
  timeshare_percentage_petitioner?: number;
  timeshare_percentage_respondent?: number;
  income_expense_declaration_filed?: boolean;
  health_insurance_ordered?: boolean;
  health_insurance_provider?: string;
  health_insurance_cost?: number;
  health_insurance_petitioner_pays?: number;
  health_insurance_respondent_pays?: number;
  uninsured_costs_petitioner_percentage?: number;
  uninsured_costs_respondent_percentage?: number;
  cash_medical_support?: number;
  cash_medical_payor?: string;
  childcare_costs_ordered?: boolean;
  childcare_monthly_cost?: number;
  childcare_petitioner_percentage?: number;
  childcare_respondent_percentage?: number;
  childcare_reason?: string;
  education_costs_ordered?: boolean;
  education_monthly_cost?: number;
  education_petitioner_percentage?: number;
  education_respondent_percentage?: number;
  education_description?: string;
  travel_costs_ordered?: boolean;
  travel_petitioner_percentage?: number;
  travel_respondent_percentage?: number;
  travel_notes?: string;
  payor_has_other_children?: boolean;
  payor_other_children_count?: number;
  payor_other_support_amount?: number;
  earnings_assignment_ordered?: boolean;
  earnings_assignment_stayed?: boolean;
  earnings_assignment_stayed_reason?: string;
  wage_assignment_service_required?: boolean;
  arrears_exist?: boolean;
  arrears_amount?: number;
  arrears_as_of_date?: string;
  arrears_monthly_payment?: number;
  arrears_interest_rate?: number;
  other_orders_enabled?: boolean;
  other_orders_details?: string;
  judicial_officer_signature_date?: string;
  judicial_officer_name?: string;
}

interface CaseData {
  petitioner_name?: string;
  respondent_name?: string;
  case_number?: string;
  children?: { first_name: string; last_name: string; date_of_birth?: string }[];
}

interface FL342WizardProps {
  initialData?: FL342FormData;
  caseData?: CaseData;
  onSave?: (data: FL342FormData) => Promise<void>;
  onSubmit?: (data: FL342FormData) => Promise<void>;
  isLoading?: boolean;
  startSection?: number;
  onBack?: () => void;
}

const WIZARD_SECTIONS = [
  { id: 'header', title: 'Case information', icon: FileText },
  { id: 'children', title: 'Children covered', icon: Users },
  { id: 'support', title: 'Child support order', icon: DollarSign },
  { id: 'guideline', title: 'Guideline calculation', icon: Calculator },
  { id: 'income', title: 'Income information', icon: Briefcase },
  { id: 'health', title: 'Health insurance', icon: Heart },
  { id: 'childcare', title: 'Childcare costs', icon: Users },
  { id: 'education', title: 'Educational costs', icon: GraduationCap },
  { id: 'travel', title: 'Travel expenses', icon: Plane },
  { id: 'earnings', title: 'Earnings assignment', icon: CreditCard },
  { id: 'arrears', title: 'Arrears', icon: DollarSign },
  { id: 'other', title: 'Other orders', icon: FileText },
];

export default function FL342Wizard({
  initialData = {},
  caseData,
  onSave,
  onSubmit,
  isLoading = false,
  startSection = 0,
  onBack,
}: FL342WizardProps) {
  const [currentSection, setCurrentSection] = useState(startSection);
  const [formData, setFormData] = useState<FL342FormData>(() => ({
    petitioner_name: caseData?.petitioner_name || '',
    respondent_name: caseData?.respondent_name || '',
    case_number: caseData?.case_number || '',
    attached_to_fl340: true,
    children: caseData?.children?.map(c => ({
      child_name: `${c.first_name} ${c.last_name}`,
      birth_date: c.date_of_birth,
    })) || [],
    child_support_ordered: true,
    earnings_assignment_ordered: true,
    ...initialData,
  }));

  const a = useFormA11y('fl342');

  const updateField = <K extends keyof FL342FormData>(field: K, value: FL342FormData[K]) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const updateNestedField = (
    parent: 'petitioner_income' | 'respondent_income',
    field: keyof FL342IncomeInfo,
    value: FL342IncomeInfo[keyof FL342IncomeInfo]
  ) => {
    setFormData(prev => ({
      ...prev,
      [parent]: {
        ...(prev[parent] || {}),
        [field]: value,
      },
    }));
  };

  const addChild = () => {
    setFormData(prev => ({
      ...prev,
      children: [...(prev.children || []), { child_name: '', birth_date: '' }],
    }));
  };

  const removeChild = (index: number) => {
    setFormData(prev => ({
      ...prev,
      children: (prev.children || []).filter((_, i) => i !== index),
    }));
  };

  const updateChild = (index: number, field: keyof FL342Child, value: string) => {
    setFormData(prev => ({
      ...prev,
      children: (prev.children || []).map((child, i) =>
        i === index ? { ...child, [field]: value } : child
      ),
    }));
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
    if (onSubmit) {
      await onSubmit(formData);
    }
  };

  const progress = ((currentSection + 1) / WIZARD_SECTIONS.length) * 100;
  const section = WIZARD_SECTIONS[currentSection];
  const SectionIcon = section.icon;

  const renderSection = () => {
    switch (section.id) {
      case 'header':
        return (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor={a.id('petitioner_name')}>Petitioner name</Label>
                <Input {...a.field('petitioner_name')}
                  value={formData.petitioner_name || ''}
                  onChange={e => updateField('petitioner_name', e.target.value)}
                  placeholder="Enter petitioner name"
                />
              </div>
              <div>
                <Label htmlFor={a.id('respondent_name')}>Respondent name</Label>
                <Input {...a.field('respondent_name')}
                  value={formData.respondent_name || ''}
                  onChange={e => updateField('respondent_name', e.target.value)}
                  placeholder="Enter respondent name"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor={a.id('other_parent_party_name')}>Other parent/party name (if applicable)</Label>
                <Input {...a.field('other_parent_party_name')}
                  value={formData.other_parent_party_name || ''}
                  onChange={e => updateField('other_parent_party_name', e.target.value)}
                  placeholder="Enter other parent/party name"
                />
              </div>
              <div>
                <Label htmlFor={a.id('case_number')}>Case number</Label>
                <Input {...a.field('case_number')}
                  value={formData.case_number || ''}
                  onChange={e => updateField('case_number', e.target.value)}
                  placeholder="Enter case number"
                />
              </div>
            </div>

            <div className="space-y-3">
              <fieldset className="space-y-2">
                <legend className="text-base font-medium">This form is an attachment to:</legend>
                <CheckboxField checked={formData.attached_to_fl340 || false} onCheckedChange={checked => updateField('attached_to_fl340', checked)} labelClassName="text-sm">FL-340 (Findings and Order After Hearing)</CheckboxField>
                <CheckboxField checked={formData.attached_to_fl180 || false} onCheckedChange={checked => updateField('attached_to_fl180', checked)} labelClassName="text-sm">FL-180 (Judgment)</CheckboxField>
                <CheckboxField checked={formData.attached_to_fl250 || false} onCheckedChange={checked => updateField('attached_to_fl250', checked)} labelClassName="text-sm">FL-250 (Judgment)</CheckboxField>
                <div className="flex flex-wrap items-center gap-2">
                  <CheckboxField checked={formData.attached_to_other || false} onCheckedChange={checked => updateField('attached_to_other', checked)} labelClassName="text-sm">Other</CheckboxField>
                  {formData.attached_to_other && (
                    <>
                      <Label htmlFor={a.id('attached_to_other_specify')} className="sr-only">Other form number</Label>
                      <Input {...a.field('attached_to_other_specify')}
                        value={formData.attached_to_other_specify || ''}
                        onChange={e => updateField('attached_to_other_specify', e.target.value)}
                        placeholder="Form number"
                        className="w-48"
                      />
                    </>
                  )}
                </div>
              </fieldset>
            </div>
          </div>
        );

      case 'children':
        return (
          <div className="space-y-6">
            <div className="bg-cg-sage-subtle border border-border rounded-lg p-4">
              <h4 className="font-medium text-foreground mb-2">1. Children covered by this order</h4>
              <p className="text-sm text-muted-foreground">
                List all children covered by this child support order.
              </p>
            </div>

            <div className="space-y-4">
              {(formData.children || []).map((child, index) => (
                <div key={index} className="p-4 bg-muted/50 rounded-lg border">
                  <div className="flex items-center justify-between mb-3">
                    <span className="font-medium">Child {index + 1}</span>
                    <Button type="button" aria-label={`Remove child ${index + 1}`}
                      variant="ghost"
                      size="sm"
                      onClick={() => removeChild(index)}
                      className="text-cg-error hover:text-cg-error-dark"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor={a.id(`child-${index}-child_name`)}>Child&apos;s name</Label>
                      <Input {...a.field(`child-${index}-child_name`)}
                        value={child.child_name || ''}
                        onChange={e => updateChild(index, 'child_name', e.target.value)}
                        placeholder="Full name"
                      />
                    </div>
                    <div>
                      <Label htmlFor={a.id(`child-${index}-birth_date`)}>Date of birth</Label>
                      <Input {...a.field(`child-${index}-birth_date`)}
                        type="date"
                        value={child.birth_date || ''}
                        onChange={e => updateChild(index, 'birth_date', e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              ))}

              <Button variant="outline" onClick={addChild} className="w-full">
                <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
                Add child
              </Button>
            </div>
          </div>
        );

      case 'support':
        return (
          <div className="space-y-6">
            <div className="bg-cg-sage-subtle border border-border rounded-lg p-4">
              <h4 className="font-medium text-foreground mb-2">2. Child support order</h4>
              <p className="text-sm text-muted-foreground">
                Enter the child support payment terms.
              </p>
            </div>

            <CheckboxField checked={formData.child_support_ordered || false} onCheckedChange={checked => updateField('child_support_ordered', checked)} labelClassName="text-sm font-medium">Child support is ordered</CheckboxField>

            {formData.child_support_ordered && (
              <div className="space-y-4 ml-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor={a.id('support_payor')}>Support payor (who pays)</Label>
                    <select {...a.field('support_payor')}
                      value={formData.support_payor || ''}
                      onChange={e => updateField('support_payor', e.target.value)}
                      className="w-full h-10 rounded-md border border-input bg-background px-3 py-2"
                    >
                      <option value="">Select a party</option>
                      <option value="petitioner">Petitioner</option>
                      <option value="respondent">Respondent</option>
                      <option value="other_parent_party">Other parent/party</option>
                    </select>
                  </div>
                  <div>
                    <Label htmlFor={a.id('support_payee')}>Support payee (who receives)</Label>
                    <select {...a.field('support_payee')}
                      value={formData.support_payee || ''}
                      onChange={e => updateField('support_payee', e.target.value)}
                      className="w-full h-10 rounded-md border border-input bg-background px-3 py-2"
                    >
                      <option value="">Select a party</option>
                      <option value="petitioner">Petitioner</option>
                      <option value="respondent">Respondent</option>
                      <option value="other_parent_party">Other parent/party</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor={a.id('monthly_child_support_amount')}>Monthly child support amount ($)</Label>
                    <Input {...a.field('monthly_child_support_amount')}
                      type="number"
                      step="0.01"
                      value={formData.monthly_child_support_amount || ''}
                      onChange={e => updateField('monthly_child_support_amount', parseFloat(e.target.value) || 0)}
                      placeholder="0.00"
                    />
                  </div>
                  <div>
                    <Label htmlFor={a.id('support_payable_on_date')}>Payable on day of month</Label>
                    <Input {...a.field('support_payable_on_date')}
                      type="number"
                      min="1"
                      max="31"
                      value={formData.support_payable_on_date || ''}
                      onChange={e => updateField('support_payable_on_date', parseInt(e.target.value) || 1)}
                      placeholder="1"
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor={a.id('support_effective_date')}>Effective date</Label>
                  <Input {...a.field('support_effective_date')}
                    type="date"
                    value={formData.support_effective_date || ''}
                    onChange={e => updateField('support_effective_date', e.target.value)}
                  />
                </div>

                <fieldset className="space-y-2">
                  <legend className="font-medium">Support terminates:</legend>
                  <CheckboxField checked={formData.support_terminates_per_statute || false} onCheckedChange={checked => updateField('support_terminates_per_statute', checked)} labelClassName="text-sm">Per Family Code section 3901 (age 18 or 19 if in high school)</CheckboxField>
                  <div className="flex flex-wrap items-center gap-2">
                    <Label htmlFor={a.id('support_terminates_on_date')} className="text-sm">On specific date:</Label>
                    <Input {...a.field('support_terminates_on_date')}
                      type="date"
                      value={formData.support_terminates_on_date || ''}
                      onChange={e => updateField('support_terminates_on_date', e.target.value)}
                      className="w-48"
                    />
                  </div>
                  <div>
                    <Label htmlFor={a.id('support_terminates_other')}>Other termination terms:</Label>
                    <Textarea {...a.field('support_terminates_other')}
                      value={formData.support_terminates_other || ''}
                      onChange={e => updateField('support_terminates_other', e.target.value)}
                      rows={2}
                      placeholder="Specify other termination conditions"
                    />
                  </div>
                </fieldset>
              </div>
            )}
          </div>
        );

      case 'guideline':
        return (
          <div className="space-y-6">
            <div className="bg-cg-sage-subtle border border-border rounded-lg p-4">
              <h4 className="font-medium text-foreground mb-2">3. Guideline calculation</h4>
              <p className="text-sm text-muted-foreground">
                Indicate whether the support amount is at, above, or below the guideline amount.
              </p>
            </div>

            <div className="space-y-4">
              <CheckboxField checked={formData.guideline_amount_calculated || false} onCheckedChange={checked => updateField('guideline_amount_calculated', checked)} labelClassName="text-sm font-medium">Guideline amount has been calculated</CheckboxField>

              {formData.guideline_amount_calculated && (
                <div className="ml-6 space-y-4">
                  <div>
                    <Label htmlFor={a.id('guideline_monthly_amount')}>Guideline monthly amount ($)</Label>
                    <Input {...a.field('guideline_monthly_amount')}
                      type="number"
                      step="0.01"
                      value={formData.guideline_monthly_amount || ''}
                      onChange={e => updateField('guideline_monthly_amount', parseFloat(e.target.value) || 0)}
                      placeholder="0.00"
                    />
                  </div>

                  <div className="space-y-3">
                    <CheckboxField checked={formData.order_below_guideline || false} onCheckedChange={checked => {
                          updateField('order_below_guideline', checked);
                          if (checked) updateField('order_above_guideline', false);
                        }} labelClassName="text-sm">Order is below guideline</CheckboxField>
                    {formData.order_below_guideline && (
                      <div className="ml-6">
                        <Label htmlFor={a.id('below_guideline_reason')}>Reason for below-guideline order:</Label>
                        <Textarea {...a.field('below_guideline_reason')}
                          value={formData.below_guideline_reason || ''}
                          onChange={e => updateField('below_guideline_reason', e.target.value)}
                          rows={3}
                          placeholder="State findings justifying the deviation"
                        />
                      </div>
                    )}

                    <CheckboxField checked={formData.order_above_guideline || false} onCheckedChange={checked => {
                          updateField('order_above_guideline', checked);
                          if (checked) updateField('order_below_guideline', false);
                        }} labelClassName="text-sm">Order is above guideline</CheckboxField>
                    {formData.order_above_guideline && (
                      <div className="ml-6">
                        <Label htmlFor={a.id('above_guideline_reason')}>Reason for above-guideline order:</Label>
                        <Textarea {...a.field('above_guideline_reason')}
                          value={formData.above_guideline_reason || ''}
                          onChange={e => updateField('above_guideline_reason', e.target.value)}
                          rows={3}
                          placeholder="State findings justifying the deviation"
                        />
                      </div>
                    )}

                    <CheckboxField checked={formData.non_guideline_agreed || false} onCheckedChange={checked => updateField('non_guideline_agreed', checked)} labelClassName="text-sm">Parties have stipulated to a non-guideline amount</CheckboxField>
                  </div>
                </div>
              )}
            </div>
          </div>
        );

      case 'income':
        return (
          <div className="space-y-6">
            <div className="bg-cg-sage-subtle border border-border rounded-lg p-4">
              <h4 className="font-medium text-foreground mb-2">4. Income and expense information</h4>
              <p className="text-sm text-muted-foreground">
                Income information used to calculate child support.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div className="space-y-4 p-4 bg-cg-slate-subtle rounded-lg">
                <h5 className="font-medium text-cg-slate-dark">Petitioner&apos;s income</h5>
                <div>
                  <Label htmlFor={a.id('petitioner_income.gross_monthly_income')}>Gross monthly income ($)</Label>
                  <Input {...a.field('petitioner_income.gross_monthly_income')}
                    type="number"
                    step="0.01"
                    value={formData.petitioner_income?.gross_monthly_income || ''}
                    onChange={e => updateNestedField('petitioner_income', 'gross_monthly_income', parseFloat(e.target.value) || 0)}
                    placeholder="0.00"
                  />
                </div>
                <div>
                  <Label htmlFor={a.id('petitioner_income.hardship_deduction')}>Hardship deduction ($)</Label>
                  <Input {...a.field('petitioner_income.hardship_deduction')}
                    type="number"
                    step="0.01"
                    value={formData.petitioner_income?.hardship_deduction || ''}
                    onChange={e => updateNestedField('petitioner_income', 'hardship_deduction', parseFloat(e.target.value) || 0)}
                    placeholder="0.00"
                  />
                </div>
                <div>
                  <Label htmlFor={a.id('petitioner_income.net_monthly_disposable_income')}>Net monthly disposable income ($)</Label>
                  <Input {...a.field('petitioner_income.net_monthly_disposable_income')}
                    type="number"
                    step="0.01"
                    value={formData.petitioner_income?.net_monthly_disposable_income || ''}
                    onChange={e => updateNestedField('petitioner_income', 'net_monthly_disposable_income', parseFloat(e.target.value) || 0)}
                    placeholder="0.00"
                  />
                </div>
              </div>

              <div className="space-y-4 p-4 bg-cg-slate-subtle rounded-lg">
                <h5 className="font-medium text-cg-slate-dark">Respondent&apos;s income</h5>
                <div>
                  <Label htmlFor={a.id('respondent_income.gross_monthly_income')}>Gross monthly income ($)</Label>
                  <Input {...a.field('respondent_income.gross_monthly_income')}
                    type="number"
                    step="0.01"
                    value={formData.respondent_income?.gross_monthly_income || ''}
                    onChange={e => updateNestedField('respondent_income', 'gross_monthly_income', parseFloat(e.target.value) || 0)}
                    placeholder="0.00"
                  />
                </div>
                <div>
                  <Label htmlFor={a.id('respondent_income.hardship_deduction')}>Hardship deduction ($)</Label>
                  <Input {...a.field('respondent_income.hardship_deduction')}
                    type="number"
                    step="0.01"
                    value={formData.respondent_income?.hardship_deduction || ''}
                    onChange={e => updateNestedField('respondent_income', 'hardship_deduction', parseFloat(e.target.value) || 0)}
                    placeholder="0.00"
                  />
                </div>
                <div>
                  <Label htmlFor={a.id('respondent_income.net_monthly_disposable_income')}>Net monthly disposable income ($)</Label>
                  <Input {...a.field('respondent_income.net_monthly_disposable_income')}
                    type="number"
                    step="0.01"
                    value={formData.respondent_income?.net_monthly_disposable_income || ''}
                    onChange={e => updateNestedField('respondent_income', 'net_monthly_disposable_income', parseFloat(e.target.value) || 0)}
                    placeholder="0.00"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor={a.id('timeshare_percentage_petitioner')}>Petitioner&apos;s timeshare (%)</Label>
                <Input {...a.field('timeshare_percentage_petitioner')}
                  type="number"
                  min="0"
                  max="100"
                  value={formData.timeshare_percentage_petitioner || ''}
                  onChange={e => updateField('timeshare_percentage_petitioner', parseFloat(e.target.value) || 0)}
                  placeholder="50"
                />
              </div>
              <div>
                <Label htmlFor={a.id('timeshare_percentage_respondent')}>Respondent&apos;s timeshare (%)</Label>
                <Input {...a.field('timeshare_percentage_respondent')}
                  type="number"
                  min="0"
                  max="100"
                  value={formData.timeshare_percentage_respondent || ''}
                  onChange={e => updateField('timeshare_percentage_respondent', parseFloat(e.target.value) || 0)}
                  placeholder="50"
                />
              </div>
            </div>

            <CheckboxField checked={formData.income_expense_declaration_filed || false} onCheckedChange={checked => updateField('income_expense_declaration_filed', checked)} labelClassName="text-sm">Income and Expense Declarations (FL-150) have been filed</CheckboxField>
          </div>
        );

      case 'health':
        return (
          <div className="space-y-6">
            <div className="bg-cg-sage-subtle border border-border rounded-lg p-4">
              <h4 className="font-medium text-foreground mb-2">5. Health insurance</h4>
              <p className="text-sm text-muted-foreground">
                Health insurance coverage orders for the children.
              </p>
            </div>

            <CheckboxField checked={formData.health_insurance_ordered || false} onCheckedChange={checked => updateField('health_insurance_ordered', checked)} labelClassName="text-sm font-medium">Health insurance is ordered</CheckboxField>

            {formData.health_insurance_ordered && (
              <div className="space-y-4 ml-6">
                <div>
                  <Label htmlFor={a.id('health_insurance_provider')}>Health insurance provider</Label>
                  <select {...a.field('health_insurance_provider')}
                    value={formData.health_insurance_provider || ''}
                    onChange={e => updateField('health_insurance_provider', e.target.value)}
                    className="w-full h-10 rounded-md border border-input bg-background px-3 py-2"
                  >
                    <option value="">Select who provides insurance</option>
                    <option value="petitioner">Petitioner shall maintain</option>
                    <option value="respondent">Respondent shall maintain</option>
                    <option value="both">Both parties shall maintain</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <Label htmlFor={a.id('health_insurance_cost')}>Monthly premium cost ($)</Label>
                    <Input {...a.field('health_insurance_cost')}
                      type="number"
                      step="0.01"
                      value={formData.health_insurance_cost || ''}
                      onChange={e => updateField('health_insurance_cost', parseFloat(e.target.value) || 0)}
                      placeholder="0.00"
                    />
                  </div>
                  <div>
                    <Label htmlFor={a.id('health_insurance_petitioner_pays')}>Petitioner pays ($)</Label>
                    <Input {...a.field('health_insurance_petitioner_pays')}
                      type="number"
                      step="0.01"
                      value={formData.health_insurance_petitioner_pays || ''}
                      onChange={e => updateField('health_insurance_petitioner_pays', parseFloat(e.target.value) || 0)}
                      placeholder="0.00"
                    />
                  </div>
                  <div>
                    <Label htmlFor={a.id('health_insurance_respondent_pays')}>Respondent pays ($)</Label>
                    <Input {...a.field('health_insurance_respondent_pays')}
                      type="number"
                      step="0.01"
                      value={formData.health_insurance_respondent_pays || ''}
                      onChange={e => updateField('health_insurance_respondent_pays', parseFloat(e.target.value) || 0)}
                      placeholder="0.00"
                    />
                  </div>
                </div>

                <div className="p-4 bg-muted/50 rounded-lg">
                  <h5 className="font-medium mb-3">Uninsured medical costs split</h5>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor={a.id('uninsured_costs_petitioner_percentage')}>Petitioner percentage (%)</Label>
                      <Input {...a.field('uninsured_costs_petitioner_percentage')}
                        type="number"
                        min="0"
                        max="100"
                        value={formData.uninsured_costs_petitioner_percentage || ''}
                        onChange={e => updateField('uninsured_costs_petitioner_percentage', parseFloat(e.target.value) || 0)}
                        placeholder="50"
                      />
                    </div>
                    <div>
                      <Label htmlFor={a.id('uninsured_costs_respondent_percentage')}>Respondent percentage (%)</Label>
                      <Input {...a.field('uninsured_costs_respondent_percentage')}
                        type="number"
                        min="0"
                        max="100"
                        value={formData.uninsured_costs_respondent_percentage || ''}
                        onChange={e => updateField('uninsured_costs_respondent_percentage', parseFloat(e.target.value) || 0)}
                        placeholder="50"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor={a.id('cash_medical_support')}>Cash medical support ($)</Label>
                    <Input {...a.field('cash_medical_support')}
                      type="number"
                      step="0.01"
                      value={formData.cash_medical_support || ''}
                      onChange={e => updateField('cash_medical_support', parseFloat(e.target.value) || 0)}
                      placeholder="0.00"
                    />
                  </div>
                  <div>
                    <Label htmlFor={a.id('cash_medical_payor')}>Cash medical support payor</Label>
                    <select {...a.field('cash_medical_payor')}
                      value={formData.cash_medical_payor || ''}
                      onChange={e => updateField('cash_medical_payor', e.target.value)}
                      className="w-full h-10 rounded-md border border-input bg-background px-3 py-2"
                    >
                      <option value="">Select a party</option>
                      <option value="petitioner">Petitioner</option>
                      <option value="respondent">Respondent</option>
                    </select>
                  </div>
                </div>
              </div>
            )}
          </div>
        );

      case 'childcare':
        return (
          <div className="space-y-6">
            <div className="bg-cg-sage-subtle border border-border rounded-lg p-4">
              <h4 className="font-medium text-foreground mb-2">6. Childcare costs</h4>
              <p className="text-sm text-muted-foreground">
                Work-related or education-related childcare costs.
              </p>
            </div>

            <CheckboxField checked={formData.childcare_costs_ordered || false} onCheckedChange={checked => updateField('childcare_costs_ordered', checked)} labelClassName="text-sm font-medium">Childcare costs are ordered</CheckboxField>

            {formData.childcare_costs_ordered && (
              <div className="space-y-4 ml-6">
                <div>
                  <Label htmlFor={a.id('childcare_monthly_cost')}>Monthly childcare cost ($)</Label>
                  <Input {...a.field('childcare_monthly_cost')}
                    type="number"
                    step="0.01"
                    value={formData.childcare_monthly_cost || ''}
                    onChange={e => updateField('childcare_monthly_cost', parseFloat(e.target.value) || 0)}
                    placeholder="0.00"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor={a.id('childcare_petitioner_percentage')}>Petitioner pays (%)</Label>
                    <Input {...a.field('childcare_petitioner_percentage')}
                      type="number"
                      min="0"
                      max="100"
                      value={formData.childcare_petitioner_percentage || ''}
                      onChange={e => updateField('childcare_petitioner_percentage', parseFloat(e.target.value) || 0)}
                      placeholder="50"
                    />
                  </div>
                  <div>
                    <Label htmlFor={a.id('childcare_respondent_percentage')}>Respondent pays (%)</Label>
                    <Input {...a.field('childcare_respondent_percentage')}
                      type="number"
                      min="0"
                      max="100"
                      value={formData.childcare_respondent_percentage || ''}
                      onChange={e => updateField('childcare_respondent_percentage', parseFloat(e.target.value) || 0)}
                      placeholder="50"
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor={a.id('childcare_reason')}>Reason for childcare</Label>
                  <select {...a.field('childcare_reason')}
                    value={formData.childcare_reason || ''}
                    onChange={e => updateField('childcare_reason', e.target.value)}
                    className="w-full h-10 rounded-md border border-input bg-background px-3 py-2"
                  >
                    <option value="">Select a reason</option>
                    <option value="employment">Employment</option>
                    <option value="job_search">Reasonably necessary job search</option>
                    <option value="education">Education or training for employment</option>
                  </select>
                </div>
              </div>
            )}
          </div>
        );

      case 'education':
        return (
          <div className="space-y-6">
            <div className="bg-cg-sage-subtle border border-border rounded-lg p-4">
              <h4 className="font-medium text-foreground mb-2">7. Educational and special needs costs</h4>
              <p className="text-sm text-muted-foreground">
                Costs for educational or special needs of the children.
              </p>
            </div>

            <CheckboxField checked={formData.education_costs_ordered || false} onCheckedChange={checked => updateField('education_costs_ordered', checked)} labelClassName="text-sm font-medium">Educational/special needs costs are ordered</CheckboxField>

            {formData.education_costs_ordered && (
              <div className="space-y-4 ml-6">
                <div>
                  <Label htmlFor={a.id('education_description')}>Description of costs</Label>
                  <Textarea {...a.field('education_description')}
                    value={formData.education_description || ''}
                    onChange={e => updateField('education_description', e.target.value)}
                    rows={2}
                    placeholder="e.g., Private school tuition, tutoring, special education services"
                  />
                </div>

                <div>
                  <Label htmlFor={a.id('education_monthly_cost')}>Monthly cost ($)</Label>
                  <Input {...a.field('education_monthly_cost')}
                    type="number"
                    step="0.01"
                    value={formData.education_monthly_cost || ''}
                    onChange={e => updateField('education_monthly_cost', parseFloat(e.target.value) || 0)}
                    placeholder="0.00"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor={a.id('education_petitioner_percentage')}>Petitioner pays (%)</Label>
                    <Input {...a.field('education_petitioner_percentage')}
                      type="number"
                      min="0"
                      max="100"
                      value={formData.education_petitioner_percentage || ''}
                      onChange={e => updateField('education_petitioner_percentage', parseFloat(e.target.value) || 0)}
                      placeholder="50"
                    />
                  </div>
                  <div>
                    <Label htmlFor={a.id('education_respondent_percentage')}>Respondent pays (%)</Label>
                    <Input {...a.field('education_respondent_percentage')}
                      type="number"
                      min="0"
                      max="100"
                      value={formData.education_respondent_percentage || ''}
                      onChange={e => updateField('education_respondent_percentage', parseFloat(e.target.value) || 0)}
                      placeholder="50"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        );

      case 'travel':
        return (
          <div className="space-y-6">
            <div className="bg-cg-sage-subtle border border-border rounded-lg p-4">
              <h4 className="font-medium text-foreground mb-2">8. Travel expenses for visitation</h4>
              <p className="text-sm text-muted-foreground">
                Transportation costs for child custody exchanges.
              </p>
            </div>

            <CheckboxField checked={formData.travel_costs_ordered || false} onCheckedChange={checked => updateField('travel_costs_ordered', checked)} labelClassName="text-sm font-medium">Travel/transportation costs are ordered</CheckboxField>

            {formData.travel_costs_ordered && (
              <div className="space-y-4 ml-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor={a.id('travel_petitioner_percentage')}>Petitioner pays (%)</Label>
                    <Input {...a.field('travel_petitioner_percentage')}
                      type="number"
                      min="0"
                      max="100"
                      value={formData.travel_petitioner_percentage || ''}
                      onChange={e => updateField('travel_petitioner_percentage', parseFloat(e.target.value) || 0)}
                      placeholder="50"
                    />
                  </div>
                  <div>
                    <Label htmlFor={a.id('travel_respondent_percentage')}>Respondent pays (%)</Label>
                    <Input {...a.field('travel_respondent_percentage')}
                      type="number"
                      min="0"
                      max="100"
                      value={formData.travel_respondent_percentage || ''}
                      onChange={e => updateField('travel_respondent_percentage', parseFloat(e.target.value) || 0)}
                      placeholder="50"
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor={a.id('travel_notes')}>Travel arrangement notes</Label>
                  <Textarea {...a.field('travel_notes')}
                    value={formData.travel_notes || ''}
                    onChange={e => updateField('travel_notes', e.target.value)}
                    rows={3}
                    placeholder="Describe travel cost arrangements"
                  />
                </div>
              </div>
            )}
          </div>
        );

      case 'earnings':
        return (
          <div className="space-y-6">
            <div className="bg-cg-sage-subtle border border-border rounded-lg p-4">
              <h4 className="font-medium text-foreground mb-2">10. Earnings assignment</h4>
              <p className="text-sm text-muted-foreground">
                Mandatory wage assignment for child support payments.
              </p>
            </div>

            <div className="p-4 bg-cg-amber-subtle border border-cg-amber-subtle rounded-lg">
              <p className="text-sm text-cg-amber-dark">
                <strong>Note:</strong> Earnings assignment (wage garnishment) is mandatory under California law
                unless the court finds good cause to stay the assignment, or the parties agree to an alternative
                arrangement with court approval.
              </p>
            </div>

            <div className="space-y-4">
              <CheckboxField checked={formData.earnings_assignment_ordered || false} onCheckedChange={checked => updateField('earnings_assignment_ordered', checked)} labelClassName="text-sm font-medium">Earnings assignment is ordered</CheckboxField>

              <CheckboxField checked={formData.earnings_assignment_stayed || false} onCheckedChange={checked => updateField('earnings_assignment_stayed', checked)} labelClassName="text-sm font-medium">Earnings assignment is stayed (not immediately effective)</CheckboxField>

              {formData.earnings_assignment_stayed && (
                <div className="ml-6">
                  <Label htmlFor={a.id('earnings_assignment_stayed_reason')}>Reason for stay</Label>
                  <Textarea {...a.field('earnings_assignment_stayed_reason')}
                    value={formData.earnings_assignment_stayed_reason || ''}
                    onChange={e => updateField('earnings_assignment_stayed_reason', e.target.value)}
                    rows={3}
                    placeholder="State the good cause reason for staying the earnings assignment"
                  />
                </div>
              )}

              <CheckboxField checked={formData.wage_assignment_service_required || false} onCheckedChange={checked => updateField('wage_assignment_service_required', checked)} labelClassName="text-sm">The local child support agency shall serve the earnings assignment</CheckboxField>
            </div>

            <div className="space-y-4 pt-4 border-t">
              <h5 className="font-medium">9. Other children from other relationships</h5>
              <CheckboxField checked={formData.payor_has_other_children || false} onCheckedChange={checked => updateField('payor_has_other_children', checked)} labelClassName="text-sm font-medium">Support payor has other children from other relationships</CheckboxField>

              {formData.payor_has_other_children && (
                <div className="ml-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor={a.id('payor_other_children_count')}>Number of other children</Label>
                    <Input {...a.field('payor_other_children_count')}
                      type="number"
                      min="0"
                      value={formData.payor_other_children_count || ''}
                      onChange={e => updateField('payor_other_children_count', parseInt(e.target.value) || 0)}
                      placeholder="0"
                    />
                  </div>
                  <div>
                    <Label htmlFor={a.id('payor_other_support_amount')}>Support paid for other children ($)</Label>
                    <Input {...a.field('payor_other_support_amount')}
                      type="number"
                      step="0.01"
                      value={formData.payor_other_support_amount || ''}
                      onChange={e => updateField('payor_other_support_amount', parseFloat(e.target.value) || 0)}
                      placeholder="0.00"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        );

      case 'arrears':
        return (
          <div className="space-y-6">
            <div className="bg-cg-sage-subtle border border-border rounded-lg p-4">
              <h4 className="font-medium text-foreground mb-2">11. Arrears (past-due support)</h4>
              <p className="text-sm text-muted-foreground">
                Orders regarding past-due child support.
              </p>
            </div>

            <CheckboxField checked={formData.arrears_exist || false} onCheckedChange={checked => updateField('arrears_exist', checked)} labelClassName="text-sm font-medium">Arrears (past-due support) exist</CheckboxField>

            {formData.arrears_exist && (
              <div className="space-y-4 ml-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor={a.id('arrears_amount')}>Total arrears amount ($)</Label>
                    <Input {...a.field('arrears_amount')}
                      type="number"
                      step="0.01"
                      value={formData.arrears_amount || ''}
                      onChange={e => updateField('arrears_amount', parseFloat(e.target.value) || 0)}
                      placeholder="0.00"
                    />
                  </div>
                  <div>
                    <Label htmlFor={a.id('arrears_as_of_date')}>As of date</Label>
                    <Input {...a.field('arrears_as_of_date')}
                      type="date"
                      value={formData.arrears_as_of_date || ''}
                      onChange={e => updateField('arrears_as_of_date', e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor={a.id('arrears_monthly_payment')}>Monthly payment on arrears ($)</Label>
                    <Input {...a.field('arrears_monthly_payment')}
                      type="number"
                      step="0.01"
                      value={formData.arrears_monthly_payment || ''}
                      onChange={e => updateField('arrears_monthly_payment', parseFloat(e.target.value) || 0)}
                      placeholder="0.00"
                    />
                  </div>
                  <div>
                    <Label htmlFor={a.id('arrears_interest_rate')}>Interest rate (%)</Label>
                    <Input {...a.field('arrears_interest_rate')}
                      type="number"
                      step="0.01"
                      value={formData.arrears_interest_rate || ''}
                      onChange={e => updateField('arrears_interest_rate', parseFloat(e.target.value) || 0)}
                      placeholder="10"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        );

      case 'other':
        return (
          <div className="space-y-6">
            <div className="bg-cg-sage-subtle border border-border rounded-lg p-4">
              <h4 className="font-medium text-foreground mb-2">12. Other orders</h4>
              <p className="text-sm text-muted-foreground">
                Any additional orders regarding child support.
              </p>
            </div>

            <CheckboxField checked={formData.other_orders_enabled || false} onCheckedChange={checked => updateField('other_orders_enabled', checked)} labelClassName="text-sm font-medium">Additional orders are specified</CheckboxField>

            {formData.other_orders_enabled && (
              <div className="ml-6">
                <Label htmlFor={a.id('other_orders_details')}>Other orders</Label>
                <Textarea {...a.field('other_orders_details')}
                  value={formData.other_orders_details || ''}
                  onChange={e => updateField('other_orders_details', e.target.value)}
                  rows={6}
                  placeholder="Enter any additional orders"
                />
              </div>
            )}

            <div className="pt-4 border-t space-y-4">
              <h5 className="font-medium">Judicial officer signature</h5>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor={a.id('judicial_officer_signature_date')}>Date</Label>
                  <Input {...a.field('judicial_officer_signature_date')}
                    type="date"
                    value={formData.judicial_officer_signature_date || ''}
                    onChange={e => updateField('judicial_officer_signature_date', e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor={a.id('judicial_officer_name')}>Judicial officer name</Label>
                  <Input {...a.field('judicial_officer_name')}
                    value={formData.judicial_officer_name || ''}
                    onChange={e => updateField('judicial_officer_name', e.target.value)}
                    placeholder="Judge/Commissioner name"
                  />
                </div>
              </div>
            </div>
          </div>
        );

      default:
        return <p>This section isn&apos;t available yet. Choose another section above.</p>;
    }
  };

  return (
    <div className="space-y-6">
      {/* Progress Bar */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-sm">
          <span id="fl342-progress-label" className="text-muted-foreground">
            Section {currentSection + 1} of {WIZARD_SECTIONS.length}
          </span>
          <span className="font-medium text-cg-sage-dark">{Math.round(progress)}% complete</span>
        </div>
        <div
          className="h-2 bg-muted rounded-full overflow-hidden"
          role="progressbar"
          aria-labelledby="fl342-progress-label"
          aria-valuemin={1}
          aria-valuemax={WIZARD_SECTIONS.length}
          aria-valuenow={currentSection + 1}
          aria-valuetext={`Section ${currentSection + 1} of ${WIZARD_SECTIONS.length}: ${section.title}`}
        >
          <div
            className="h-full bg-cg-sage transition-all duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      {/* Section Navigation */}
      <nav aria-label="Form sections">
        <ol className="flex flex-wrap gap-2">
          {WIZARD_SECTIONS.map((s, idx) => {
            const Icon = s.icon;
            const isActive = idx === currentSection;
            const isComplete = idx < currentSection;
            return (
              <li key={s.id}>
                <Button
                  type="button"
                  variant={isActive ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setCurrentSection(idx)}
                  aria-current={isActive ? 'step' : undefined}
                  aria-label={`${s.title}${isComplete ? ' (visited)' : ''}`}
                  className={`gap-1 min-h-[44px] ${isComplete ? 'border-cg-sage text-cg-sage-dark' : ''}`}
                >
                  {isComplete ? (
                    <CheckCircle className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span className="hidden md:inline">{s.title}</span>
                </Button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Current Section */}
      <Card className="border-border">
        <CardHeader className="bg-cg-sage-subtle">
          <div className="flex items-center gap-3">
            <SectionIcon className="h-5 w-5 text-cg-sage-dark" aria-hidden="true" />
            <div>
              <CardTitle className="text-lg text-foreground">{section.title}</CardTitle>
              <CardDescription>FL-342: Child support information and order attachment</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-6">{renderSection()}</CardContent>
      </Card>

      {/* Navigation Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" onClick={handlePrevious} disabled={isLoading}>
          <ArrowLeft className="h-4 w-4 mr-2" aria-hidden="true" />
          {currentSection === 0 ? 'Back to summary' : 'Previous section'}
        </Button>

        <div className="flex flex-wrap items-center gap-2">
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
            <Button type="button" variant="success" onClick={handleSubmit} disabled={isLoading}>
              {isLoading ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                  Entering support order…
                </>
              ) : (
                <>
                  <Send className="h-4 w-4 mr-2" aria-hidden="true" />
                  Enter support order
                </>
              )}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
