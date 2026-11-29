'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { agreementsAPI, Agreement, AgreementSection } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Check, ChevronRight } from 'lucide-react';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';

// Import section components
import { IntroSection } from '@/components/agreements/sections/intro';
import { ParentInfoSection } from '@/components/agreements/sections/parent-info';
import { OtherParentInfoSection } from '@/components/agreements/sections/other-parent-info';
import { ChildrenInfoSection } from '@/components/agreements/sections/children-info';
import { LegalCustodySection } from '@/components/agreements/sections/legal-custody';
import { PhysicalCustodySection } from '@/components/agreements/sections/physical-custody';
import { ParentingScheduleSection } from '@/components/agreements/sections/parenting-schedule';
import { HolidayScheduleSection } from '@/components/agreements/sections/holiday-schedule';
import { ExchangeLogisticsSection } from '@/components/agreements/sections/exchange-logistics';
import { TransportationSection } from '@/components/agreements/sections/transportation';
import { ChildSupportSection } from '@/components/agreements/sections/child-support';
import { MedicalHealthcareSection } from '@/components/agreements/sections/medical-healthcare';
import { EducationSection } from '@/components/agreements/sections/education';
import { ParentCommunicationSection } from '@/components/agreements/sections/parent-communication';
import { ChildCommunicationSection } from '@/components/agreements/sections/child-communication';
import { TravelSection } from '@/components/agreements/sections/travel';
import { RelocationSection } from '@/components/agreements/sections/relocation';
import { DisputeResolutionSection } from '@/components/agreements/sections/dispute-resolution';
import { OtherProvisionsSection } from '@/components/agreements/sections/other-provisions';
import { ReviewSection } from '@/components/agreements/sections/review';
import type { SectionData, SectionProps } from '@/components/agreements/sections/_section-template';

// Define section types
type SectionKey =
  | 'intro'
  | 'parent_info'
  | 'other_parent_info'
  | 'children_info'
  | 'legal_custody'
  | 'physical_custody'
  | 'parenting_schedule'
  | 'holiday_schedule'
  | 'exchange_logistics'
  | 'transportation'
  | 'child_support'
  | 'medical_healthcare'
  | 'education'
  | 'parent_communication'
  | 'child_communication'
  | 'travel'
  | 'relocation'
  | 'dispute_resolution'
  | 'other_provisions'
  | 'review';

interface SectionConfig {
  key: SectionKey;
  title: string;
  number: number;
  component: React.ComponentType<SectionProps>;
}

const SECTIONS: SectionConfig[] = [
  { key: 'intro', title: 'Welcome', number: 0, component: IntroSection },
  { key: 'parent_info', title: 'Your information', number: 1, component: ParentInfoSection },
  { key: 'other_parent_info', title: "The other parent's information", number: 2, component: OtherParentInfoSection },
  { key: 'children_info', title: 'Children', number: 3, component: ChildrenInfoSection },
  { key: 'legal_custody', title: 'Legal custody', number: 4, component: LegalCustodySection },
  { key: 'physical_custody', title: 'Physical custody', number: 5, component: PhysicalCustodySection },
  { key: 'parenting_schedule', title: 'Parenting schedule', number: 6, component: ParentingScheduleSection },
  { key: 'holiday_schedule', title: 'Holiday schedule', number: 7, component: HolidayScheduleSection },
  { key: 'exchange_logistics', title: 'Handoff logistics', number: 8, component: ExchangeLogisticsSection },
  { key: 'transportation', title: 'Transportation', number: 9, component: TransportationSection },
  { key: 'child_support', title: 'Child support', number: 10, component: ChildSupportSection },
  { key: 'medical_healthcare', title: 'Medical and healthcare', number: 11, component: MedicalHealthcareSection },
  { key: 'education', title: 'Education', number: 12, component: EducationSection },
  { key: 'parent_communication', title: 'Parent communication', number: 13, component: ParentCommunicationSection },
  { key: 'child_communication', title: 'Child communication', number: 14, component: ChildCommunicationSection },
  { key: 'travel', title: 'Travel', number: 15, component: TravelSection },
  { key: 'relocation', title: 'Relocation', number: 16, component: RelocationSection },
  { key: 'dispute_resolution', title: 'Dispute resolution', number: 17, component: DisputeResolutionSection },
  { key: 'other_provisions', title: 'Other provisions', number: 18, component: OtherProvisionsSection },
  { key: 'review', title: 'Review and finish', number: 19, component: ReviewSection },
];

