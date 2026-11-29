"use client";

import { useState } from "react";
import { getAccessToken } from '@/lib/api';
import { useRouter } from "next/navigation";
import {
  Briefcase,
  User,
  Building2,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  Shield,
  Scale,
  ClipboardList,
  Handshake,
  Users,
  Phone,
  AlertCircle,
  type LucideIcon,
} from "lucide-react";
import { trackProfessionalSignup } from '@/lib/analytics';
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const PROFESSIONAL_TYPES: { value: string; label: string; description: string; icon: LucideIcon }[] = [
  {
    value: "attorney",
    label: "Attorney",
    description: "Licensed attorney practicing family law",
    icon: Scale,
  },
  {
    value: "paralegal",
    label: "Paralegal",
    description: "Paralegal supporting family law practice",
    icon: ClipboardList,
  },
  {
    value: "mediator",
    label: "Mediator",
    description: "Certified family mediator",
    icon: Handshake,
  },
  {
    value: "parenting_coordinator",
    label: "Parenting coordinator",
    description: "Court-appointed or private parenting coordinator",
    icon: Users,
  },
  {
    value: "intake_coordinator",
    label: "Intake coordinator",
    description: "Client intake and case management",
    icon: Phone,
  },
  {
    value: "practice_admin",
    label: "Practice administrator",
    description: "Administrative staff for legal practice",
    icon: Building2,
  },
];

const US_STATES = [
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "FL", "GA",
  "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA", "ME", "MD",
  "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ",
  "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC",
  "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
];

const PRACTICE_AREAS = [
  { value: "custody", label: "Child custody" },
  { value: "divorce", label: "Divorce" },
  { value: "mediation", label: "Mediation" },
  { value: "child_support", label: "Child support" },
  { value: "adoption", label: "Adoption" },
  { value: "domestic_violence", label: "Domestic violence" },
  { value: "paternity", label: "Paternity" },
  { value: "guardianship", label: "Guardianship" },
];

type Step = "type" | "credentials" | "firm" | "complete";

interface FormData {
  professional_type: string;
  license_number: string;
  license_state: string;
  practice_areas: string[];
  create_firm: boolean;
  firm_name: string;
  firm_type: string;
}

