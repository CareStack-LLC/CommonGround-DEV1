"use client";

import React, { useState, useEffect, useId } from "react";
import {
  User,
  MapPin,
  Save,
  X,
  ShieldCheck,
  CheckCircle2,
  Building2,
  Video,
  Globe,
  Linkedin,
  Twitter,
  Instagram,
  Facebook,
  GraduationCap,
  Languages,
  Eye,
  Loader2,
  Camera,
  FileText,
  Tags,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  useProfessionalAuth,
  type ProfessionalEducationItem,
  type ProfessionalAwardItem,
} from "../layout";
import { MediaUpload } from "@/components/professional/media-upload";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

// ─── Types ────────────────────────────────────────────────────────────────────

type EducationItem = ProfessionalEducationItem;
type AwardItem = ProfessionalAwardItem;
type Profile = NonNullable<ReturnType<typeof useProfessionalAuth>["profile"]>;

interface ProfileFormData {
  license_number: string;
  license_state: string;
  bio: string;
  practice_areas: string[];
  phone: string;
  headline: string;
  headshot_url: string;
  video_url: string;
  languages: string[];
  years_experience: string;
  education: EducationItem[];
  awards: AwardItem[];
  consultation_fee: string;
  accepted_payment_methods: string[];
  service_location: string;
}