type BackendMapping = { type: string; number: string; title: string };

// Map frontend wizard sections to backend template section types.
// An array because some wizard sections update more than one backend section.
const SECTION_MAPPINGS: Record<SectionKey, BackendMapping[]> = {
  'intro': [], // No backend equivalent - skip
  'parent_info': [{ type: 'basic_info', number: '1', title: 'Basic Information' }],
  'other_parent_info': [{ type: 'basic_info', number: '1', title: 'Basic Information' }],
  'children_info': [{ type: 'basic_info', number: '1', title: 'Basic Information' }],
  'legal_custody': [{ type: 'custody', number: '2', title: 'Legal Custody' }],
  'physical_custody': [{ type: 'custody', number: '3', title: 'Physical Custody' }],
  'parenting_schedule': [{ type: 'schedule', number: '4', title: 'Parenting Time Schedule' }],
  'holiday_schedule': [{ type: 'schedule', number: '5', title: 'Holiday Schedule' }],
  'exchange_logistics': [{ type: 'logistics', number: '8', title: 'Transportation' }],
  'transportation': [{ type: 'logistics', number: '8', title: 'Transportation' }],
  // Child support wizard section covers BOTH backend financial sections
  'child_support': [
    { type: 'financial', number: '14', title: 'Child Support' },
    { type: 'financial', number: '15', title: 'Expense Sharing' }
  ],
  'medical_healthcare': [{ type: 'decision_making', number: '11', title: 'Healthcare Decisions' }],
  'education': [{ type: 'decision_making', number: '10', title: 'Education Decisions' }],
  'parent_communication': [{ type: 'communication', number: '16', title: 'Communication Guidelines' }],
  'child_communication': [{ type: 'communication', number: '16', title: 'Communication Guidelines' }],
  'travel': [{ type: 'schedule', number: '6', title: 'Vacation Time' }],
  'relocation': [{ type: 'legal', number: '18', title: 'Modification Process' }],
  'dispute_resolution': [{ type: 'legal', number: '17', title: 'Dispute Resolution' }],
  'other_provisions': [{ type: 'decision_making', number: '9', title: 'Decision-Making Authority' }],
  'review': [], // No backend equivalent - skip
};

const getSectionMappings = (wizardKey: SectionKey): BackendMapping[] => SECTION_MAPPINGS[wizardKey] || [];

// All wizard keys that map to a given backend section
const getWizardKeysForBackendSection = (sectionType: string, sectionNumber: string): SectionKey[] =>
  (Object.entries(SECTION_MAPPINGS) as [SectionKey, BackendMapping[]][])
    .filter(([, mappings]) =>
      mappings.some((mapping) => mapping.type === sectionType && mapping.number === sectionNumber)
    )
    .map(([key]) => key);

// Load existing section data: map backend template sections to wizard sections
function buildSectionDataMap(sections: AgreementSection[]): Record<string, SectionData> {
  const dataMap: Record<string, SectionData> = {};

  sections.forEach((section) => {
    // Parse structured_data if it exists, otherwise try to parse content
    let sectionContent: SectionData | undefined = section.structured_data;
    if (!sectionContent && section.content) {
      try {
        sectionContent = JSON.parse(section.content);
      } catch {
        sectionContent = { content: section.content };
      }
    }

    // For each wizard key that maps to this backend section, extract its specific data
    getWizardKeysForBackendSection(section.section_type, section.section_number).forEach((key) => {
      // Merged sections (parent_info, other_parent_info, children_info all in basic_info)
      // store data under the wizard key; others use the entire section content.
      if (sectionContent && typeof sectionContent === 'object' && key in sectionContent) {
        dataMap[key] = sectionContent[key] as SectionData;
      } else {
        dataMap[key] = sectionContent ?? {};
      }
    });
  });

  return dataMap;
}

