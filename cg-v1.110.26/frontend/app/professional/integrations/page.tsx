"use client";

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Puzzle,
  Bell,
  CheckCircle2,
  Clock,
  Building2,
  MessageSquare,
} from "lucide-react";
import { cn } from "@/lib/utils";

const SUPPORT_EMAIL = "support@find-commonground.com";

interface Integration {
  id: string;
  name: string;
  tagline: string;
  description: string;
  logo: string;
  category: "Practice management" | "Billing" | "Communication" | "Document management";
  status: "coming_soon" | "beta" | "active";
  benefits: string[];
}

const INTEGRATIONS: Integration[] = [
  {
    id: "mycase",
    name: "MyCase",
    tagline: "Sync cases, contacts and billing",
    description:
      "Sync CommonGround case data with MyCase, so client information is entered once and kept the same in both systems.",
    logo: "MC",
    category: "Practice management",
    status: "coming_soon",
    benefits: [
      "Two-way case synchronization",
      "Automatic time tracking for billable activities",
      "Client contact sync",
      "Document linking and storage",
    ],
  },
  {
    id: "clio",
    name: "Clio Manage",
    tagline: "Bring CommonGround case records into Clio",
    description:
      "Send CommonGround compliance reports, messages and case events to the matching Clio matter.",
    logo: "CL",
    category: "Practice management",
    status: "coming_soon",
    benefits: [
      "Matter synchronization",
      "Automated document generation",
      "Billing integration for case activities",
      "Calendar event sync",
    ],
  },
  {
    id: "smokeball",
    name: "Smokeball",
    tagline: "Family law matters in Smokeball",
    description:
      "Connect Smokeball to CommonGround for time tracking, document assembly and matter management on family law cases.",
    logo: "SB",
    category: "Practice management",
    status: "coming_soon",
    benefits: [
      "Automatic time entry capture",
      "Document template integration",
      "Court deadline tracking",
      "E-signature workflows",
    ],
  },
  {
    id: "practicepanther",
    name: "PracticePanther",
    tagline: "One case record across both systems",
    description:
      "Sync CommonGround case data with PracticePanther, including compliance reports and communication logs.",
    logo: "PP",
    category: "Practice management",
    status: "coming_soon",
    benefits: [
      "Two-way case sync",
      "Automated invoice generation",
      "Tasks created from handoffs and other custody events",
      "Client portal integration",
    ],
  },
];

function notifyMailto(integrationName: string): string {
  const subject = encodeURIComponent(`Notify me when the ${integrationName} integration is available`);
  return `mailto:${SUPPORT_EMAIL}?subject=${subject}`;
}

export default function IntegrationsPage() {
  const categoryColors: Record<string, string> = {
    "Practice management": "bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-tint",
    Billing: "bg-cg-sage-subtle text-cg-sage-dark border-cg-sage-tint",
    Communication: "bg-cg-slate-subtle text-cg-slate-dark border-cg-slate-tint",
    "Document management": "bg-cg-amber-subtle text-cg-amber-deep border-cg-amber-tint",
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <Puzzle className="h-8 w-8 text-cg-sage shrink-0" aria-hidden="true" />
          <div>
            <h1 className="font-serif text-2xl font-bold text-foreground">Integrations</h1>
            <p className="text-muted-foreground mt-1">
              Planned connections between CommonGround and practice management tools.
            </p>
          </div>
        </div>
      </div>

      {/* Not-available-yet banner */}
      <Card className="bg-cg-sage-subtle border border-cg-sage/30 overflow-hidden">
        <div className="p-6">
          <h2 className="text-lg font-bold text-foreground mb-2">Integrations are not available yet</h2>
          <p className="text-sm text-muted-foreground leading-relaxed mb-4">
            None of the integrations below can be connected today. Each one will sync case data with a
            practice management system, so you enter client information once.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Badge className="bg-card text-foreground border-cg-sage/30 text-xs">
              <Clock className="h-3 w-3 mr-1" aria-hidden="true" />
              In development
            </Badge>
            <Badge className="bg-card text-foreground border-border text-xs">
              <Building2 className="h-3 w-3 mr-1" aria-hidden="true" />
              {INTEGRATIONS.length} integrations planned
            </Badge>
          </div>
        </div>
      </Card>

      {/* Integration Cards Grid */}
      <ul className="grid md:grid-cols-2 gap-6">
        {INTEGRATIONS.map((integration) => (
          <li key={integration.id}>
            <Card className="h-full border border-border hover:border-cg-sage/40 transition-colors overflow-hidden">
              <CardHeader className="pb-4">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div
                      className="h-12 w-12 bg-cg-ink text-white rounded-lg flex items-center justify-center font-bold text-sm"
                      aria-hidden="true"
                    >
                      {integration.logo}
                    </div>
                    <div>
                      <CardTitle className="text-lg">
                        <h2>{integration.name}</h2>
                      </CardTitle>
                      <CardDescription className="text-sm mt-0.5">
                        {integration.tagline}
                      </CardDescription>
                    </div>
                  </div>
                  <Badge
                    variant="outline"
                    className={`${categoryColors[integration.category]} border text-xs shrink-0`}
                  >
                    {integration.category}
                  </Badge>
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground leading-relaxed">{integration.description}</p>

                {/* Benefits */}
                <div className="space-y-2">
                  <h3 className="text-sm font-bold text-muted-foreground">
                    Planned features
                  </h3>
                  <ul className="grid grid-cols-1 gap-2">
                    {integration.benefits.map((benefit, index) => (
                      <li
                        key={index}
                        className="flex items-center gap-2 text-sm text-foreground bg-muted/50 p-2 rounded-md border border-border"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-cg-sage shrink-0" aria-hidden="true" />
                        <span>{benefit}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Action */}
                <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Not yet available</span>
                  </div>
                  <a
                    href={notifyMailto(integration.name)}
                    className={cn(buttonVariants({ size: "sm" }), "ml-auto min-h-11")}
                  >
                    <Bell className="h-4 w-4 mr-1.5" aria-hidden="true" />
                    {`Email us to be notified about ${integration.name}`}
                  </a>
                </div>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>

      {/* Request Custom Integration */}
      <Card className="border-dashed border-2 border-border bg-muted/30">
        <CardContent className="py-12 text-center">
          <Building2 className="h-12 w-12 mx-auto text-muted-foreground mb-3" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-foreground mb-2">
            Use a tool that isn&apos;t listed?
          </h2>
          <p className="text-sm text-muted-foreground mb-4 max-w-md mx-auto">
            Tell us which practice management tools your firm uses. Requests help us decide which
            integrations to build next.
          </p>
          <a
            href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Integration request")}`}
            className={cn(buttonVariants({ variant: "outline" }), "text-cg-sage border-cg-sage/40 hover:bg-background")}
          >
            <MessageSquare className="h-4 w-4 mr-2" aria-hidden="true" />
            Request an integration
          </a>
        </CardContent>
      </Card>
    </div>
  );
}
