'use client';

import { useEffect, useId, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { childrenAPI, ChildProfile } from '@/lib/api';
import { Navigation } from '@/components/navigation';
import { ProtectedRoute } from '@/components/protected-route';
import {
  ArrowLeft,
  User,
  Heart,
  GraduationCap,
  Star,
  Phone,
  Pencil,
  X,
  Check,
  Loader2,
  Package,
  AlertCircle,
  Clock,
  CheckCircle,
  Stethoscope,
  Shirt,
  Moon,
  Activity,
  Users,
  Plus,
  Trash2,
  Baby,
} from 'lucide-react';

/* =============================================================================
   HELPER FUNCTIONS
   ============================================================================= */

function calculateAge(dateOfBirth: string): { years: number; months: number } {
  const today = new Date();
  const birth = new Date(dateOfBirth);
  let years = today.getFullYear() - birth.getFullYear();
  let months = today.getMonth() - birth.getMonth();

  if (months < 0 || (months === 0 && today.getDate() < birth.getDate())) {
    years--;
    months += 12;
  }

  return { years, months };
}

function formatAge(dateOfBirth: string): string {
  const { years, months } = calculateAge(dateOfBirth);
  if (years < 2) {
    return `${years * 12 + months} months`;
  }
  return `${years} years old`;
}

/* =============================================================================
   TAB DEFINITIONS
   ============================================================================= */

const TABS = [
  { id: 'basic', label: 'About', icon: User },
  { id: 'medical', label: 'Medical', icon: Heart },
  { id: 'education', label: 'Education', icon: GraduationCap },
  { id: 'preferences', label: 'Preferences', icon: Star },
  { id: 'emergency', label: 'Emergency', icon: Phone },
];

/* =============================================================================
   HELPER COMPONENTS - Scrapbook Aesthetic
   ============================================================================= */

function TabButton({
  tab,
  isActive,
  onClick,
}: {
  tab: typeof TABS[0];
  isActive: boolean;
  onClick: () => void;
}) {
  const Icon = tab.icon;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={isActive}
      aria-label={tab.label}
      className={`flex items-center gap-2 min-h-11 min-w-11 justify-center px-4 py-2.5 rounded-full text-sm font-medium transition-colors duration-200 ${
        isActive
          ? 'bg-cg-sage text-white'
          : 'bg-transparent text-muted-foreground hover:bg-cg-sage-subtle hover:text-cg-sage'
      }`}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
      <span className="hidden sm:inline">{tab.label}</span>
    </button>
  );
}

function StatusBadge({ status }: { status: string }) {
  const config: Record<string, { icon: React.ReactNode; className: string; label: string }> = {
    active: {
      icon: <CheckCircle className="h-3.5 w-3.5" aria-hidden="true" />,
      className: 'bg-cg-sage-subtle text-cg-sage border-cg-sage/20',
      label: 'Active',
    },
    pending_approval: {
      icon: <Clock className="h-3.5 w-3.5" aria-hidden="true" />,
      className: 'bg-cg-amber-subtle text-cg-amber border-cg-amber/20',
      label: 'Pending approval',
    },
    archived: {
      icon: <X className="h-3.5 w-3.5" aria-hidden="true" />,
      className: 'bg-muted text-muted-foreground border-border',
      label: 'Archived',
    },
  };

  const { icon, className, label } = config[status] || config.active;

  return (
    <span className={`inline-flex items-center gap-1.5 px-3 py-1 text-sm font-medium rounded-full border ${className}`}>
      {icon}
      {label}
    </span>
  );
}

function InfoField({
  label,
  value,
  emptyText = 'Not specified',
  className = '',
}: {
  label: string;
  value: string | null | undefined;
  emptyText?: string;
  className?: string;
}) {
  return (
    <div className={className}>
      <p className="text-sm font-medium text-muted-foreground mb-1">
        {label}
      </p>
      <p className={`text-foreground ${value ? '' : 'text-muted-foreground italic'}`}>
        {value || emptyText}
      </p>
    </div>
  );
}

