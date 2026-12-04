'use client';

import { useEffect, useId, useState, useRef, useSyncExternalStore } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { childrenAPI, ChildProfile, getImageUrl, familyFilesAPI, FamilyFileDetail, agreementsAPI, Agreement, custodyTimeAPI, TimePeriod, ChildCustodyStats } from '@/lib/api';
import { CustodyDashboard } from '@/components/schedule/custody-dashboard';
import { useAuth } from '@/lib/auth-context';
import { useFamilyFeatures } from '@/hooks/use-family-features';
import { Navigation } from '@/components/navigation';
import { ProtectedRoute } from '@/components/protected-route';
import { PageContainer } from '@/components/layout';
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
  Camera,
  FileText,
  FolderOpen,
  ShieldCheck,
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
   HELPER COMPONENTS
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
      role="tab"
      aria-selected={isActive}
      aria-label={tab.label}
      onClick={onClick}
      className={`flex items-center gap-2 min-h-[44px] px-4 py-3 rounded-xl text-sm font-bold transition-colors duration-200 ${isActive
        ? 'bg-cg-sage text-white'
        : 'bg-card border border-border text-muted-foreground hover:text-foreground hover:border-cg-sage/30'
        }`}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
      <span className="hidden sm:inline" style={{ fontFamily: 'var(--font-serif)' }}>{tab.label}</span>
    </button>
  );
}

