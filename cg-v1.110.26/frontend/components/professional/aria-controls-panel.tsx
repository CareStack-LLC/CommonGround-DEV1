"use client";

import { useState, useEffect } from "react";
import {
  Bot,
  Shield,
  AlertTriangle,
  MessageSquare,
  Settings,
  Save,
  RotateCcw,
  TrendingUp,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface ARIAControlsPanelProps {
  open: boolean;
  onClose: () => void;
  familyFileId: string;
  caseName: string;
  token: string;
}

interface ARIASettings {
  rewrite_strictness: number; // 1-10 scale
  auto_flag_hostile: boolean;
  structured_only_mode: boolean;
  silent_handoff_mode: boolean;
  enable_mediation_suggestions: boolean;
  custom_keywords?: string[];
  intervention_threshold: number; // 0.0-1.0 toxicity score
}

interface InterventionStats {
  total_interventions?: number;
  trend?: string;
}

interface Intervention {
  category?: string;
  created_at: string;
  original_text?: string;
  rewritten_text?: string;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

function formatFullDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date not recorded";
  return date.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function excerpt(text?: string) {
  if (!text) return "";
  return text.length > 100 ? `${text.substring(0, 100)}…` : text;
}

const TOGGLES: {
  key: "auto_flag_hostile" | "structured_only_mode" | "silent_handoff_mode" | "enable_mediation_suggestions";
  id: string;
  title: string;
  description: string;
  Icon: typeof Bot;
  iconClass: string;
}[] = [
  {
    key: "auto_flag_hostile",
    id: "aria-auto-flag",
    title: "Flag hostile messages",
    description: "ARIA flags messages with a hostile tone for your review.",
    Icon: AlertTriangle,
    iconClass: "text-cg-amber",
  },
  {
    key: "structured_only_mode",
    id: "aria-structured-only",
    title: "Structured messages only",
    description: "Parents can send pre-written message templates only.",
    Icon: MessageSquare,
    iconClass: "text-foreground",
  },
  {
    key: "silent_handoff_mode",
    id: "aria-silent-handoff",
    title: "Silent handoff (one-tap GPS check-in)",
    description: "Parents complete handoffs without meeting, using one-tap GPS check-in.",
    Icon: Shield,
    iconClass: "text-cg-slate",
  },
  {
    key: "enable_mediation_suggestions",
    id: "aria-mediation",
    title: "Mediation suggestions",
    description: "ARIA suggests calmer ways to respond when a conversation becomes tense.",
    Icon: Bot,
    iconClass: "text-cg-sage",
  },
];

export function ARIAControlsPanel({
  open,
  onClose,
  familyFileId,
  caseName,
  token,
}: ARIAControlsPanelProps) {
  const [settings, setSettings] = useState<ARIASettings>({
    rewrite_strictness: 5,
    auto_flag_hostile: true,
    structured_only_mode: false,
    silent_handoff_mode: false,
    enable_mediation_suggestions: true,
    intervention_threshold: 0.3,
  });

  const [originalSettings, setOriginalSettings] = useState<ARIASettings>(settings);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [interventionStats, setInterventionStats] = useState<InterventionStats | null>(null);
  const [recentInterventions, setRecentInterventions] = useState<Intervention[]>([]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const headers = { Authorization: `Bearer ${token}` };

    fetch(`${API_BASE}/api/v1/professional/cases/${familyFileId}/aria/settings`, { headers })
      .then(async (response) => {
        if (!response.ok || cancelled) return;
        const data: ARIASettings = await response.json();
        if (cancelled) return;
        setSettings(data);
        setOriginalSettings(data);
      })
      .catch((err) => console.error("Failed to fetch ARIA settings:", err));

    fetch(
      `${API_BASE}/api/v1/professional/cases/${familyFileId}/aria/interventions?limit=5`,
      { headers }
    )
      .then(async (response) => {
        if (!response.ok || cancelled) return;
        const data: { stats?: InterventionStats; recent?: Intervention[] } =
          await response.json();
        if (cancelled) return;
        setInterventionStats(data.stats ?? null);
        setRecentInterventions(data.recent || []);
      })
      .catch((err) => console.error("Failed to fetch intervention stats:", err));

    return () => {
      cancelled = true;
    };
  }, [open, familyFileId, token]);

  const handleSave = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const response = await fetch(
        `${API_BASE}/api/v1/professional/cases/${familyFileId}/aria/settings`,
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(settings),
        }
      );

      if (response.ok) {
        setOriginalSettings(settings);
        onClose();
      } else {
        setSaveError("We couldn't save these settings. Try again in a moment.");
      }
    } catch (err) {
      console.error("Failed to save ARIA settings:", err);
      setSaveError("We couldn't save these settings. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setSettings(originalSettings);
  };

  const hasChanges = JSON.stringify(settings) !== JSON.stringify(originalSettings);

  const getStrictnessLabel = (value: number) => {
    if (value <= 3) return "Minimal rewriting";
    if (value <= 5) return "Moderate rewriting";
    if (value <= 7) return "Strict rewriting";
    return "Maximum rewriting";
  };

  const getStrictnessDescription = (value: number) => {
    if (value <= 3)
      return "ARIA rewrites only threats and profanity. Most messages are sent as written.";
    if (value <= 5)
      return "ARIA rewrites hostile tone, accusations and blame.";
    if (value <= 7)
      return "ARIA rewrites all negative tone into neutral language.";
    return "ARIA rewrites every message into a neutral, business-like tone.";
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl font-semibold text-foreground">
            <Bot className="h-6 w-6 text-cg-amber" aria-hidden="true" />
            ARIA settings for {caseName}
          </DialogTitle>
          <DialogDescription>
            Set how ARIA reviews and rewrites messages between the parents in this case.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="settings" className="w-full">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="settings" className="gap-2">
              <Settings className="h-4 w-4" aria-hidden="true" />
              Settings
            </TabsTrigger>
            <TabsTrigger value="analysis" className="gap-2">
              <TrendingUp className="h-4 w-4" aria-hidden="true" />
              Recent activity
            </TabsTrigger>
          </TabsList>

          <TabsContent value="settings" className="space-y-6 mt-6">
            {/* Rewrite Strictness */}
            <div className="space-y-4">
              <div className="flex items-start justify-between">
                <div>
                  <Label
                    id="aria-strictness-label"
                    className="text-sm font-semibold text-foreground"
                  >
                    Rewrite strictness
                  </Label>
                  <p id="aria-strictness-help" className="text-sm text-muted-foreground mt-1">
                    How much ARIA rewrites messages before they are sent
                  </p>
                </div>
                <Badge className="bg-cg-amber-subtle text-cg-amber-dark border-cg-amber/30">
                  {getStrictnessLabel(settings.rewrite_strictness)}
                </Badge>
              </div>

              <div className="px-2">
                <Slider
                  value={[settings.rewrite_strictness]}
                  onValueChange={(value) =>
                    setSettings({ ...settings, rewrite_strictness: value[0] })
                  }
                  min={1}
                  max={10}
                  step={1}
                  aria-labelledby="aria-strictness-label"
                  aria-describedby="aria-strictness-help"
                  className="my-4"
                />
                <div className="flex justify-between text-sm text-muted-foreground">
                  <span>Minimal (1)</span>
                  <span className="font-semibold text-foreground">
                    {settings.rewrite_strictness}
                  </span>
                  <span>Maximum (10)</span>
                </div>
              </div>

              <Card className="border border-border bg-cg-slate-subtle/30">
                <CardContent className="py-3">
                  <p className="text-sm text-foreground">
                    {getStrictnessDescription(settings.rewrite_strictness)}
                  </p>
                </CardContent>
              </Card>
            </div>

            {/* Intervention Threshold */}
            <div className="space-y-4">
              <div>
                <Label
                  id="aria-threshold-label"
                  className="text-sm font-semibold text-foreground"
                >
                  Intervention threshold
                </Label>
                <p id="aria-threshold-help" className="text-sm text-muted-foreground mt-1">
                  Toxicity score (0.0–1.0) at which ARIA steps in
                </p>
              </div>

              <div className="px-2">
                <Slider
                  value={[settings.intervention_threshold * 100]}
                  onValueChange={(value) =>
                    setSettings({ ...settings, intervention_threshold: value[0] / 100 })
                  }
                  min={10}
                  max={90}
                  step={5}
                  aria-labelledby="aria-threshold-label"
                  aria-describedby="aria-threshold-help"
                  className="my-4"
                />
                <div className="flex justify-between text-sm text-muted-foreground">
                  <span>Low (0.1)</span>
                  <span className="font-semibold text-foreground">
                    {settings.intervention_threshold.toFixed(2)}
                  </span>
                  <span>High (0.9)</span>
                </div>
              </div>
            </div>

            {/* Toggle Settings */}
            <div className="space-y-3">
              {TOGGLES.map(({ key, id, title, description, Icon, iconClass }) => (
                <Card key={key} className="border border-border">
                  <CardContent className="py-4 flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <Icon className={`h-5 w-5 mt-0.5 ${iconClass}`} aria-hidden="true" />
                      <div>
                        <Label htmlFor={id} className="text-sm font-semibold text-foreground">
                          {title}
                        </Label>
                        <p className="text-sm text-muted-foreground mt-1">{description}</p>
                      </div>
                    </div>
                    <Switch
                      id={id}
                      checked={settings[key]}
                      onCheckedChange={(checked) =>
                        setSettings({ ...settings, [key]: checked })
                      }
                    />
                  </CardContent>
                </Card>
              ))}
            </div>

            {/* Warning for High-Risk Settings */}
            {(settings.structured_only_mode || settings.rewrite_strictness >= 9) && (
              <Card className="border border-cg-amber/30 bg-cg-amber-subtle">
                <CardContent className="py-3 flex items-start gap-2">
                  <AlertTriangle className="h-5 w-5 text-cg-amber shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-semibold text-cg-amber-dark mb-1">
                      These settings limit what parents can send
                    </p>
                    <p className="text-sm text-cg-amber-dark">
                      Use them for cases with a documented history of escalation.
                    </p>
                  </div>
                </CardContent>
              </Card>
            )}
          </TabsContent>

          <TabsContent value="analysis" className="space-y-6 mt-6">
            {/* Intervention Statistics */}
            {interventionStats && (
              <div className="grid grid-cols-2 gap-4">
                <Card className="border border-border">
                  <CardContent className="py-4">
                    <p className="text-sm text-muted-foreground mb-1">ARIA interventions</p>
                    <p className="text-2xl font-bold text-foreground">
                      {interventionStats.total_interventions || 0}
                    </p>
                    <p className="text-sm text-muted-foreground mt-1">Last 30 days</p>
                  </CardContent>
                </Card>

                <Card className="border border-border">
                  <CardContent className="py-4">
                    <p className="text-sm text-muted-foreground mb-1">Trend</p>
                    <div className="flex items-center gap-2">
                      <p className="text-2xl font-bold text-foreground">
                        {interventionStats.trend || "Stable"}
                      </p>
                      {interventionStats.trend === "Increasing" && (
                        <TrendingUp className="h-5 w-5 text-cg-slate" aria-hidden="true" />
                      )}
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}

            {/* Recent Interventions */}
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-foreground">Recent interventions</h3>
              {recentInterventions.length > 0 ? (
                <ul className="space-y-2">
                  {recentInterventions.map((intervention, index) => (
                    <li key={index}>
                      <Card className="border border-border">
                        <CardContent className="py-3 space-y-2">
                          <div className="flex items-start justify-between gap-4">
                            <Badge variant="outline" className="text-xs">
                              {intervention.category}
                            </Badge>
                            <span className="text-sm text-muted-foreground">
                              {formatFullDate(intervention.created_at)}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-4 text-sm">
                            <div>
                              <p className="text-muted-foreground mb-1">Original</p>
                              <p className="text-foreground line-clamp-2">
                                &ldquo;{excerpt(intervention.original_text)}&rdquo;
                              </p>
                            </div>
                            <div>
                              <p className="text-muted-foreground mb-1">Rewritten</p>
                              <p className="text-foreground line-clamp-2">
                                &ldquo;{excerpt(intervention.rewritten_text)}&rdquo;
                              </p>
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    </li>
                  ))}
                </ul>
              ) : (
                <Card className="border border-dashed border-border">
                  <CardContent className="py-8 text-center">
                    <p className="text-sm text-muted-foreground">
                      No ARIA interventions yet. When ARIA rewrites a message in this case, it
                      appears here.
                    </p>
                  </CardContent>
                </Card>
              )}
            </div>
          </TabsContent>
        </Tabs>

        {saveError && (
          <p role="alert" className="flex items-center gap-2 text-sm text-cg-error">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {saveError}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>

          {hasChanges && (
            <Button variant="outline" onClick={handleReset} disabled={saving}>
              <RotateCcw className="h-4 w-4 mr-2" aria-hidden="true" />
              Undo changes
            </Button>
          )}

          <Button onClick={handleSave} disabled={!hasChanges || saving}>
            {saving ? (
              <>Saving settings…</>
            ) : (
              <>
                <Save className="h-4 w-4 mr-2" aria-hidden="true" />
                Save ARIA settings
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
