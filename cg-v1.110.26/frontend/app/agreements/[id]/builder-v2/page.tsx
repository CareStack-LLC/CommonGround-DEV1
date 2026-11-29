'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { agreementsAPI, familyFilesAPI, Agreement, AgreementSection, FamilyFileDetail, FamilyFileChild, ParentInfo } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { CheckCircle2, Circle, ChevronRight, ChevronLeft, Info, Lightbulb, ArrowLeft, FileText, MessageCircle, AlertCircle, Plus, Trash2 } from 'lucide-react';

// V2 Section Types - 7 sections for standard, 5 for lite
type SectionKeyV2 =
  | 'parties_children'
  | 'scope_duration'
  | 'parenting_time'
  | 'logistics_transitions'
  | 'decision_communication'
  | 'expenses_financial'
  | 'modification_disputes';

interface SectionConfigV2 {
  key: SectionKeyV2;
  title: string;
  number: number;
  description: string;
  isOptional?: boolean;
}

const SECTIONS_V2_STANDARD: SectionConfigV2[] = [
  {
    key: 'parties_children',
    title: 'Parties and children',
    number: 1,
    description: 'Identify who is covered by this agreement'
  },
  {
    key: 'scope_duration',
    title: 'Scope and duration',
    number: 2,
    description: 'When this agreement is effective'
  },
  {
    key: 'parenting_time',
    title: 'Parenting time',
    number: 3,
    description: 'Establish the baseline schedule'
  },
  {
    key: 'logistics_transitions',
    title: 'Handoffs and logistics',
    number: 4,
    description: 'Details for smooth handoffs'
  },
  {
    key: 'decision_communication',
    title: 'Decision-Making',
    number: 5,
    description: 'How decisions are made and communicated'
  },
  {
    key: 'expenses_financial',
    title: 'Expenses',
    number: 6,
    description: 'Shared expense management',
    isOptional: true
  },
  {
    key: 'modification_disputes',
    title: 'Review and sign',
    number: 7,
    description: 'Modifications, disputes, and acknowledgment'
  },
];

interface HolidayEntry {
  holiday_name?: string;
  arrangement?: string;
  start_time?: string;
  end_time?: string;
  notes?: string;
}

interface ActivityEntry {
  activity_name?: string;
  day_of_week?: string;
  time?: string;
  end_time?: string;
  location?: string;
  responsible_parent?: string;
  cost_per_session?: number | '';
  cost_frequency?: string;
}

/** Saved answers for one builder section (stored as the section's structured_data). */
interface BuilderSectionData {
  [field: string]: unknown;
  current_arrangements?: string;
  effective_date?: string;
  duration_type?: string;
  review_schedule?: string;
  primary_residence?: string;
  schedule_pattern?: string;
  transition_day?: string;
  transition_time?: string;
  holiday_schedule?: HolidayEntry[];
  recurring_activities?: ActivityEntry[];
  exchange_location?: string;
  exchange_location_address?: string;
  transportation_responsibility?: string;
  transition_communication?: string;
  major_decision_authority?: string;
  response_timeframe?: string;
  split_ratio?: string;
  category_splits?: Record<string, number> | null;
  reimbursement_window?: string;
  escalation_timeframe?: string;
  parent_a_acknowledgment?: boolean;
}

type FieldChangeHandler = (field: string, value: unknown) => void;

// Reverse map backend types to v2 section keys
const BACKEND_TO_V2_MAP: Record<string, string> = {
  parties: 'parties_children',
  scope: 'scope_duration',
  schedule: 'parenting_time',
  logistics: 'logistics_transitions',
  decision_making: 'decision_communication',
  financial: 'expenses_financial',
  legal: 'modification_disputes',
};

// Map v2 section keys to backend section types
const SECTION_TYPE_MAP: Record<string, { type: string; number: string; title: string }> = {
  parties_children: { type: 'parties', number: '1', title: 'Parties & Children' },
  scope_duration: { type: 'scope', number: '2', title: 'Scope & Duration' },
  parenting_time: { type: 'schedule', number: '3', title: 'Parenting Time' },
  logistics_transitions: { type: 'logistics', number: '4', title: 'Logistics & Transitions' },
  decision_communication: { type: 'decision_making', number: '5', title: 'Decision-Making' },
  expenses_financial: { type: 'financial', number: '6', title: 'Expenses' },
  modification_disputes: { type: 'legal', number: '7', title: 'Review & Sign' },
};

interface QuickAccordSuggestion {
  id: string;
  title: string;
  description: string;
}

// Quick Accord suggestions based on completed sections
const QUICK_ACCORD_SUGGESTIONS: Record<string, QuickAccordSuggestion[]> = {
  parenting_time: [
    { id: 'holiday_schedule', title: 'Holiday schedule', description: 'Detailed holiday arrangements' },
    { id: 'summer_vacation', title: 'Summer vacation', description: 'Extended summer time plans' },
    { id: 'school_breaks', title: 'School breaks', description: 'Winter and spring break schedule' },
  ],
  logistics_transitions: [
    { id: 'travel_consent', title: 'Travel consent', description: 'Travel notification and consent procedures' },
  ],
  decision_communication: [
    { id: 'extracurricular', title: 'Extracurricular activities', description: 'Sports, lessons, and activity commitments' },
  ],
};