function SectionCard({
  title,
  icon,
  children,
  onEdit,
  canEdit,
  editMode,
  onSave,
  onCancel,
  isSaving,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
  onEdit?: () => void;
  canEdit?: boolean;
  editMode?: boolean;
  onSave?: () => void;
  onCancel?: () => void;
  isSaving?: boolean;
}) {
  return (
    <div className="cg-card overflow-hidden">
      {/* Header */}
      <div className="px-6 py-4 border-b border-border bg-cg-sage-subtle/40 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="flex items-center">
            {icon}
          </span>
          <h3 className="font-semibold text-foreground">{title}</h3>
        </div>

        {editMode ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={`Cancel editing ${title.toLowerCase()}`}
              onClick={onCancel}
              disabled={isSaving}
              className="inline-flex items-center justify-center min-h-11 min-w-11 rounded-lg hover:bg-muted text-muted-foreground transition-colors"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={isSaving ? 'Saving changes' : `Save ${title.toLowerCase()}`}
              onClick={onSave}
              disabled={isSaving}
              className="inline-flex items-center justify-center min-h-11 min-w-11 rounded-lg bg-cg-sage text-white hover:bg-cg-sage-dark transition-colors disabled:opacity-50"
            >
              {isSaving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>
        ) : canEdit ? (
          <button
            type="button"
            aria-label={`Edit ${title.toLowerCase()}`}
            onClick={onEdit}
            className="inline-flex items-center justify-center min-h-11 min-w-11 rounded-lg hover:bg-muted text-muted-foreground hover:text-cg-sage transition-colors"
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {/* Content */}
      <div className="p-6">{children}</div>
    </div>
  );
}

function FormInput({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  className = '',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-sm font-medium text-muted-foreground mb-1">
        {label}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="cg-input"
      />
    </div>
  );
}

function FormTextarea({
  label,
  value,
  onChange,
  placeholder,
  rows = 3,
  className = '',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-sm font-medium text-muted-foreground mb-1">
        {label}
      </label>
      <textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={rows}
        className="cg-input resize-none"
      />
    </div>
  );
}

function FormSelect({
  label,
  value,
  onChange,
  options,
  className = '',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  className?: string;
}) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-sm font-medium text-muted-foreground mb-1">
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="cg-input">
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/* =============================================================================
   MAIN COMPONENT
   ============================================================================= */

function ChildProfileContent() {
  const params = useParams();
  const caseId = params.id as string;
  const childId = params.childId as string;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [child, setChild] = useState<ChildProfile | null>(null);
  const [activeTab, setActiveTab] = useState('basic');
  const [editMode, setEditMode] = useState(false);

  // Form states
  const [basicForm, setBasicForm] = useState({
    first_name: '',
    middle_name: '',
    last_name: '',
    preferred_name: '',
    date_of_birth: '',
    gender: '',
  });

  const [medicalForm, setMedicalForm] = useState({
    allergies: '',
    medications: '',
    medical_conditions: '',
    blood_type: '',
    pediatrician_name: '',
    pediatrician_phone: '',
    dentist_name: '',
    dentist_phone: '',
    therapist_name: '',
    therapist_phone: '',
    insurance_provider: '',
    insurance_policy_number: '',
  });

  const [educationForm, setEducationForm] = useState({
    school_name: '',
    school_phone: '',
    grade_level: '',
    teacher_name: '',
    teacher_email: '',
    has_iep: false,
    has_504_plan: false,
    education_notes: '',
  });

  const [preferencesForm, setPreferencesForm] = useState({
    favorite_foods: '',
    food_dislikes: '',
    favorite_activities: '',
    comfort_items: '',
    bedtime_routine: '',
    clothing_size: '',
    shoe_size: '',
    temperament_notes: '',
    fears_anxieties: '',
    calming_strategies: '',
  });

  const [emergencyForm, setEmergencyForm] = useState<{
    emergency_contacts: { name: string; relationship: string; phone: string }[];
  }>({
    emergency_contacts: [],
  });

  const loadChild = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await childrenAPI.get(childId);
      setChild(data);
      populateForms(data);
    } catch (err: unknown) {
      console.error('Failed to load child profile:', err);
      setError("We couldn't load this profile. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  const populateForms = (data: ChildProfile) => {
    setBasicForm({
      first_name: data.first_name || '',
      middle_name: data.middle_name || '',
      last_name: data.last_name || '',
      preferred_name: data.preferred_name || '',
      date_of_birth: data.date_of_birth || '',
      gender: data.gender || '',
    });

    setMedicalForm({
      allergies: data.allergies || '',
      medications: data.medications || '',
      medical_conditions: data.medical_conditions || '',
      blood_type: data.blood_type || '',
      pediatrician_name: data.pediatrician_name || '',
      pediatrician_phone: data.pediatrician_phone || '',
      dentist_name: data.dentist_name || '',
      dentist_phone: data.dentist_phone || '',
      therapist_name: data.therapist_name || '',
      therapist_phone: data.therapist_phone || '',
      insurance_provider: data.insurance_provider || '',
      insurance_policy_number: data.insurance_policy_number || '',
    });

    setEducationForm({
      school_name: data.school_name || '',
      school_phone: data.school_phone || '',
      grade_level: data.grade_level || '',
      teacher_name: data.teacher_name || '',
      teacher_email: data.teacher_email || '',
      has_iep: data.has_iep || false,
      has_504_plan: data.has_504_plan || false,
      education_notes: data.education_notes || '',
    });

    setPreferencesForm({
      favorite_foods: data.favorite_foods || '',
      food_dislikes: data.food_dislikes || '',
      favorite_activities: data.favorite_activities || '',
      comfort_items: data.comfort_items || '',
      bedtime_routine: data.bedtime_routine || '',
      clothing_size: data.clothing_size || '',
      shoe_size: data.shoe_size || '',
      temperament_notes: data.temperament_notes || '',
      fears_anxieties: data.fears_anxieties || '',
      calming_strategies: data.calming_strategies || '',
    });

    if (data.emergency_contacts) {
      try {
        const contacts =
          typeof data.emergency_contacts === 'string'
            ? JSON.parse(data.emergency_contacts)
            : data.emergency_contacts;
        setEmergencyForm({ emergency_contacts: contacts });
      } catch {
        setEmergencyForm({ emergency_contacts: [] });
      }
    }
  };

  useEffect(() => {
    const run = async () => {
      await loadChild();
    };
    void run();
  }, [childId]);

  const handleApprove = async () => {
    try {
      setSaving(true);
      setError(null);
      await childrenAPI.approve(childId);
      setSuccess('Profile approved.');
      loadChild();
    } catch (err: unknown) {
      console.error('Failed to approve profile:', err);
      setError("We couldn't approve this profile. Try again in a moment.");
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (saveFunction: () => Promise<void>) => {
    try {
      setSaving(true);
      setError(null);
      await saveFunction();
      setSuccess('Changes saved.');
      setEditMode(false);
      loadChild();
      setTimeout(() => setSuccess(null), 3000);
    } catch (err: unknown) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "We couldn't save your changes. Check your connection and try again."
      );
    } finally {
      setSaving(false);
    }
  };

  const addEmergencyContact = () => {
    setEmergencyForm({
      emergency_contacts: [...emergencyForm.emergency_contacts, { name: '', relationship: '', phone: '' }],
    });
  };

  const removeEmergencyContact = (index: number) => {
    const contacts = [...emergencyForm.emergency_contacts];
    contacts.splice(index, 1);
    setEmergencyForm({ emergency_contacts: contacts });
  };

  const updateEmergencyContact = (index: number, field: string, value: string) => {
    const contacts = [...emergencyForm.emergency_contacts];
    contacts[index] = { ...contacts[index], [field]: value };
    setEmergencyForm({ emergency_contacts: contacts });
  };

  const canEdit = child?.status === 'active';

  return (
    <div className="min-h-screen bg-background">
      <Navigation />

      {/* Back Link */}
      <div className="bg-card border-b border-border">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <Link
            href={`/cases/${caseId}/children`}
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-cg-sage transition-colors"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to children
          </Link>
        </div>
      </div>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Loading State */}
        {loading && (
          <div className="flex items-center justify-center py-20" role="status">
            <div className="text-center">
              <Loader2 className="h-12 w-12 animate-spin text-cg-sage mx-auto" aria-hidden="true" />
              <p className="mt-4 text-muted-foreground">Loading profile…</p>
            </div>
          </div>
        )}

        {/* Error State */}
        {error && !loading && !child && (
          <div role="alert" className="cg-card p-6 bg-cg-error-subtle border-cg-error/20">
            <div className="flex items-start gap-4">
              <AlertCircle className="h-6 w-6 text-cg-error flex-shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold text-cg-error-dark">This profile didn&apos;t load</p>
                <p className="text-sm text-cg-error-dark mt-1">{error}</p>
              </div>
            </div>
            <Link href={`/cases/${caseId}/children`} className="mt-4 cg-btn-secondary">
              Back to children
            </Link>
          </div>
        )}

        {/* Success Message */}
        {success && (
          <div role="status" className="mb-6 p-4 bg-cg-sage-subtle border border-cg-sage/20 rounded-xl flex items-center gap-3">
            <CheckCircle className="h-5 w-5 text-cg-sage flex-shrink-0" aria-hidden="true" />
            <p className="text-sm text-cg-sage-dark font-medium">{success}</p>
          </div>
        )}

        {/* Error Message */}
        {error && child && (
          <div role="alert" className="mb-6 p-4 bg-cg-error-subtle border border-cg-error/20 rounded-xl flex items-center gap-3">
            <AlertCircle className="h-5 w-5 text-cg-error flex-shrink-0" aria-hidden="true" />
            <p className="text-sm text-cg-error-dark font-medium">{error}</p>
          </div>
        )}

        {/* Main Content */}
        {!loading && child && (
          <div className="space-y-6">
            {/* Pending Approval Banner */}
            {child.status === 'pending_approval' && (
              <div className="cg-card p-5 bg-cg-amber-subtle/50 border-cg-amber/20">
                <div className="flex items-start gap-4">
                  <Clock className="h-6 w-6 text-cg-amber flex-shrink-0" aria-hidden="true" />
                  <div className="flex-1">
                    <h3 className="font-semibold text-foreground">Pending approval</h3>
                    <p className="text-sm text-muted-foreground mt-1">
                      This profile is waiting for approval from the other parent. Once both parents approve, the profile
                      becomes active.
                    </p>
                    <button
                      type="button"
                      onClick={handleApprove}
                      disabled={saving}
                      className="mt-4 cg-btn-primary text-sm min-h-11 py-2"
                    >
                      {saving ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                          Approving…
                        </>
                      ) : (
                        'Approve this profile'
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Profile Header - Scrapbook Style */}
            <div className="cg-card overflow-hidden">
              {/* Decorative Header */}
              <div className="h-24 bg-cg-sage-subtle" aria-hidden="true" />

              {/* Profile Photo & Info */}
              <div className="px-6 pb-6 -mt-12">
                <div className="flex flex-col sm:flex-row sm:items-end gap-4">
                  {/* Photo */}
                  <div className="w-24 h-24 rounded-2xl bg-card border-4 border-card ring-1 ring-border overflow-hidden flex-shrink-0">
                    {child.photo_url ? (
                      <img src={child.photo_url} alt={child.first_name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-cg-sage-subtle flex items-center justify-center">
                        <Baby className="h-10 w-10 text-cg-sage" aria-hidden="true" />
                      </div>
                    )}
                  </div>

                  {/* Info */}
                  <div className="flex-1 pt-2">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <h1 className="text-2xl font-bold text-foreground">
                          {child.preferred_name || child.first_name} {child.last_name}
                        </h1>
                        <p className="text-muted-foreground mt-1">
                          {formatAge(child.date_of_birth)}
                          {child.school_name && ` • ${child.school_name}`}
                          {child.grade_level && `, ${child.grade_level}`}
                        </p>
                        {child.preferred_name && child.preferred_name !== child.first_name && (
                          <p className="text-sm text-muted-foreground mt-0.5">
                            Full name: {child.first_name} {child.middle_name} {child.last_name}
                          </p>
                        )}
                      </div>
                      <StatusBadge status={child.status} />
                    </div>
                  </div>
                </div>

                {/* Quick Actions */}
                {child.status === 'active' && (
                  <div className="mt-6 pt-4 border-t border-border">
                    <Link href={`/cases/${caseId}/children/${childId}/cubbie`} className="cg-btn-secondary text-sm min-h-11 py-2.5">
                      <Package className="h-4 w-4 mr-2" aria-hidden="true" />
                      Open {child.first_name}&apos;s cubbie
                    </Link>
                  </div>
                )}
              </div>
            </div>

            {/* Tabs */}
            <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-hide" role="group" aria-label="Profile sections">
              {TABS.map((tab) => (
                <TabButton
                  key={tab.id}
                  tab={tab}
                  isActive={activeTab === tab.id}
                  onClick={() => {
                    setActiveTab(tab.id);
                    setEditMode(false);
                    setError(null);
                  }}
                />
              ))}
            </div>

            {/* Tab Content */}
            {/* Basic Info Tab */}
            {activeTab === 'basic' && (
              <SectionCard
                title="About"
                icon={<User className="h-4 w-4 text-cg-sage" />}
                canEdit={canEdit}
                editMode={editMode}
                onEdit={() => setEditMode(true)}
                onCancel={() => {
                  setEditMode(false);
                  populateForms(child);
                }}
                onSave={() =>
                  handleSave(async () => {
                    await childrenAPI.updateBasic(childId, basicForm);
                  })
                }
                isSaving={saving}
              >
                {editMode ? (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <FormInput
                        label="First name"
                        value={basicForm.first_name}
                        onChange={(v) => setBasicForm({ ...basicForm, first_name: v })}
                      />
                      <FormInput
                        label="Middle name"
                        value={basicForm.middle_name}
                        onChange={(v) => setBasicForm({ ...basicForm, middle_name: v })}
                      />
                    </div>
                    <FormInput
                      label="Last name"
                      value={basicForm.last_name}
                      onChange={(v) => setBasicForm({ ...basicForm, last_name: v })}
                    />
                    <FormInput
                      label="Preferred name"
                      value={basicForm.preferred_name}
                      onChange={(v) => setBasicForm({ ...basicForm, preferred_name: v })}
                      placeholder="Nickname or name they go by"
                    />
                    <FormInput
                      label="Date of birth"
                      type="date"
                      value={basicForm.date_of_birth}
                      onChange={(v) => setBasicForm({ ...basicForm, date_of_birth: v })}
                    />
                    <FormSelect
                      label="Gender"
                      value={basicForm.gender}
                      onChange={(v) => setBasicForm({ ...basicForm, gender: v })}
                      options={[
                        { value: '', label: 'Prefer not to say' },
                        { value: 'male', label: 'Male' },
                        { value: 'female', label: 'Female' },
                        { value: 'non_binary', label: 'Non-binary' },
                        { value: 'other', label: 'Other' },
                      ]}
                    />
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-6">
                    <InfoField label="First name" value={child.first_name} />
                    <InfoField label="Middle name" value={child.middle_name} />
                    <InfoField label="Last name" value={child.last_name} />
                    <InfoField label="Preferred name" value={child.preferred_name} />
                    <InfoField
                      label="Date of birth"
                      value={
                        child.date_of_birth
                          ? new Date(child.date_of_birth).toLocaleDateString('en-US', {
                              year: 'numeric',
                              month: 'long',
                              day: 'numeric',
                            })
                          : null
                      }
                    />
                    <InfoField label="Gender" value={child.gender ? child.gender.replace('_', '-') : null} />
                  </div>
                )}
              </SectionCard>
            )}

            {/* Medical Tab */}
            {activeTab === 'medical' && (
              <SectionCard
                title="Medical information"
                icon={<Heart className="h-4 w-4 text-cg-sage" />}
                canEdit={canEdit}
                editMode={editMode}
                onEdit={() => setEditMode(true)}
                onCancel={() => {
                  setEditMode(false);
                  populateForms(child);
                }}
                onSave={() =>
                  handleSave(async () => {
                    await childrenAPI.updateMedical(childId, medicalForm);
                  })
                }
                isSaving={saving}
              >
                {editMode ? (
                  <div className="space-y-6">
                    <FormTextarea
                      label="Allergies"
                      value={medicalForm.allergies}
                      onChange={(v) => setMedicalForm({ ...medicalForm, allergies: v })}
                      placeholder="Food, medication, environmental allergies"
                    />
                    <FormTextarea
                      label="Medications"
                      value={medicalForm.medications}
                      onChange={(v) => setMedicalForm({ ...medicalForm, medications: v })}
                      placeholder="Current medications and dosages"
                    />
                    <FormTextarea
                      label="Medical conditions"
                      value={medicalForm.medical_conditions}
                      onChange={(v) => setMedicalForm({ ...medicalForm, medical_conditions: v })}
                      placeholder="Ongoing conditions or health concerns"
                    />
                    <FormSelect
                      label="Blood type"
                      value={medicalForm.blood_type}
                      onChange={(v) => setMedicalForm({ ...medicalForm, blood_type: v })}
                      options={[
                        { value: '', label: 'Unknown' },
                        { value: 'A+', label: 'A+' },
                        { value: 'A-', label: 'A-' },
                        { value: 'B+', label: 'B+' },
                        { value: 'B-', label: 'B-' },
                        { value: 'AB+', label: 'AB+' },
                        { value: 'AB-', label: 'AB-' },
                        { value: 'O+', label: 'O+' },
                        { value: 'O-', label: 'O-' },
                      ]}
                    />

                    <div className="pt-4 border-t border-border">
                      <h4 className="font-medium text-foreground mb-4 flex items-center gap-2">
                        <Stethoscope className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                        Healthcare providers
                      </h4>
                      <div className="grid grid-cols-2 gap-4">
                        <FormInput
                          label="Pediatrician"
                          value={medicalForm.pediatrician_name}
                          onChange={(v) => setMedicalForm({ ...medicalForm, pediatrician_name: v })}
                        />
                        <FormInput
                          label="Pediatrician phone"
                          value={medicalForm.pediatrician_phone}
                          onChange={(v) => setMedicalForm({ ...medicalForm, pediatrician_phone: v })}
                        />
                        <FormInput
                          label="Dentist"
                          value={medicalForm.dentist_name}
                          onChange={(v) => setMedicalForm({ ...medicalForm, dentist_name: v })}
                        />
                        <FormInput
                          label="Dentist phone"
                          value={medicalForm.dentist_phone}
                          onChange={(v) => setMedicalForm({ ...medicalForm, dentist_phone: v })}
                        />
                        <FormInput
                          label="Therapist or counselor"
                          value={medicalForm.therapist_name}
                          onChange={(v) => setMedicalForm({ ...medicalForm, therapist_name: v })}
                        />
                        <FormInput
                          label="Therapist phone"
                          value={medicalForm.therapist_phone}
                          onChange={(v) => setMedicalForm({ ...medicalForm, therapist_phone: v })}
                        />
                      </div>
                    </div>

                    <div className="pt-4 border-t border-border">
                      <h4 className="font-medium text-foreground mb-4">Insurance</h4>
                      <div className="grid grid-cols-2 gap-4">
                        <FormInput
                          label="Provider"
                          value={medicalForm.insurance_provider}
                          onChange={(v) => setMedicalForm({ ...medicalForm, insurance_provider: v })}
                        />
                        <FormInput
                          label="Policy number"
                          value={medicalForm.insurance_policy_number}
                          onChange={(v) => setMedicalForm({ ...medicalForm, insurance_policy_number: v })}
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-6">
                    <div className="grid grid-cols-2 gap-6">
                      <InfoField label="Allergies" value={child.allergies} emptyText="None reported" />
                      <InfoField label="Blood type" value={child.blood_type} emptyText="Unknown" />
                    </div>
                    <InfoField label="Medications" value={child.medications} emptyText="None" />
                    <InfoField label="Medical conditions" value={child.medical_conditions} emptyText="None reported" />

                    <div className="pt-4 border-t border-border">
                      <h4 className="font-medium text-foreground mb-4 flex items-center gap-2">
                        <Stethoscope className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                        Healthcare providers
                      </h4>
                      <div className="grid grid-cols-2 gap-6">
                        <div>
                          <p className="text-sm font-medium text-muted-foreground mb-1">Pediatrician</p>
                          <p className="text-foreground">{child.pediatrician_name || '-'}</p>
                          {child.pediatrician_phone && (
                            <p className="text-sm text-muted-foreground">{child.pediatrician_phone}</p>
                          )}
                        </div>
                        <div>
                          <p className="text-sm font-medium text-muted-foreground mb-1">Dentist</p>
                          <p className="text-foreground">{child.dentist_name || '-'}</p>
                          {child.dentist_phone && (
                            <p className="text-sm text-muted-foreground">{child.dentist_phone}</p>
                          )}
                        </div>
                        <div>
                          <p className="text-sm font-medium text-muted-foreground mb-1">
                            Therapist or counselor
                          </p>
                          <p className="text-foreground">{child.therapist_name || '-'}</p>
                          {child.therapist_phone && (
                            <p className="text-sm text-muted-foreground">{child.therapist_phone}</p>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="pt-4 border-t border-border">
                      <h4 className="font-medium text-foreground mb-4">Insurance</h4>
                      <div className="grid grid-cols-2 gap-6">
                        <InfoField label="Provider" value={child.insurance_provider} />
                        <InfoField label="Policy number" value={child.insurance_policy_number} />
                      </div>
                    </div>
                  </div>
                )}
              </SectionCard>
            )}

            {/* Education Tab */}
            {activeTab === 'education' && (
              <SectionCard
                title="Education"
                icon={<GraduationCap className="h-4 w-4 text-cg-sage" />}
                canEdit={canEdit}
                editMode={editMode}
                onEdit={() => setEditMode(true)}
                onCancel={() => {
                  setEditMode(false);
                  populateForms(child);
                }}
                onSave={() =>
                  handleSave(async () => {
                    await childrenAPI.updateEducation(childId, educationForm);
                  })
                }
                isSaving={saving}
              >
                {editMode ? (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <FormInput
                        label="School name"
                        value={educationForm.school_name}
                        onChange={(v) => setEducationForm({ ...educationForm, school_name: v })}
                      />
                      <FormInput
                        label="School phone"
                        value={educationForm.school_phone}
                        onChange={(v) => setEducationForm({ ...educationForm, school_phone: v })}
                      />
                    </div>
                    <FormInput
                      label="Grade level"
                      value={educationForm.grade_level}
                      onChange={(v) => setEducationForm({ ...educationForm, grade_level: v })}
                      placeholder="e.g., 3rd Grade, Kindergarten"
                    />
                    <div className="grid grid-cols-2 gap-4">
                      <FormInput
                        label="Teacher name"
                        value={educationForm.teacher_name}
                        onChange={(v) => setEducationForm({ ...educationForm, teacher_name: v })}
                      />
                      <FormInput
                        label="Teacher email"
                        type="email"
                        value={educationForm.teacher_email}
                        onChange={(v) => setEducationForm({ ...educationForm, teacher_email: v })}
                      />
                    </div>
                    <div className="flex gap-6">
                      <label className="flex items-center gap-2 min-h-11 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={educationForm.has_iep}
                          onChange={(e) => setEducationForm({ ...educationForm, has_iep: e.target.checked })}
                          className="w-5 h-5 accent-[var(--cg-sage)] border-border rounded"
                        />
                        <span className="text-sm">Has IEP</span>
                      </label>
                      <label className="flex items-center gap-2 min-h-11 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={educationForm.has_504_plan}
                          onChange={(e) => setEducationForm({ ...educationForm, has_504_plan: e.target.checked })}
                          className="w-5 h-5 accent-[var(--cg-sage)] border-border rounded"
                        />
                        <span className="text-sm">Has 504 plan</span>
                      </label>
                    </div>
                    <FormTextarea
                      label="Education notes"
                      value={educationForm.education_notes}
                      onChange={(v) => setEducationForm({ ...educationForm, education_notes: v })}
                      placeholder="Additional notes about education"
                    />
                  </div>
                ) : (
                  <div className="space-y-6">
                    <div>
                      <p className="text-sm font-medium text-muted-foreground mb-1">School</p>
                      <p className="text-foreground text-lg font-medium">{child.school_name || '-'}</p>
                      {child.school_phone && <p className="text-sm text-muted-foreground">{child.school_phone}</p>}
                    </div>
                    <InfoField label="Grade level" value={child.grade_level} />
                    <div>
                      <p className="text-sm font-medium text-muted-foreground mb-1">Teacher</p>
                      <p className="text-foreground">{child.teacher_name || '-'}</p>
                      {child.teacher_email && <p className="text-sm text-muted-foreground">{child.teacher_email}</p>}
                    </div>

                    {(child.has_iep || child.has_504_plan) && (
                      <div className="flex gap-2">
                        {child.has_iep && (
                          <span className="px-3 py-1 bg-cg-sage-subtle text-cg-sage text-sm font-medium rounded-full">
                            Has IEP
                          </span>
                        )}
                        {child.has_504_plan && (
                          <span className="px-3 py-1 bg-cg-slate-subtle text-cg-slate-dark text-sm font-medium rounded-full">
                            Has 504 plan
                          </span>
                        )}
                      </div>
                    )}

                    {child.education_notes && <InfoField label="Notes" value={child.education_notes} />}
                  </div>
                )}
              </SectionCard>
            )}

            {/* Preferences Tab */}
            {activeTab === 'preferences' && (
              <SectionCard
                title="Preferences and personality"
                icon={<Star className="h-4 w-4 text-cg-sage" />}
                canEdit={canEdit}
                editMode={editMode}
                onEdit={() => setEditMode(true)}
                onCancel={() => {
                  setEditMode(false);
                  populateForms(child);
                }}
                onSave={() =>
                  handleSave(async () => {
                    await childrenAPI.updatePreferences(childId, preferencesForm);
                  })
                }
                isSaving={saving}
              >
                {editMode ? (
                  <div className="space-y-6">
                    <div>
                      <h4 className="font-medium text-foreground mb-4">Food</h4>
                      <div className="grid grid-cols-2 gap-4">
                        <FormTextarea
                          label="Favorite foods"
                          value={preferencesForm.favorite_foods}
                          onChange={(v) => setPreferencesForm({ ...preferencesForm, favorite_foods: v })}
                          rows={2}
                        />
                        <FormTextarea
                          label="Food dislikes"
                          value={preferencesForm.food_dislikes}
                          onChange={(v) => setPreferencesForm({ ...preferencesForm, food_dislikes: v })}
                          rows={2}
                        />
                      </div>
                    </div>

                    <div className="pt-4 border-t border-border">
                      <h4 className="font-medium text-foreground mb-4 flex items-center gap-2">
                        <Activity className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                        Activities and comfort
                      </h4>
                      <div className="space-y-4">
                        <FormTextarea
                          label="Favorite activities"
                          value={preferencesForm.favorite_activities}
                          onChange={(v) => setPreferencesForm({ ...preferencesForm, favorite_activities: v })}
                        />
                        <FormTextarea
                          label="Comfort items"
                          value={preferencesForm.comfort_items}
                          onChange={(v) => setPreferencesForm({ ...preferencesForm, comfort_items: v })}
                          placeholder="Special toys, blankets, or items"
                        />
                        <FormTextarea
                          label="Bedtime routine"
                          value={preferencesForm.bedtime_routine}
                          onChange={(v) => setPreferencesForm({ ...preferencesForm, bedtime_routine: v })}
                        />
                      </div>
                    </div>

                    <div className="pt-4 border-t border-border">
                      <h4 className="font-medium text-foreground mb-4 flex items-center gap-2">
                        <Shirt className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                        Sizes
                      </h4>
                      <div className="grid grid-cols-2 gap-4">
                        <FormInput
                          label="Clothing size"
                          value={preferencesForm.clothing_size}
                          onChange={(v) => setPreferencesForm({ ...preferencesForm, clothing_size: v })}
                        />
                        <FormInput
                          label="Shoe size"
                          value={preferencesForm.shoe_size}
                          onChange={(v) => setPreferencesForm({ ...preferencesForm, shoe_size: v })}
                        />
                      </div>
                    </div>

                    <div className="pt-4 border-t border-border">
                      <h4 className="font-medium text-foreground mb-4 flex items-center gap-2">
                        <Moon className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                        Temperament and emotional needs
                      </h4>
                      <div className="space-y-4">
                        <FormTextarea
                          label="Temperament notes"
                          value={preferencesForm.temperament_notes}
                          onChange={(v) => setPreferencesForm({ ...preferencesForm, temperament_notes: v })}
                          placeholder="General personality traits"
                        />
                        <FormTextarea
                          label="Fears and anxieties"
                          value={preferencesForm.fears_anxieties}
                          onChange={(v) => setPreferencesForm({ ...preferencesForm, fears_anxieties: v })}
                        />
                        <FormTextarea
                          label="Calming strategies"
                          value={preferencesForm.calming_strategies}
                          onChange={(v) => setPreferencesForm({ ...preferencesForm, calming_strategies: v })}
                          placeholder="What helps them calm down when upset"
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-6">
                    <div>
                      <h4 className="font-medium text-foreground mb-4">Food</h4>
                      <div className="grid grid-cols-2 gap-6">
                        <InfoField label="Favorites" value={child.favorite_foods} />
                        <InfoField label="Dislikes" value={child.food_dislikes} />
                      </div>
                    </div>

                    <div className="pt-4 border-t border-border">
                      <h4 className="font-medium text-foreground mb-4 flex items-center gap-2">
                        <Activity className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                        Activities and comfort
                      </h4>
                      <div className="space-y-4">
                        <InfoField label="Favorite activities" value={child.favorite_activities} />
                        <InfoField label="Comfort items" value={child.comfort_items} />
                        <InfoField label="Bedtime routine" value={child.bedtime_routine} />
                      </div>
                    </div>

                    <div className="pt-4 border-t border-border">
                      <h4 className="font-medium text-foreground mb-4 flex items-center gap-2">
                        <Shirt className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                        Sizes
                      </h4>
                      <div className="grid grid-cols-2 gap-6">
                        <InfoField label="Clothing" value={child.clothing_size} />
                        <InfoField label="Shoes" value={child.shoe_size} />
                      </div>
                    </div>

                    <div className="pt-4 border-t border-border">
                      <h4 className="font-medium text-foreground mb-4 flex items-center gap-2">
                        <Moon className="h-4 w-4 text-cg-sage" aria-hidden="true" />
                        Temperament and emotional needs
                      </h4>
                      <div className="space-y-4">
                        <InfoField label="Temperament" value={child.temperament_notes} />
                        <InfoField label="Fears and anxieties" value={child.fears_anxieties} />
                        <InfoField label="Calming strategies" value={child.calming_strategies} />
                      </div>
                    </div>
                  </div>
                )}
              </SectionCard>
            )}

            {/* Emergency Tab */}
            {activeTab === 'emergency' && (
              <SectionCard
                title="Emergency contacts"
                icon={<Phone className="h-4 w-4 text-cg-sage" />}
                canEdit={canEdit}
                editMode={editMode}
                onEdit={() => setEditMode(true)}
                onCancel={() => {
                  setEditMode(false);
                  populateForms(child);
                }}
                onSave={() =>
                  handleSave(async () => {
                    await childrenAPI.updateEmergencyContacts(childId, emergencyForm);
                  })
                }
                isSaving={saving}
              >
                {editMode ? (
                  <div className="space-y-4">
                    {emergencyForm.emergency_contacts.map((contact, index) => (
                      <div key={index} className="p-4 bg-muted/30 rounded-xl space-y-4">
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-foreground">Contact {index + 1}</span>
                          <button
                            type="button"
                            aria-label={`Remove contact ${index + 1}${contact.name ? ` (${contact.name})` : ''}`}
                            onClick={() => removeEmergencyContact(index)}
                            className="inline-flex items-center justify-center min-h-11 min-w-11 rounded-lg hover:bg-cg-error-subtle text-muted-foreground hover:text-cg-error-dark transition-colors"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          <FormInput
                            label="Name"
                            value={contact.name}
                            onChange={(v) => updateEmergencyContact(index, 'name', v)}
                          />
                          <FormInput
                            label="Relationship"
                            value={contact.relationship}
                            onChange={(v) => updateEmergencyContact(index, 'relationship', v)}
                            placeholder="e.g., Grandmother"
                          />
                          <FormInput
                            label="Phone"
                            value={contact.phone}
                            onChange={(v) => updateEmergencyContact(index, 'phone', v)}
                          />
                        </div>
                      </div>
                    ))}

                    <button
                      type="button"
                      onClick={addEmergencyContact}
                      className="w-full p-4 border-2 border-dashed border-border rounded-xl text-muted-foreground hover:text-cg-sage hover:border-cg-sage transition-colors flex items-center justify-center gap-2"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      Add emergency contact
                    </button>
                  </div>
                ) : emergencyForm.emergency_contacts.length > 0 ? (
                  <div className="space-y-4">
                    {emergencyForm.emergency_contacts.map((contact, index) => (
                      <div key={index} className="p-4 bg-muted/30 rounded-xl flex items-center gap-4">
                        <div className="w-12 h-12 rounded-full bg-cg-sage-subtle flex items-center justify-center flex-shrink-0">
                          <Users className="h-5 w-5 text-cg-sage" aria-hidden="true" />
                        </div>
                        <div className="flex-1">
                          <p className="font-medium text-foreground">{contact.name}</p>
                          <p className="text-sm text-muted-foreground">{contact.relationship}</p>
                        </div>
                        <a
                          href={`tel:${contact.phone}`}
                          aria-label={`Call ${contact.name || 'contact'} at ${contact.phone}`}
                          className="inline-flex items-center min-h-11 px-4 py-2 bg-cg-sage text-white rounded-full text-sm font-medium hover:bg-cg-sage-dark transition-colors"
                        >
                          {contact.phone}
                        </a>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-8">
                    <Phone className="h-8 w-8 mx-auto mb-4 text-muted-foreground" aria-hidden="true" />
                    <p className="text-muted-foreground mb-4">
                      No emergency contacts yet. Contacts you add show up here so both parents can reach them quickly.
                    </p>
                    {canEdit && (
                      <button type="button" onClick={() => setEditMode(true)} className="cg-btn-secondary text-sm min-h-11 py-2">
                        <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
                        Add emergency contact
                      </button>
                    )}
                  </div>
                )}
              </SectionCard>
            )}

            {/* Both Parents Can Add Indicator */}
            <div className="cg-card p-4 bg-cg-sage-subtle/30 border-cg-sage/10">
              <div className="flex items-center gap-3">
                <Users className="h-5 w-5 text-cg-sage flex-shrink-0" aria-hidden="true" />
                <p className="text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">Both parents can contribute</span> to this profile.
                  Changes are tracked for transparency.
                </p>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default function ChildProfilePage() {
  return (
    <ProtectedRoute>
      <ChildProfileContent />
    </ProtectedRoute>
  );
}