function AgreementBuilderContent() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const agreementId = params.id as string;

  // Get initial section from URL query parameter (for editing specific sections)
  const initialSection = searchParams.get('section');
  const initialSectionIndex = initialSection ? parseInt(initialSection, 10) : 0;

  const [agreement, setAgreement] = useState<Agreement | null>(null);
  const [sections, setSections] = useState<AgreementSection[]>([]);
  const [currentSectionIndex, setCurrentSectionIndex] = useState(
    initialSectionIndex >= 0 && initialSectionIndex < SECTIONS.length ? initialSectionIndex : 0
  );
  const [sectionData, setSectionData] = useState<Record<string, SectionData>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Update current section if URL parameter changes (adjusted during render, not in an effect)
  const [syncedSection, setSyncedSection] = useState(initialSection);
  if (initialSection !== syncedSection) {
    setSyncedSection(initialSection);
    if (initialSection) {
      const idx = parseInt(initialSection, 10);
      if (idx >= 0 && idx < SECTIONS.length) {
        setCurrentSectionIndex(idx);
      }
    }
  }

  useEffect(() => {
    let cancelled = false;
    agreementsAPI
      .get(agreementId)
      .then((data) => {
        if (cancelled) return;
        setError(null);
        setAgreement(data.agreement);
        setSections(data.sections);
        setSectionData(buildSectionDataMap(data.sections));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.error('Failed to load agreement:', err);
        setError("We couldn't load this agreement. Check your connection and try again.");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [agreementId]);

  const handleSaveSection = async (data: SectionData) => {
    try {
      setError(null);

      const currentSection = SECTIONS[currentSectionIndex];
      const sectionKey = currentSection.key;

      // Get backend mappings for this wizard section (can be multiple)
      const backendMappings = getSectionMappings(sectionKey);

      // Skip sections that don't map to backend (intro, review)
      if (backendMappings.length === 0) {
        // Just store locally for UI purposes
        setSectionData((prev) => ({
          ...prev,
          [sectionKey]: data,
        }));
        return;
      }

      // Update all backend sections that this wizard section maps to
      for (const backendMapping of backendMappings) {
        // Find the backend template section that matches this mapping
        const existingSection = sections.find((s) =>
          s.section_type === backendMapping.type &&
          s.section_number === backendMapping.number
        );

        if (existingSection) {
          // For sections that map to the same backend section (like basic_info),
          // we need to merge the data instead of overwriting
          const mergedData: SectionData = { ...(existingSection.structured_data || {}) };

          // Store this wizard section's data under its own key
          mergedData[sectionKey] = data;

          // Update existing template section with merged data
          const updatedSection = await agreementsAPI.updateSection(agreementId, existingSection.id, {
            section_number: backendMapping.number,
            section_title: backendMapping.title,
            content: JSON.stringify(mergedData),
            structured_data: mergedData,
          });

          // Update sections array
          setSections((prev) =>
            prev.map((s) => (s.id === updatedSection.id ? updatedSection : s))
          );
        } else {
          // If template section doesn't exist, create it
          // This shouldn't happen if create_agreement() was called properly
          console.warn(`Template section not found: ${backendMapping.type} #${backendMapping.number}`);

          // Store data under wizard section key
          const sectionData = { [sectionKey]: data };

          const newSection = await agreementsAPI.createSection(
            agreementId,
            backendMapping.type,
            sectionData
          );
          setSections((prev) => [...prev, newSection]);
        }
      }

      // Update local state with wizard key for UI
      setSectionData((prev) => ({
        ...prev,
        [sectionKey]: data,
      }));
    } catch (err: unknown) {
      console.error('Failed to save section:', err);
      setError("We couldn't save this section. Check your connection and try again.");
      throw err;
    }
  };

  const handleNext = () => {
    if (currentSectionIndex < SECTIONS.length - 1) {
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
    return Math.round((currentSectionIndex / SECTIONS.length) * 100);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background">
        <Navigation />
        <div className="flex items-center justify-center h-[calc(100vh-4rem)]">
          <div className="text-center">
            <div aria-hidden="true" className="animate-spin rounded-full h-12 w-12 border-b-2 border-cg-sage mx-auto mb-4"></div>
            <p role="status" className="text-muted-foreground">Loading the Agreement Builder…</p>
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
          <Card className="max-w-md">
            <CardHeader>
              <CardTitle className="text-destructive">Agreement not loaded</CardTitle>
            </CardHeader>
            <CardContent>
              <p role="alert" className="text-foreground mb-4">{error}</p>
              <Button onClick={() => router.push('/agreements')}>
                Back to agreements
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  const currentSection = SECTIONS[currentSectionIndex];
  const SectionComponent = currentSection.component;

  return (
    <div className="min-h-screen bg-background">
      {/* Main Navigation */}
      <Navigation />

      {/* Builder Header */}
      <header className="bg-card border-b sticky top-16 z-10">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center gap-4 min-h-16 py-2">
            <div>
              <h1 className="text-xl font-bold text-foreground">Agreement Builder</h1>
              <p className="text-sm text-muted-foreground">{agreement?.title}</p>
            </div>
            <Button
              variant="outline"
              onClick={() => router.push(`/agreements/${agreementId}`)}
            >
              Back to agreement
            </Button>
          </div>
        </div>
      </header>

      {/* Progress Bar */}
      <div className="bg-card border-b">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-medium text-foreground">
              Section {currentSection.number + 1} of {SECTIONS.length}
            </span>
            <span className="text-sm text-muted-foreground">
              {getProgressPercentage()}% complete
            </span>
          </div>
          <div
            className="w-full bg-secondary rounded-full h-2"
            role="progressbar"
            aria-label="Agreement progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={getProgressPercentage()}
          >
            <div
              className="bg-cg-sage h-2 rounded-full transition-all duration-300"
              style={{ width: `${getProgressPercentage()}%` }}
            />
          </div>
        </div>
      </div>

      {/* Section Navigation Breadcrumb */}
      <div className="bg-card border-b">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-3">
          <nav aria-label="Agreement sections">
            <ol className="flex items-center gap-2 text-sm overflow-x-auto">
              {SECTIONS.map((section, index) => (
                <li key={section.key} className="flex items-center gap-2 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => setCurrentSectionIndex(index)}
                    aria-current={index === currentSectionIndex ? 'step' : undefined}
                    className={`inline-flex items-center gap-1 min-h-11 px-2 py-1 rounded transition-colors disabled:opacity-60 ${
                      index === currentSectionIndex
                        ? 'bg-cg-sage-subtle text-cg-sage font-medium'
                        : index < currentSectionIndex
                        ? 'text-cg-sage hover:bg-cg-sage-subtle'
                        : 'text-muted-foreground'
                    }`}
                    disabled={index > currentSectionIndex + 1}
                  >
                    {section.number > 0 ? `${section.number}.` : ''} {section.title}
                    {index < currentSectionIndex && (
                      <>
                        <Check className="w-4 h-4" aria-hidden="true" />
                        <span className="sr-only">(completed)</span>
                      </>
                    )}
                  </button>
                  {index < SECTIONS.length - 1 && (
                    <ChevronRight className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                  )}
                </li>
              ))}
            </ol>
          </nav>
        </div>
      </div>

      {/* Main Content */}
      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {error && (
          <div role="alert" className="mb-6 p-4 bg-destructive/10 border border-destructive/20 rounded-lg">
            <p className="text-sm text-destructive">{error}</p>
          </div>
        )}

        <SectionComponent
          data={sectionData[currentSection.key] || {}}
          onSave={handleSaveSection}
          onNext={handleNext}
          onPrevious={handlePrevious}
          isFirst={currentSectionIndex === 0}
          isLast={currentSectionIndex === SECTIONS.length - 1}
        />
      </main>
    </div>
  );
}

export default function AgreementBuilderPage() {
  return (
    <ProtectedRoute>
      <AgreementBuilderContent />
    </ProtectedRoute>
  );
}