function BuilderV2Content() {
  const params = useParams();
  const router = useRouter();
  const agreementId = params.id as string;

  const [agreement, setAgreement] = useState<Agreement | null>(null);
  const [familyFile, setFamilyFile] = useState<FamilyFileDetail | null>(null);
  const [currentSectionIndex, setCurrentSectionIndex] = useState(0);
  const [sectionData, setSectionData] = useState<Record<string, BuilderSectionData>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completedSections, setCompletedSections] = useState<Set<string>>(new Set());
  const [showQuickAccordSuggestions, setShowQuickAccordSuggestions] = useState(false);
  const [existingSections, setExistingSections] = useState<AgreementSection[]>([]);

  const sections = SECTIONS_V2_STANDARD;

  useEffect(() => {
    let cancelled = false;
    const loadAgreement = async () => {
      try {
        const data = await agreementsAPI.get(agreementId);
        if (cancelled) return;
        setAgreement(data.agreement);
        setExistingSections(data.sections || []);

        // Load family file data if this is a family file-based agreement
        let ff: FamilyFileDetail | null = null;
        if (data.agreement.family_file_id) {
          try {
            ff = await familyFilesAPI.get(data.agreement.family_file_id);
            setFamilyFile(ff);
          } catch (err) {
            console.error('Failed to load family file:', err);
          }
        }

        // Load existing data if any, mapping backend types to v2 keys
        const dataMap: Record<string, BuilderSectionData> = {};
        const completed = new Set<string>();
        const sectionsArray = data.sections || [];
        sectionsArray.forEach((section: AgreementSection) => {
          if (section.structured_data) {
            const v2Key = BACKEND_TO_V2_MAP[section.section_type] || section.section_type;
            dataMap[v2Key] = section.structured_data;
            completed.add(v2Key);
          }
        });

        // Auto-populate parties_children from FamilyFile if section is empty
        if (!dataMap['parties_children'] && ff) {
          const parentAName = ff.parent_a_info
            ? `${ff.parent_a_info.first_name || ''} ${ff.parent_a_info.last_name || ''}`.trim()
            : '';
          const parentBName = ff.parent_b_info
            ? `${ff.parent_b_info.first_name || ''} ${ff.parent_b_info.last_name || ''}`.trim()
            : ff.parent_b_email || '';
          const children = (ff.children || []).map((child: FamilyFileChild) => ({
            name: `${child.first_name} ${child.last_name}`.trim(),
            date_of_birth: child.date_of_birth,
            gender: child.gender || '',
          }));

          dataMap['parties_children'] = {
            parent_a_name: parentAName,
            parent_a_role: ff.parent_a_role || 'parent_a',
            parent_b_name: parentBName,
            parent_b_role: ff.parent_b_role || 'parent_b',
            children,
            state: ff.state || '',
            county: ff.county || '',
          };
          completed.add('parties_children');
        }

        if (cancelled) return;
        setSectionData(dataMap);
        setCompletedSections(completed);
      } catch (err: unknown) {
        console.error('Failed to load agreement:', err);
        if (!cancelled) setError("We couldn't load this agreement. Check your connection and try again.");
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    loadAgreement();
    return () => {
      cancelled = true;
    };
  }, [agreementId]);

  const handleSaveSection = async (key: string, data: BuilderSectionData) => {
    try {
      setIsSaving(true);
      setError(null);

      // Update local state
      setSectionData(prev => ({ ...prev, [key]: data }));

      // Only mark as completed if required fields are filled
      const requiredForSection = REQUIRED_FIELDS[key as SectionKeyV2] || [];
      const allFilled = requiredForSection.every(field => {
        const val = data?.[field];
        return val !== undefined && val !== null && val !== '' && val !== false;
      });
      if (allFilled) {
        setCompletedSections(prev => new Set([...prev, key]));
      } else {
        setCompletedSections(prev => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }

      // Save to backend via API
      const sectionInfo = SECTION_TYPE_MAP[key];
      if (sectionInfo && agreementId) {
        // Check if section already exists
        const existingSection = existingSections.find(s =>
          s.section_type === sectionInfo.type || s.section_number === sectionInfo.number
        );

        if (existingSection) {
          // Update existing section
          await agreementsAPI.updateSection(agreementId, existingSection.id, {
            content: JSON.stringify(data),
            structured_data: data,
          });
        } else {
          // Create new section
          const newSection = await agreementsAPI.createSection(
            agreementId,
            sectionInfo.type,
            {
              section_number: sectionInfo.number,
              section_title: sectionInfo.title,
              structured_data: data,
            }
          );
          setExistingSections(prev => [...prev, newSection]);
        }
      }

    } catch (err: unknown) {
      console.error('Failed to save section:', err);
      setError("We couldn't save your changes. Check your connection and try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleNext = () => {
    // Check for Quick Accord suggestions
    const currentSection = sections[currentSectionIndex];
    const suggestions = QUICK_ACCORD_SUGGESTIONS[currentSection.key];
    if (suggestions && suggestions.length > 0) {
      setShowQuickAccordSuggestions(true);
    } else if (currentSectionIndex < sections.length - 1) {
      setCurrentSectionIndex(currentSectionIndex + 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleContinueAfterSuggestions = () => {
    setShowQuickAccordSuggestions(false);
    if (currentSectionIndex < sections.length - 1) {
      setCurrentSectionIndex(currentSectionIndex + 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handlePrevious = () => {
    if (currentSectionIndex > 0) {
      setCurrentSectionIndex(currentSectionIndex - 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const getProgressPercentage = () => {
    return Math.round(((currentSectionIndex + 1) / sections.length) * 100);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background">
        <Navigation />
        <div className="flex items-center justify-center h-[calc(100vh-4rem)]">
          <div className="text-center">
            <div aria-hidden="true" className="w-14 h-14 border-3 border-[var(--portal-primary)]/20 border-t-[var(--portal-primary)] rounded-full animate-spin mx-auto" />
            <p role="status" className="mt-4 text-muted-foreground font-medium">Loading the Agreement Builder…</p>
          </div>
        </div>
      </div>
    );
  }

  if (error && !agreement) {
    return (
      <div className="min-h-screen bg-background">
        <Navigation />
        <div className="flex items-center justify-center h-[calc(100vh-4rem)]">
          <Card className="max-w-md border border-border rounded-2xl">
            <CardHeader>
              <CardTitle className="text-destructive" style={{ fontFamily: 'var(--font-serif)' }}>Agreement not loaded</CardTitle>
            </CardHeader>
            <CardContent>
              <p role="alert" className="text-foreground mb-4 font-medium">{error}</p>
              <Button onClick={() => router.push('/agreements')}>
                Back to agreements
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  const currentSection = sections[currentSectionIndex];
  const currentData = sectionData[currentSection.key] || {};
  const suggestions = QUICK_ACCORD_SUGGESTIONS[currentSection.key] || [];

  return (
    <div className="min-h-screen bg-background">
      <Navigation />

      {/* Header */}
      <header className="bg-card border-b border-border sticky top-16 z-10">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap justify-between items-center gap-3 min-h-20 py-3">
            <div className="flex items-center gap-4">
              <button
                type="button"
                aria-label="Back to agreement"
                onClick={() => router.push(`/agreements/${agreementId}`)}
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-card border border-border hover:border-[var(--portal-primary)]/30 transition-colors"
              >
                <ArrowLeft className="w-5 h-5 text-muted-foreground" aria-hidden="true" />
              </button>
              <FileText className="w-6 h-6 text-[var(--portal-primary)]" aria-hidden="true" />
              <div>
                <h1 className="text-xl font-semibold text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>SharedCare Agreement</h1>
                <p className="text-sm text-muted-foreground font-medium">Agreement Builder · 7 sections</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                onClick={() => router.push(`/agreements/${agreementId}/aria`)}
                className="border-2 border-cg-amber-subtle hover:border-cg-amber transition-colors font-bold text-cg-amber-dark bg-cg-amber-subtle"
              >
                <MessageCircle className="w-4 h-4 mr-1.5" aria-hidden="true" />
                Switch to ARIA
              </Button>
              <Button
                variant="outline"
                onClick={() => router.push(`/agreements/${agreementId}`)}
                className="border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors font-bold"
              >
                Save and exit
              </Button>
            </div>
          </div>
        </div>
      </header>

      {/* Progress Bar */}
      <div className="bg-card border-b-2 border-border">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-bold text-foreground">
              Section {currentSection.number} of {sections.length}
            </span>
            <span className="text-sm font-medium text-muted-foreground">
              {getProgressPercentage()}% complete
            </span>
            <span role="status" aria-live="polite" className="sr-only">
              {isSaving ? 'Saving your changes…' : ''}
            </span>
          </div>
          <div
            className="w-full bg-muted rounded-full h-2.5"
            role="progressbar"
            aria-label="Agreement progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={getProgressPercentage()}
          >
            <div
              className="bg-[var(--portal-primary)] h-2.5 rounded-full transition-all duration-300"
              style={{ width: `${getProgressPercentage()}%` }}
            />
          </div>
        </div>
      </div>

      {/* Section Navigation */}
      <div className="bg-card border-b-2 border-border">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <nav aria-label="Agreement sections">
            <ol className="flex items-center gap-3 overflow-x-auto pb-1">
              {sections.map((section, index) => (
                <li key={section.key} className="flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => setCurrentSectionIndex(index)}
                    aria-current={index === currentSectionIndex ? 'step' : undefined}
                    className={`flex items-center gap-2 min-h-11 px-4 py-2 rounded-xl text-sm font-bold transition-colors whitespace-nowrap border-2 ${
                      index === currentSectionIndex
                        ? 'bg-[var(--portal-primary)] text-white border-transparent'
                        : completedSections.has(section.key)
                        ? 'bg-cg-sage-subtle text-cg-sage-dark border-cg-sage-subtle'
                        : 'text-muted-foreground border-border hover:border-[var(--portal-primary)]/30 bg-card'
                    }`}
                  >
                    {completedSections.has(section.key) ? (
                      <>
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        <span className="sr-only">Completed:</span>
                      </>
                    ) : (
                      <Circle className="h-4 w-4" aria-hidden="true" />
                    )}
                    {section.number}. {section.title}
                    {section.isOptional && <span className="text-sm font-medium">(optional)</span>}
                  </button>
                </li>
              ))}
            </ol>
          </nav>
        </div>
      </div>

      {/* Main Content */}
      <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Quick Accord Suggestions Modal */}
        {showQuickAccordSuggestions && suggestions.length > 0 && (
          <Card className="mb-6 border-2 border-cg-amber-subtle rounded-2xl bg-cg-amber-subtle">
            <CardHeader>
              <div className="flex items-center gap-3">
                <Lightbulb className="h-6 w-6 shrink-0 text-cg-amber" aria-hidden="true" />
                <div>
                  <CardTitle className="text-lg" style={{ fontFamily: 'var(--font-serif)' }}>Would you like to add more detail?</CardTitle>
                  <CardDescription className="font-medium">
                    These Quick Accords can be added now or later to supplement your main agreement.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {suggestions.map((suggestion) => (
                  <button
                    type="button"
                    key={suggestion.id}
                    onClick={() => {
                      if (agreement?.family_file_id) {
                        window.open(
                          `/family-files/${agreement.family_file_id}/quick-accord/new?category=${suggestion.id}&context=${sections[currentSectionIndex].key}`,
                          '_blank'
                        );
                      }
                    }}
                    className="w-full text-left p-4 rounded-xl border-2 border-border bg-card hover:border-[var(--portal-primary)]/30 transition-colors"
                  >
                    <h4 className="font-bold text-foreground">{suggestion.title}</h4>
                    <p className="text-sm text-muted-foreground font-medium">{suggestion.description}</p>
                    <span className="text-sm text-[var(--portal-primary)] font-semibold mt-1 inline-flex items-center gap-1">
                      Create a Quick Accord
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                      <span className="sr-only">(opens in a new tab)</span>
                    </span>
                  </button>
                ))}
              </div>
              <div className="mt-6 flex gap-3">
                <Button
                  variant="outline"
                  onClick={handleContinueAfterSuggestions}
                  className="flex-1 border-2 border-border hover:border-[var(--portal-primary)]/30 font-bold transition-colors"
                >
                  Skip for now
                </Button>
                <Button
                  onClick={handleContinueAfterSuggestions}
                  className="flex-1 font-bold"
                >
                  Go to next section
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Section Content */}
        {!showQuickAccordSuggestions && (
          <Card className="border border-border rounded-2xl">
            <CardHeader>
              <div className="flex items-center gap-3">
                <div aria-hidden="true" className="flex items-center justify-center w-12 h-12 rounded-2xl bg-[var(--portal-primary)] text-white font-bold text-lg">
                  {currentSection.number}
                </div>
                <div>
                  <CardTitle style={{ fontFamily: 'var(--font-serif)' }}>{currentSection.title}</CardTitle>
                  <CardDescription className="font-medium">{currentSection.description}</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {/* Render section-specific form */}
              <SectionForm
                sectionKey={currentSection.key}
                data={currentData}
                onSave={(data) => handleSaveSection(currentSection.key, data)}
                familyFile={familyFile}
              />
            </CardContent>
          </Card>
        )}

        {/* Navigation Buttons */}
        {!showQuickAccordSuggestions && (
          <div className="mt-6 flex justify-between">
            <Button
              variant="outline"
              onClick={handlePrevious}
              disabled={currentSectionIndex === 0}
              className="border-2 border-border hover:border-[var(--portal-primary)]/30 font-bold transition-colors disabled:opacity-50"
            >
              <ChevronLeft className="h-4 w-4 mr-2" aria-hidden="true" />
              Previous
            </Button>

            {currentSectionIndex < sections.length - 1 ? (
              <Button
                onClick={handleNext}
                className="font-bold"
              >
                Save and continue
                <ChevronRight className="h-4 w-4 ml-2" aria-hidden="true" />
              </Button>
            ) : (
              <Button
                onClick={() => router.push(`/agreements/${agreementId}`)}
                variant="success"
                className="font-bold"
              >
                Finish agreement
                <CheckCircle2 className="h-4 w-4 ml-2" aria-hidden="true" />
              </Button>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

// Section Form Component
// Required fields per section for inline validation
const REQUIRED_FIELDS: Record<SectionKeyV2, string[]> = {
  parties_children: [], // Pre-filled from FamilyFile, no manual required fields
  scope_duration: ['effective_date'],
  parenting_time: ['primary_residence', 'schedule_pattern'],
  logistics_transitions: ['exchange_location', 'transportation_responsibility'],
  decision_communication: ['major_decision_authority'],
  expenses_financial: [], // Optional section
  modification_disputes: ['parent_a_acknowledgment'],
};

const REQUIRED_FIELD_LABELS: Record<string, string> = {
  effective_date: 'Start date',
  primary_residence: 'Primary residence',
  schedule_pattern: 'Schedule pattern',
  exchange_location: 'Handoff location',
  transportation_responsibility: 'Transportation',
  major_decision_authority: 'Decision authority',
  parent_a_acknowledgment: 'Acknowledgment',
};

function SectionForm({
  sectionKey,
  data,
  onSave,
  familyFile,
}: {
  sectionKey: SectionKeyV2;
  data: BuilderSectionData;
  onSave: (data: BuilderSectionData) => void;
  familyFile: FamilyFileDetail | null;
}) {
  // Controlled by the parent: onSave updates the parent's section data synchronously,
  // so the form reads straight from `data` instead of mirroring it in local state.
  const formData = data;

  const handleChange: FieldChangeHandler = (field, value) => {
    onSave({ ...formData, [field]: value });
  };

  // Calculate missing required fields
  const requiredFields = REQUIRED_FIELDS[sectionKey] || [];
  const missingFields = requiredFields.filter(field => {
    const val = formData?.[field];
    return val === undefined || val === null || val === '' || val === false;
  });

  const formContent = (() => {
    switch (sectionKey) {
      case 'parties_children':
        return <PartiesChildrenForm data={formData} onChange={handleChange} familyFile={familyFile} />;
      case 'scope_duration':
        return <ScopeDurationForm data={formData} onChange={handleChange} />;
      case 'parenting_time':
        return <ParentingTimeForm data={formData} onChange={handleChange} />;
      case 'logistics_transitions':
        return <LogisticsForm data={formData} onChange={handleChange} />;
      case 'decision_communication':
        return <DecisionMakingForm data={formData} onChange={handleChange} />;
      case 'expenses_financial':
        return <ExpensesForm data={formData} onChange={handleChange} />;
      case 'modification_disputes':
        return <AcknowledgmentForm data={formData} onChange={handleChange} />;
      default:
        return <div>Section not implemented</div>;
    }
  })();

  return (
    <div>
      {formContent}

      {/* Validation indicator */}
      {missingFields.length > 0 && (
        <div className="mt-6 p-3 rounded-xl bg-cg-amber-subtle border-2 border-cg-amber-subtle">
          <p className="text-sm font-semibold text-cg-amber-dark flex items-center gap-2">
            <AlertCircle className="h-4 w-4" aria-hidden="true" />
            Still needed to finish this section:
          </p>
          <div className="flex flex-wrap gap-2 mt-2">
            {missingFields.map(field => (
              <span key={field} className="px-2.5 py-1 bg-card text-cg-amber-dark text-sm font-bold rounded-full">
                {REQUIRED_FIELD_LABELS[field] || field.replace(/_/g, ' ')}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// Helper function to format parent name
function formatParentName(info: ParentInfo | null | undefined): string {
  if (!info) return 'Not yet joined';
  const first = info.first_name || '';
  const last = info.last_name || '';
  if (first || last) {
    return `${first} ${last}`.trim();
  }
  return info.email;
}

// Helper function to format role display
function formatRole(role: string | null | undefined): string {
  if (!role) return '';
  const roleMap: Record<string, string> = {
    mother: 'Mother',
    father: 'Father',
    parent_a: 'Parent A',
    parent_b: 'Parent B',
  };
  return roleMap[role] || role;
}

// Helper function to calculate age from date of birth
function calculateAge(dateOfBirth: string): number {
  const today = new Date();
  const birthDate = new Date(dateOfBirth);
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  return age;
}

// Individual Section Forms
function PartiesChildrenForm({
  data,
  onChange,
  familyFile,
}: {
  data: BuilderSectionData;
  onChange: FieldChangeHandler;
  familyFile: FamilyFileDetail | null;
}) {
  return (
    <div className="space-y-6">
      {/* Parent Information */}
      {familyFile ? (
        <div className="space-y-4">
          <div className="p-5 rounded-xl bg-cg-sage-subtle border-2 border-[var(--portal-primary)]/20">
            <h3 className="font-bold text-foreground mb-4 flex items-center gap-2" style={{ fontFamily: 'var(--font-serif)' }}>
              <CheckCircle2 className="h-5 w-5 text-cg-sage" aria-hidden="true" />
              Parents
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Parent A */}
              <div className="p-4 rounded-xl bg-card border border-border">
                <div className="text-sm text-muted-foreground mb-1 font-bold">
                  {formatRole(familyFile.parent_a_role) || 'Parent A'}
                </div>
                <div className="font-bold text-foreground">
                  {formatParentName(familyFile.parent_a_info)}
                </div>
                {familyFile.parent_a_info?.email && (
                  <div className="text-sm text-muted-foreground mt-0.5 font-medium">
                    {familyFile.parent_a_info.email}
                  </div>
                )}
              </div>
              {/* Parent B */}
              <div className="p-4 rounded-xl bg-card border border-border">
                <div className="text-sm text-muted-foreground mb-1 font-bold">
                  {formatRole(familyFile.parent_b_role) || 'Parent B'}
                </div>
                <div className="font-bold text-foreground">
                  {familyFile.parent_b_info
                    ? formatParentName(familyFile.parent_b_info)
                    : familyFile.parent_b_email
                      ? `Invited: ${familyFile.parent_b_email}`
                      : 'Not yet invited'}
                </div>
                {familyFile.parent_b_info?.email && (
                  <div className="text-sm text-muted-foreground mt-0.5 font-medium">
                    {familyFile.parent_b_info.email}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Children Information */}
          {familyFile.children && familyFile.children.length > 0 && (
            <div className="p-5 rounded-xl bg-cg-sage-subtle border-2 border-[var(--portal-primary)]/20">
              <h3 className="font-bold text-foreground mb-4 flex items-center gap-2" style={{ fontFamily: 'var(--font-serif)' }}>
                <CheckCircle2 className="h-5 w-5 text-cg-sage" aria-hidden="true" />
                Children ({familyFile.children.length})
              </h3>
              <div className="space-y-3">
                {familyFile.children.map((child) => (
                  <div key={child.id} className="p-4 rounded-xl bg-card border border-border flex items-center justify-between">
                    <div>
                      <div className="font-bold text-foreground">
                        {child.first_name} {child.last_name}
                        {child.preferred_name && (
                          <span className="text-muted-foreground ml-1 font-medium">
                            ("{child.preferred_name}")
                          </span>
                        )}
                      </div>
                      <div className="text-sm text-muted-foreground font-medium">
                        {calculateAge(child.date_of_birth)} years old
                        {child.gender && ` • ${child.gender}`}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="p-4 rounded-xl bg-muted border-2 border-border">
            <p className="text-sm text-muted-foreground flex items-center gap-2 font-medium">
              <Info className="h-4 w-4 shrink-0 text-[var(--portal-primary)]" aria-hidden="true" />
              This information is pulled from your Family File. To update parent or child details, visit your Family File settings.
            </p>
          </div>
        </div>
      ) : (
        <div className="p-4 rounded-xl bg-muted border-2 border-border">
          <p role="status" className="text-sm text-muted-foreground flex items-center gap-2 font-medium">
            <Info className="h-4 w-4 shrink-0 text-[var(--portal-primary)]" aria-hidden="true" />
            Loading your Family File…
          </p>
        </div>
      )}

      <div className="space-y-4">
        <div>
          <Label htmlFor="current_arrangements" className="font-bold">Current living arrangements</Label>
          <Textarea
            id="current_arrangements"
            placeholder="Describe the current custody situation..."
            value={data.current_arrangements || ''}
            onChange={(e) => onChange('current_arrangements', e.target.value)}
            className="mt-2 border-2 border-border rounded-xl focus:border-[var(--portal-primary)] focus:ring-[var(--portal-primary)]"
          />
        </div>
      </div>
    </div>
  );
}

function ScopeDurationForm({ data, onChange }: { data: BuilderSectionData; onChange: FieldChangeHandler }) {
  return (
    <div className="space-y-6">
      <div>
        <Label htmlFor="effective_date" className="font-bold">When should this agreement start?</Label>
        <Input
          id="effective_date"
          type="date"
          value={data.effective_date || ''}
          onChange={(e) => onChange('effective_date', e.target.value)}
          className="mt-2 max-w-xs border-2 border-border rounded-xl focus:border-[var(--portal-primary)] focus:ring-[var(--portal-primary)]"
        />
      </div>

      <div>
        <Label id="duration_type_label" className="font-bold">How long should this agreement last?</Label>
        <RadioGroup
          aria-labelledby="duration_type_label"
          value={data.duration_type || 'indefinite'}
          onValueChange={(value) => onChange('duration_type', value)}
          className="mt-3 space-y-3"
        >
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="indefinite" id="indefinite" />
            <Label htmlFor="indefinite" className="font-medium cursor-pointer">Until modified by both parents</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="until_child_18" id="until_child_18" />
            <Label htmlFor="until_child_18" className="font-medium cursor-pointer">Until child(ren) turn 18</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="fixed_term" id="fixed_term" />
            <Label htmlFor="fixed_term" className="font-medium cursor-pointer">For a specific period</Label>
          </div>
        </RadioGroup>
      </div>

      <div>
        <Label id="review_schedule_label" className="font-bold">How often should you review this agreement?</Label>
        <RadioGroup
          aria-labelledby="review_schedule_label"
          value={data.review_schedule || 'annual'}
          onValueChange={(value) => onChange('review_schedule', value)}
          className="mt-3 space-y-3"
        >
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="annual" id="annual" />
            <Label htmlFor="annual" className="font-medium cursor-pointer">Annually</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="every_6_months" id="every_6_months" />
            <Label htmlFor="every_6_months" className="font-medium cursor-pointer">Every 6 months</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="as_needed" id="as_needed" />
            <Label htmlFor="as_needed" className="font-medium cursor-pointer">As needed</Label>
          </div>
        </RadioGroup>
      </div>
    </div>
  );
}

function ParentingTimeForm({ data, onChange }: { data: BuilderSectionData; onChange: FieldChangeHandler }) {
  return (
    <div className="space-y-6">
      <div>
        <Label id="primary_residence_label" className="font-bold">Where will the child(ren) primarily live?</Label>
        <RadioGroup
          aria-labelledby="primary_residence_label"
          value={data.primary_residence || ''}
          onValueChange={(value) => onChange('primary_residence', value)}
          className="mt-3 space-y-3"
        >
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="equal" id="equal" />
            <Label htmlFor="equal" className="font-medium cursor-pointer">Equal time with both parents (50/50)</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="parent_a" id="parent_a" />
            <Label htmlFor="parent_a" className="font-medium cursor-pointer">Primarily with me</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="parent_b" id="parent_b" />
            <Label htmlFor="parent_b" className="font-medium cursor-pointer">Primarily with the other parent</Label>
          </div>
        </RadioGroup>
      </div>

      <div>
        <Label id="schedule_pattern_label" className="font-bold">What schedule pattern works best?</Label>
        <RadioGroup
          aria-labelledby="schedule_pattern_label"
          value={data.schedule_pattern || ''}
          onValueChange={(value) => onChange('schedule_pattern', value)}
          className="mt-3 space-y-3"
        >
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="week_on_week_off" id="week_on_week_off" />
            <Label htmlFor="week_on_week_off" className="font-medium cursor-pointer">Week-on, week-off</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="2-2-3" id="2-2-3" />
            <Label htmlFor="2-2-3" className="font-medium cursor-pointer">2-2-3 rotation</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="every_other_weekend" id="every_other_weekend" />
            <Label htmlFor="every_other_weekend" className="font-medium cursor-pointer">Every other weekend + one weeknight</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="custom" id="custom" />
            <Label htmlFor="custom" className="font-medium cursor-pointer">Custom arrangement</Label>
          </div>
        </RadioGroup>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <Label htmlFor="transition_day" className="font-bold">Transition day</Label>
          <select
            id="transition_day"
            value={data.transition_day || ''}
            onChange={(e) => onChange('transition_day', e.target.value)}
            className="mt-2 w-full min-h-11 rounded-xl border-2 border-border bg-card px-4 py-2.5 text-sm font-medium focus:border-[var(--portal-primary)] focus:ring-[var(--portal-primary)] focus:outline-none transition-colors"
          >
            <option value="">Choose a day</option>
            <option value="Sunday">Sunday</option>
            <option value="Monday">Monday</option>
            <option value="Tuesday">Tuesday</option>
            <option value="Wednesday">Wednesday</option>
            <option value="Thursday">Thursday</option>
            <option value="Friday">Friday</option>
            <option value="Saturday">Saturday</option>
          </select>
        </div>
        <div>
          <Label htmlFor="transition_time" className="font-bold">Transition time</Label>
          <Input
            id="transition_time"
            type="time"
            value={data.transition_time || ''}
            onChange={(e) => onChange('transition_time', e.target.value)}
            className="mt-2 border-2 border-border rounded-xl focus:border-[var(--portal-primary)] focus:ring-[var(--portal-primary)]"
          />
        </div>
      </div>

      {/* Holiday Schedule */}
      <div className="border-t-2 border-border pt-6 mt-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="font-bold text-base text-foreground">Holiday schedule</h3>
            <p className="text-sm text-muted-foreground mt-1">How will major holidays be handled?</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const holidays = [...(data.holiday_schedule || []), { holiday_name: '', arrangement: 'alternate_yearly', start_time: '', end_time: '', notes: '' }];
              onChange('holiday_schedule', holidays);
            }}
            className="border-2 border-cg-amber-subtle hover:border-cg-amber text-cg-amber-dark bg-cg-amber-subtle"
          >
            <Plus className="w-4 h-4 mr-1" aria-hidden="true" /> Add holiday
          </Button>
        </div>
        {(data.holiday_schedule || []).map((holiday: HolidayEntry, idx: number) => (
          <div key={idx} className="p-4 rounded-xl border-2 border-border bg-card mb-3">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-semibold text-muted-foreground">Holiday {idx + 1}</span>
              <button
                type="button"
                aria-label={`Remove holiday ${idx + 1}`}
                onClick={() => {
                  const holidays = [...(data.holiday_schedule || [])];
                  holidays.splice(idx, 1);
                  onChange('holiday_schedule', holidays);
                }}
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:text-cg-error hover:bg-muted transition-colors"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor={`holiday-${idx}-holiday-name`} className="text-sm font-medium">Holiday name</Label>
                <select id={`holiday-${idx}-holiday-name`}
                  value={holiday.holiday_name || ''}
                  onChange={(e) => {
                    const holidays = [...(data.holiday_schedule || [])];
                    holidays[idx] = { ...holidays[idx], holiday_name: e.target.value };
                    onChange('holiday_schedule', holidays);
                  }}
                  className="mt-1 w-full min-h-11 rounded-lg border border-border bg-card px-3 py-2 text-sm focus:border-[var(--portal-primary)] focus:outline-none"
                >
                  <option value="">Choose a holiday</option>
                  <option value="Thanksgiving">Thanksgiving</option>
                  <option value="Christmas">Christmas</option>
                  <option value="Christmas Eve">Christmas Eve</option>
                  <option value="New Year">New Year</option>
                  <option value="Easter">Easter</option>
                  <option value="Spring Break">Spring Break</option>
                  <option value="Summer Break">Summer Break</option>
                  <option value="Fourth of July">Fourth of July</option>
                  <option value="Labor Day">Labor Day</option>
                  <option value="Memorial Day">Memorial Day</option>
                  <option value="Halloween">Halloween</option>
                  <option value="Mother's Day">Mother&apos;s Day</option>
                  <option value="Father's Day">Father&apos;s Day</option>
                  <option value="Winter Break">Winter Break</option>
                </select>
              </div>
              <div>
                <Label htmlFor={`holiday-${idx}-arrangement`} className="text-sm font-medium">Arrangement</Label>
                <select id={`holiday-${idx}-arrangement`}
                  value={holiday.arrangement || 'alternate_yearly'}
                  onChange={(e) => {
                    const holidays = [...(data.holiday_schedule || [])];
                    holidays[idx] = { ...holidays[idx], arrangement: e.target.value };
                    onChange('holiday_schedule', holidays);
                  }}
                  className="mt-1 w-full min-h-11 rounded-lg border border-border bg-card px-3 py-2 text-sm focus:border-[var(--portal-primary)] focus:outline-none"
                >
                  <option value="alternate_yearly">Alternate yearly</option>
                  <option value="parent_a_even_years">I get even years</option>
                  <option value="parent_b_even_years">The other parent gets even years</option>
                  <option value="split_day">Split the day</option>
                  <option value="always_parent_a">Always with me</option>
                  <option value="always_parent_b">Always with the other parent</option>
                </select>
              </div>
            </div>
            <div className="mt-2">
              <Label htmlFor={`holiday-${idx}-notes-optional`} className="text-sm font-medium">Notes (optional)</Label>
              <Input id={`holiday-${idx}-notes-optional`}
                value={holiday.notes || ''}
                placeholder="e.g., Pickup at 6 PM day before"
                onChange={(e) => {
                  const holidays = [...(data.holiday_schedule || [])];
                  holidays[idx] = { ...holidays[idx], notes: e.target.value };
                  onChange('holiday_schedule', holidays);
                }}
                className="mt-1 border border-border rounded-lg text-sm"
              />
            </div>
          </div>
        ))}
        {(!data.holiday_schedule || data.holiday_schedule.length === 0) && (
          <p className="text-sm text-muted-foreground">No holidays yet. Holidays you add show up here, with who has the children on each one. Choose Add holiday to start.</p>
        )}
      </div>

      {/* Recurring Activities */}
      <div className="border-t-2 border-border pt-6 mt-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="font-bold text-base text-foreground">Recurring activities</h3>
            <p className="text-sm text-muted-foreground mt-1">Regular activities like sports, lessons, or therapy</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const activities = [...(data.recurring_activities || []), { activity_name: '', day_of_week: '', time: '', end_time: '', location: '', responsible_parent: 'during_own_time', cost_per_session: '', cost_frequency: '' }];
              onChange('recurring_activities', activities);
            }}
            className="border-2 border-cg-amber-subtle hover:border-cg-amber text-cg-amber-dark bg-cg-amber-subtle"
          >
            <Plus className="w-4 h-4 mr-1" aria-hidden="true" /> Add activity
          </Button>
        </div>
        {(data.recurring_activities || []).map((activity: ActivityEntry, idx: number) => (
          <div key={idx} className="p-4 rounded-xl border-2 border-border bg-card mb-3">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-semibold text-muted-foreground">Activity {idx + 1}</span>
              <button
                type="button"
                aria-label={`Remove activity ${idx + 1}`}
                onClick={() => {
                  const activities = [...(data.recurring_activities || [])];
                  activities.splice(idx, 1);
                  onChange('recurring_activities', activities);
                }}
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:text-cg-error hover:bg-muted transition-colors"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor={`activity-${idx}-activity-name`} className="text-sm font-medium">Activity name</Label>
                <Input id={`activity-${idx}-activity-name`}
                  value={activity.activity_name || ''}
                  placeholder="e.g., Soccer practice"
                  onChange={(e) => {
                    const activities = [...(data.recurring_activities || [])];
                    activities[idx] = { ...activities[idx], activity_name: e.target.value };
                    onChange('recurring_activities', activities);
                  }}
                  className="mt-1 border border-border rounded-lg text-sm"
                />
              </div>
              <div>
                <Label htmlFor={`activity-${idx}-day-of-week`} className="text-sm font-medium">Day of week</Label>
                <select id={`activity-${idx}-day-of-week`}
                  value={activity.day_of_week || ''}
                  onChange={(e) => {
                    const activities = [...(data.recurring_activities || [])];
                    activities[idx] = { ...activities[idx], day_of_week: e.target.value };
                    onChange('recurring_activities', activities);
                  }}
                  className="mt-1 w-full min-h-11 rounded-lg border border-border bg-card px-3 py-2 text-sm focus:border-[var(--portal-primary)] focus:outline-none"
                >
                  <option value="">Choose a day</option>
                  <option value="Monday">Monday</option>
                  <option value="Tuesday">Tuesday</option>
                  <option value="Wednesday">Wednesday</option>
                  <option value="Thursday">Thursday</option>
                  <option value="Friday">Friday</option>
                  <option value="Saturday">Saturday</option>
                  <option value="Sunday">Sunday</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3 mt-2">
              <div>
                <Label htmlFor={`activity-${idx}-start-time`} className="text-sm font-medium">Start time</Label>
                <Input id={`activity-${idx}-start-time`}
                  type="time"
                  value={activity.time || ''}
                  onChange={(e) => {
                    const activities = [...(data.recurring_activities || [])];
                    activities[idx] = { ...activities[idx], time: e.target.value };
                    onChange('recurring_activities', activities);
                  }}
                  className="mt-1 border border-border rounded-lg text-sm"
                />
              </div>
              <div>
                <Label htmlFor={`activity-${idx}-end-time`} className="text-sm font-medium">End time</Label>
                <Input id={`activity-${idx}-end-time`}
                  type="time"
                  value={activity.end_time || ''}
                  onChange={(e) => {
                    const activities = [...(data.recurring_activities || [])];
                    activities[idx] = { ...activities[idx], end_time: e.target.value };
                    onChange('recurring_activities', activities);
                  }}
                  className="mt-1 border border-border rounded-lg text-sm"
                />
              </div>
              <div>
                <Label htmlFor={`activity-${idx}-who-takes-them`} className="text-sm font-medium">Who takes them?</Label>
                <select id={`activity-${idx}-who-takes-them`}
                  value={activity.responsible_parent || 'during_own_time'}
                  onChange={(e) => {
                    const activities = [...(data.recurring_activities || [])];
                    activities[idx] = { ...activities[idx], responsible_parent: e.target.value };
                    onChange('recurring_activities', activities);
                  }}
                  className="mt-1 w-full min-h-11 rounded-lg border border-border bg-card px-3 py-2 text-sm focus:border-[var(--portal-primary)] focus:outline-none"
                >
                  <option value="during_own_time">Whoever has them</option>
                  <option value="parent_a">I always take them</option>
                  <option value="parent_b">The other parent always takes them</option>
                  <option value="alternating">We alternate</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3 mt-2">
              <div>
                <Label htmlFor={`activity-${idx}-location-optional`} className="text-sm font-medium">Location (optional)</Label>
                <Input id={`activity-${idx}-location-optional`}
                  value={activity.location || ''}
                  placeholder="e.g., Lincoln Elementary"
                  onChange={(e) => {
                    const activities = [...(data.recurring_activities || [])];
                    activities[idx] = { ...activities[idx], location: e.target.value };
                    onChange('recurring_activities', activities);
                  }}
                  className="mt-1 border border-border rounded-lg text-sm"
                />
              </div>
              <div>
                <Label htmlFor={`activity-${idx}-cost-per-session`} className="text-sm font-medium">Cost per session ($)</Label>
                <Input id={`activity-${idx}-cost-per-session`}
                  type="number"
                  value={activity.cost_per_session || ''}
                  placeholder="0"
                  onChange={(e) => {
                    const activities = [...(data.recurring_activities || [])];
                    activities[idx] = { ...activities[idx], cost_per_session: e.target.value ? parseFloat(e.target.value) : '' };
                    onChange('recurring_activities', activities);
                  }}
                  className="mt-1 border border-border rounded-lg text-sm"
                />
              </div>
              <div>
                <Label htmlFor={`activity-${idx}-cost-frequency`} className="text-sm font-medium">Cost frequency</Label>
                <select id={`activity-${idx}-cost-frequency`}
                  value={activity.cost_frequency || ''}
                  onChange={(e) => {
                    const activities = [...(data.recurring_activities || [])];
                    activities[idx] = { ...activities[idx], cost_frequency: e.target.value };
                    onChange('recurring_activities', activities);
                  }}
                  className="mt-1 w-full min-h-11 rounded-lg border border-border bg-card px-3 py-2 text-sm focus:border-[var(--portal-primary)] focus:outline-none"
                >
                  <option value="">Choose how often</option>
                  <option value="per_session">Per session</option>
                  <option value="monthly">Monthly</option>
                  <option value="semester">Per semester</option>
                  <option value="annual">Annual</option>
                </select>
              </div>
            </div>
          </div>
        ))}
        {(!data.recurring_activities || data.recurring_activities.length === 0) && (
          <p className="text-sm text-muted-foreground">No activities yet. Sports, lessons or therapy you add show up here, with who takes the children. Choose Add activity to start.</p>
        )}
      </div>
    </div>
  );
}

function LogisticsForm({ data, onChange }: { data: BuilderSectionData; onChange: FieldChangeHandler }) {
  return (
    <div className="space-y-6">
      <div>
        <Label id="exchange_location_label" className="font-bold">Where will handoffs happen?</Label>
        <RadioGroup
          aria-labelledby="exchange_location_label"
          value={data.exchange_location || ''}
          onValueChange={(value) => onChange('exchange_location', value)}
          className="mt-3 space-y-3"
        >
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="school" id="school" />
            <Label htmlFor="school" className="font-medium cursor-pointer">At school (pickup/dropoff)</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="parent_a_home" id="parent_a_home" />
            <Label htmlFor="parent_a_home" className="font-medium cursor-pointer">At my home</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="parent_b_home" id="parent_b_home" />
            <Label htmlFor="parent_b_home" className="font-medium cursor-pointer">At the other parent&apos;s home</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="neutral_location" id="neutral_location" />
            <Label htmlFor="neutral_location" className="font-medium cursor-pointer">Neutral location</Label>
          </div>
        </RadioGroup>
      </div>

      {data.exchange_location === 'neutral_location' && (
        <div>
          <Label htmlFor="exchange_address" className="font-bold">Handoff location address</Label>
          <Input
            id="exchange_address"
            placeholder="Address of neutral location..."
            value={data.exchange_location_address || ''}
            onChange={(e) => onChange('exchange_location_address', e.target.value)}
            className="mt-2 border-2 border-border rounded-xl focus:border-[var(--portal-primary)] focus:ring-[var(--portal-primary)]"
          />
        </div>
      )}

      <div>
        <Label id="transportation_responsibility_label" className="font-bold">Who handles transportation?</Label>
        <RadioGroup
          aria-labelledby="transportation_responsibility_label"
          value={data.transportation_responsibility || ''}
          onValueChange={(value) => onChange('transportation_responsibility', value)}
          className="mt-3 space-y-3"
        >
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="picking_up_parent" id="picking_up_parent" />
            <Label htmlFor="picking_up_parent" className="font-medium cursor-pointer">Parent picking up handles transportation</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="dropping_off_parent" id="dropping_off_parent" />
            <Label htmlFor="dropping_off_parent" className="font-medium cursor-pointer">Parent dropping off handles transportation</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="shared" id="shared" />
            <Label htmlFor="shared" className="font-medium cursor-pointer">Meet in the middle</Label>
          </div>
        </RadioGroup>
      </div>

      <div>
        <Label id="transition_communication_label" className="font-bold">Preferred communication method</Label>
        <RadioGroup
          aria-labelledby="transition_communication_label"
          value={data.transition_communication || 'commonground'}
          onValueChange={(value) => onChange('transition_communication', value)}
          className="mt-3 space-y-3"
        >
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="commonground" id="commonground" />
            <Label htmlFor="commonground" className="font-medium cursor-pointer">CommonGround app</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="text" id="text" />
            <Label htmlFor="text" className="font-medium cursor-pointer">Text messages</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="email" id="email" />
            <Label htmlFor="email" className="font-medium cursor-pointer">Email</Label>
          </div>
        </RadioGroup>
      </div>
    </div>
  );
}

function DecisionMakingForm({ data, onChange }: { data: BuilderSectionData; onChange: FieldChangeHandler }) {
  return (
    <div className="space-y-6">
      <div>
        <Label id="major_decision_authority_label" className="font-bold">How will major decisions be made?</Label>
        <RadioGroup
          aria-labelledby="major_decision_authority_label"
          value={data.major_decision_authority || 'joint'}
          onValueChange={(value) => onChange('major_decision_authority', value)}
          className="mt-3 space-y-3"
        >
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="joint" id="joint" />
            <Label htmlFor="joint" className="font-medium cursor-pointer">Together (both parents must agree)</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="parent_a" id="decision_parent_a" />
            <Label htmlFor="decision_parent_a" className="font-medium cursor-pointer">I make final decisions</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="parent_b" id="decision_parent_b" />
            <Label htmlFor="decision_parent_b" className="font-medium cursor-pointer">The other parent makes final decisions</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="divided" id="divided" />
            <Label htmlFor="divided" className="font-medium cursor-pointer">Divided by category (specify below)</Label>
          </div>
        </RadioGroup>
      </div>

      <div>
        <Label id="response_timeframe_label" className="font-bold">How quickly should you respond to messages?</Label>
        <RadioGroup
          aria-labelledby="response_timeframe_label"
          value={data.response_timeframe || '24_hours'}
          onValueChange={(value) => onChange('response_timeframe', value)}
          className="mt-3 space-y-3"
        >
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="same_day_urgent" id="same_day" />
            <Label htmlFor="same_day" className="font-medium cursor-pointer">Same day for urgent, 24 hours for routine</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="24_hours" id="24_hours" />
            <Label htmlFor="24_hours" className="font-medium cursor-pointer">Within 24 hours</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="48_hours" id="48_hours" />
            <Label htmlFor="48_hours" className="font-medium cursor-pointer">Within 48 hours</Label>
          </div>
        </RadioGroup>
      </div>
    </div>
  );
}

const EXPENSE_CATEGORIES_BUILDER = [
  { key: 'medical', label: 'Medical' },
  { key: 'education', label: 'Education' },
  { key: 'sports', label: 'Sports' },
  { key: 'extracurricular', label: 'Extracurricular' },
  { key: 'childcare', label: 'Childcare' },
  { key: 'clothing', label: 'Clothing' },
  { key: 'transportation', label: 'Transportation' },
];

function ExpensesForm({ data, onChange }: { data: BuilderSectionData; onChange: FieldChangeHandler }) {
  const [perCategoryEnabled, setPerCategoryEnabled] = useState(
    !!data.category_splits && Object.keys(data.category_splits).length > 0
  );

  // Parse global split ratio to a percentage for pre-filling
  const globalPct = (() => {
    const ratio = data.split_ratio || '50/50';
    if (ratio === '50/50') return 50;
    if (ratio === '60/40') return 60;
    return 50;
  })();

  const handleCategorySplitChange = (categoryKey: string, value: number) => {
    const current = data.category_splits || {};
    const updated = { ...current, [categoryKey]: value };
    onChange('category_splits', updated);
  };

  const togglePerCategory = (enabled: boolean) => {
    setPerCategoryEnabled(enabled);
    if (enabled && (!data.category_splits || Object.keys(data.category_splits).length === 0)) {
      // Pre-fill all categories from global split
      const prefilled: Record<string, number> = {};
      EXPENSE_CATEGORIES_BUILDER.forEach(cat => { prefilled[cat.key] = globalPct; });
      onChange('category_splits', prefilled);
    } else if (!enabled) {
      onChange('category_splits', null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="p-4 rounded-xl bg-muted border-2 border-border">
        <p className="text-sm text-muted-foreground flex items-center gap-2 font-medium">
          <Info className="h-4 w-4 shrink-0 text-[var(--portal-primary)]" aria-hidden="true" />
          This section covers shared expenses beyond any court-ordered child support. Use CommonGround&apos;s ClearFund to track and split expenses.
        </p>
      </div>

      <div>
        <Label id="split_ratio_label" className="font-bold">How will you split shared expenses?</Label>
        <RadioGroup
          aria-labelledby="split_ratio_label"
          value={data.split_ratio || '50/50'}
          onValueChange={(value) => onChange('split_ratio', value)}
          className="mt-3 space-y-3"
        >
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="50/50" id="50_50" />
            <Label htmlFor="50_50" className="font-medium cursor-pointer">50/50 split</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="60/40" id="60_40" />
            <Label htmlFor="60_40" className="font-medium cursor-pointer">60/40 split</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="income_based" id="income_based" />
            <Label htmlFor="income_based" className="font-medium cursor-pointer">Based on income proportions</Label>
          </div>
        </RadioGroup>
      </div>

      {/* Per-Category Splits */}
      <div className="space-y-3">
        <label className="flex items-center gap-3 cursor-pointer p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
          <input
            type="checkbox"
            checked={perCategoryEnabled}
            onChange={(e) => togglePerCategory(e.target.checked)}
            className="h-5 w-5 rounded border-border accent-[var(--portal-primary)]"
          />
          <div>
            <span className="text-sm font-bold text-foreground">Different splits per category</span>
            <p className="text-sm text-muted-foreground mt-0.5">
              e.g. Medical 50/50, Education 80/20, Sports 60/40
            </p>
          </div>
        </label>

        {perCategoryEnabled && (
          <div className="ml-1 space-y-3 p-4 rounded-xl border-2 border-[var(--portal-primary)]/20 bg-[var(--portal-primary)]/5">
            <p className="text-sm text-muted-foreground font-medium mb-1">
              Set Parent A&apos;s percentage for each category. Parent B gets the remainder.
            </p>
            {EXPENSE_CATEGORIES_BUILDER.map((cat) => {
              const val: number = (data.category_splits || {})[cat.key] ?? globalPct;
              return (
                <div key={cat.key} className="flex items-center gap-3">
                  <label htmlFor={`split-${cat.key}`} className="text-sm font-semibold text-foreground w-28 flex-shrink-0">{cat.label}</label>
                  <input
                    id={`split-${cat.key}`}
                    type="range"
                    aria-valuetext={`Parent A ${val}%, Parent B ${100 - val}%`}
                    min={0}
                    max={100}
                    step={5}
                    value={val}
                    onChange={(e) => handleCategorySplitChange(cat.key, parseInt(e.target.value))}
                    className="flex-1 accent-[var(--portal-primary)]"
                  />
                  <span className="text-sm font-mono font-bold text-foreground w-20 text-right">{val}/{100 - val}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div>
        <Label id="reimbursement_window_label" className="font-bold">How quickly should reimbursements happen?</Label>
        <RadioGroup
          aria-labelledby="reimbursement_window_label"
          value={data.reimbursement_window || '30_days'}
          onValueChange={(value) => onChange('reimbursement_window', value)}
          className="mt-3 space-y-3"
        >
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="14_days" id="14_days" />
            <Label htmlFor="14_days" className="font-medium cursor-pointer">Within 14 days</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="30_days" id="30_days" />
            <Label htmlFor="30_days" className="font-medium cursor-pointer">Within 30 days</Label>
          </div>
        </RadioGroup>
      </div>
    </div>
  );
}

function AcknowledgmentForm({ data, onChange }: { data: BuilderSectionData; onChange: FieldChangeHandler }) {
  return (
    <div className="space-y-6">
      <div className="p-5 rounded-xl border-2 border-[var(--portal-primary)]/20 bg-cg-sage-subtle">
        <h3 className="font-bold text-foreground mb-2" style={{ fontFamily: 'var(--font-serif)' }}>Review your agreement</h3>
        <p className="text-sm text-muted-foreground font-medium">
          Please review all sections. Once both parents acknowledge, this agreement becomes active.
        </p>
      </div>

      <div>
        <h3 className="text-sm font-bold text-foreground">How will you resolve disagreements?</h3>
        <ol className="mt-3 space-y-3">
          <li className="p-4 rounded-xl border border-border bg-card">
            <div className="font-bold text-sm text-foreground">Step 1: Talk it through</div>
            <div className="text-sm text-muted-foreground font-medium mt-1">Try to work it out through CommonGround messaging</div>
          </li>
          <li className="p-4 rounded-xl border border-border bg-card">
            <div className="font-bold text-sm text-foreground">Step 2: Mediation</div>
            <div className="text-sm text-muted-foreground font-medium mt-1">Use a neutral third party if needed</div>
          </li>
          <li className="p-4 rounded-xl border border-border bg-card">
            <div className="font-bold text-sm text-foreground">Step 3: Court</div>
            <div className="text-sm text-muted-foreground font-medium mt-1">Court as last resort</div>
          </li>
        </ol>
      </div>

      <div>
        <Label id="escalation_timeframe_label" className="font-bold">How long to try each step before escalating?</Label>
        <RadioGroup
          aria-labelledby="escalation_timeframe_label"
          value={data.escalation_timeframe || '14_days'}
          onValueChange={(value) => onChange('escalation_timeframe', value)}
          className="mt-3 space-y-3"
        >
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="7_days" id="7_days" />
            <Label htmlFor="7_days" className="font-medium cursor-pointer">7 days</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="14_days" id="escalation_14_days" />
            <Label htmlFor="escalation_14_days" className="font-medium cursor-pointer">14 days</Label>
          </div>
          <div className="flex items-center space-x-3 p-3 rounded-xl border-2 border-border hover:border-[var(--portal-primary)]/30 transition-colors">
            <RadioGroupItem value="30_days" id="escalation_30_days" />
            <Label htmlFor="escalation_30_days" className="font-medium cursor-pointer">30 days</Label>
          </div>
        </RadioGroup>
      </div>

      <div className="border-t-2 border-border pt-6">
        <div className="flex items-start gap-4 p-4 rounded-xl border-2 border-cg-sage-subtle bg-cg-sage-subtle">
          <input
            type="checkbox"
            id="acknowledgment"
            checked={data.parent_a_acknowledgment ?? false}
            onChange={(e) => onChange('parent_a_acknowledgment', e.target.checked)}
            className="mt-1 h-5 w-5 rounded-lg border-2 border-border text-[var(--portal-primary)] focus:ring-[var(--portal-primary)]"
          />
          <Label htmlFor="acknowledgment" className="font-medium text-sm cursor-pointer">
            I have reviewed this SharedCare Agreement and acknowledge its contents.
            I understand this is a starting point that both parents must accept,
            and that it can be modified by mutual written consent.
          </Label>
        </div>
      </div>
    </div>
  );
}

export default function BuilderV2Page() {
  return (
    <ProtectedRoute>
      <BuilderV2Content />
    </ProtectedRoute>
  );
}
