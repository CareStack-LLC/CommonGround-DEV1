"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Send,
  Mail,
  User,
  FileText,
  Phone,
  Sparkles,
  CheckCircle2,
  Copy,
  ExternalLink,
  Clock,
  ChevronDown,
  ChevronUp,
  Crown,
  Loader2,
  StickyNote,
  ClipboardList,
  Users,
  DollarSign,
  FilePen,
  CalendarDays,
  ShieldAlert,
  MapPin,
  Scale,
  Search,
  MessageSquare,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { useProfessionalAuth } from "../../layout";
import { useToast } from "@/hooks/use-toast";
import {
  INTAKE_TEMPLATES,
  type IntakeTemplate,
  type IntakeTemplateId,
} from "@/lib/intake-templates";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface CreatedSession {
  id: string;
  intake_link: string;
  client_name: string;
  client_email: string;
}

// The template definitions carry an emoji `icon`; the professional portal
// shows lucide line icons instead (DESIGN.md: no emoji as UI icons).
const TEMPLATE_ICONS: Record<IntakeTemplateId, LucideIcon> = {
  "comprehensive-custody": ClipboardList,
  "custody-only": Users,
  "child-support": DollarSign,
  modification: FilePen,
  "visitation-only": CalendarDays,
  "domestic-violence-screening": ShieldAlert,
  relocation: MapPin,
  "high-conflict": Scale,
  "gal-investigation": Search,
  "initial-consultation": MessageSquare,
};

function TemplateIcon({ id, className }: { id: IntakeTemplateId; className?: string }) {
  const Icon = TEMPLATE_ICONS[id] ?? FileText;
  return <Icon className={className} />;
}

const SWITCH_ID = "send_email";

// ── Step indicator ──────────────────────────────────────────────────

function StepIndicator({ current }: { current: 1 | 2 }) {
  return (
    <div className="flex items-center gap-2">
      <span className="sr-only">Step {current} of 2</span>
      <div aria-hidden="true" className={`flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold ${current >= 1 ? "bg-cg-sage text-white" : "bg-muted text-muted-foreground"}`}>1</div>
      <div aria-hidden="true" className={`w-12 h-0.5 rounded-full ${current >= 2 ? "bg-cg-sage" : "bg-border"}`} />
      <div aria-hidden="true" className={`flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold ${current >= 2 ? "bg-cg-sage text-white" : "bg-muted text-muted-foreground"}`}>2</div>
    </div>
  );
}

// ── Template Card ───────────────────────────────────────────────────

