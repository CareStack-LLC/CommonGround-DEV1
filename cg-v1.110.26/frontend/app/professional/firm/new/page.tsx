"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
    Building2, ArrowLeft, ArrowRight, Check, Loader2,
    Globe, Mail, Phone, MapPin, Users,
    Scale, User, Briefcase, ShieldCheck,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useProfessionalAuth } from "../../layout";
import { useToast } from "@/hooks/use-toast";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const FIRM_TYPES = [
    { value: "law_firm", label: "Law firm", icon: <Scale className="h-5 w-5" aria-hidden="true" />, description: "Full-service legal representation" },
    { value: "mediation_practice", label: "Mediation practice", icon: <Users className="h-5 w-5" aria-hidden="true" />, description: "Neutral dispute resolution" },
    { value: "solo_practice", label: "Solo practice", icon: <User className="h-5 w-5" aria-hidden="true" />, description: "Independent practitioner" },
    { value: "court_services", label: "Court services", icon: <ShieldCheck className="h-5 w-5" aria-hidden="true" />, description: "Court-appointed services" },
    { value: "consulting", label: "Consulting", icon: <Briefcase className="h-5 w-5" aria-hidden="true" />, description: "Advisory and consulting" },
];

const STEPS = [
    { id: "type", label: "Firm type", icon: <Building2 className="h-4 w-4" /> },
    { id: "info", label: "Basic info", icon: <Mail className="h-4 w-4" /> },
    { id: "location", label: "Location", icon: <MapPin className="h-4 w-4" /> },
    { id: "review", label: "Review", icon: <Check className="h-4 w-4" /> },
];

