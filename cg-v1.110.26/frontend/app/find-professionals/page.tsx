'use client';

import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { familyFilesAPI, FirmDirectoryEntry, FirmPublicProfile, FamilyFile } from '@/lib/api';
import { ProfessionalCard } from '@/components/directory/ProfessionalCard';
import { ProtectedRoute } from '@/components/protected-route';
import { Navigation } from '@/components/navigation';
import { PageContainer } from '@/components/layout';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { AlertCircle, Building2, CheckCircle, ChevronRight, RefreshCw, Search, Send, UserPlus } from 'lucide-react';

const US_STATES = [
  { value: '', label: 'All states' },
  { value: 'AL', label: 'Alabama' },
  { value: 'AK', label: 'Alaska' },
  { value: 'AZ', label: 'Arizona' },
  { value: 'AR', label: 'Arkansas' },
  { value: 'CA', label: 'California' },
  { value: 'CO', label: 'Colorado' },
  { value: 'CT', label: 'Connecticut' },
  { value: 'DE', label: 'Delaware' },
  { value: 'FL', label: 'Florida' },
  { value: 'GA', label: 'Georgia' },
  { value: 'HI', label: 'Hawaii' },
  { value: 'ID', label: 'Idaho' },
  { value: 'IL', label: 'Illinois' },
  { value: 'IN', label: 'Indiana' },
  { value: 'IA', label: 'Iowa' },
  { value: 'KS', label: 'Kansas' },
  { value: 'KY', label: 'Kentucky' },
  { value: 'LA', label: 'Louisiana' },
  { value: 'ME', label: 'Maine' },
  { value: 'MD', label: 'Maryland' },
  { value: 'MA', label: 'Massachusetts' },
  { value: 'MI', label: 'Michigan' },
  { value: 'MN', label: 'Minnesota' },
  { value: 'MS', label: 'Mississippi' },
  { value: 'MO', label: 'Missouri' },
  { value: 'MT', label: 'Montana' },
  { value: 'NE', label: 'Nebraska' },
  { value: 'NV', label: 'Nevada' },
  { value: 'NH', label: 'New Hampshire' },
  { value: 'NJ', label: 'New Jersey' },
  { value: 'NM', label: 'New Mexico' },
  { value: 'NY', label: 'New York' },
  { value: 'NC', label: 'North Carolina' },
  { value: 'ND', label: 'North Dakota' },
  { value: 'OH', label: 'Ohio' },
  { value: 'OK', label: 'Oklahoma' },
  { value: 'OR', label: 'Oregon' },
  { value: 'PA', label: 'Pennsylvania' },
  { value: 'RI', label: 'Rhode Island' },
  { value: 'SC', label: 'South Carolina' },
  { value: 'SD', label: 'South Dakota' },
  { value: 'TN', label: 'Tennessee' },
  { value: 'TX', label: 'Texas' },
  { value: 'UT', label: 'Utah' },
  { value: 'VT', label: 'Vermont' },
  { value: 'VA', label: 'Virginia' },
  { value: 'WA', label: 'Washington' },
  { value: 'WV', label: 'West Virginia' },
  { value: 'WI', label: 'Wisconsin' },
  { value: 'WY', label: 'Wyoming' },
];

const FIRM_TYPES = [
  { value: '', label: 'All types' },
  { value: 'law_firm', label: 'Law firm' },
  { value: 'mediation_practice', label: 'Mediation practice' },
  { value: 'court_services', label: 'Court services' },
  { value: 'solo_practice', label: 'Solo practice' },
];

/** Radix Select can't use '' as an item value, so "All" is stored as '' and shown as 'all'. */
const ALL = 'all';

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

function FindProfessionalsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const familyFileIdFromUrl = searchParams.get('familyFileId');

  const [firms, setFirms] = useState<FirmDirectoryEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Search filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedState, setSelectedState] = useState('');
  const [selectedType, setSelectedType] = useState('');

  // Firm invite modal
  const [selectedFirm, setSelectedFirm] = useState<FirmPublicProfile | null>(null);
  const [isInviting, setIsInviting] = useState(false);
  const [inviteSuccess, setInviteSuccess] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);

  // Track existing professionals on the family file
  const [hasExistingFirm, setHasExistingFirm] = useState(false);

  // Family file selection (when not provided in URL)
  const [familyFiles, setFamilyFiles] = useState<FamilyFile[]>([]);
  const [selectedFamilyFileId, setSelectedFamilyFileId] = useState<string | null>(familyFileIdFromUrl);
  const [isLoadingFamilyFiles, setIsLoadingFamilyFiles] = useState(false);

  // Derived familyFileId - prefer URL param, then selected
  const familyFileId = familyFileIdFromUrl || selectedFamilyFileId;

  // Load user's family files on mount if no familyFileId in URL
  useEffect(() => {
    const loadFamilyFiles = async () => {
      if (familyFileIdFromUrl) {
        setSelectedFamilyFileId(familyFileIdFromUrl);
        return;
      }

      try {
        setIsLoadingFamilyFiles(true);
        const response = await familyFilesAPI.list();
        const files = response.items || [];
        setFamilyFiles(files);

        if (files.length === 1) {
          setSelectedFamilyFileId(files[0].id);
          router.replace(`/find-professionals?familyFileId=${files[0].id}`);
        }
      } catch (err) {
        console.error('Failed to load family files:', err);
      } finally {
        setIsLoadingFamilyFiles(false);
      }
    };

    loadFamilyFiles();
  }, [familyFileIdFromUrl, router]);

  const loadExistingProfessionals = async () => {
    if (!familyFileId) return;
    try {
      const response = await familyFilesAPI.getProfessionalAccess(familyFileId);
      setHasExistingFirm((response.professionals || []).length > 0);
    } catch (err) {
      console.error('Failed to load existing professionals:', err);
    }
  };

  const searchFirms = async () => {
    try {
      setIsLoading(true);
      setError(null);
      const result = await familyFilesAPI.searchFirmDirectory({
        query: searchQuery || undefined,
        state: selectedState || undefined,
        firm_type: selectedType || undefined,
      });
      setFirms(result.items || []);
    } catch (err: unknown) {
      console.error('Failed to search firms:', err);
      setError("We couldn't load the directory. Check your connection and try again.");
    } finally {
      setIsLoading(false);
      setHasLoadedOnce(true);
    }
  };

  // Re-run the search (with the current filters) when the family file changes.
  useEffect(() => {
    const run = async () => {
      await Promise.all([searchFirms(), familyFileId ? loadExistingProfessionals() : Promise.resolve()]);
    };
    run();
    // Filters are applied on submit, not on every keystroke, so they are
    // intentionally not dependencies here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [familyFileId]);

  const handleFamilyFileChange = (fileId: string) => {
    setSelectedFamilyFileId(fileId);
    router.replace(`/find-professionals?familyFileId=${fileId}`);
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    searchFirms();
  };

  const handleInviteClick = (firm: FirmDirectoryEntry) => {
    // Cast to FirmPublicProfile for state compatibility (simplified context)
    setSelectedFirm(firm as unknown as FirmPublicProfile);
    setInviteError(null);
    setInviteSuccess(null);
  };

  const handleViewProfile = (firm: FirmDirectoryEntry) => {
    const url = `/directory/${firm.slug}${familyFileId ? `?familyFileId=${familyFileId}` : ''}`;
    router.push(url);
  };

  const handleInviteFirm = async () => {
    if (!familyFileId || !selectedFirm) {
      setInviteError('Choose a family file first, then send the invitation.');
      return;
    }

    try {
      setIsInviting(true);
      setInviteError(null);
      await familyFilesAPI.inviteProfessional(familyFileId, {
        firm_id: selectedFirm.id,
      });
      setInviteSuccess(`${selectedFirm.name} will receive an email with your invitation.`);
      setTimeout(() => {
        setSelectedFirm(null);
        router.push(`/family-files/${familyFileId}`);
      }, 1500);
    } catch (err: unknown) {
      console.error('Failed to invite firm:', err);
      setInviteError(errorMessage(err, "We couldn't send the invitation. Check your connection and try again."));
    } finally {
      setIsInviting(false);
    }
  };

  if (isLoading && !hasLoadedOnce) {
    return (
      <div className="flex flex-col items-center justify-center py-20" role="status" aria-live="polite">
        <div className="w-14 h-14 border-3 border-[var(--portal-primary)]/20 border-t-[var(--portal-primary)] rounded-full animate-spin" aria-hidden="true" />
        <p className="mt-4 text-muted-foreground font-medium">Loading the professional directory…</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start gap-4">
        <button
          type="button"
          aria-label="Go back"
          onClick={() => router.back()}
          className="w-11 h-11 rounded-lg hover:bg-muted flex items-center justify-center transition-colors mt-1"
        >
          <ChevronRight className="h-5 w-5 text-muted-foreground rotate-180" aria-hidden="true" />
        </button>
        <div>
          <h1 className="text-3xl font-bold font-serif text-foreground flex items-center gap-3">
            <Building2 className="h-6 w-6 text-cg-sage-dark" aria-hidden="true" />
            Find professionals
          </h1>
          <p className="text-muted-foreground font-medium mt-1">
            Search for attorneys, mediators and other family law professionals.
          </p>
        </div>
      </div>

      {/* Search Filters */}
      <div className="bg-card border border-border rounded-2xl p-6">
        <form onSubmit={handleSearch} className="space-y-4" role="search" aria-label="Search the professional directory">
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="sm:col-span-2 space-y-1.5">
              <Label htmlFor="search">Firm name</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <Input
                  id="search"
                  placeholder="Search by firm name"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10 focus-visible:ring-cg-sage"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="filter-state">State</Label>
              <Select
                value={selectedState || ALL}
                onValueChange={(v) => setSelectedState(v === ALL ? '' : v)}
              >
                <SelectTrigger id="filter-state" className="focus:ring-cg-sage">
                  <SelectValue placeholder="State" />
                </SelectTrigger>
                <SelectContent>
                  {US_STATES.map((state) => (
                    <SelectItem key={state.value} value={state.value || ALL}>
                      {state.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="filter-type">Firm type</Label>
              <Select
                value={selectedType || ALL}
                onValueChange={(v) => setSelectedType(v === ALL ? '' : v)}
              >
                <SelectTrigger id="filter-type" className="focus:ring-cg-sage">
                  <SelectValue placeholder="Type" />
                </SelectTrigger>
                <SelectContent>
                  {FIRM_TYPES.map((type) => (
                    <SelectItem key={type.value} value={type.value || ALL}>
                      {type.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="submit" disabled={isLoading} className="gap-2">
              <Search className="h-4 w-4" aria-hidden="true" />
              {isLoading ? 'Searching…' : 'Search firms'}
            </Button>
          </div>
        </form>
      </div>

      {/* Results */}
      <div aria-live="polite" aria-busy={isLoading}>
        {error ? (
          <div className="bg-card border border-cg-error-subtle rounded-2xl p-6" role="alert">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <AlertCircle className="h-5 w-5 text-cg-error shrink-0" aria-hidden="true" />
              <p className="text-cg-error-dark font-semibold flex-1">{error}</p>
              <Button variant="outline" onClick={() => searchFirms()} className="gap-2">
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Try again
              </Button>
            </div>
          </div>
        ) : firms.length === 0 ? (
          <div className="bg-card border border-border rounded-2xl p-12 text-center">
            <Building2 className="h-10 w-10 mx-auto mb-6 text-cg-sage-dark" aria-hidden="true" />
            <h2 className="text-xl font-bold font-serif text-foreground mb-2">No firms found</h2>
            <p className="text-muted-foreground font-medium">
              No listed firms match these filters. Choose another state or firm type, or clear the firm name, then search again.
            </p>
          </div>
        ) : (
          <>
            <p className="sr-only">{firms.length} {firms.length === 1 ? 'firm' : 'firms'} found</p>
            <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {firms.map((firm) => (
                <li key={firm.id} className="h-full">
                  <ProfessionalCard
                    firm={firm}
                    onViewProfile={handleViewProfile}
                    onInvite={familyFileId ? handleInviteClick : undefined}
                  />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {/* Invite confirmation dialog */}
      <Dialog open={!!selectedFirm} onOpenChange={(open) => { if (!open) setSelectedFirm(null); }}>
        <DialogContent className="sm:max-w-md p-0 overflow-hidden">
          {selectedFirm && (
            <>
              {/* Header */}
              <div className="bg-cg-sage-subtle border-b border-border p-6 pr-12">
                <DialogTitle className="text-xl font-bold font-serif text-foreground flex items-center gap-2">
                  <UserPlus className="w-5 h-5 text-cg-sage" aria-hidden="true" />
                  Invite {selectedFirm.name}?
                </DialogTitle>
                <DialogDescription className="mt-1 text-muted-foreground">
                  The firm will get an email asking it to join your Family File.
                </DialogDescription>
              </div>

              <div className="p-6 space-y-6">
                <div className="bg-muted border border-border rounded-xl p-4">
                  <div className="flex items-center gap-3">
                    {selectedFirm.logo_url ? (
                      // eslint-disable-next-line @next/next/no-img-element -- external firm logo of unknown host; next/image would need a remotePatterns entry
                      <img src={selectedFirm.logo_url} alt={`${selectedFirm.name} logo`} className="w-10 h-10 rounded-lg object-contain bg-card p-1 border" />
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-[var(--portal-primary)] flex items-center justify-center text-white font-bold" aria-hidden="true">
                        {selectedFirm.name.charAt(0)}
                      </div>
                    )}
                    <div>
                      <p className="font-bold text-foreground">{selectedFirm.name}</p>
                      {(selectedFirm.city || selectedFirm.state) && (
                        <p className="text-sm text-muted-foreground">
                          {[selectedFirm.city, selectedFirm.state].filter(Boolean).join(', ')}
                        </p>
                      )}
                    </div>
                  </div>

                  {familyFileId && hasExistingFirm && (
                    <div className="mt-3 flex items-start gap-3 p-3 bg-cg-amber-subtle border border-cg-amber-subtle rounded-lg text-sm text-cg-amber-dark">
                      <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                      <p>
                        <strong>Note:</strong> A professional already has access to this Family File. They keep access unless you remove them in settings.
                      </p>
                    </div>
                  )}
                </div>

                {/* Invite Feedback */}
                {inviteError && (
                  <div className="bg-cg-error-subtle border border-cg-error-subtle rounded-2xl p-4" role="alert">
                    <div className="flex items-start gap-3">
                      <AlertCircle className="h-5 w-5 text-cg-error shrink-0 mt-0.5" aria-hidden="true" />
                      <div>
                        <p className="font-bold text-cg-error-deep text-sm">Invitation not sent</p>
                        <p className="text-sm text-cg-error-dark">{inviteError}</p>
                      </div>
                    </div>
                  </div>
                )}
                {inviteSuccess && (
                  <div className="bg-cg-sage-subtle border border-cg-sage-subtle rounded-2xl p-4" role="status">
                    <div className="flex items-start gap-3">
                      <CheckCircle className="h-5 w-5 text-cg-sage-dark shrink-0 mt-0.5" aria-hidden="true" />
                      <div>
                        <p className="font-bold text-foreground text-sm">Invitation sent</p>
                        <p className="text-sm text-cg-sage-dark">{inviteSuccess}</p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Family File Selection - show when no familyFileId but user has family files */}
                {!familyFileId && familyFiles.length > 1 && (
                  <div className="bg-card border border-border rounded-2xl p-4">
                    <h3 className="text-sm font-bold text-foreground mb-2">Choose a Family File</h3>
                    <ul className="space-y-2 max-h-40 overflow-y-auto">
                      {familyFiles.map((file) => (
                        <li key={file.id}>
                          <button
                            type="button"
                            onClick={() => handleFamilyFileChange(file.id)}
                            className="w-full min-h-11 flex items-center justify-between p-3 rounded-lg border border-border hover:border-[var(--portal-primary)] hover:bg-muted transition-colors text-left"
                          >
                            <div>
                              <div className="font-medium text-foreground text-sm">{file.title || 'Family File'}</div>
                              <div className="text-sm text-muted-foreground">
                                {file.family_file_number}
                              </div>
                            </div>
                            <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* No Family File Warning - show when user has no family files */}
                {!familyFileId && familyFiles.length === 0 && !isLoadingFamilyFiles && (
                  <div className="bg-cg-amber-subtle border border-cg-amber-subtle rounded-2xl p-4">
                    <div className="flex items-start gap-3">
                      <AlertCircle className="h-5 w-5 text-cg-amber-dark shrink-0 mt-0.5" aria-hidden="true" />
                      <div>
                        <p className="font-bold text-foreground text-sm">A Family File is needed</p>
                        <p className="text-sm text-cg-amber-dark">
                          Create a Family File first, or open your Family File and choose &quot;Invite professional&quot;.
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Footer Actions */}
              <div className="border-t border-border bg-muted p-4">
                <div className="flex flex-col sm:flex-row gap-3 justify-end">
                  <Button
                    variant="outline"
                    onClick={() => setSelectedFirm(null)}
                    className="order-2 sm:order-1"
                  >
                    Cancel
                  </Button>
                  {familyFileId && (
                    <Button
                      onClick={handleInviteFirm}
                      disabled={isInviting || !!inviteSuccess}
                      className="gap-2 order-1 sm:order-2"
                    >
                      {isInviting ? (
                        <>
                          <div className="animate-spin rounded-full h-3 w-3 border-2 border-white/30 border-t-white" aria-hidden="true" />
                          Sending invitation…
                        </>
                      ) : inviteSuccess ? (
                        <>
                          <CheckCircle className="h-4 w-4" aria-hidden="true" />
                          Invitation sent
                        </>
                      ) : (
                        <>
                          <Send className="h-4 w-4" aria-hidden="true" />
                          Send invitation
                        </>
                      )}
                    </Button>
                  )}
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function FindProfessionalsPage() {
  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-background pb-20 lg:pb-0">
        <Navigation />
        <PageContainer background="transparent">
          <FindProfessionalsContent />
        </PageContainer>
      </div>
    </ProtectedRoute>
  );
}