export default function ProfessionalOnboardingPage() {
  const router = useRouter();
  const [currentStep, setCurrentStep] = useState<Step>("type");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [formData, setFormData] = useState<FormData>({
    professional_type: "",
    license_number: "",
    license_state: "",
    practice_areas: [],
    create_firm: false,
    firm_name: "",
    firm_type: "solo_practice",
  });

  const token = typeof window !== "undefined" ? getAccessToken() : null;

  const steps: { key: Step; label: string }[] = [
    { key: "type", label: "Role" },
    { key: "credentials", label: "Credentials" },
    { key: "firm", label: "Firm" },
    { key: "complete", label: "Complete" },
  ];

  const currentStepIndex = steps.findIndex((s) => s.key === currentStep);

  const togglePracticeArea = (area: string) => {
    setFormData((prev) => ({
      ...prev,
      practice_areas: prev.practice_areas.includes(area)
        ? prev.practice_areas.filter((a) => a !== area)
        : [...prev.practice_areas, area],
    }));
  };

  const handleSubmit = async () => {
    if (!token) return;

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      // Create professional profile
      const profileResponse = await fetch(`${API_BASE}/api/v1/professional/profile`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          professional_type: formData.professional_type,
          license_number: formData.license_number || null,
          license_state: formData.license_state || null,
          practice_areas: formData.practice_areas,
        }),
      });

      if (!profileResponse.ok) {
        throw new Error("Failed to create profile");
      }

      // Create firm if requested
      if (formData.create_firm && formData.firm_name) {
        await fetch(`${API_BASE}/api/v1/professional/firms`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            name: formData.firm_name,
            firm_type: formData.firm_type,
          }),
        });
      }

      trackProfessionalSignup(formData.professional_type);
      setCurrentStep("complete");
    } catch (error) {
      console.error("Error creating profile:", error);
      setSubmitError("We couldn't create your professional profile. Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const canProceed = () => {
    switch (currentStep) {
      case "type":
        return !!formData.professional_type;
      case "credentials":
        return true; // License is optional
      case "firm":
        return !formData.create_firm || !!formData.firm_name;
      default:
        return false;
    }
  };

  const nextStep = () => {
    if (currentStep === "type") setCurrentStep("credentials");
    else if (currentStep === "credentials") setCurrentStep("firm");
    else if (currentStep === "firm") handleSubmit();
  };

  const prevStep = () => {
    if (currentStep === "credentials") setCurrentStep("type");
    else if (currentStep === "firm") setCurrentStep("credentials");
  };

  return (
    <div className="min-h-screen bg-background py-12 px-4">
      <div className="max-w-2xl mx-auto">
        {/* Header */}
        <div className="text-center mb-8">
          <Briefcase className="h-8 w-8 mx-auto mb-4 text-cg-sage" aria-hidden="true" />
          <h1 className="font-serif text-3xl font-bold text-foreground">Set up your professional portal</h1>
          <p className="text-muted-foreground mt-2">
            Three steps: your role, your credentials and your firm.
          </p>
        </div>

        {/* Progress Steps */}
        <ol className="flex items-center justify-center gap-2 mb-8" aria-label="Setup progress">
          {steps.map((step, index) => (
            <li
              key={step.key}
              className="flex items-center"
              aria-current={index === currentStepIndex ? "step" : undefined}
            >
              <span className="sr-only">
                {`Step ${index + 1} of ${steps.length}: ${step.label}${index < currentStepIndex ? " (done)" : ""}`}
              </span>
              <div
                aria-hidden="true"
                className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                  index < currentStepIndex
                    ? "bg-cg-sage-dark text-white"
                    : index === currentStepIndex
                    ? "bg-cg-sage text-white"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                {index < currentStepIndex ? (
                  <CheckCircle2 className="h-5 w-5" />
                ) : (
                  index + 1
                )}
              </div>
              {index < steps.length - 1 && (
                <div
                  aria-hidden="true"
                  className={`w-12 h-0.5 ${
                    index < currentStepIndex ? "bg-cg-sage" : "bg-muted"
                  }`}
                />
              )}
            </li>
          ))}
        </ol>

        {/* Step Content */}
        <Card>
          <CardContent className="pt-6">
            {/* Step 1: Professional Type */}
            {currentStep === "type" && (
              <div className="space-y-6">
                <div className="text-center">
                  <h2 id="role-heading" className="text-xl font-semibold">What is your role?</h2>
                  <p className="text-muted-foreground mt-1">
                    Choose the option that best describes your work.
                  </p>
                </div>

                <div className="grid gap-3" role="group" aria-labelledby="role-heading">
                  {PROFESSIONAL_TYPES.map((type) => (
                    <button
                      type="button"
                      aria-pressed={formData.professional_type === type.value}
                      key={type.value}
                      onClick={() =>
                        setFormData((prev) => ({ ...prev, professional_type: type.value }))
                      }
                      className={`flex items-center gap-4 p-4 rounded-lg border text-left transition-all ${
                        formData.professional_type === type.value
                          ? "border-cg-sage bg-cg-sage-subtle ring-2 ring-cg-sage/20"
                          : "border-border hover:border-cg-sage hover:bg-muted/50"
                      }`}
                    >
                      <type.icon className="h-6 w-6 shrink-0 text-cg-sage" aria-hidden="true" />
                      <div className="flex-1">
                        <p className="font-medium">{type.label}</p>
                        <p className="text-sm text-muted-foreground">{type.description}</p>
                      </div>
                      {formData.professional_type === type.value && (
                        <CheckCircle2 className="h-5 w-5 text-cg-sage" aria-hidden="true" />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Step 2: Credentials */}
            {currentStep === "credentials" && (
              <div className="space-y-6">
                <div className="text-center">
                  <h2 className="text-xl font-semibold">Your credentials</h2>
                  <p className="text-muted-foreground mt-1">
                    Add your license details for verification. This step is optional.
                  </p>
                </div>

                <div className="space-y-4">
                  <div className="grid md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="license_number">License or bar number</Label>
                      <Input
                        id="license_number"
                        value={formData.license_number}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, license_number: e.target.value }))
                        }
                        placeholder="e.g., 123456"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="license_state">State</Label>
                      <Select
                        value={formData.license_state}
                        onValueChange={(value) =>
                          setFormData((prev) => ({ ...prev, license_state: value }))
                        }
                      >
                        <SelectTrigger id="license_state">
                          <SelectValue placeholder="Select state" />
                        </SelectTrigger>
                        <SelectContent>
                          {US_STATES.map((state) => (
                            <SelectItem key={state} value={state}>
                              {state}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <p id="practice-areas-label" className="text-base font-medium leading-none text-foreground">Practice areas</p>
                    <div className="flex flex-wrap gap-2" role="group" aria-labelledby="practice-areas-label">
                      {PRACTICE_AREAS.map((area) => (
                        <Button
                          key={area.value}
                          type="button"
                          aria-pressed={formData.practice_areas.includes(area.value)}
                          variant={
                            formData.practice_areas.includes(area.value) ? "default" : "outline"
                          }
                          onClick={() => togglePracticeArea(area.value)}
                        >
                          {area.label}
                        </Button>
                      ))}
                    </div>
                  </div>

                  {formData.license_number && (
                    <div className="flex items-start gap-3 p-3 bg-cg-slate-subtle border border-cg-slate/20 rounded-lg">
                      <Shield className="h-5 w-5 text-cg-slate shrink-0 mt-0.5" aria-hidden="true" />
                      <div>
                        <p className="text-sm font-medium text-foreground">
                          License verification
                        </p>
                        <p className="text-sm text-muted-foreground mt-0.5">
                          We check your license against state bar records. Your profile shows as
                          verified once that check is done; we&apos;ll email you.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Step 3: Firm */}
            {currentStep === "firm" && (
              <div className="space-y-6">
                <div className="text-center">
                  <h2 id="firm-heading" className="text-xl font-semibold">Your firm</h2>
                  <p className="text-muted-foreground mt-1">
                    Create a firm now, or join one later.
                  </p>
                </div>

                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4" role="group" aria-labelledby="firm-heading">
                    <button
                      type="button"
                      aria-pressed={formData.create_firm}
                      onClick={() =>
                        setFormData((prev) => ({ ...prev, create_firm: true }))
                      }
                      className={`p-4 rounded-lg border text-center transition-all ${
                        formData.create_firm
                          ? "border-cg-sage bg-cg-sage-subtle ring-2 ring-cg-sage/20"
                          : "border-border hover:border-cg-sage"
                      }`}
                    >
                      <Building2 className="h-8 w-8 mx-auto mb-2 text-cg-sage" aria-hidden="true" />
                      <p className="font-medium">Create a firm</p>
                      <p className="text-sm text-muted-foreground mt-1">
                        Start your own practice
                      </p>
                    </button>
                    <button
                      type="button"
                      aria-pressed={!formData.create_firm}
                      onClick={() =>
                        setFormData((prev) => ({ ...prev, create_firm: false }))
                      }
                      className={`p-4 rounded-lg border text-center transition-all ${
                        !formData.create_firm
                          ? "border-cg-sage bg-cg-sage-subtle ring-2 ring-cg-sage/20"
                          : "border-border hover:border-cg-sage"
                      }`}
                    >
                      <User className="h-8 w-8 mx-auto mb-2 text-cg-slate" aria-hidden="true" />
                      <p className="font-medium">Skip for now</p>
                      <p className="text-sm text-muted-foreground mt-1">
                        Join a firm later
                      </p>
                    </button>
                  </div>

                  {formData.create_firm && (
                    <div className="space-y-4 p-4 bg-muted/50 rounded-lg">
                      <div className="space-y-2">
                        <Label htmlFor="firm_name">Firm name</Label>
                        <Input
                          id="firm_name"
                          value={formData.firm_name}
                          onChange={(e) =>
                            setFormData((prev) => ({ ...prev, firm_name: e.target.value }))
                          }
                          placeholder="e.g., Smith Family Law"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="firm_type">Firm type</Label>
                        <Select
                          value={formData.firm_type}
                          onValueChange={(value) =>
                            setFormData((prev) => ({ ...prev, firm_type: value }))
                          }
                        >
                          <SelectTrigger id="firm_type">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="solo_practice">Solo practice</SelectItem>
                            <SelectItem value="law_firm">Law firm</SelectItem>
                            <SelectItem value="mediation_practice">Mediation practice</SelectItem>
                            <SelectItem value="court_services">Court services</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Step 4: Complete */}
            {currentStep === "complete" && (
              <div className="text-center space-y-6 py-8">
                <CheckCircle2 className="h-12 w-12 mx-auto text-cg-sage" aria-hidden="true" />
                <div role="status">
                  <h2 className="text-2xl font-bold text-foreground">Your profile is ready</h2>
                  <p className="text-muted-foreground mt-2">
                    Your professional profile was created.
                  </p>
                </div>

                <div className="space-y-3 pt-4">
                  <Button
                    onClick={() => router.push("/professional/dashboard")}
                    className="w-full"
                  >
                    Go to your dashboard
                    <ArrowRight className="h-4 w-4 ml-2" aria-hidden="true" />
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => router.push("/professional/profile")}
                    className="w-full"
                  >
                    Complete your profile
                  </Button>
                </div>

                <div className="pt-4 text-sm text-muted-foreground">
                  <p>Next steps:</p>
                  <ul className="mt-2 space-y-1 list-disc list-inside">
                    <li>Accept case invitations from clients</li>
                    <li>Set up your firm and invite team members</li>
                    <li>Create intake sessions with ARIA</li>
                  </ul>
                </div>
              </div>
            )}

            {/* Navigation */}
            {submitError && currentStep !== "complete" && (
              <div role="alert" className="flex items-start gap-2 mt-6 p-3 rounded-lg bg-cg-error-subtle text-cg-error text-sm">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <p>{submitError}</p>
              </div>
            )}

            {currentStep !== "complete" && (
              <div className="flex items-center justify-between pt-6 mt-6 border-t">
                <Button
                  variant="ghost"
                  onClick={prevStep}
                  disabled={currentStep === "type"}
                >
                  <ArrowLeft className="h-4 w-4 mr-2" aria-hidden="true" />
                  Back
                </Button>
                <Button
                  onClick={nextStep}
                  disabled={!canProceed() || isSubmitting}
                >
                  {isSubmitting ? (
                    "Creating your profile…"
                  ) : currentStep === "firm" ? (
                    "Finish setup"
                  ) : (
                    <>
                      Continue
                      <ArrowRight className="h-4 w-4 ml-2" aria-hidden="true" />
                    </>
                  )}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Footer */}
        <p className="text-center text-sm text-muted-foreground mt-6">
          By continuing, you agree to our Terms of Service and Privacy Policy.
          All professional activities are logged for compliance.
        </p>
      </div>
    </div>
  );
}