export default function NewFirmPage() {
    const router = useRouter();
    const { token } = useProfessionalAuth();
    const { toast } = useToast();
    const [step, setStep] = useState(0);
    const [loading, setLoading] = useState(false);

    const [form, setForm] = useState({
        firm_type: "",
        name: "",
        email: "",
        phone: "",
        website: "",
        address_line1: "",
        city: "",
        state: "",
        zip_code: "",
        primary_color: "#0f766e",
        is_public: false,
    });

    const update = (k: string, v: string | boolean) => setForm((p) => ({ ...p, [k]: v }));

    const canProceed = () => {
        if (step === 0) return !!form.firm_type;
        if (step === 1) return !!form.name && !!form.email;
        if (step === 2) return !!form.city && !!form.state;
        return true;
    };

    const handleCreate = async () => {
        if (!token) return;
        setLoading(true);
        try {
            const res = await fetch(`${API_BASE}/api/v1/professional/firms`, {
                method: "POST",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                body: JSON.stringify(form),
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(
                    typeof err.detail === "string"
                        ? err.detail
                        : "We couldn't create the firm. Check the details and try again."
                );
            }
            await res.json();
            toast({ title: "Firm created", description: `${form.name} is ready.` });
            router.push(`/professional/firm`);
        } catch (e: unknown) {
            toast({
                title: "Firm not created",
                description: e instanceof Error ? e.message : "We couldn't create the firm. Check your connection and try again.",
                variant: "destructive",
            });
        } finally {
            setLoading(false);
        }
    };


    return (
        <div className="max-w-2xl mx-auto">
            {/* Back link */}
            <Link
                href="/professional/firm"
                className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground mb-6 min-h-11"
            >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back to firm settings
            </Link>

            {/* Header */}
            <div className="flex items-center gap-4 mb-8">
                <Building2 className="h-7 w-7 text-cg-slate" aria-hidden="true" />
                <div>
                    <h1 className="text-2xl font-bold text-foreground">Create a new firm</h1>
                    <p className="text-muted-foreground">Set up your law firm or practice on CommonGround.</p>
                </div>
            </div>

            {/* Step indicator */}
            <ol className="flex items-center gap-0 mb-8" aria-label={`Step ${step + 1} of ${STEPS.length}: ${STEPS[step].label}`}>
                {STEPS.map((s, i) => (
                    <li key={s.id} className="flex items-center flex-1" aria-current={i === step ? "step" : undefined}>
                        <div className={`flex items-center gap-2 ${i <= step ? "text-[var(--portal-primary)]" : "text-muted-foreground"}`}>
                            <div className={`w-8 h-8 rounded-full flex items-center justify-center border-2 transition-colors text-sm font-bold
                ${i < step ? "bg-[var(--portal-primary)] border-[var(--portal-primary)] text-white"
                                    : i === step ? "border-[var(--portal-primary)] text-[var(--portal-primary)]"
                                        : "border-border text-muted-foreground"}`}>
                                {i < step ? <Check className="h-4 w-4" aria-label="Completed" /> : i + 1}
                            </div>
                            <span className={`text-sm font-semibold hidden sm:block ${i === step ? "text-foreground" : ""}`}>
                                {s.label}
                            </span>
                        </div>
                        {i < STEPS.length - 1 && (
                            <div className={`flex-1 h-0.5 mx-2 ${i < step ? "bg-[var(--portal-primary)]" : "bg-border"}`} aria-hidden="true" />
                        )}
                    </li>
                ))}
            </ol>

            {/* Step Content */}
            <Card className="border-border">
                <CardContent className="pt-6 pb-4">
                    {/* Step 0: Type */}
                    {step === 0 && (
                        <div className="space-y-4">
                            <div>
                                <h2 className="text-lg font-semibold text-foreground mb-1">What type of firm is this?</h2>
                                <p className="text-sm text-muted-foreground">This helps us tailor the portal to your practice.</p>
                            </div>
                            <div className="grid gap-3" role="radiogroup" aria-label="Firm type">
                                {FIRM_TYPES.map((t) => (
                                    <button
                                        key={t.value}
                                        type="button"
                                        role="radio"
                                        aria-checked={form.firm_type === t.value}
                                        onClick={() => update("firm_type", t.value)}
                                        className={`flex items-center gap-4 p-4 rounded-xl border-2 text-left transition-colors ${form.firm_type === t.value
                                                ? "border-[var(--portal-primary)] bg-[var(--portal-primary)]/5"
                                                : "border-border hover:bg-muted"
                                            }`}
                                    >
                                        <span className={form.firm_type === t.value ? "text-[var(--portal-primary)]" : "text-muted-foreground"}>
                                            {t.icon}
                                        </span>
                                        <div>
                                            <p className="font-semibold text-foreground">{t.label}</p>
                                            <p className="text-sm text-muted-foreground">{t.description}</p>
                                        </div>
                                        {form.firm_type === t.value && (
                                            <div className="ml-auto p-1 bg-[var(--portal-primary)] text-white rounded-full" aria-hidden="true">
                                                <Check className="h-3.5 w-3.5" />
                                            </div>
                                        )}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Step 1: Basic Info */}
                    {step === 1 && (
                        <div className="space-y-5">
                            <div>
                                <h2 className="text-lg font-semibold text-foreground mb-1">Basic information</h2>
                                <p className="text-sm text-muted-foreground">This information will appear on your firm profile.</p>
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="firm-name">Firm name (required)</Label>
                                <Input
                                    id="firm-name"
                                    value={form.name}
                                    onChange={(e) => update("name", e.target.value)}
                                    placeholder="e.g. Smith & Associates Family Law"
                                    autoFocus
                                    required
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="firm-email">Primary email (required)</Label>
                                <Input autoComplete="email"
                                    id="firm-email"
                                    type="email"
                                    value={form.email}
                                    onChange={(e) => update("email", e.target.value)}
                                    placeholder="contact@yourfirm.com"
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-1.5">
                                    <Label htmlFor="firm-phone">Phone</Label>
                                    <Input
                                        id="firm-phone"
                                        value={form.phone}
                                        onChange={(e) => update("phone", e.target.value)}
                                        placeholder="(555) 000-0000"
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <Label htmlFor="firm-website">Website</Label>
                                    <Input
                                        id="firm-website"
                                        value={form.website}
                                        onChange={(e) => update("website", e.target.value)}
                                        placeholder="https://yourfirm.com"
                                    />
                                </div>
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="firm-color">Brand color</Label>
                                <div className="flex items-center gap-3">
                                    <input
                                        id="firm-color"
                                        type="color"
                                        value={form.primary_color}
                                        onChange={(e) => update("primary_color", e.target.value)}
                                        aria-describedby="firm-color-hint"
                                        className="w-12 h-11 rounded-lg border border-border cursor-pointer p-0.5"
                                    />
                                    <span className="text-sm text-muted-foreground font-mono">{form.primary_color}</span>
                                    <span id="firm-color-hint" className="text-sm text-muted-foreground">Used in client-facing documents</span>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Step 2: Location */}
                    {step === 2 && (
                        <div className="space-y-5">
                            <div>
                                <h2 className="text-lg font-semibold text-foreground mb-1">Office location</h2>
                                <p className="text-sm text-muted-foreground">Used for jurisdiction matching and client display.</p>
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="address">Street address</Label>
                                <Input
                                    id="address"
                                    value={form.address_line1}
                                    onChange={(e) => update("address_line1", e.target.value)}
                                    placeholder="123 Main Street, Suite 100"
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-1.5">
                                    <Label htmlFor="city">City (required)</Label>
                                    <Input
                                        id="city"
                                        value={form.city}
                                        onChange={(e) => update("city", e.target.value)}
                                        placeholder="Los Angeles"
                                        autoFocus
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <Label htmlFor="firm-state">State (required)</Label>
                                    <Select value={form.state} onValueChange={(v) => update("state", v)}>
                                        <SelectTrigger id="firm-state">
                                            <SelectValue placeholder="Select state" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {["CA", "NY", "TX", "FL", "WA", "OR", "AZ", "CO", "NV", "IL", "PA", "OH", "GA", "NC", "VA"].map((s) => (
                                                <SelectItem key={s} value={s}>{s}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="zip">ZIP code</Label>
                                <Input
                                    id="zip"
                                    value={form.zip_code}
                                    onChange={(e) => update("zip_code", e.target.value)}
                                    placeholder="90001"
                                    className="max-w-32"
                                />
                            </div>
                        </div>
                    )}

                    {/* Step 3: Review */}
                    {step === 3 && (
                        <div className="space-y-5">
                            <div>
                                <h2 className="text-lg font-semibold text-foreground mb-1">Review and create</h2>
                                <p className="text-sm text-muted-foreground">Confirm your firm details before creating.</p>
                            </div>
                            <div className="bg-muted border border-border rounded-xl p-5 space-y-3">
                                <div className="flex items-center gap-3 pb-3 border-b border-border">
                                    <div
                                        className="p-2.5 rounded-xl text-white"
                                        style={{ backgroundColor: form.primary_color }}
                                        aria-hidden="true"
                                    >
                                        <Building2 className="h-5 w-5" />
                                    </div>
                                    <div>
                                        <p className="font-bold text-foreground text-lg">{form.name}</p>
                                        <Badge variant="outline" className="text-xs">
                                            {FIRM_TYPES.find((t) => t.value === form.firm_type)?.label}
                                        </Badge>
                                    </div>
                                </div>
                                <div className="grid grid-cols-2 gap-3 text-sm">
                                    <div className="flex items-center gap-2 text-muted-foreground">
                                        <Mail className="h-4 w-4 shrink-0" aria-label="Email" />
                                        {form.email}
                                    </div>
                                    {form.phone && (
                                        <div className="flex items-center gap-2 text-muted-foreground">
                                            <Phone className="h-4 w-4 shrink-0" aria-label="Phone" />
                                            {form.phone}
                                        </div>
                                    )}
                                    {form.city && (
                                        <div className="flex items-center gap-2 text-muted-foreground">
                                            <MapPin className="h-4 w-4 shrink-0" aria-label="Location" />
                                            {form.city}, {form.state} {form.zip_code}
                                        </div>
                                    )}
                                    {form.website && (
                                        <div className="flex items-center gap-2 text-muted-foreground">
                                            <Globe className="h-4 w-4 shrink-0" aria-label="Website" />
                                            {form.website}
                                        </div>
                                    )}
                                </div>
                            </div>
                            <p className="text-sm text-muted-foreground">
                                You can update all details from Firm settings after creation. You&apos;ll be set as the owner.
                            </p>
                        </div>
                    )}
                </CardContent>

                {/* Navigation Footer */}
                <div className="flex items-center justify-between px-6 py-4 border-t border-border">
                    <Button
                        variant="outline"
                        onClick={() => step > 0 ? setStep((s) => s - 1) : router.push("/professional/firm")}
                    >
                        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                        {step === 0 ? "Cancel" : "Back"}
                    </Button>

                    {step < STEPS.length - 1 ? (
                        <Button
                            onClick={() => setStep((s) => s + 1)}
                            disabled={!canProceed()}
                            className="gap-2"
                        >
                            Continue
                            <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </Button>
                    ) : (
                        <Button
                            onClick={handleCreate}
                            disabled={loading}
                            className="gap-2"
                        >
                            {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Building2 className="h-4 w-4" aria-hidden="true" />}
                            {loading ? "Creating firm…" : "Create firm"}
                        </Button>
                    )}
                </div>
            </Card>
        </div>
    );
}
