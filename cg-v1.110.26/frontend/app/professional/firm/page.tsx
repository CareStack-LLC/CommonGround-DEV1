"use client";

import { useState, useEffect, useCallback } from "react";
import { FirmAuditLog } from "@/components/professional/firm/audit-log";
import { useProfessionalAuth } from "../layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  Building2,
  Save,
  Globe,
  MapPin,
  Phone,
  Mail,
  Palette,
  Users,
  ArrowRight,
  FileText,
  BarChart3,
  Inbox,
  Clock,
} from "lucide-react";
import Link from "next/link";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const FIRM_TYPES = [
  { value: "law_firm", label: "Law Firm" },
  { value: "mediation_practice", label: "Mediation Practice" },
  { value: "court_services", label: "Court Services" },
  { value: "solo_practice", label: "Solo Practice" },
];

interface FirmDetails {
  id: string;
  name: string;
  slug: string;
  firm_type: string;
  email: string;
  phone: string | null;
  website: string | null;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  state: string;
  zip_code: string | null;
  logo_url: string | null;
  primary_color: string | null;
  is_public: boolean;
  is_active: boolean;
  subscription_tier: string;
  subscription_status: string;
  member_count: number;
}

export default function FirmSettingsPage() {
  const { token, activeFirm } = useProfessionalAuth();
  const { toast } = useToast();
  const [firm, setFirm] = useState<FirmDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    firm_type: "",
    email: "",
    phone: "",
    website: "",
    address_line1: "",
    address_line2: "",
    city: "",
    state: "",
    zip_code: "",
    primary_color: "#4F46E5",
    is_public: false,
  });

  const fetchFirmDetails = useCallback(async () => {
    if (!activeFirm) return;
    try {
      const response = await fetch(`${API_BASE}/api/v1/professional/firms/${activeFirm.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.ok) {
        const data: FirmDetails = await response.json();
        setFirm(data);
        setFormData({
          name: data.name || "",
          firm_type: data.firm_type || "law_firm",
          email: data.email || "",
          phone: data.phone || "",
          website: data.website || "",
          address_line1: data.address_line1 || "",
          address_line2: data.address_line2 || "",
          city: data.city || "",
          state: data.state || "",
          zip_code: data.zip_code || "",
          primary_color: data.primary_color || "#4F46E5",
          is_public: data.is_public || false,
        });
      }
    } catch (err) {
      console.error("Error fetching firm:", err);
    } finally {
      setIsLoading(false);
    }
  }, [activeFirm, token]);

  useEffect(() => {
    if (!token || !activeFirm) return;
    const run = async () => {
      await fetchFirmDetails();
    };
    run();
  }, [token, activeFirm, fetchFirmDetails]);

  const handleSave = async () => {
    if (!activeFirm) return;
    setIsSaving(true);
    try {
      const response = await fetch(`${API_BASE}/api/v1/professional/firms/${activeFirm.id}`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(formData),
      });
      if (response.ok) {
        toast({
          title: "Settings saved",
          description: "Your firm settings have been updated.",
        });
        fetchFirmDetails();
      } else {
        throw new Error("Failed to save");
      }
    } catch {
      toast({
        title: "Settings not saved",
        description: "We couldn't save your firm settings. Check your connection and try again.",
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  if (!activeFirm) {
    return (
      <div className="p-6">
        <Card>
          <CardContent className="p-8 text-center">
            <Building2 className="h-12 w-12 mx-auto text-muted-foreground mb-4" aria-hidden="true" />
            <h2 className="text-lg font-semibold mb-2">No firm selected</h2>
            <p className="text-muted-foreground mb-4">Choose a firm from the header to manage its settings.</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="p-6 space-y-4" role="status" aria-live="polite">
        <span className="sr-only">Loading firm settings…</span>
        <div className="h-8 w-48 bg-muted animate-pulse rounded" />
        <Card>
          <CardContent className="p-6 space-y-4">
            <div className="h-10 bg-muted animate-pulse rounded" />
            <div className="h-10 bg-muted animate-pulse rounded" />
            <div className="h-10 bg-muted animate-pulse rounded" />
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground tracking-tight">Firm settings</h1>
          <p className="text-sm text-muted-foreground mt-1">Manage your firm profile and preferences.</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge className="bg-cg-sage-subtle text-foreground border-0 text-xs font-medium capitalize">
            {firm?.subscription_tier === "professional" ? "Professional" : firm?.subscription_tier}
          </Badge>
          <Badge className={`text-xs capitalize ${firm?.subscription_status === "active" ? "bg-cg-sage-subtle text-cg-sage-dark border-0" : "bg-muted text-muted-foreground border-0"}`}>
            {firm?.subscription_status || "trial"}
          </Badge>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {[
          { href: "/professional/firm/team", icon: Users, label: "Team members", desc: `${firm?.member_count ?? 0} ${(firm?.member_count ?? 0) === 1 ? "member" : "members"}` },
          { href: "/professional/firm/templates", icon: FileText, label: "Templates", desc: "Intake and agreement templates" },
          { href: "/professional/firm/analytics", icon: BarChart3, label: "Analytics", desc: "Firm workload and trends" },
          { href: "/professional/firm/queue", icon: Inbox, label: "Case queue", desc: "Assign incoming cases" },
        ].map((item) => (
          <Link key={item.href} href={item.href} className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage focus-visible:ring-offset-2">
            <Card className="border border-border hover:border-cg-sage/40 transition-colors cursor-pointer rounded-xl">
              <CardContent className="p-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <item.icon className="h-5 w-5 text-cg-sage" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-semibold text-foreground">{item.label}</p>
                    <p className="text-sm text-muted-foreground">{item.desc}</p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>

      {/* Basic Info */}
      <Card className="mb-6 border border-border rounded-2xl">
        <CardHeader className="border-b border-border">
          <CardTitle className="text-foreground">Basic information</CardTitle>
          <CardDescription className="font-sans">Your firm's public profile.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="name">Firm name</Label>
              <Input
                id="name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="Acme Law Firm"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="firm_type">Firm type</Label>
              <Select
                value={formData.firm_type}
                onValueChange={(value) => setFormData({ ...formData, firm_type: value })}
              >
                <SelectTrigger id="firm_type">
                  <SelectValue placeholder="Select type" />
                </SelectTrigger>
                <SelectContent>
                  {FIRM_TYPES.map((type) => (
                    <SelectItem key={type.value} value={type.value}>
                      {type.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="email">
                <Mail className="h-4 w-4 inline mr-1" aria-hidden="true" />
                Email
              </Label>
              <Input autoComplete="email"
                id="email"
                type="email"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                placeholder="contact@acmelaw.com"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="phone">
                <Phone className="h-4 w-4 inline mr-1" aria-hidden="true" />
                Phone
              </Label>
              <Input
                id="phone"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                placeholder="(555) 123-4567"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="website">
              <Globe className="h-4 w-4 inline mr-1" aria-hidden="true" />
              Website
            </Label>
            <Input
              id="website"
              value={formData.website}
              onChange={(e) => setFormData({ ...formData, website: e.target.value })}
              placeholder="https://acmelaw.com"
            />
          </div>
        </CardContent>
      </Card>

      {/* Address */}
      <Card className="mb-6 border border-border rounded-2xl">
        <CardHeader className="border-b border-border">
          <CardTitle className="text-foreground">
            <MapPin className="h-5 w-5 inline mr-2 text-foreground" aria-hidden="true" />
            Address
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="address_line1">Street address</Label>
            <Input
              id="address_line1"
              value={formData.address_line1}
              onChange={(e) => setFormData({ ...formData, address_line1: e.target.value })}
              placeholder="123 Main Street"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="address_line2">Suite or unit</Label>
            <Input
              id="address_line2"
              value={formData.address_line2}
              onChange={(e) => setFormData({ ...formData, address_line2: e.target.value })}
              placeholder="Suite 200"
            />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="space-y-2 col-span-2">
              <Label htmlFor="city">City</Label>
              <Input
                id="city"
                value={formData.city}
                onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                placeholder="Los Angeles"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="state">State</Label>
              <Input
                id="state"
                value={formData.state}
                onChange={(e) => setFormData({ ...formData, state: e.target.value })}
                placeholder="CA"
                maxLength={2}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="zip_code">ZIP Code</Label>
              <Input
                id="zip_code"
                value={formData.zip_code}
                onChange={(e) => setFormData({ ...formData, zip_code: e.target.value })}
                placeholder="90001"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Branding & Visibility */}
      <Card className="mb-6 border border-border rounded-2xl">
        <CardHeader className="border-b border-border">
          <CardTitle className="text-foreground">
            <Palette className="h-5 w-5 inline mr-2 text-foreground" aria-hidden="true" />
            Branding and visibility
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="space-y-1">
              <Label htmlFor="is_public">Directory listing</Label>
              <p className="text-sm text-muted-foreground">
                Show your firm in the public professional directory.
              </p>
            </div>
            <Switch
              id="is_public"
              checked={formData.is_public}
              onCheckedChange={(checked) => setFormData({ ...formData, is_public: checked })}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="primary_color">Brand color</Label>
            <div className="flex items-center gap-3">
              <input
                type="color"
                id="primary_color"
                value={formData.primary_color}
                onChange={(e) => setFormData({ ...formData, primary_color: e.target.value })}
                className="h-11 w-16 rounded border cursor-pointer"
              />
              <Input
                aria-label="Brand color hex code"
                value={formData.primary_color}
                onChange={(e) => setFormData({ ...formData, primary_color: e.target.value })}
                placeholder="#4F46E5"
                className="w-32"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Activity Log */}
      <Card className="mb-6 border border-border rounded-2xl">
        <CardHeader className="border-b border-border">
          <CardTitle className="text-foreground">
            <Clock className="h-5 w-5 inline mr-2 text-foreground" aria-hidden="true" />
            Recent activity
          </CardTitle>
          <CardDescription className="font-sans">Audit log of firm actions.</CardDescription>
        </CardHeader>
        <CardContent>
          <FirmAuditLog firmId={activeFirm.id} token={token || ""} />
        </CardContent>
      </Card>

      {/* Save Button */}
      <div className="flex justify-end">
        <Button onClick={handleSave} disabled={isSaving} className="font-semibold">
          <Save className="h-4 w-4" aria-hidden="true" />
          {isSaving ? "Saving firm settings…" : "Save firm settings"}
        </Button>
      </div>
    </div>
  );
}