function StatusBadge({ status }: { status: string }) {
  const config: Record<string, { icon: React.ReactNode; className: string; label: string }> = {
    active: {
      icon: <CheckCircle className="h-3.5 w-3.5" aria-hidden="true" />,
      className: 'bg-cg-sage-subtle text-cg-sage-dark border-cg-sage-subtle',
      label: 'Active',
    },
    pending_approval: {
      icon: <Clock className="h-3.5 w-3.5" aria-hidden="true" />,
      className: 'bg-cg-amber-subtle text-cg-amber-dark border-cg-amber-subtle',
      label: 'Pending',
    },
    archived: {
      icon: <X className="h-3.5 w-3.5" aria-hidden="true" />,
      className: 'bg-muted text-muted-foreground border-border',
      label: 'Archived',
    },
  };

  const { icon, className, label } = config[status] || config.active;

  return (
    <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-bold rounded-full border ${className}`}>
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
      <p className={value ? 'text-foreground' : 'text-muted-foreground'}>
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
    <div className="bg-card rounded-2xl border border-border overflow-hidden">
      {/* Header */}
      <div className="px-5 sm:px-6 py-4 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span aria-hidden="true">{icon}</span>
          <h3 className="font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>{title}</h3>
        </div>

        {editMode ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={`Cancel editing ${title}`}
              onClick={onCancel}
              disabled={isSaving}
              className="h-11 w-11 flex items-center justify-center rounded-xl hover:bg-secondary text-muted-foreground transition-colors"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={isSaving ? `Saving ${title}` : `Save ${title}`}
              onClick={onSave}
              disabled={isSaving}
              className="h-11 w-11 flex items-center justify-center rounded-xl bg-cg-sage text-white hover:bg-cg-sage-dark transition-colors disabled:opacity-50"
            >
              {isSaving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>
        ) : canEdit ? (
          <button
            type="button"
            aria-label={`Edit ${title}`}
            onClick={onEdit}
            className="h-11 w-11 flex items-center justify-center rounded-xl hover:bg-cg-sage/10 text-muted-foreground hover:text-cg-sage transition-colors"
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {/* Content */}
      <div className="p-5 sm:p-6">{children}</div>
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
      <label htmlFor={id} className="block text-sm font-medium text-foreground mb-1.5">
        {label}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-input bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-cg-sage focus:border-cg-sage transition-colors"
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
      <label htmlFor={id} className="block text-sm font-medium text-foreground mb-1.5">
        {label}
      </label>
      <textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={rows}
        className="w-full px-3.5 py-2.5 rounded-xl border border-input bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-cg-sage focus:border-cg-sage transition-all resize-none"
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
      <label htmlFor={id} className="block text-sm font-medium text-foreground mb-1.5">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-input bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-cg-sage focus:border-cg-sage transition-all"
      >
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

const subscribeNoop = () => () => {};

function ChildProfileContent() {
  const params = useParams();
  const router = useRouter();
  const familyFileId = params.id as string;
  const childId = params.childId as string;
  const { user } = useAuth();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [child, setChild] = useState<ChildProfile | null>(null);
  const [activeTab, setActiveTab] = useState('basic');
  const familyFeatures = useFamilyFeatures(familyFileId);
  const [editMode, setEditMode] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);
  // false during server render and hydration, true on the client afterwards (avoids a hydration mismatch)
  const mounted = useSyncExternalStore(subscribeNoop, () => true, () => false);
  const fileInputRef = useRef<HTMLInputElement>(null);


  // Family file data for parent names
  const [familyFile, setFamilyFile] = useState<FamilyFileDetail | null>(null);
  const [activeAgreement, setActiveAgreement] = useState<Agreement | null>(null);
  const [custodyPeriod, setCustodyPeriod] = useState<TimePeriod>('30_days');
  const [custodyStats, setCustodyStats] = useState<ChildCustodyStats | null>(null);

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

  // Load family file data and agreements
  useEffect(() => {
    const loadFamilyData = async () => {
      try {
        const data = await familyFilesAPI.get(familyFileId);
        setFamilyFile(data);

        // Load agreements to find active shared care agreement
        const agreementsResponse = await agreementsAPI.listForFamilyFile(familyFileId);
        const sharedCare = agreementsResponse.items.find(
          a => a.agreement_type === 'shared_care' && a.status === 'active'
        );
        setActiveAgreement(sharedCare || null);
      } catch (err) {
        console.error('Failed to load family data:', err);
      }
    };
    loadFamilyData();
  }, [familyFileId]);



  const applyChild = (data: ChildProfile) => {
    setChild(data);
    populateForms(data);
  };

  const handleLoadError = (err: unknown) => {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('401') || message.includes('Unauthorized')) {
      router.push('/login');
      return;
    }
    setError("We couldn't load this child's profile. Check your connection and refresh the page.");
  };

  // Reload after a change; the profile stays on screen while it refreshes.
  const loadChild = async () => {
    try {
      setError(null);
      applyChild(await childrenAPI.get(childId));
    } catch (err: unknown) {
      handleLoadError(err);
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
    let alive = true;
    childrenAPI
      .get(childId)
      .then((data) => alive && applyChild(data))
      .catch((err) => alive && handleLoadError(err))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- applyChild/handleLoadError only call state setters and router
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
      console.error('Failed to save child profile:', err);
      setError("We couldn't save your changes. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Validate file type
    const validTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      setError("That file type isn't supported. Choose a JPEG, PNG, GIF or WebP image.");
      return;
    }

    // Validate file size (5MB max)
    if (file.size > 5 * 1024 * 1024) {
      setError('That photo is too large. Choose an image under 5 MB.');
      return;
    }

    try {
      setUploadingPhoto(true);
      setError(null);
      setImageError(false); // Reset image error state for new upload
      const updatedChild = await childrenAPI.uploadPhoto(childId, file);
      setChild(updatedChild);
      setSuccess('Photo updated.');
      setTimeout(() => setSuccess(null), 3000);
    } catch (err: unknown) {
      console.error('Failed to upload photo:', err);
      setError("We couldn't upload that photo. Try again, or choose a different image.");
    } finally {
      setUploadingPhoto(false);
      // Reset file input
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  // Handle "With Me" check-in
  const handleWithMeCheckIn = async () => {
    if (!child) return;

    const confirmed = window.confirm(
      `Mark ${child.first_name} as with you?\n\nThis updates the custody record to show ${child.first_name} is with you now.`
    );

    if (confirmed) {
      try {
        setCheckingIn(true);
        setError(null);
        await familyFilesAPI.overrideCustody(familyFileId, [childId]);
        setSuccess(`${child.first_name} is checked in with you.`);
        // Refresh child data to update button state
        const updatedChild = await childrenAPI.get(childId);
        setChild(updatedChild);
        // Refresh custody stats
        const stats = await custodyTimeAPI.getChildStats(childId, custodyPeriod);
        setCustodyStats(stats);
        setTimeout(() => setSuccess(null), 3000);
      } catch (err: unknown) {
        console.error('Failed to check in child:', err);
        setError(`We couldn't check ${child.first_name} in. Try again in a moment.`);
      } finally {
        setCheckingIn(false);
      }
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

  // Allow editing for both active and pending_approval profiles
  const canEdit = child?.status === 'active' || child?.status === 'pending_approval';

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="text-center" role="status">
          <div className="w-14 h-14 border-3 border-cg-sage/20 border-t-cg-sage rounded-full animate-spin mx-auto" aria-hidden="true" />
          <p className="mt-4 text-muted-foreground font-medium">Loading child profile…</p>
        </div>
      </div>
    );
  }

  if (error && !child) {
    return (
      <div className="max-w-2xl mx-auto">
        <div className="bg-card border border-cg-error-subtle rounded-2xl p-6" role="alert">
          <div className="flex items-start gap-4">
            <AlertCircle className="h-6 w-6 text-cg-error flex-shrink-0" aria-hidden="true" />
            <div>
              <p className="font-bold text-cg-error-dark" style={{ fontFamily: 'var(--font-serif)' }}>We couldn&apos;t load this profile</p>
              <p className="text-sm text-cg-error-dark mt-1 font-medium">{error}</p>
            </div>
          </div>
          <Link
            href={`/family-files/${familyFileId}`}
            className="mt-4 inline-flex min-h-[44px] items-center bg-cg-sage hover:bg-cg-sage-dark text-white px-6 py-3 rounded-2xl font-bold transition-colors"
          >
            Back to Family File
          </Link>
        </div>
      </div>
    );
  }

  if (!child) return null;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Back Link */}
      <Link
        href={`/family-files/${familyFileId}`}
        className="inline-flex items-center gap-2 min-h-[44px] text-sm text-muted-foreground hover:text-cg-sage transition-colors font-medium"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Family File
      </Link>

      {/* Success Message */}
      {success && (
        <div className="p-4 bg-card border border-cg-sage-subtle rounded-2xl flex items-center gap-4" role="status">
          <CheckCircle className="h-5 w-5 text-cg-sage-dark flex-shrink-0" aria-hidden="true" />
          <p className="text-sm text-cg-sage-dark font-semibold">{success}</p>
        </div>
      )}

      {/* Error Message */}
      {error && (
        <div role="alert" className="p-4 bg-card border border-cg-error-subtle rounded-2xl flex items-center gap-4">
          <AlertCircle className="h-5 w-5 text-cg-error flex-shrink-0" aria-hidden="true" />
          <p className="text-sm text-cg-error-dark font-semibold">{error}</p>
        </div>
      )}

      {/* Pending Approval Banner */}
      {child.status === 'pending_approval' && (
        <div className="bg-card border border-cg-amber-subtle rounded-2xl p-4 sm:p-5">
          <div className="flex items-start gap-3 sm:gap-4">
            <Clock className="h-5 w-5 sm:h-6 sm:w-6 text-cg-amber-dark flex-shrink-0" aria-hidden="true" />
            <div className="flex-1 min-w-0">
              <h3 className="font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>Waiting for approval</h3>
              <p className="text-sm text-muted-foreground mt-1">
                Both parents need to approve before this profile becomes active.
              </p>

              {(() => {
                // Normalize IDs for comparison (handles UUID case differences)
                const userId = user?.id?.toLowerCase?.() || user?.id;
                const approvedA = child.approved_by_a?.toLowerCase?.() || child.approved_by_a;
                const approvedB = child.approved_by_b?.toLowerCase?.() || child.approved_by_b;
                const hasApproved = userId && (approvedA === userId || approvedB === userId);
                const bothApproved = approvedA && approvedB;

                if (bothApproved) {
                  return (
                    <div className="mt-3 px-3 py-2 bg-cg-sage/10 text-cg-sage-dark rounded-xl text-sm font-medium inline-flex items-center gap-2">
                      <CheckCircle className="h-4 w-4" aria-hidden="true" />
                      Both parents approved. Activating the profile…
                    </div>
                  );
                } else if (hasApproved) {
                  return (
                    <div className="mt-3 px-3 py-2 bg-cg-amber-subtle text-cg-amber-dark rounded-xl text-sm font-medium inline-flex items-center gap-2">
                      <CheckCircle className="h-4 w-4" aria-hidden="true" />
                      You&apos;ve approved. Waiting for the other parent.
                    </div>
                  );
                } else {
                  return (
                    <button
                      type="button"
                      onClick={handleApprove}
                      disabled={saving}
                      className="mt-3 min-h-[44px] px-4 py-2 bg-cg-sage text-white rounded-xl hover:bg-cg-sage-dark disabled:opacity-50 transition-colors inline-flex items-center gap-2"
                    >
                      {saving ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          Approving…
                        </>
                      ) : (
                        <>
                          <Check className="h-4 w-4" aria-hidden="true" />
                          Approve profile
                        </>
                      )}
                    </button>
                  );
                }
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Profile Header */}
      <div className="bg-card rounded-2xl border border-border overflow-hidden">
        {/* Header band (flat tone, no gradient) */}
        <div className="h-20 sm:h-24 bg-cg-sage-subtle" aria-hidden="true" />

        {/* Profile Info */}
        <div className="px-5 sm:px-6 pb-5 sm:pb-6 -mt-10 sm:-mt-12">
          <div className="flex flex-col sm:flex-row sm:items-end gap-4">
            {/* Photo with Upload */}
            <div className="relative group">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-card ring-4 ring-card overflow-hidden flex-shrink-0">
                {child.photo_url && !imageError ? (
                  <img
                    src={getImageUrl(child.photo_url) || ''}
                    alt={`Photo of ${child.first_name}`}
                    className="w-full h-full object-cover"
                    onError={() => setImageError(true)}
                  />
                ) : (
                  <div className="w-full h-full bg-cg-sage-subtle flex items-center justify-center">
                    <User className="h-10 w-10 text-cg-sage" aria-hidden="true" />
                  </div>
                )}
              </div>
              {/* Upload Overlay */}
              {canEdit && (
                <>
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handlePhotoUpload}
                    accept="image/jpeg,image/png,image/gif,image/webp"
                    className="hidden"
                    aria-hidden="true"
                    tabIndex={-1}
                  />
                  <button
                    type="button"
                    aria-label={uploadingPhoto ? `Uploading photo of ${child.first_name}` : `Change photo of ${child.first_name}`}
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadingPhoto}
                    className="absolute inset-0 rounded-2xl bg-black/50 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity flex items-center justify-center cursor-pointer"
                  >
                    {uploadingPhoto ? (
                      <Loader2 className="h-5 w-5 sm:h-6 sm:w-6 text-white animate-spin" aria-hidden="true" />
                    ) : (
                      <Camera className="h-5 w-5 sm:h-6 sm:w-6 text-white" aria-hidden="true" />
                    )}
                  </button>
                </>
              )}
            </div>

            {/* Info */}
            <div className="flex-1 pt-1 sm:pt-2">
              <div className="flex items-start justify-between gap-3 sm:gap-4">
                <div className="min-w-0">
                  <h1 className="text-xl sm:text-2xl font-bold text-foreground truncate" style={{ fontFamily: 'var(--font-serif)' }}>
                    {child.preferred_name || child.first_name} {child.last_name}
                  </h1>
                  <p className="text-sm sm:text-base text-muted-foreground mt-0.5 sm:mt-1">
                    {formatAge(child.date_of_birth)}
                    {child.school_name && <span className="hidden sm:inline"> • {child.school_name}</span>}
                    {child.grade_level && <span className="hidden sm:inline">, {child.grade_level}</span>}
                  </p>

                  {/* Context Links - Family File & Agreement */}
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    {familyFile && (
                      <Link
                        href={`/family-files/${familyFileId}`}
                        className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-muted text-muted-foreground text-sm font-medium hover:bg-secondary transition-colors"
                      >
                        <FolderOpen className="w-3 h-3" aria-hidden="true" />
                        {familyFile.title}
                      </Link>
                    )}

                    {activeAgreement && (
                      <Link
                        href={`/agreements/${activeAgreement.id}`}
                        className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-cg-sage-subtle text-cg-sage-dark text-sm font-bold hover:bg-cg-sage/20 transition-colors"
                      >
                        <FileText className="w-3 h-3" aria-hidden="true" />
                        SharedCare agreement
                      </Link>
                    )}
                  </div>
                </div>
                <StatusBadge status={child.status} />
              </div>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="mt-6 pt-4 border-t border-border flex flex-wrap gap-3">
            {/* Check-in button - disabled if child is already with current user */}
            {mounted && (() => {
              const isChildWithMe = child.current_custody_parent_id === user?.id;
              return (
                <button
                  type="button"
                  onClick={handleWithMeCheckIn}
                  disabled={checkingIn || isChildWithMe}
                  className={`min-h-[44px] px-5 py-2.5 rounded-xl transition-colors inline-flex items-center gap-2 font-medium ${isChildWithMe
                    ? 'bg-cg-sage/10 text-cg-sage-dark cursor-not-allowed border border-cg-sage/20'
                    : 'bg-cg-sage hover:bg-cg-sage-dark text-white disabled:opacity-50'
                    }`}
                >
                  {checkingIn ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Checking in…
                    </>
                  ) : isChildWithMe ? (
                    <>
                      <CheckCircle className="h-4 w-4" aria-hidden="true" />
                      {child.first_name} is with you
                    </>
                  ) : (
                    <>
                      <CheckCircle className="h-4 w-4" aria-hidden="true" />
                      Check {child.first_name} in with me
                    </>
                  )}
                </button>
              );
            })()}
            <Link
              href={`/family-files/${familyFileId}/children/${childId}/cubbie`}
              className="min-h-[44px] px-5 py-2.5 bg-card border border-border text-foreground rounded-xl hover:border-cg-sage/30 hover:bg-muted transition-colors inline-flex items-center gap-2 font-medium"
            >
              <Package className="h-4 w-4" aria-hidden="true" />
              {child.first_name}&apos;s Cubbie
            </Link>
            <Link
              href={`/family-files/${familyFileId}/children/${childId}/privacy`}
              className="min-h-[44px] px-5 py-2.5 bg-card border border-border text-foreground rounded-xl hover:border-cg-sage/30 hover:bg-muted transition-colors inline-flex items-center gap-2 font-medium"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              {child.first_name}&apos;s privacy
            </Link>
            {familyFeatures.isOn('supervised_visits') && (
              <Link
                href={`/family-files/${familyFileId}/supervision?child=${childId}`}
                className="min-h-[44px] px-5 py-2.5 bg-card border-2 border-border text-foreground rounded-xl hover:border-cg-sage/30 hover:bg-muted transition-colors inline-flex items-center gap-2 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-primary)]"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Supervised visits
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Real-Time Custody Card */}
      <SectionCard
        title="Custody right now"
        icon={<Clock className="h-4 w-4 text-cg-sage" />}
      >
        {familyFile && (
          <CustodyDashboard childId={childId} familyFileId={familyFileId} familyFile={familyFile} />
        )}
      </SectionCard>

      {/* Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-2" role="tablist" aria-label="Profile sections">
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
                label="Date of Birth"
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
                label="Date of Birth"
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

      {activeTab === 'medical' && (
        <SectionCard
          title="Medical Information"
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
                <h4 className="font-medium text-foreground mb-4 flex items-center gap-2" style={{ fontFamily: 'var(--font-serif)' }}>
                  <Stethoscope className="h-4 w-4 text-cg-sage" />
                  Healthcare Providers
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
                </div>
              </div>

              <div className="pt-4 border-t border-border">
                <h4 className="font-medium text-foreground mb-4" style={{ fontFamily: 'var(--font-serif)' }}>Insurance</h4>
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
                <h4 className="font-medium text-foreground mb-4 flex items-center gap-2" style={{ fontFamily: 'var(--font-serif)' }}>
                  <Stethoscope className="h-4 w-4 text-cg-sage" />
                  Healthcare Providers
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
                    {child.dentist_phone && <p className="text-sm text-muted-foreground">{child.dentist_phone}</p>}
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-border">
                <h4 className="font-medium text-foreground mb-4" style={{ fontFamily: 'var(--font-serif)' }}>Insurance</h4>
                <div className="grid grid-cols-2 gap-6">
                  <InfoField label="Provider" value={child.insurance_provider} />
                  <InfoField label="Policy number" value={child.insurance_policy_number} />
                </div>
              </div>
            </div>
          )}
        </SectionCard>
      )}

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
                  label="Grade level"
                  value={educationForm.grade_level}
                  onChange={(v) => setEducationForm({ ...educationForm, grade_level: v })}
                  placeholder="e.g., 3rd Grade"
                />
              </div>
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
                <label className="flex items-center gap-2 min-h-[44px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={educationForm.has_iep}
                    onChange={(e) => setEducationForm({ ...educationForm, has_iep: e.target.checked })}
                    className="w-4 h-4 text-cg-sage border-border rounded"
                  />
                  <span className="text-sm">Has IEP</span>
                </label>
                <label className="flex items-center gap-2 min-h-[44px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={educationForm.has_504_plan}
                    onChange={(e) => setEducationForm({ ...educationForm, has_504_plan: e.target.checked })}
                    className="w-4 h-4 text-cg-sage border-border rounded"
                  />
                  <span className="text-sm">Has 504 Plan</span>
                </label>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div>
                <p className="text-sm font-medium text-muted-foreground mb-1">School</p>
                <p className="text-foreground text-lg font-medium">{child.school_name || '-'}</p>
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
                    <span className="px-3 py-1 bg-cg-sage/10 text-cg-sage text-sm font-medium rounded-full">
                      Has IEP
                    </span>
                  )}
                  {child.has_504_plan && (
                    <span className="px-3 py-1 bg-cg-slate-subtle text-cg-slate-dark text-sm font-medium rounded-full">
                      Has 504 Plan
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </SectionCard>
      )}

      {activeTab === 'preferences' && (
        <SectionCard
          title="Preferences & Personality"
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
                <h4 className="font-medium text-foreground mb-4" style={{ fontFamily: 'var(--font-serif)' }}>Food</h4>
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
                <h4 className="font-medium text-foreground mb-4 flex items-center gap-2" style={{ fontFamily: 'var(--font-serif)' }}>
                  <Activity className="h-4 w-4 text-cg-sage" />
                  Activities & Comfort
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
                <h4 className="font-medium text-foreground mb-4 flex items-center gap-2" style={{ fontFamily: 'var(--font-serif)' }}>
                  <Shirt className="h-4 w-4 text-cg-sage" />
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
                <h4 className="font-medium text-foreground mb-4 flex items-center gap-2" style={{ fontFamily: 'var(--font-serif)' }}>
                  <Moon className="h-4 w-4 text-cg-sage" />
                  Temperament & Emotional Needs
                </h4>
                <div className="space-y-4">
                  <FormTextarea
                    label="Temperament notes"
                    value={preferencesForm.temperament_notes}
                    onChange={(v) => setPreferencesForm({ ...preferencesForm, temperament_notes: v })}
                    placeholder="General personality traits"
                  />
                  <FormTextarea
                    label="Fears & anxieties"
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
                <h4 className="font-medium text-foreground mb-4" style={{ fontFamily: 'var(--font-serif)' }}>Food</h4>
                <div className="grid grid-cols-2 gap-6">
                  <InfoField label="Favorites" value={child.favorite_foods} />
                  <InfoField label="Dislikes" value={child.food_dislikes} />
                </div>
              </div>

              <div className="pt-4 border-t border-border">
                <h4 className="font-medium text-foreground mb-4 flex items-center gap-2" style={{ fontFamily: 'var(--font-serif)' }}>
                  <Activity className="h-4 w-4 text-cg-sage" />
                  Activities & Comfort
                </h4>
                <div className="space-y-4">
                  <InfoField label="Favorite activities" value={child.favorite_activities} />
                  <InfoField label="Comfort items" value={child.comfort_items} />
                  <InfoField label="Bedtime routine" value={child.bedtime_routine} />
                </div>
              </div>

              <div className="pt-4 border-t border-border">
                <h4 className="font-medium text-foreground mb-4 flex items-center gap-2" style={{ fontFamily: 'var(--font-serif)' }}>
                  <Shirt className="h-4 w-4 text-cg-sage" />
                  Sizes
                </h4>
                <div className="grid grid-cols-2 gap-6">
                  <InfoField label="Clothing" value={child.clothing_size} />
                  <InfoField label="Shoes" value={child.shoe_size} />
                </div>
              </div>

              <div className="pt-4 border-t border-border">
                <h4 className="font-medium text-foreground mb-4 flex items-center gap-2" style={{ fontFamily: 'var(--font-serif)' }}>
                  <Moon className="h-4 w-4 text-cg-sage" />
                  Temperament & Emotional Needs
                </h4>
                <div className="space-y-4">
                  <InfoField label="Temperament" value={child.temperament_notes} />
                  <InfoField label="Fears & anxieties" value={child.fears_anxieties} />
                  <InfoField label="Calming strategies" value={child.calming_strategies} />
                </div>
              </div>
            </div>
          )}
        </SectionCard>
      )}

      {activeTab === 'emergency' && (
        <SectionCard
          title="Emergency Contacts"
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
                <div key={index} className="p-4 bg-secondary/30 rounded-xl space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-foreground">Contact {index + 1}</span>
                    <button
                      type="button"
                      aria-label={`Remove emergency contact ${index + 1}${contact.name ? ` (${contact.name})` : ''}`}
                      onClick={() => removeEmergencyContact(index)}
                      className="h-11 w-11 flex items-center justify-center rounded-lg hover:bg-cg-error-subtle text-muted-foreground hover:text-cg-error transition-colors"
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
                      type="tel"
                      value={contact.phone}
                      onChange={(v) => updateEmergencyContact(index, 'phone', v)}
                    />
                  </div>
                </div>
              ))}

              <button
                type="button"
                onClick={addEmergencyContact}
                className="w-full min-h-[44px] p-4 border-2 border-dashed border-border rounded-xl text-muted-foreground hover:text-cg-sage hover:border-cg-sage transition-colors flex items-center justify-center gap-2"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add emergency contact
              </button>
            </div>
          ) : emergencyForm.emergency_contacts.length > 0 ? (
            <div className="space-y-4">
              {emergencyForm.emergency_contacts.map((contact, index) => (
                <div key={index} className="p-4 bg-secondary/30 rounded-xl flex items-center gap-4">
                  <Users className="h-5 w-5 text-cg-sage flex-shrink-0" aria-hidden="true" />
                  <div className="flex-1">
                    <p className="font-medium text-foreground">{contact.name}</p>
                    <p className="text-sm text-muted-foreground">{contact.relationship}</p>
                  </div>
                  <a
                    href={`tel:${contact.phone}`}
                    aria-label={`Call ${contact.name || 'emergency contact'} at ${contact.phone}`}
                    className="inline-flex min-h-[44px] items-center px-4 py-2 bg-cg-sage text-white rounded-full text-sm font-medium hover:bg-cg-sage-dark transition-colors"
                  >
                    {contact.phone}
                  </a>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-8">
              <Phone className="h-8 w-8 text-muted-foreground mx-auto mb-4" aria-hidden="true" />
              <p className="text-muted-foreground mb-4">No emergency contacts yet. Add the people either parent can call if something happens.</p>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setEditMode(true)}
                  className="min-h-[44px] px-4 py-2 bg-secondary text-foreground rounded-lg hover:bg-secondary/80"
                >
                  <Plus className="h-4 w-4 mr-2 inline" aria-hidden="true" />
                  Add emergency contact
                </button>
              )}
            </div>
          )}
        </SectionCard>
      )}

      {/* Both Parents Can Add Indicator */}
      <div className="bg-card border border-border rounded-2xl p-4">
        <div className="flex items-center gap-3">
          <Users className="h-4 w-4 text-cg-sage flex-shrink-0" aria-hidden="true" />
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">Both parents can add details.</span> Every change is kept in the record.
          </p>
        </div>
      </div>
    </div>
  );
}

export default function ChildProfilePage() {
  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-background">
        <Navigation />
        <PageContainer background="transparent" className="pb-32">
          <ChildProfileContent />
        </PageContainer>
      </div>
    </ProtectedRoute>
  );
}