interface FirmFormData {
  description: string;
  practice_areas: string[];
  headline: string;
  logo_url: string;
  video_url: string;
  social_links: Record<string, string>;
  pricing_structure: Record<string, unknown>;
  safety_vetted: boolean;
  accepted_payment_methods: string[];
  payment_plans_available: boolean;
  works_with_nonprofits: boolean;
  service_location: string;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const PRACTICE_AREAS = [
  "divorce",
  "custody_and_visitation",
  "child_support",
  "spousal_support",
  "domestic_violence",
  "paternity",
  "guardianship",
  "adoption",
  "mediation",
  "collaborative_law",
];

// Stored values are sent to the API as-is; keep them unchanged.
const FIRM_PRACTICE_AREAS = [
  "Family Law",
  "Custody",
  "Divorce",
  "Mediation",
  "Child Support",
  "Adoption",
  "Domestic Violence",
  "Paternity",
  "Guardianship",
  "Property Division",
  "Spousal Support",
];

function sentenceCase(value: string): string {
  const lower = value.replace(/_/g, " ").toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function practiceAreaLabel(area: string): string {
  if (area === "custody_and_visitation") return "Custody and parenting time";
  return sentenceCase(area);
}

function profileToForm(profile: Profile | null): ProfileFormData {
  return {
    license_number: profile?.license_number || "",
    license_state: profile?.license_state || "",
    bio: profile?.bio || "",
    practice_areas: profile?.practice_areas || [],
    phone: profile?.professional_phone || "",
    headline: profile?.headline || "",
    headshot_url: profile?.headshot_url || "",
    video_url: profile?.video_url || "",
    languages: profile?.languages || [],
    years_experience: profile?.years_experience?.toString() || "",
    education: profile?.education || [],
    awards: profile?.awards || [],
    consultation_fee: profile?.consultation_fee || "",
    accepted_payment_methods: profile?.accepted_payment_methods || [],
    service_location: "",
  };
}

const PROFESSIONAL_TYPES: Record<string, { label: string }> = {
  attorney: { label: "Attorney" },
  paralegal: { label: "Paralegal" },
  mediator: { label: "Mediator" },
  parenting_coordinator: { label: "Parenting coordinator" },
  intake_coordinator: { label: "Intake coordinator" },
  practice_admin: { label: "Practice administrator" },
};

// ─── Helper Components ────────────────────────────────────────────────────────

function ListEditor({
  items,
  onAdd,
  onRemove,
  placeholder,
  label,
  addLabel,
}: {
  items: string[];
  onAdd: (item: string) => void;
  onRemove: (index: number) => void;
  placeholder: string;
  label: string;
  addLabel: string;
}) {
  const [inputValue, setInputValue] = useState("");
  const inputId = useId();
  return (
    <div className="space-y-2">
      <Label htmlFor={inputId} className="text-sm font-medium text-foreground">{label}</Label>
      <ul className="flex flex-wrap gap-1.5 mb-2">
        {items.map((item, index) => (
          <li
            key={index}
            className="inline-flex items-center gap-1 pl-3 rounded-full bg-background text-foreground text-sm font-medium border border-cg-sage/20"
          >
            {item}
            <button
              type="button"
              aria-label={`Remove ${item}`}
              onClick={() => onRemove(index)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:text-cg-error transition-colors"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Input
          id={inputId}
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          placeholder={placeholder}
          className="h-11 text-sm border-border focus:border-cg-sage focus:ring-cg-sage"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (inputValue.trim()) {
                onAdd(inputValue.trim());
                setInputValue("");
              }
            }
          }}
        />
        <Button
          type="button"
          variant="outline"
          className="px-4 text-sm"
          onClick={() => {
            if (inputValue.trim()) {
              onAdd(inputValue.trim());
              setInputValue("");
            }
          }}
        >
          {addLabel}
        </Button>
      </div>
    </div>
  );
}

function ComplexListEditor<T extends { [K in keyof T]: string }>({
  items,
  onAdd,
  onRemove,
  fields,
  label,
  addLabel,
}: {
  items: T[];
  onAdd: (item: T) => void;
  onRemove: (index: number) => void;
  fields: { key: keyof T & string; label: string; placeholder: string }[];
  label: string;
  addLabel: string;
  isEditing?: boolean;
}) {
  const [newValues, setNewValues] = useState<T>({} as T);
  const baseId = useId();
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium text-foreground">{label}</legend>
      <div className="space-y-2">
        {items.map((item, index) => (
          <div
            key={index}
            className="flex items-center justify-between p-3 bg-background/50 rounded-xl border border-border"
          >
            <div className="text-sm">
              {fields.map((f, i) => (
                <span key={String(f.key)}>
                  {i > 0 && " · "}
                  <span className={i === 0 ? "font-semibold text-foreground" : "text-muted-foreground"}>
                    {String(item[f.key])}
                  </span>
                </span>
              ))}
            </div>
            <button
              type="button"
              aria-label={`Remove ${String(item[fields[0].key])}`}
              onClick={() => onRemove(index)}
              className="inline-flex h-11 w-11 items-center justify-center text-muted-foreground hover:text-cg-error transition-colors"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ))}
        {items.length === 0 && (
          <p className="text-sm text-muted-foreground py-2">None added yet. Entries you add below appear here.</p>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 p-3 rounded-xl bg-muted/50 border border-border">
        {fields.map((f) => (
          <div key={String(f.key)} className="space-y-1">
            <label htmlFor={`${baseId}-${f.key}`} className="text-sm text-muted-foreground font-semibold">
              {f.label}
            </label>
            <Input
              id={`${baseId}-${f.key}`}
              value={newValues[f.key] || ""}
              onChange={(e) =>
                setNewValues((v) => ({ ...v, [f.key]: e.target.value }))
              }
              placeholder={f.placeholder}
              className="h-11 text-sm border-border focus:border-cg-sage"
            />
          </div>
        ))}
        <div className="flex items-end">
          <Button
            type="button"
            variant="outline"
            className="w-full text-sm"
            onClick={() => {
              if (Object.values(newValues).some((v) => v)) {
                onAdd(newValues);
                setNewValues({} as T);
              }
            }}
          >
            {addLabel}
          </Button>
        </div>
      </div>
    </fieldset>
  );
}

function SocialLinksEditor({
  links,
  onChange,
}: {
  links: Record<string, string>;
  onChange: (links: Record<string, string>) => void;
}) {
  const SOCIAL_NETWORKS = [
    { id: "linkedin", label: "LinkedIn", icon: Linkedin },
    { id: "twitter", label: "Twitter / X", icon: Twitter },
    { id: "instagram", label: "Instagram", icon: Instagram },
    { id: "facebook", label: "Facebook", icon: Facebook },
    { id: "website", label: "Website", icon: Globe },
  ];

  return (
    <div className="space-y-3">
      {SOCIAL_NETWORKS.map((sn) => (
        <div key={sn.id} className="space-y-1">
          <Label htmlFor={`social-${sn.id}`} className="text-sm font-medium text-foreground">
            {`${sn.label} URL`}
          </Label>
          <div className="relative">
            <sn.icon className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 z-10" aria-hidden="true" />
            <Input
              id={`social-${sn.id}`}
              type="url"
              value={links[sn.id] || ""}
              onChange={(e) => onChange({ ...links, [sn.id]: e.target.value })}
              placeholder="https://"
              className="pl-10 h-11 border-border focus:border-cg-sage focus:ring-cg-sage text-sm"
            />
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Live Directory Card Preview (mirrors ProfessionalCard.tsx) ──────────────

function DirectoryCardPreview({
  firmName,
  firmFormData,
}: {
  firmName: string;
  firmFormData: FirmFormData;
}) {
  return (
    <Card className="overflow-hidden bg-card rounded-2xl border border-border flex flex-col group">
      {/* Media Header — mirrors ProfessionalCard */}
      <div className="relative h-44 bg-muted overflow-hidden">
        {firmFormData.video_url ? (
          <div className="absolute inset-0">
            <video
              src={firmFormData.video_url}
              autoPlay
              loop
              muted
              playsInline
              className="absolute inset-0 w-full h-full object-cover"
              aria-label={`${firmName} introduction video preview`}
            />
            <div className="absolute bottom-3 right-3 z-20 w-10 h-10 rounded-full bg-cg-ink/70 flex items-center justify-center">
              <Video className="w-5 h-5 text-white" aria-hidden="true" />
            </div>
          </div>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center bg-muted p-6">
            {firmFormData.logo_url ? (
              <div className="relative w-full h-full flex items-center justify-center">
                <img
                  src={firmFormData.logo_url.startsWith("http") ? firmFormData.logo_url : `${API_BASE}${firmFormData.logo_url}`}
                  alt={firmName}
                  className="max-w-full max-h-full object-contain"
                />
              </div>
            ) : (
              <div className="w-20 h-20 rounded-full bg-card border border-border flex items-center justify-center" aria-hidden="true">
                <span className="font-serif text-4xl font-bold text-muted-foreground">
                  {firmName.charAt(0) || "F"}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Badges */}
        <div className="absolute top-3 left-3 z-30 flex flex-col gap-2">
          {firmFormData.safety_vetted && (
            <Badge className="bg-cg-sage text-white gap-1 border-0 text-xs">
              <ShieldCheck className="w-3 h-3" aria-hidden="true" />
              Safety vetted
            </Badge>
          )}
        </div>
      </div>

      {/* Content — mirrors ProfessionalCard */}
      <CardContent className="flex-1 p-5 space-y-3">
        <div>
          <h3 className="font-serif font-bold text-lg leading-tight text-foreground">
            {firmName || "Your firm name"}
          </h3>
          {firmFormData.headline && (
            <p className="text-xs font-bold text-cg-sage mb-2 mt-1">
              {firmFormData.headline}
            </p>
          )}
          {firmFormData.service_location && (
            <div className="flex items-center gap-1.5 text-sm text-muted-foreground font-medium mb-3">
              <MapPin className="w-3 h-3 text-cg-sage" aria-hidden="true" />
              <span>{firmFormData.service_location}</span>
            </div>
          )}
          {firmFormData.description && (
            <p className="text-sm text-muted-foreground line-clamp-3 leading-relaxed">
              {firmFormData.description}
            </p>
          )}
        </div>
        {firmFormData.practice_areas.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {firmFormData.practice_areas.slice(0, 3).map((area) => (
              <span
                key={area}
                className="px-2.5 py-0.5 rounded-full bg-background text-cg-sage-deep text-xs font-bold border border-cg-sage/20"
              >
                {area}
              </span>
            ))}
            {firmFormData.practice_areas.length > 3 && (
              <span className="px-2.5 py-0.5 rounded-full bg-muted text-muted-foreground text-xs font-bold">
                {`${firmFormData.practice_areas.length - 3} more`}
              </span>
            )}
          </div>
        )}
      </CardContent>

      <CardFooter className="p-5 pt-0 mt-auto">
        <div className="w-full rounded-full bg-cg-sage text-white text-center py-2.5 text-sm font-bold cursor-default" aria-hidden="true">
          View profile
        </div>
      </CardFooter>
    </Card>
  );
}

// ─── Team Member Mini Card ──────────────────────────────────────────────────

function TeamMemberPreview({
  profile,
  formData,
}: {
  profile: Profile;
  formData: ProfileFormData;
}) {
  const displayName = `${profile?.user_first_name || ""} ${profile?.user_last_name || ""}`.trim();
  const typeInfo = PROFESSIONAL_TYPES[profile?.professional_type || "attorney"];

  return (
    <div className="flex items-start gap-3 p-3 rounded-xl bg-card border border-border">
      <div className="w-11 h-11 rounded-full bg-background flex items-center justify-center shrink-0 overflow-hidden border border-border">
        {formData.headshot_url ? (
          <img
            src={formData.headshot_url.startsWith("http") ? formData.headshot_url : `${API_BASE}${formData.headshot_url}`}
            className="w-full h-full object-cover"
            alt={displayName}
          />
        ) : (
          <User className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
        )}
      </div>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-foreground truncate">{displayName || "Your name"}</p>
        <p className="text-xs text-muted-foreground">{typeInfo?.label}</p>
        {formData.headline && (
          <p className="text-xs text-cg-sage-deep mt-0.5 truncate">{formData.headline}</p>
        )}
      </div>
    </div>
  );
}

// ─── Section Wrapper ──────────────────────────────────────────────────────────

function FormSection({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: React.ElementType;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-card rounded-2xl border border-border overflow-hidden">
      <div className="px-6 py-4 border-b border-border">
        <div className="flex items-center gap-3">
          <Icon className="h-5 w-5 text-cg-sage shrink-0" aria-hidden="true" />
          <div>
            <h2 className="font-semibold text-foreground text-base">{title}</h2>
            {description && (
              <p className="text-sm text-muted-foreground mt-0.5">{description}</p>
            )}
          </div>
        </div>
      </div>
      <div className="p-6">{children}</div>
    </section>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function ProfilePage() {
  const { profile, firms, token, refreshProfile } = useProfessionalAuth();
  const [activeTab, setActiveTab] = useState<"profile" | "firm">("profile");
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [formData, setFormData] = useState<ProfileFormData>(() => profileToForm(profile));
  // Re-sync the form when the profile object changes (initial load, refresh after save).
  const [syncedProfile, setSyncedProfile] = useState(profile);
  if (profile !== syncedProfile) {
    setSyncedProfile(profile);
    if (profile) setFormData(profileToForm(profile));
  }

  // The first firm is used; there is no firm picker on this page.
  const selectedFirmId: string | null = firms[0]?.id ?? null;
  const [firmFormData, setFirmFormData] = useState<FirmFormData>({
    description: "",
    practice_areas: [],
    headline: "",
    logo_url: "",
    video_url: "",
    social_links: {},
    pricing_structure: {},
    safety_vetted: false,
    accepted_payment_methods: [],
    payment_plans_available: false,
    works_with_nonprofits: false,
    service_location: "",
  });
  const [isSavingFirm, setIsSavingFirm] = useState(false);
  const [firmSaveSuccess, setFirmSaveSuccess] = useState(false);
  const [firmSaveError, setFirmSaveError] = useState<string | null>(null);

  // Load firm data
  useEffect(() => {
    const loadFirmData = async () => {
      if (selectedFirmId && token) {
        try {
          const response = await fetch(`${API_BASE}/api/v1/professional/firms/${selectedFirmId}`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          const firmData = await response.json();
          if (firmData) {
            setFirmFormData({
              description: firmData.description || "",
              practice_areas: firmData.practice_areas || [],
              headline: firmData.headline || "",
              logo_url: firmData.logo_url || "",
              video_url: firmData.video_url || "",
              social_links: firmData.social_links || {},
              pricing_structure: firmData.pricing_structure || {},
              safety_vetted: firmData.safety_vetted || false,
              accepted_payment_methods: firmData.accepted_payment_methods || [],
              payment_plans_available: firmData.payment_plans_available || false,
              works_with_nonprofits: firmData.works_with_nonprofits || false,
              service_location: firmData.service_location || "",
            });
          }
        } catch (error) {
          console.error("Error loading firm data:", error);
        }
      }
    };
    loadFirmData();
  }, [selectedFirmId, token]);

  // Save handlers
  const handleSaveProfile = async () => {
    if (!profile || !token) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      // The API exposes PATCH /professional/profile (PUT returned 405, so nothing saved).
      const { phone, ...rest } = formData;
      const response = await fetch(`${API_BASE}/api/v1/professional/profile`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ...rest,
          professional_phone: phone || null,
          years_experience: parseInt(formData.years_experience) || 0,
        }),
      });
      if (!response.ok) throw new Error(`Profile save failed: ${response.status}`);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
      await refreshProfile();
    } catch (error) {
      console.error("Error saving profile:", error);
      setSaveError("We couldn't save your profile. Check your connection and try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveFirm = async () => {
    if (!selectedFirmId || !token) return;
    setIsSavingFirm(true);
    setFirmSaveError(null);
    try {
      // Was PUT ${API_BASE}/professional/firm/{id}, a route that does not exist.
      const response = await fetch(
        `${API_BASE}/api/v1/professional/firms/${selectedFirmId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(firmFormData),
        },
      );
      if (!response.ok) throw new Error(`Firm save failed: ${response.status}`);
      setFirmSaveSuccess(true);
      setTimeout(() => setFirmSaveSuccess(false), 3000);
    } catch (error) {
      console.error("Error saving firm:", error);
      setFirmSaveError(
        "We couldn't save the firm profile. Only firm owners and admins can change it. Check your connection and try again."
      );
    } finally {
      setIsSavingFirm(false);
    }
  };

  const togglePracticeArea = (area: string) => {
    setFormData((prev) => ({
      ...prev,
      practice_areas: prev.practice_areas.includes(area)
        ? prev.practice_areas.filter((a) => a !== area)
        : [...prev.practice_areas, area],
    }));
  };

  const toggleFirmPracticeArea = (area: string) => {
    setFirmFormData((prev) => ({
      ...prev,
      practice_areas: prev.practice_areas.includes(area)
        ? prev.practice_areas.filter((a) => a !== area)
        : [...prev.practice_areas, area],
    }));
  };

  if (!profile) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 min-h-[50vh]" role="status">
        <Loader2 className="h-8 w-8 animate-spin text-cg-sage" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">Loading your directory profile…</p>
      </div>
    );
  }

  const firmName = firms.find((f) => f.id === selectedFirmId)?.name || "Your firm";

  return (
    <div className="max-w-7xl mx-auto py-2">
      {/* Page Header */}
      <div className="mb-8">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="font-serif text-2xl font-bold text-foreground tracking-tight">
              Directory profile
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              What parents see about you and your firm in the CommonGround directory.
            </p>
          </div>
          <div className="hidden lg:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-background border border-cg-sage/20">
            <Eye className="h-4 w-4 text-cg-sage" aria-hidden="true" />
            <span className="text-sm font-medium text-foreground">Preview updates as you type</span>
          </div>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="flex gap-1 mb-6 bg-muted rounded-xl p-1 w-fit" role="group" aria-label="Profile section">
        <button
          type="button"
          aria-pressed={activeTab === "profile"}
          onClick={() => setActiveTab("profile")}
          className={`flex items-center gap-2 px-5 min-h-11 rounded-lg text-sm font-semibold transition-colors ${
            activeTab === "profile"
              ? "bg-card text-foreground border border-border"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <User className="h-4 w-4" aria-hidden="true" />
          Your profile
        </button>
        <button
          type="button"
          aria-pressed={activeTab === "firm"}
          onClick={() => setActiveTab("firm")}
          className={`flex items-center gap-2 px-5 min-h-11 rounded-lg text-sm font-semibold transition-colors ${
            activeTab === "firm"
              ? "bg-card text-foreground border border-border"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Building2 className="h-4 w-4" aria-hidden="true" />
          Your firm
        </button>
      </div>

      <div className="flex flex-col lg:flex-row gap-8">
        {/* ═══════════════════════════ LEFT: FORM ═══════════════════════════ */}
        <div className="flex-1 min-w-0 space-y-6 pb-20">
          {activeTab === "profile" ? (
            <>
              {/* ─── Headshot & Headline ─── */}
              <FormSection icon={Camera} title="Photo and headline" description="Shown on your firm's directory page.">
                <div className="grid md:grid-cols-2 gap-6">
                  <div>
                    <p className="text-sm font-medium text-foreground mb-2">Headshot</p>
                    <MediaUpload
                      value={formData.headshot_url}
                      onChange={(url) => setFormData((prev) => ({ ...prev, headshot_url: url }))}
                      onUpload={async (file: File) => {
                        const fd = new FormData();
                        fd.append("file", file);
                        const response = await fetch(`${API_BASE}/api/v1/professional/profile/headshot`, {
                          method: "POST",
                          headers: { Authorization: `Bearer ${token}` },
                          body: fd,
                        });
                        const updated = await response.json();
                        return updated.headshot_url || "";
                      }}
                      aspectRatio="square"
                      placeholder="Upload headshot"
                    />
                  </div>
                  <div className="space-y-5">
                    <div className="space-y-2">
                      <Label htmlFor="profile-headline" className="text-sm font-medium text-foreground">Professional headline</Label>
                      <Input id="profile-headline"
                        aria-describedby="profile-headline-hint"
                        value={formData.headline}
                        onChange={(e) => setFormData((prev) => ({ ...prev, headline: e.target.value }))}
                        placeholder="e.g. Board-certified family law specialist"
                        className="border-border focus:border-cg-sage focus:ring-cg-sage"
                        maxLength={150}
                      />
                      <p id="profile-headline-hint" className="text-sm text-muted-foreground">Appears below your name on the team page. Up to 150 characters.</p>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="profile-years" className="text-sm font-medium text-foreground">Years of experience</Label>
                        <Input id="profile-years"
                          type="number"
                          min={0}
                          value={formData.years_experience}
                          onChange={(e) => setFormData((prev) => ({ ...prev, years_experience: e.target.value }))}
                          placeholder="0"
                          className="border-border focus:border-cg-sage"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="profile-location" className="text-sm font-medium text-foreground">Location</Label>
                        <Input id="profile-location"
                          value={formData.service_location}
                          onChange={(e) => setFormData((prev) => ({ ...prev, service_location: e.target.value }))}
                          placeholder="e.g. Los Angeles, CA"
                          className="border-border focus:border-cg-sage"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </FormSection>

              {/* ─── Biography ─── */}
              <FormSection icon={FileText} title="Biography" description="Your approach and experience, in your own words.">
                <Label htmlFor="profile-bio" className="sr-only">Biography</Label>
                <Textarea
                  id="profile-bio"
                  value={formData.bio}
                  onChange={(e) => setFormData((prev) => ({ ...prev, bio: e.target.value }))}
                  placeholder="Your approach to family law, your experience with high-conflict cases, and how you work with parents"
                  className="min-h-[140px] border-border focus:border-cg-sage focus:ring-cg-sage text-sm leading-relaxed resize-y"
                />
              </FormSection>

              {/* ─── Practice Areas ─── */}
              <FormSection icon={Tags} title="Practice areas" description="Choose every area you practice in.">
                <div className="flex flex-wrap gap-2" role="group" aria-label="Your practice areas">
                  {PRACTICE_AREAS.map((area) => (
                    <button
                      type="button"
                      aria-pressed={formData.practice_areas.includes(area)}
                      key={area}
                      onClick={() => togglePracticeArea(area)}
                      className={`px-4 min-h-11 rounded-full text-sm font-medium transition-colors ${
                        formData.practice_areas.includes(area)
                          ? "bg-cg-sage text-white"
                          : "bg-card text-foreground border border-border hover:border-cg-sage/40 hover:bg-background"
                      }`}
                    >
                      {practiceAreaLabel(area)}
                    </button>
                  ))}
                </div>
              </FormSection>

              {/* ─── Languages ─── */}
              <FormSection icon={Languages} title="Languages" description="Languages you can work with clients in.">
                <ListEditor
                  label="Add a language"
                  addLabel="Add language"
                  items={formData.languages}
                  onAdd={(l) => setFormData((p) => ({ ...p, languages: [...p.languages, l] }))}
                  onRemove={(i) => setFormData((p) => ({ ...p, languages: p.languages.filter((_, idx) => idx !== i) }))}
                  placeholder="e.g. Spanish"
                />
              </FormSection>

              {/* ─── Education & Awards ─── */}
              <FormSection icon={GraduationCap} title="Education and credentials" description="Degrees, institutions and awards.">
                <div className="space-y-8">
                  <ComplexListEditor
                    label="Education"
                    addLabel="Add education"
                    items={formData.education}
                    isEditing={true}
                    onAdd={(item) => setFormData((p) => ({ ...p, education: [...p.education, item] }))}
                    onRemove={(i) => setFormData((p) => ({ ...p, education: p.education.filter((_, idx) => idx !== i) }))}
                    fields={[
                      { key: "institution", label: "Institution", placeholder: "University name" },
                      { key: "degree", label: "Degree", placeholder: "Juris Doctor" },
                      { key: "year", label: "Year", placeholder: "2010" },
                    ]}
                  />
                  <div className="border-t border-border pt-6">
                    <ComplexListEditor
                      label="Awards and honors"
                      addLabel="Add award"
                      items={formData.awards}
                      isEditing={true}
                      onAdd={(item) => setFormData((p) => ({ ...p, awards: [...p.awards, item] }))}
                      onRemove={(i) => setFormData((p) => ({ ...p, awards: p.awards.filter((_, idx) => idx !== i) }))}
                      fields={[
                        { key: "title", label: "Award", placeholder: "Super Lawyer" },
                        { key: "organization", label: "Organization", placeholder: "State Bar" },
                        { key: "year", label: "Year", placeholder: "2023" },
                      ]}
                    />
                  </div>
                </div>
              </FormSection>

              {/* Save Button */}
              <div className="flex items-center gap-3 pt-2">
                <Button
                  onClick={handleSaveProfile}
                  disabled={isSaving}
                  className="px-8 rounded-xl font-semibold"
                >
                  {isSaving ? (
                    <><Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" /> Saving profile…</>
                  ) : (
                    <><Save className="h-4 w-4 mr-2" aria-hidden="true" /> Save profile</>
                  )}
                </Button>
                <span role="status" className="text-sm font-medium text-cg-sage-deep flex items-center gap-1.5">
                  {saveSuccess && (
                    <><CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Profile saved.</>
                  )}
                </span>
              </div>
              {saveError && (
                <p role="alert" className="flex items-start gap-2 text-sm text-cg-error">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  {saveError}
                </p>
              )}
            </>
          ) : (
            <>
              {/* ═══════════════════ FIRM TAB ═══════════════════ */}

              {firms.length === 0 ? (
                <div className="text-center py-16 bg-card rounded-2xl border border-border">
                  <Building2 className="h-12 w-12 text-muted-foreground mx-auto mb-4" aria-hidden="true" />
                  <h2 className="text-lg font-semibold text-foreground mb-2">No firm linked to your account</h2>
                  <p className="text-sm text-muted-foreground">Your firm&apos;s directory card appears here once your account is linked to a firm. Contact support to link it.</p>
                </div>
              ) : (
                <>
                  {/* ─── Firm Logo & Headline ─── */}
                  <FormSection icon={Building2} title="Firm identity" description="Logo and headline shown on your directory card.">
                    <div className="grid md:grid-cols-2 gap-6">
                      <div>
                        <p className="text-sm font-medium text-foreground mb-2">Firm logo</p>
                        <MediaUpload
                          value={firmFormData.logo_url}
                          onChange={(url) => setFirmFormData((prev) => ({ ...prev, logo_url: url }))}
                          onUpload={async (file: File) => {
                            const fd = new FormData();
                            fd.append("file", file);
                            const response = await fetch(`${API_BASE}/api/v1/professional/firms/${selectedFirmId}/logo`, {
                              method: "POST",
                              headers: { Authorization: `Bearer ${token}` },
                              body: fd,
                            });
                            const updated = await response.json();
                            return updated.logo_url || "";
                          }}
                          aspectRatio="square"
                        />
                      </div>
                      <div className="space-y-5">
                        <div className="space-y-2">
                          <Label htmlFor="firm-headline" className="text-sm font-medium text-foreground">Firm headline</Label>
                          <Input id="firm-headline"
                            aria-describedby="firm-headline-hint"
                            value={firmFormData.headline}
                            onChange={(e) => setFirmFormData((p) => ({ ...p, headline: e.target.value }))}
                            placeholder="e.g. Family law and mediation in Los Angeles"
                            className="border-border focus:border-cg-sage focus:ring-cg-sage"
                          />
                          <p id="firm-headline-hint" className="text-sm text-muted-foreground">Appears below your firm name on the directory card.</p>
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="firm-location" className="text-sm font-medium text-foreground">Service location</Label>
                          <Input id="firm-location"
                            value={firmFormData.service_location}
                            onChange={(e) => setFirmFormData((p) => ({ ...p, service_location: e.target.value }))}
                            placeholder="e.g. Greater Los Angeles area"
                            className="border-border focus:border-cg-sage"
                          />
                        </div>
                      </div>
                    </div>
                  </FormSection>

                  {/* ─── Firm Description ─── */}
                  <FormSection icon={FileText} title="About your firm" description="Your firm's mission and approach.">
                    <Label htmlFor="firm-description" className="sr-only">About your firm</Label>
                    <Textarea
                      id="firm-description"
                      value={firmFormData.description}
                      onChange={(e) => setFirmFormData((p) => ({ ...p, description: e.target.value }))}
                      placeholder="Your firm's approach to family law and its specializations"
                      className="min-h-[120px] border-border focus:border-cg-sage focus:ring-cg-sage text-sm leading-relaxed resize-y"
                    />
                  </FormSection>

                  {/* ─── Firm Practice Areas ─── */}
                  <FormSection icon={Tags} title="Firm practice areas" description="Areas your firm covers.">
                    <div className="flex flex-wrap gap-2" role="group" aria-label="Firm practice areas">
                      {FIRM_PRACTICE_AREAS.map((area) => (
                        <button
                          type="button"
                          aria-pressed={firmFormData.practice_areas.includes(area)}
                          key={area}
                          onClick={() => toggleFirmPracticeArea(area)}
                          className={`px-4 min-h-11 rounded-full text-sm font-medium transition-colors ${
                            firmFormData.practice_areas.includes(area)
                              ? "bg-cg-sage text-white"
                              : "bg-card text-foreground border border-border hover:border-cg-sage/40 hover:bg-background"
                          }`}
                        >
                          {sentenceCase(area)}
                        </button>
                      ))}
                    </div>
                  </FormSection>

                  {/* ─── Social Links ─── */}
                  <FormSection icon={Globe} title="Website and social links" description="Links shown on your firm's directory page.">
                    <SocialLinksEditor
                      links={firmFormData.social_links}
                      onChange={(links) => setFirmFormData((p) => ({ ...p, social_links: links }))}
                    />
                  </FormSection>

                  {/* ─── Programs ─── */}
                  <FormSection icon={ShieldCheck} title="Programs" description="Payment and partnership options shown on your directory page.">
                    <div className="space-y-3">
                      {[
                        { key: "payment_plans_available" as const, label: "Payment plans available", desc: "Clients can pay over time." },
                        { key: "works_with_nonprofits" as const, label: "Works with nonprofits", desc: "Your firm partners with nonprofit organizations." },
                      ].map((item) => (
                        <label
                          key={item.key}
                          className="flex items-center justify-between p-4 rounded-xl bg-background/50 border border-border hover:border-cg-sage/30 transition-colors cursor-pointer"
                        >
                          <div>
                            <p className="text-sm font-semibold text-foreground">{item.label}</p>
                            <p className="text-sm text-muted-foreground mt-0.5">{item.desc}</p>
                          </div>
                          <input
                            type="checkbox"
                            checked={firmFormData[item.key] as boolean}
                            onChange={(e) =>
                              setFirmFormData((p) => ({ ...p, [item.key]: e.target.checked }))
                            }
                            className="h-5 w-5 rounded border-border accent-cg-sage focus:ring-cg-sage"
                          />
                        </label>
                      ))}
                    </div>
                  </FormSection>

                  {/* Save Button */}
                  <div className="flex items-center gap-3 pt-2">
                    <Button
                      onClick={handleSaveFirm}
                      disabled={isSavingFirm}
                      className="px-8 rounded-xl font-semibold"
                    >
                      {isSavingFirm ? (
                        <><Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" /> Saving firm profile…</>
                      ) : (
                        <><Save className="h-4 w-4 mr-2" aria-hidden="true" /> Save firm profile</>
                      )}
                    </Button>
                    <span role="status" className="text-sm font-medium text-cg-sage-deep flex items-center gap-1.5">
                      {firmSaveSuccess && (
                        <><CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Firm profile saved.</>
                      )}
                    </span>
                  </div>
                  {firmSaveError && (
                    <p role="alert" className="flex items-start gap-2 text-sm text-cg-error">
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                      {firmSaveError}
                    </p>
                  )}
                </>
              )}
            </>
          )}
        </div>

        {/* ═══════════════════════════ RIGHT: LIVE PREVIEW ═══════════════════════════ */}
        <div className="hidden lg:block w-[380px] flex-shrink-0">
          <div className="sticky top-6 space-y-5">
            {/* Preview Header */}
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground">
                Preview
              </h2>
              <span className="text-xs text-muted-foreground">Updates as you type</span>
            </div>

            {/* Directory Card Preview */}
            <div>
              <h3 className="text-xs font-semibold text-muted-foreground mb-2">
                Directory card
              </h3>
              <DirectoryCardPreview
                firmName={firmName}
                firmFormData={firmFormData}
              />
            </div>

            {/* Team Member Preview */}
            <div>
              <h3 className="text-xs font-semibold text-muted-foreground mb-2">
                Your team listing
              </h3>
              <TeamMemberPreview profile={profile} formData={formData} />
            </div>

            {/* Tip */}
            <div className="p-4 rounded-xl bg-background border border-border">
              <p className="text-sm font-semibold text-foreground">What parents see first</p>
              <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
                The directory card shows your logo, headline, location, description and up to 3 practice areas.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