function TemplateCard({
  template,
  isSelected,
  isLocked,
  onSelect,
}: {
  template: IntakeTemplate;
  isSelected: boolean;
  isLocked: boolean;
  onSelect: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const sectionsId = `template-sections-${template.id}`;

  return (
    // The card is a wrapper so the "view sections" toggle is not nested
    // inside the select button (nested buttons are invalid HTML).
    <div
      className={`
        relative w-full rounded-2xl border p-4 transition-colors duration-200
        ${isSelected
          ? "border-cg-sage bg-background shadow-sm ring-1 ring-cg-sage/20"
          : isLocked
            ? "border-border bg-muted/50 opacity-60"
            : "border-border hover:border-cg-sage/30 hover:bg-background/30"
        }
      `}
    >
      <button
        type="button"
        onClick={() => { if (!isLocked) onSelect(); }}
        disabled={isLocked}
        aria-pressed={isSelected}
        className={`w-full text-left rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage focus-visible:ring-offset-2 ${isLocked ? "cursor-not-allowed" : "cursor-pointer"}`}
      >
        {isLocked && (
          <span className="absolute top-3 right-3 inline-flex items-center gap-1 text-xs font-semibold text-cg-amber-deep bg-cg-amber-subtle border border-cg-amber-tint/60 rounded-full px-2 py-0.5">
            <Crown className="h-3 w-3" /> Pro
            <span className="sr-only">plan required</span>
          </span>
        )}
        {isSelected && (
          <span className="absolute top-3 right-3">
            <CheckCircle2 className="h-5 w-5 text-cg-sage" />
            <span className="sr-only">Selected</span>
          </span>
        )}

        <span className="flex items-start gap-3">
          <TemplateIcon id={template.id} className="h-5 w-5 mt-0.5 shrink-0 text-cg-sage" />
          <span className="block flex-1 min-w-0 pr-6">
            <span className="block font-semibold text-foreground text-sm leading-tight">{template.name}</span>
            <span className="block text-xs text-muted-foreground mt-1 line-clamp-2 leading-relaxed">{template.description}</span>

            {/* Role badges */}
            {template.bestFor.length > 0 && (
              <span className="flex flex-wrap gap-1 mt-2">
                <span className="sr-only">Best for:</span>
                {template.bestFor.map((role) => (
                  <span key={role} className="text-xs font-semibold px-1.5 py-px rounded-md bg-muted text-muted-foreground">
                    {role}
                  </span>
                ))}
              </span>
            )}

            <span className="flex flex-wrap items-center gap-2.5 mt-2.5">
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <Clock className="h-3 w-3" /> {template.estimatedTime} min
              </span>
              <span aria-hidden="true" className="w-px h-3 bg-border" />
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <FileText className="h-3 w-3" /> {template.sections.length} sections
              </span>
              {template.formTargets.length > 0 && (
                <>
                  <span aria-hidden="true" className="w-px h-3 bg-border" />
                  <span className="text-xs text-muted-foreground">
                    {template.formTargets.length} form{template.formTargets.length > 1 ? "s" : ""}
                  </span>
                </>
              )}
            </span>
          </span>
        </span>
      </button>

      {/* Expandable sections */}
      {isSelected && (
        <div className="mt-3 pt-3 border-t border-cg-sage/15 pl-8">
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={sectionsId}
            className="flex items-center gap-1 min-h-11 text-sm font-medium text-cg-sage hover:text-cg-sage-dark"
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? <><ChevronUp className="h-4 w-4" /> Hide sections</> : <><ChevronDown className="h-4 w-4" /> View {template.sections.length} sections</>}
          </button>
          {expanded && (
            <ul id={sectionsId} className="mt-2 space-y-1">
              {template.sections.map((s) => (
                <li key={s.id} className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span aria-hidden="true" className="w-1 h-1 rounded-full bg-cg-sage shrink-0" />
                  <span className="flex-1">{s.title}</span>
                  <span className={`text-xs font-medium ${s.required ? "text-cg-sage" : "text-muted-foreground"}`}>
                    {s.required ? "Required" : "Optional"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

// ── Main Page ───────────────────────────────────────────────────────

export default function NewIntakePage() {
  const router = useRouter();
  const { token, activeFirm, profile } = useProfessionalAuth();
  const { toast } = useToast();

  const [step, setStep] = useState<1 | 2>(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdSession, setCreatedSession] = useState<CreatedSession | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState<IntakeTemplateId>("comprehensive-custody");
  const [formData, setFormData] = useState({
    client_name: "",
    client_email: "",
    client_phone: "",
    notes: "",
    send_email: true,
  });

  const userTier = profile?.subscription_tier || "starter";
  const isPaid = !["starter", ""].includes(userTier);

  const selectedTemplate = useMemo(
    () => INTAKE_TEMPLATES.find((t) => t.id === selectedTemplateId),
    [selectedTemplateId]
  );

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // The shared Switch renders a <button> without type="button", so inside
    // this form a click on it would also submit. Ignore that submit.
    const submitter = (e.nativeEvent as SubmitEvent).submitter;
    if (submitter?.id === SWITCH_ID) return;
    if (!token) return;

    setIsSubmitting(true);
    try {
      const response = await fetch(`${API_BASE}/api/v1/professional/intake/sessions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: formData.client_name,
          client_email: formData.client_email,
          client_phone: formData.client_phone || null,
          intake_type: selectedTemplate?.formTargets[0] || "custody",
          template_id: selectedTemplateId,
          notes: formData.notes || null,
          target_forms: selectedTemplate?.formTargets || [],
          firm_id: activeFirm?.id,
          send_email: formData.send_email,
        }),
      });

      if (response.ok) {
        const data = await response.json();
        setCreatedSession(data);
        toast({
          title: "Intake created",
          description: formData.send_email
            ? `Link sent to ${formData.client_email}.`
            : "Copy the link to share with your client.",
        });
      } else {
        const error: { detail?: unknown } = await response.json().catch(() => ({}));
        const detail = typeof error.detail === "string" ? `${error.detail}. ` : "";
        throw new Error(`We couldn't create the intake. ${detail}Check the client's details and try again.`);
      }
    } catch (error: unknown) {
      toast({
        title: "Intake not created",
        description: error instanceof Error && error.message
          ? error.message
          : "We couldn't create the intake. Check your connection and try again.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const copyLink = () => {
    if (createdSession?.intake_link) {
      navigator.clipboard.writeText(createdSession.intake_link);
      toast({ title: "Link copied", description: "The intake link is on your clipboard." });
    }
  };

  const resetForm = () => {
    setCreatedSession(null);
    setStep(1);
    setSelectedTemplateId("comprehensive-custody");
    setFormData({ client_name: "", client_email: "", client_phone: "", notes: "", send_email: true });
  };

  // ── Success ─────────────────────────────────────────────────────────

  if (createdSession) {
    return (
      <div className="max-w-lg mx-auto space-y-6">
        <Link href="/professional/intake" className="inline-flex items-center gap-1.5 min-h-11 text-sm text-cg-sage hover:text-cg-sage-dark font-medium">
          <ArrowLeft className="h-4 w-4" /> Back to intake center
        </Link>

        <div className="rounded-2xl border border-cg-sage/20 bg-background p-8 text-center" role="status">
          <CheckCircle2 className="mx-auto h-8 w-8 text-cg-sage mb-4" />
          <h2 className="text-lg font-bold text-foreground">Intake created</h2>
          <p className="text-sm text-muted-foreground mt-1.5">
            {formData.send_email
              ? `Email sent to ${createdSession.client_email}.`
              : "Share the link below with your client."}
          </p>
          {selectedTemplate && (
            <p className="flex items-center justify-center gap-1.5 text-sm text-cg-sage font-medium mt-2">
              <TemplateIcon id={selectedTemplate.id} className="h-4 w-4" />
              {selectedTemplate.name} · about {selectedTemplate.estimatedTime} minutes
            </p>
          )}

          <div className="bg-white border border-border rounded-xl p-3 mt-5 text-left">
            <Label htmlFor="created-intake-link" className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">Client link</Label>
            <div className="flex items-center gap-2 mt-1.5">
              <Input id="created-intake-link" value={createdSession.intake_link} readOnly className="font-mono text-sm border-border bg-muted" />
              <Button aria-label="Copy intake link" variant="outline" size="icon" onClick={copyLink} className="rounded-lg shrink-0 border-border">
                <Copy className="h-4 w-4" />
              </Button>
              <Button aria-label="Open intake link in a new tab" variant="outline" size="icon" onClick={() => window.open(createdSession.intake_link, "_blank")} className="rounded-lg shrink-0 border-border">
                <ExternalLink className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap justify-center gap-3 mt-6">
            <Button variant="outline" onClick={resetForm} className="rounded-xl border-border">Create another intake</Button>
            <Button onClick={() => router.push(`/professional/intake/${createdSession.id}`)} className="rounded-xl">View session</Button>
          </div>
        </div>
      </div>
    );
  }

  // ── Step 1: Template Selection ────────────────────────────────────

  if (step === 1) {
    const freeTemplates = INTAKE_TEMPLATES.filter((t) => t.tier === "free");
    const paidTemplates = INTAKE_TEMPLATES.filter((t) => t.tier === "paid");

    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <Link href="/professional/intake" className="inline-flex items-center gap-1.5 min-h-11 text-sm text-cg-sage hover:text-cg-sage-dark font-medium">
          <ArrowLeft className="h-4 w-4" /> Back to intake center
        </Link>

        {/* Header */}
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="font-serif text-2xl font-bold text-foreground tracking-tight">New ARIA intake</h1>
            <p className="text-sm text-muted-foreground mt-1">Choose a template to guide the client conversation.</p>
          </div>
          <StepIndicator current={1} />
        </div>

        {/* Free Templates */}
        <section aria-labelledby="intake-templates-heading">
          <div className="flex items-center gap-2 mb-3">
            <Sparkles className="h-4 w-4 text-cg-sage" />
            <h2 id="intake-templates-heading" className="text-sm font-semibold text-foreground">Intake templates</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {freeTemplates.map((t) => (
              <TemplateCard key={t.id} template={t} isSelected={selectedTemplateId === t.id} isLocked={false} onSelect={() => setSelectedTemplateId(t.id)} />
            ))}
          </div>
        </section>

        {/* Paid Templates */}
        {paidTemplates.length > 0 && (
          <section aria-labelledby="professional-templates-heading">
            <div className="flex items-center gap-2 mb-3">
              <Crown className="h-4 w-4 text-cg-amber" />
              <h2 id="professional-templates-heading" className="text-sm font-semibold text-foreground">Professional templates</h2>
              {!isPaid && (
                <Badge className="text-xs bg-cg-amber-subtle text-cg-amber-deep border border-cg-amber-tint/60 font-semibold">
                  Upgrade required
                </Badge>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {paidTemplates.map((t) => (
                <TemplateCard key={t.id} template={t} isSelected={selectedTemplateId === t.id} isLocked={!isPaid} onSelect={() => setSelectedTemplateId(t.id)} />
              ))}
            </div>
          </section>
        )}

        {/* Continue */}
        <div className="flex justify-end gap-3 pt-2">
          <Button variant="outline" onClick={() => router.push("/professional/intake")} className="rounded-xl border-border">Cancel</Button>
          <Button onClick={() => setStep(2)} className="rounded-xl gap-2">
            Continue to client details <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    );
  }

  // ── Step 2: Client Details ────────────────────────────────────────

  return (
    <div className="max-w-xl mx-auto space-y-6">
      <button type="button" onClick={() => setStep(1)} className="inline-flex items-center gap-1.5 min-h-11 text-sm text-cg-sage hover:text-cg-sage-dark font-medium">
        <ArrowLeft className="h-4 w-4" /> Back to templates
      </button>

      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl font-bold text-foreground tracking-tight">Client details</h1>
          <p className="text-sm text-muted-foreground mt-1">Enter the client&apos;s details to create their intake link.</p>
        </div>
        <StepIndicator current={2} />
      </div>

      {/* Selected template chip */}
      {selectedTemplate && (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-background border border-cg-sage/10 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <TemplateIcon id={selectedTemplate.id} className="h-5 w-5 text-cg-sage shrink-0" />
            <div>
              <p className="text-sm font-semibold text-foreground">{selectedTemplate.name}</p>
              <p className="text-xs text-muted-foreground">
                {selectedTemplate.estimatedTime} min · {selectedTemplate.sections.length} sections
                {selectedTemplate.formTargets.length > 0 && ` · ${selectedTemplate.formTargets.join(", ")}`}
              </p>
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setStep(1)} className="text-sm text-cg-sage hover:text-cg-sage-dark hover:bg-cg-sage/5 rounded-lg">
            Change template
          </Button>
        </div>
      )}

      {/* Form */}
      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="rounded-2xl border border-border bg-white p-6 space-y-5">
          {/* Name + Email row */}
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="client_name" className="text-sm font-medium text-muted-foreground flex items-center gap-1.5">
                <User className="h-4 w-4" /> Client name <span aria-hidden="true" className="text-cg-error">*</span>
              </Label>
              <Input
                id="client_name"
                autoComplete="name"
                value={formData.client_name}
                onChange={(e) => setFormData((prev) => ({ ...prev, client_name: e.target.value }))}
                placeholder="Jane Smith"
                required
                className="border-border focus:border-cg-sage focus:ring-cg-sage rounded-lg"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="client_email" className="text-sm font-medium text-muted-foreground flex items-center gap-1.5">
                <Mail className="h-4 w-4" /> Client email <span aria-hidden="true" className="text-cg-error">*</span>
              </Label>
              <Input autoComplete="email"
                id="client_email"
                type="email"
                value={formData.client_email}
                onChange={(e) => setFormData((prev) => ({ ...prev, client_email: e.target.value }))}
                placeholder="jane@example.com"
                required
                className="border-border focus:border-cg-sage focus:ring-cg-sage rounded-lg"
              />
            </div>
          </div>

          {/* Phone */}
          <div className="space-y-1.5">
            <Label htmlFor="client_phone" className="text-sm font-medium text-muted-foreground flex items-center gap-1.5">
              <Phone className="h-4 w-4" /> Client phone <span className="font-normal">(optional)</span>
            </Label>
            <Input autoComplete="tel"
              id="client_phone"
              type="tel"
              value={formData.client_phone}
              onChange={(e) => setFormData((prev) => ({ ...prev, client_phone: e.target.value }))}
              placeholder="(555) 123-4567"
              className="border-border focus:border-cg-sage focus:ring-cg-sage rounded-lg"
            />
          </div>

          {/* Notes */}
          <div className="space-y-1.5">
            <Label htmlFor="notes" className="text-sm font-medium text-muted-foreground flex items-center gap-1.5">
              <StickyNote className="h-4 w-4" /> Internal notes <span className="font-normal">(optional)</span>
            </Label>
            <Textarea
              id="notes"
              aria-describedby="notes-help"
              value={formData.notes}
              onChange={(e) => setFormData((prev) => ({ ...prev, notes: e.target.value }))}
              placeholder="Notes for your team about this intake"
              rows={3}
              className="border-border focus:border-cg-sage focus:ring-cg-sage rounded-lg resize-none"
            />
            <p id="notes-help" className="text-xs text-muted-foreground">Not shared with the client.</p>
          </div>

          {/* Send email toggle */}
          <div className="flex items-center justify-between gap-4 rounded-xl bg-muted px-4 py-3">
            <div>
              <Label htmlFor={SWITCH_ID} className="text-sm font-medium text-foreground">Send email invitation</Label>
              <p id="send-email-help" className="text-xs text-muted-foreground mt-0.5">We email the intake link to your client when you create the intake.</p>
            </div>
            <Switch
              id={SWITCH_ID}
              checked={formData.send_email}
              onCheckedChange={(checked) => setFormData((prev) => ({ ...prev, send_email: checked }))}
            />
          </div>
        </div>

        {/* ARIA info */}
        <div className="rounded-xl bg-background border border-cg-sage/10 p-4">
          <div className="flex items-start gap-3">
            <Sparkles className="h-4 w-4 text-cg-sage mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-foreground">Guided by ARIA</p>
              <p className="text-sm text-muted-foreground mt-0.5 leading-relaxed">
                Your client has a guided conversation with ARIA using <strong>{selectedTemplate?.name}</strong>.
                You receive a summary, the extracted data and recommended next steps.
              </p>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={() => setStep(1)} className="rounded-xl border-border">Back</Button>
          <Button
            type="submit"
            disabled={isSubmitting || !formData.client_name || !formData.client_email}
            className="rounded-xl gap-2 min-w-[140px]"
          >
            {isSubmitting ? <><Loader2 className="h-4 w-4 animate-spin" /> Creating intake…</> : <><Send className="h-4 w-4" /> Create intake</>}
          </Button>
        </div>
      </form>
    </div>
  );
}
