"use client";

import { useProfessionalAuth } from "../../layout";
import { FirmAnalyticsDashboard } from "@/components/professional/firm/firm-analytics-dashboard";
import { buttonVariants } from "@/components/ui/button";
import { ArrowLeft, Building2 } from "lucide-react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";

export default function FirmAnalyticsPage() {
    const { token, activeFirm, isLoading } = useProfessionalAuth();

    if (isLoading) {
        return (
            <div className="p-6 text-sm text-muted-foreground" role="status" aria-live="polite">
                Loading firm analytics…
            </div>
        );
    }
    if (!activeFirm) {
        return (
            <div className="p-6">
                <Card>
                    <CardContent className="p-8 text-center">
                        <Building2 className="h-12 w-12 mx-auto text-muted-foreground mb-4" aria-hidden="true" />
                        <h2 className="text-lg font-semibold mb-2">No firm selected</h2>
                        <p className="text-muted-foreground mb-4">Choose a firm from the header to view its analytics.</p>
                    </CardContent>
                </Card>
            </div>
        );
    }

    return (
        <div className="p-6 max-w-7xl mx-auto">
            <div className="flex items-center gap-4 mb-8">
                <Link
                    href="/professional/firm"
                    aria-label="Back to firm settings"
                    className={buttonVariants({ variant: "ghost", size: "icon" })}
                >
                    <ArrowLeft className="h-5 w-5" aria-hidden="true" />
                </Link>
                <div>
                    <h1 className="text-2xl font-bold">Firm analytics</h1>
                    <p className="text-muted-foreground">{activeFirm.name}: caseload and activity overview</p>
                </div>
            </div>

            <FirmAnalyticsDashboard firmId={activeFirm.id} token={token || ""} />
        </div>
    );
}
